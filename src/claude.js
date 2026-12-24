'use strict';
// Resmi `claude` CLI'ını sohbet kipinde (stream-json) çalıştıran katman.
// Her oturum bir alt süreçtir; iletiler satır başına bir JSON olarak akar.
// Hesap ayrımı yalnız alt sürecin ortamındaki CLAUDE_CONFIG_DIR ile yapılır;
// giriş ve belirteçler tamamen CLI'da kalır.

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const HOME = os.homedir();
const INTERFACE_NOTE = path.join(__dirname, 'interface-note.txt');
const MAX_INLINE_IMAGE = 3.6 * 1024 * 1024; // base64 olunca API sınırının (5 MB) altında kalsın

// Test için: CLAUDE_IKILI_CMD verilirse `claude` yerine o komut çalışır.
const TEST_CMD = process.env.CLAUDE_IKILI_CMD ? JSON.parse(process.env.CLAUDE_IKILI_CMD) : null;

function findClaude() {
  const names = ['claude.exe', 'claude.cmd', 'claude.bat'];
  const dirs = [
    ...(process.env.PATH || '').split(path.delimiter),
    path.join(HOME, '.local', 'bin'),
    path.join(process.env.APPDATA || '', 'npm'),
  ].filter(Boolean);
  for (const d of dirs) for (const n of names) {
    const full = path.join(d, n);
    try { if (fs.statSync(full).isFile()) return full; } catch { /* yok */ }
  }
  return null;
}

// [dosya, önEkArgümanlar] — .cmd kurulumları cmd.exe üzerinden çalışır.
function claudeCommand() {
  if (TEST_CMD) return { file: TEST_CMD[0], pre: TEST_CMD.slice(1) };
  const claude = findClaude();
  if (!claude) return null;
  if (/\.(cmd|bat)$/i.test(claude)) return { file: process.env.ComSpec || 'cmd.exe', pre: ['/d', '/s', '/c', claude] };
  return { file: claude, pre: [] };
}

function buildEnv(account) {
  const env = { ...process.env };
  // Uygulama başka bir Claude Code oturumunun içinden başlatıldıysa o oturuma
  // ait değişkenler alt sürece sızmasın.
  if (env.CLAUDECODE || env.CLAUDE_CODE_ENTRYPOINT) {
    for (const k of Object.keys(env)) if (/^CLAUDE/i.test(k) || /^ANTHROPIC_/i.test(k)) delete env[k];
  }
  delete env.CLAUDE_CONFIG_DIR;
  delete env.CLAUDE_IKILI_CMD;
  delete env.CLAUDE_IKILI_DATA;
  if (account.configDir) env.CLAUDE_CONFIG_DIR = account.configDir; // yalnız bu alt sürece
  return env;
}

// Kısa ömürlü komut (auth status / logout): çıktıyı toplar.
function runOnce(account, args, timeoutMs = 20000, cwd) {
  return new Promise((resolve) => {
    const cmd = claudeCommand();
    if (!cmd) return resolve({ code: -1, out: '', error: 'claude komutu bulunamadı' });
    let out = '';
    let done = false;
    const finish = (code) => { if (!done) { done = true; resolve({ code, out }); } };
    let p;
    try { p = spawn(cmd.file, [...cmd.pre, ...args], { env: buildEnv(account), cwd: cwd || undefined, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch (e) { return resolve({ code: -1, out: '', error: e.message }); }
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { out += d; });
    p.on('error', () => finish(-1));
    p.on('exit', (code) => finish(code));
    setTimeout(() => { try { p.kill(); } catch { /* geç */ } finish(-2); }, timeoutMs);
  });
}

class Chat {
  // on(event, payload): 'msg' (CLI iletisi), 'perm' (izin sorusu), 'permdone', 'state', 'exit'
  constructor({ sid, account, cwd, resumeId, effort, model, fork, light, startMode, on }) {
    this.sid = sid; this.account = account; this.cwd = cwd; this.on = on;
    this.startMode = startMode || null; // sohbetin kayıtlı izin kipi (ya da klasör varsayılanı): süreç her açıldığında uygulanır
    this.light = !!light;              // yalnız kullanım okumak için: özelleştirmeler ve bağdaştırıcılar yüklenmez, sohbet kaydı tutulmaz
    this.effort = effort || null;      // null = Claude Code'un varsayılanı
    this.fork = !!fork;                // dallandırılmış oturum: ilk açılışta sohbet yeni kimlikle kopyalanır
    this.choice = model || null;       // kullanıcının seçtiği model (null = varsayılan); yeniden açılışta korunur
    this.spawnEffort = null;           // çalışan sürecin açıldığı efor
    this.claudeId = resumeId || null;
    this.proc = null; this.buf = '';
    this.busy = false; this.model = null; this.mode = this.startMode || 'default'; this.models = [];
    this.rc = { state: 'off', url: '', detail: '' };
    this.commands = [];       // eğik çizgi komutları (CLI bildirir)
    this.perms = new Map();   // request_id -> can_use_tool isteği
    this.waiting = new Map(); // bizim gönderdiğimiz denetim istekleri
    this.seq = 0;
    this.stderr = '';
  }

  get running() { return !!this.proc; }

  state() {
    return {
      running: this.running, busy: this.busy, model: this.model, mode: this.mode, models: this.models,
      rc: this.rc, claudeId: this.claudeId, cwd: this.cwd, effort: this.effort, choice: this.choice, fork: this.fork,
      perms: [...this.perms.values()],
    };
  }
  emitState() { this.on('state', this.state()); }

  start() {
    if (this.proc) return { ok: true };
    const cmd = claudeCommand();
    if (!cmd) return { ok: false, error: 'claude komutu bulunamadı. Önce Claude Code\'u kur: https://claude.com/claude-code' };
    // Klasör silinmiş ya da taşınmışsa süreç başlatılamaz; anlaşılır bir hata dön.
    try { if (!fs.statSync(this.cwd).isDirectory()) throw new Error('klasör değil'); } catch { return { ok: false, error: 'Klasör bulunamadı: ' + this.cwd }; }
    const args = [...cmd.pre, '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
      '--include-partial-messages', '--permission-prompt-tool', 'stdio'];
    if (this.light) args.push('--safe-mode', '--strict-mcp-config', '--no-session-persistence');
    // Claude'a bu arayüzde görselin nasıl gösterildiğini bildiren kısa not (sistem istemine eklenir).
    else if (fs.existsSync(INTERFACE_NOTE)) args.push('--append-system-prompt-file', INTERFACE_NOTE);
    if (this.startMode && ['acceptEdits', 'plan'].includes(this.startMode)) args.push('--permission-mode', this.startMode);
    // Süren sohbet varsa oradan devam et (kimlik UUID değilse ya da önceki deneme başarısızsa yeni sohbet).
    const resume = this.claudeId && /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(this.claudeId) ? this.claudeId : null;
    if (resume) args.push('--resume', resume);
    if (resume && this.fork) args.push('--fork-session');
    // Efor yalnız açılışta verilebiliyor (--effort); değişince süreç sohbete devam ederek yeniden açılır.
    if (this.effort) args.push('--effort', this.effort);
    if (this.choice) args.push('--model', this.choice);
    this.spawnEffort = this.effort;
    const startedAt = Date.now();
    this.gotTurn = false;
    if (this.account.configDir) { try { fs.mkdirSync(this.account.configDir, { recursive: true }); } catch { /* CLI oluşturur */ } }
    let p;
    // Dosya denetim noktaları açık: bir turun dosya değişiklikleri "Geri al" ile eski haline döndürülebilir.
    const env = { ...buildEnv(this.account), CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING: '1' };
    try { p = spawn(cmd.file, args, { cwd: this.cwd, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }); }
    catch (e) { return { ok: false, error: 'Başlatılamadı: ' + e.message }; }
    this.proc = p; this.buf = ''; this.stderr = '';
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (d) => this.onData(d));
    p.stderr.setEncoding('utf8');
    p.stderr.on('data', (d) => { this.stderr = (this.stderr + d).slice(-4000); });
    p.stdin.on('error', () => { /* süreç kapanırken */ });
    const onExit = (code) => {
      if (this.proc !== p) return;
      const pendingMsg = this.lastSent;
      this.proc = null; this.busy = false;
      this.perms.clear();
      // --resume ile açılış hemen çöktüyse (sohbet dosyası yok, hesap değişmiş…) yeni sohbetle yeniden dene.
      if (resume && code && !this.gotTurn && Date.now() - startedAt < 20000) {
        this.claudeId = null;
        for (const w of this.waiting.values()) w.reject(new Error('yeniden başlatılıyor'));
        this.waiting.clear();
        this.on('note', 'Önceki sohbet bulunamadı; yeni bir sohbet başlatıldı.');
        // Yeniden başlatılamazsa aşağıya düşer: arayüz "çalışıyor" durumunda takılı kalmasın.
        if (this.start().ok) { if (pendingMsg) { this.write(pendingMsg); this.busy = true; } this.emitState(); return; }
      }
      for (const w of this.waiting.values()) w.reject(new Error('Claude kapandı'));
      this.waiting.clear();
      this.rc = { state: 'off', url: '', detail: '' };
      this.on('exit', { code, stderr: this.stderr.trim().slice(-600) });
      this.emitState();
    };
    p.on('exit', onExit);
    // Süreç hiç başlayamadıysa (pid yok) 'exit' olayı gelmez: kapanmış say, yoksa oturum sonsuza dek çalışıyor görünür.
    p.on('error', (e) => { this.stderr += '\n' + e.message; if (p.pid === undefined) onExit(-1); });
    this.request({ subtype: 'initialize', hooks: null }).then((r) => {
      if (Array.isArray(r.commands)) this.commands = r.commands.map((c) => ({ name: c.name, desc: String(c.description || '').slice(0, 160), hint: c.argumentHint || '' }));
      if (Array.isArray(r.models)) this.models = r.models.map((m) => ({ value: m.value, name: m.displayName, desc: m.description, efforts: m.supportsEffort ? (m.supportedEffortLevels || []) : [] }));
      if (r.current_permission_mode && !this.applyingMode) this.mode = r.current_permission_mode;
      this.emitState();
    }).catch(() => { /* süreç kapanmış olabilir */ });
    // Sohbetin kayıtlı izin kipi (ör. Otomatik) süreç her açıldığında yeniden kurulur: uygulama kapatılıp açılınca,
    // boşta kapatılan süreç yeniden başlayınca ya da efor değişince kip "Her işlemde sor"a dönmesin.
    // İstek ilk iletiden önce yazılır; CLI istekleri sırayla işlediği için ilk tur da bu kiple çalışır.
    const want = this.startMode;
    if (want && want !== 'default') {
      this.applyingMode = true;
      this.request({ subtype: 'set_permission_mode', mode: want })
        .then(() => { if (this.proc === p) { this.mode = want; this.emitState(); } })
        .catch(() => { /* kip bu hesapta kullanılamıyor olabilir: CLI'ın bildirdiği kip geçerli kalır */ })
        .finally(() => { this.applyingMode = false; });
    }
    this.emitState();
    return { ok: true };
  }

  stop() {
    const p = this.proc;
    if (!p) return;
    this.proc = null; this.busy = false; this.perms.clear();
    try { p.stdin.end(); } catch { /* geç */ }
    setTimeout(() => { try { p.kill(); } catch { /* geç */ } }, 300);
  }

  write(obj) {
    if (!this.proc) return false;
    try { this.proc.stdin.write(JSON.stringify(obj) + '\n'); return true; } catch { return false; }
  }

  // CLI'a denetim isteği gönderir, yanıtını bekler.
  request(request, timeoutMs = 30000) {
    return new Promise((resolve, reject) => {
      const id = `ikili-${++this.seq}`;
      const timer = setTimeout(() => { this.waiting.delete(id); reject(new Error('Claude yanıt vermedi')); }, timeoutMs);
      this.waiting.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
      if (!this.write({ type: 'control_request', request_id: id, request })) {
        this.waiting.delete(id); clearTimeout(timer); reject(new Error('Claude çalışmıyor'));
      }
    });
  }

  onData(chunk) {
    this.buf += chunk;
    let i;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i).trim();
      this.buf = this.buf.slice(i + 1);
      if (!line) continue;
      let m;
      try { m = JSON.parse(line); } catch { continue; }
      this.onMessage(m);
    }
  }

  onMessage(m) {
    if (m.type === 'control_response') {
      const r = m.response || {};
      const w = this.waiting.get(r.request_id);
      if (!w) return;
      this.waiting.delete(r.request_id);
      if (r.subtype === 'success') w.resolve(r.response || {}); else w.reject(new Error(r.error || 'Hata'));
      return;
    }
    if (m.type === 'control_request') {
      const req = m.request || {};
      if (req.subtype === 'can_use_tool') {
        const perm = {
          request_id: m.request_id, tool: req.tool_name, input: req.input || {},
          tool_use_id: req.tool_use_id || null, suggestions: req.permission_suggestions || null,
          title: req.title || null, description: req.description || req.decision_reason || null,
          sub: !!req.agent_id,
        };
        this.perms.set(m.request_id, perm);
        this.on('perm', perm);
      } else {
        this.write({ type: 'control_response', response: { subtype: 'error', request_id: m.request_id, error: `${req.subtype} desteklenmiyor` } });
      }
      return;
    }
    if (m.type === 'control_cancel_request') {
      if (this.perms.delete(m.request_id)) this.on('permdone', { request_id: m.request_id });
      return;
    }
    if (m.type === 'assistant' || m.type === 'result' || m.type === 'stream_event') this.gotTurn = true;
    if (m.type === 'system' && m.subtype === 'init') {
      if (this.fork && m.session_id && m.session_id !== this.claudeId) this.fork = false; // dal kendi kimliğini aldı
      this.claudeId = m.session_id || this.claudeId;
      this.model = m.model || this.model;
      if (m.permissionMode && !this.applyingMode) this.mode = m.permissionMode;
      this.emitState();
    } else if (m.type === 'system' && m.subtype === 'status') {
      // Kip sohbet sırasında değişti (ör. plan onaylandı): kayıtlı kip de güncellenir.
      if (m.permissionMode && !this.applyingMode) { this.mode = m.permissionMode; this.rememberMode(m.permissionMode); this.emitState(); }
    } else if (m.type === 'system' && m.subtype === 'bridge_state') {
      // Remote Control köprüsünün durumu (CLI bildirir).
      if (m.state === 'failed') this.rc = { state: 'failed', url: '', detail: m.detail || '' };
      else this.rc = { ...this.rc, detail: m.detail || '' };
      this.emitState();
    } else if (m.type === 'result') {
      this.busy = false; this.lastSent = null;
      this.emitState();
    }
    this.on('msg', m);
  }

  // Kullanıcı iletisi: metin + ekler. Görseller ileti içine gömülür; büyük
  // görseller ve diğer dosyalar yol olarak eklenir (Claude dosyayı yoldan okur).
  send(text, files) {
    if (this.proc && !this.busy && this.spawnEffort !== this.effort) this.stop(); // yeni eforla yeniden aç
    const st = this.start();
    if (!st.ok) return st;
    const content = [];
    const paths = [];
    for (const f of files || []) {
      let inline = false;
      if (/\.png$/i.test(f)) {
        try {
          const b = fs.readFileSync(f);
          if (b.length <= MAX_INLINE_IMAGE) {
            content.push({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: b.toString('base64') } });
            inline = true;
          }
        } catch { /* yol olarak gider */ }
      }
      if (!inline) paths.push(f);
    }
    let body = text || '';
    if (paths.length) body += (body ? '\n\n' : '') + 'Ekli dosyalar:\n' + paths.map((p) => `- ${p}`).join('\n');
    if (body) content.push({ type: 'text', text: body });
    if (!content.length) return { ok: false, error: 'Boş ileti' };
    const uuid = crypto.randomUUID(); // geri alma bu kimlikle yapılır
    const msg = { type: 'user', uuid, message: { role: 'user', content }, parent_tool_use_id: null, session_id: this.claudeId || '' };
    this.lastSent = msg;
    const ok = this.write(msg);
    if (!ok) return { ok: false, error: 'İleti gönderilemedi' };
    this.busy = true;
    this.emitState();
    return { ok: true, uuid };
  }

  answerPerm(requestId, answer) {
    const perm = this.perms.get(requestId);
    if (!perm) return { ok: false, error: 'Bu soru artık geçerli değil.' };
    this.perms.delete(requestId);
    let response;
    if (answer.behavior === 'allow') {
      response = { behavior: 'allow', updatedInput: answer.updatedInput || perm.input };
      if (answer.always && perm.suggestions) response.updatedPermissions = perm.suggestions;
    } else {
      response = { behavior: 'deny', message: answer.message || 'Kullanıcı bu işlemi reddetti.' };
    }
    this.write({ type: 'control_response', response: { subtype: 'success', request_id: requestId, response } });
    this.on('permdone', { request_id: requestId });
    return { ok: true };
  }

  async interrupt() {
    if (!this.proc) return { ok: true };
    try { await this.request({ subtype: 'interrupt' }, 8000); } catch (e) { return { ok: false, error: e.message }; }
    return { ok: true };
  }

  async setMode(mode) {
    try { await this.request({ subtype: 'set_permission_mode', mode }); this.mode = mode; this.rememberMode(mode); this.emitState(); return { ok: true }; }
    catch (e) { return { ok: false, error: e.message }; }
  }
  // Sohbetin izin kipi kalıcıdır: süreç yeniden açıldığında aynı kip kurulur, sunucu da oturum kaydına yazar.
  rememberMode(mode) {
    if (this.startMode === mode) return;
    this.startMode = mode;
    this.on('mode', mode);
  }

  setEffort(effort) {
    this.effort = effort || null;
    // Boştaysa hemen yeni eforla yeniden aç; çalışıyorsa bir sonraki iletide uygulanır.
    if (this.proc && !this.busy && this.spawnEffort !== this.effort) { this.stop(); this.start(); }
    this.emitState();
    return { ok: true, pending: !!this.proc && this.spawnEffort !== this.effort };
  }

  // Hesabın kullanım sınırları (5 saatlik, haftalık) ve sıfırlanma zamanları.
  async usage() {
    const st = this.start();
    if (!st.ok) return st;
    try {
      const r = await this.request({ subtype: 'get_usage' }, 20000);
      const pick = (x) => (x ? { utilization: x.utilization, resets_at: x.resets_at } : null);
      const rl = r.rate_limits || {};
      return {
        ok: true, plan: r.subscription_type || '', available: !!r.rate_limits_available,
        five_hour: pick(rl.five_hour), seven_day: pick(rl.seven_day),
        seven_day_opus: pick(rl.seven_day_opus), seven_day_sonnet: pick(rl.seven_day_sonnet),
        extra: rl.extra_usage ? { enabled: !!rl.extra_usage.is_enabled, utilization: rl.extra_usage.utilization, used: rl.extra_usage.used_credits, limit: rl.extra_usage.monthly_limit, currency: rl.extra_usage.currency } : null,
        // Bu sohbetin kendi kullanımı (sağ paneldeki "Bu sohbet").
        session: r.session ? { duration_ms: r.session.total_duration_ms || 0, api_ms: r.session.total_api_duration_ms || 0, added: r.session.total_lines_added || 0, removed: r.session.total_lines_removed || 0, models: r.session.model_usage || {} } : null,
      };
    } catch (e) { return { ok: false, error: e.message }; }
  }

  // Bağlı bağdaştırıcılar (MCP sunucuları): ad, durum, araç sayısı.
  async mcpStatus() {
    if (!this.proc) return [];
    try {
      const r = await this.request({ subtype: 'mcp_status' }, 15000);
      return (r.mcpServers || []).map((x) => ({ name: String(x.name || ''), status: String(x.status || ''), tools: Array.isArray(x.tools) ? x.tools.length : 0, scope: String(x.scope || ''), kind: String((x.config && x.config.type) || x.transport || '') }));
    } catch { return []; }
  }

  async contextUsage() {
    if (!this.proc) return { ok: false };
    try {
      const r = await this.request({ subtype: 'get_context_usage' }, 15000);
      const num = (v) => (typeof v === 'number' ? v : 0);
      const list = (v) => (Array.isArray(v) ? v : []);
      const mb = r.messageBreakdown || {};
      return {
        ok: true, percentage: r.percentage, total: r.totalTokens, max: r.maxTokens, model: typeof r.model === 'string' ? r.model : '',
        autoCompact: !!r.isAutoCompactEnabled,
        // Döküm (sağ paneldeki "Bağlam" ayrıntısı için): yalnız ad ve belirteç sayıları.
        categories: list(r.categories).map((c) => ({ name: String(c.name || ''), tokens: num(c.tokens) })),
        memoryFiles: list(r.memoryFiles).map((f) => ({ path: String(f.path || ''), type: String(f.type || ''), tokens: num(f.tokens) })),
        mcpTools: list(r.mcpTools).map((t) => ({ name: String(t.name || ''), serverName: String(t.serverName || ''), tokens: num(t.tokens) })),
        agents: list(r.agents).map((a) => ({ agentType: String(a.agentType || ''), tokens: num(a.tokens) })),
        skills: list(r.skills && r.skills.skillFrontmatter).map((k) => ({ name: String(k.name || ''), source: String(k.source || ''), tokens: num(k.tokens) })),
        messages: { userMessageTokens: num(mb.userMessageTokens), assistantMessageTokens: num(mb.assistantMessageTokens), toolCallTokens: num(mb.toolCallTokens), toolResultTokens: num(mb.toolResultTokens), attachmentTokens: num(mb.attachmentTokens) },
      };
    } catch (e) { return { ok: false, error: e.message }; }
  }

  // Bir iletiden sonraki dosya değişikliklerini geri alır (dry: yalnız mümkün mü diye bakar).
  async rewind(uuid, dry) {
    if (!this.proc) return { ok: false, error: 'Claude çalışmıyor; geri almak için oturumun açık olması gerekir.' };
    try {
      const r = await this.request({ subtype: 'rewind_files', user_message_id: uuid, dry_run: !!dry }, 30000);
      if (r.error || r.canRewind === false) return { ok: false, error: r.error || 'Bu tur geri alınamıyor.' };
      return { ok: true, files: Array.isArray(r.filesChanged) ? r.filesChanged.length : null };
    } catch (e) { return { ok: false, error: e.message }; }
  }

  async setModel(model) {
    try { await this.request({ subtype: 'set_model', model }); this.choice = model === 'default' ? null : model; this.emitState(); return { ok: true }; }
    catch (e) { return { ok: false, error: e.message }; }
  }

  // Remote Control: CLI'ın kendi denetim isteği; bağlantıyı CLI kurar.
  async setRemoteControl(enabled) {
    const st = this.start();
    if (!st.ok) return st;
    try {
      const r = await this.request({ subtype: 'remote_control', enabled: !!enabled }, 45000);
      this.rc = enabled ? { state: 'on', url: r.session_url || r.connect_url || '', detail: '' } : { state: 'off', url: '', detail: '' };
      this.emitState();
      return { ok: true };
    } catch (e) {
      this.rc = { state: enabled ? 'failed' : 'off', url: '', detail: e.message };
      this.emitState();
      return { ok: false, error: e.message };
    }
  }
}

module.exports = { Chat, claudeCommand, findClaude, buildEnv, runOnce, TEST_CMD };
