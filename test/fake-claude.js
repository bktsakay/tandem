// Test için sahte `claude`: stream-json protokolünü ve `auth` alt komutlarını taklit eder.
const fs = require('fs');
const path = require('path');
const args = process.argv.slice(2);
const cfg = process.env.CLAUDE_CONFIG_DIR || '(varsayılan)';
// Giriş durumu: FAKE_CLAUDE_STATE klasöründeki (yoksa bu klasördeki) bayrak dosyaları. Varsayılan hesap a1, diğerleri a2 sayılır.
const flag = path.join(process.env.FAKE_CLAUDE_STATE || __dirname, 'fake-login-' + (process.env.CLAUDE_CONFIG_DIR ? 'a2' : 'a1'));

if (args[0] === 'auth') {
  if (args[1] === 'status') { console.log(JSON.stringify({ loggedIn: fs.existsSync(flag), authMethod: 'claude.ai', email: fs.existsSync(flag) ? 'test@ornek.test' : null, subscriptionType: 'max' })); process.exit(0); }
  if (args[1] === 'logout') { try { fs.unlinkSync(flag); } catch {} console.log('Çıkış yapıldı'); process.exit(0); }
  if (args[1] === 'login') {
    process.stdout.write('Tarayıcı açılıyor…\r\nAçılmazsa: https://claude.ai/oauth/authorize?test=1\r\n\r\nKodu yapıştır > ');
    process.stdin.setRawMode && process.stdin.setRawMode(true);
    let buf = '';
    process.stdin.on('data', (d) => { const s = d.toString(); process.stdout.write(s.replace(/\r/g, '\r\n')); buf += s; if (/\r|\n/.test(buf)) { fs.writeFileSync(flag, '1'); process.stdout.write('Giriş başarılı.\r\n'); setTimeout(() => process.exit(0), 300); } });
    return;
  }
}

const out = (o) => process.stdout.write(JSON.stringify(o) + '\n');
const sid = (args.includes('--resume') ? args[args.indexOf('--resume') + 1] : null) || require('crypto').randomUUID();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// 240x135 damalı PNG.
const TINY_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAPAAAACHCAIAAACnEEO8AAACBUlEQVR42u3cMQ0AIAxFQYQxIwx1iGBGBwoYm6bkkgp4+bm57awRdH3uoNOs+XXN0JqBNrRmoOHQDDQcmoHWDLShNQNtaM1Aw6EZaDg0A60ZaENrBtrQmoGGQzPQcGgGWjPQhtYMtKE1Aw2HZqA1awZaM9CG1gy0oTUDDYdmoDVrBloz0IbWXAe0OTT/1Ay0ZqANrRloODQDDYdmoDUDbWjNQBtaM9BwaAYaDs1Aawba0JqBNrRmoOHQDDQcmoHWDLShNQNtaM1Aw6EZaDg0A60ZaENrBtrQmoGGQzPQmjUDrRloQ2suBNocmj1rNLRmoOHQDDQcmoHWDLShNQNtaM1Aw6EZaDg0A60ZaENrBtrQmoGGQzPQcGgGWjPQhtYMtKE1Aw2HZqA1awZaM9CG1gy0oTUDDYdmoDVrBloz0IbWDLShNaeANodmzxoNrRloODQDDYdmoDUDbWjNQBtaM9BwaAYaDs1Aawba0JqBNrRmoOHQDDQcmoHWDLShNQNtaM1Aw6EZaM2agdYMtKE1A21ozUDDoRlozZqB1gy0oTUDbWjNKaDNodmzRkNrBhoOzUDDoRlozUAbWjPQhtYMNByagYZDM9CagTa0ZqANrRloODQDDYdmoDUDbWjNQBtaM9BwaAZas2agNQNtaM1AG1oz0HBoBlqzZqA1A21ozUAbWnNG8wUh4f8ReJ9pUQAAAABJRU5ErkJggg==';
const pending = new Map();
let n = 0;
let stopped = false; // 'interrupt' gelince true olur; bekleyen tur bunu görüp biter
let permMode = 'default'; // set_permission_mode ile değişir; yanıtta bildirilir
const resumed = args.includes('--resume') ? args[args.indexOf('--resume') + 1] : null;

async function streamText(text) {
  out({ type: 'stream_event', event: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, session_id: sid, parent_tool_use_id: null });
  for (let i = 0; i < text.length; i += 9) { out({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: text.slice(i, i + 9) } }, session_id: sid, parent_tool_use_id: null }); await wait(12); }
  out({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] }, parent_tool_use_id: null, session_id: sid });
}
function ask(tool, input, extra = {}) {
  return new Promise((resolve) => { const id = 'perm-' + (++n); pending.set(id, resolve); out({ type: 'control_request', request_id: id, request: { subtype: 'can_use_tool', tool_name: tool, input, tool_use_id: 'tu-' + n, ...extra } }); });
}

async function turn(msg) {
  stopped = false;
  const blocks = msg.message.content;
  const text = blocks.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
  const images = blocks.filter((b) => b.type === 'image').length;
  out({ type: 'system', subtype: 'init', session_id: sid, model: 'claude-opus-5-5', permissionMode: 'default', cwd: process.cwd() });
  out({ type: 'system', subtype: 'status', status: 'requesting', session_id: sid });
  await wait(150);
  if (/bekle/.test(text)) { // durdurulana dek (en çok 20 sn) çalışır
    await streamText('Uzun bir işe başlıyorum.');
    for (let i = 0; i < 200 && !stopped; i++) await wait(100);
    if (stopped) { out({ type: 'result', subtype: 'error_during_execution', is_error: true, duration_ms: 900, num_turns: 1 }); return; }
    out({ type: 'result', subtype: 'success', is_error: false, result: 'ok', duration_ms: 20000, num_turns: 1 });
    return;
  }
  if (/çök/.test(text)) { // tur ortasında süreç ölür
    await streamText('Birazdan kapanacağım.');
    process.stderr.write('sahte hata: süreç çöktü\n');
    process.exit(3);
  }
  if (/argümanlar/.test(text)) { // sürecin hangi bayraklarla açıldığını bildirir
    await streamText('ARGS ' + JSON.stringify(args));
    out({ type: 'result', subtype: 'success', is_error: false, result: 'ok', duration_ms: 300, num_turns: 1 });
    return;
  }
  const show = /resim göster (\S[^\n]*)/.exec(text);
  if (show) { // yanıtta görsel: yerel dosya, uzak adres, olmayan dosya ve ağ yolu
    await streamText('Görsel aşağıda:\n\n![Sahte grafik](' + show[1].trim() + ')\n\nUzak: ![uzak görsel](https://example.com/uzak.png?k=gizli)\n\nYok: ![yok](C:/olmayan-klasor/yok.png)\n\nAğ: ![ağ](\\\\ag-sunucusu\\paylasim\\a.png)\n\nBitti.');
    out({ type: 'result', subtype: 'success', is_error: false, result: 'ok', duration_ms: 600, num_turns: 1 });
    return;
  }
  if (/ekran/.test(text)) { // araç sonucu görsel içerir (ör. okunan resim)
    out({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'tu-img', name: 'Read', input: { file_path: path.join(process.cwd(), 'ekran.png') } }] }, parent_tool_use_id: null, session_id: sid });
    await wait(80);
    out({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu-img', content: [{ type: 'text', text: 'ekran.png okundu' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: TINY_PNG } }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: Buffer.from('<script>alert(1)</script>').toString('base64') } }] }] }, parent_tool_use_id: null, session_id: sid });
    await streamText('Ekran görüntüsünü okudum.');
    out({ type: 'result', subtype: 'success', is_error: false, result: 'ok', duration_ms: 500, num_turns: 1 });
    return;
  }
  if (/biçim/.test(text)) { // çizici sınaması: HTML, uzun satır, tablo, iç içe liste
    const long = 'x'.repeat(400);
    await streamText('# Başlık <b>kalın değil</b>\n\n<img src=x onerror="window.__xss=1"> <script>window.__xss=1</script>\n\n[tıkla](javascript:window.__xss=1) ve [güvenli](https://example.com/a?b=1&c=2)\n\n' + long + '\n\n| Sütun bir | Sütun iki | ' + long.slice(0, 120) + ' |\n|---|---|---|\n| a | b | c |\n\n```html\n<div onclick="window.__xss=1">' + long + '</div>\n```\n\n- bir\n  - iç bir\n    - iç iç\n- iki\n\n> alıntı **kalın** `kod` ~~üstü çizili~~ *eğik*\n\n1. ilk\n2. ikinci\n\n---\n\nSon satır & < > " \' işaretleri.');
    out({ type: 'result', subtype: 'success', is_error: false, result: 'ok', duration_ms: 900, num_turns: 1 });
    return;
  }
  if (/hata/.test(text)) {
    out({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Failed to authenticate. Run `claude auth login`.' }] }, parent_tool_use_id: null, session_id: sid, error: 'authentication_failed', is_api_error_message: true });
    out({ type: 'result', subtype: 'success', is_error: true, result: 'Failed to authenticate', duration_ms: 200, num_turns: 1 });
    return;
  }
  if (/ajan/.test(text)) {
    const sub = (o) => out({ ...o, parent_tool_use_id: 'tu-task', session_id: sid });
    out({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'tu-task', name: 'Task', input: { description: 'Depoyu tara ve özetle', prompt: 'Dosyalara bak' } }] }, parent_tool_use_id: null, session_id: sid });
    await wait(300);
    sub({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Önce dosya listesine bakıyorum.' }] } });
    sub({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'tu-s1', name: 'Glob', input: { pattern: 'src/**/*.ts' } }] } });
    await wait(300);
    sub({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu-s1', content: 'src/a.ts\nsrc/b.ts' }] } });
    sub({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'İki dosya buldum: **a.ts** ve **b.ts**.' }] } });
    await wait(1500);
    out({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu-task', content: 'Özet: iki dosya.' }] }, parent_tool_use_id: null, session_id: sid });
    await streamText('Alt ajan bitti: depoda iki dosya var.');
    out({ type: 'result', subtype: 'success', is_error: false, result: 'ok', duration_ms: 2600, num_turns: 2 });
    return;
  }
  if (/yapılacak/.test(text)) {
    const todo = (st) => [{ content: 'Kodu incele', activeForm: 'Kod inceleniyor', status: st[0] }, { content: 'Testleri yaz', activeForm: 'Testler yazılıyor', status: st[1] }, { content: 'Belgeleri güncelle', activeForm: 'Belgeler güncelleniyor', status: st[2] }];
    const tw = (id, st) => { out({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id, name: 'TodoWrite', input: { todos: todo(st) } }] }, parent_tool_use_id: null, session_id: sid }); out({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] }, parent_tool_use_id: null, session_id: sid }); };
    tw('tu-td1', ['in_progress', 'pending', 'pending']); await wait(1500);
    tw('tu-td2', ['completed', 'in_progress', 'pending']); await wait(/uzun/.test(text) ? 6000 : 1500);
    if (/bitir/.test(text)) tw('tu-td3', ['completed', 'completed', 'completed']);
    await streamText('Plan üzerinde çalışıyorum.');
    out({ type: 'result', subtype: 'success', is_error: false, result: 'ok', duration_ms: 3400, num_turns: 2 });
    return;
  }
  if (/sınır/.test(text)) {
    out({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: Math.floor(Date.now() / 1000) + 5400, rateLimitType: 'five_hour' }, session_id: sid });
    out({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Claude usage limit reached.' }] }, parent_tool_use_id: null, session_id: sid, error: 'rate_limit', is_api_error_message: true });
    out({ type: 'result', subtype: 'success', is_error: true, result: 'limit', duration_ms: 300, num_turns: 1 });
    return;
  }
  if (/soru/.test(text)) {
    const q = { questions: [{ header: 'Kapsam', question: 'Hangi dosyaları düzenleyeyim?', multiSelect: false, options: [{ label: 'Yalnız mobil', description: 'mobile/ klasörü' }, { label: 'Hepsi', description: 'Tüm depo' }] }, { header: 'Testler', question: 'Hangi kapıları çalıştırayım?', multiSelect: true, options: [{ label: 'tsc' }, { label: 'export' }, { label: 'harness' }] }] };
    out({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'tu-q', name: 'AskUserQuestion', input: q }] }, parent_tool_use_id: null, session_id: sid });
    const r = await ask('AskUserQuestion', q);
    // Gerçek CLI'ın sonuç biçimi: The user answered: "Soru"="Yanıt", "Soru 2"="Yanıt 2". …
    const answered = r.updatedInput ? 'The user answered: ' + Object.entries(r.updatedInput.answers).map(([k, v]) => `"${k}"="${v}"`).join(', ') + '. Read the answers carefully — they may request clarification, changes, or that you not proceed — and follow what they actually say.' : null;
    out({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu-q', content: answered || String(r.message || 'denied'), is_error: !answered }] }, parent_tool_use_id: null, session_id: sid });
    await streamText('Yanıtların: `' + JSON.stringify(r.behavior === 'allow' ? r.updatedInput.answers : r.message) + '`');
    out({ type: 'result', subtype: 'success', is_error: false, result: 'ok', duration_ms: 2100, num_turns: 2 });
    return;
  }
  await streamText(`Merhaba! İletini aldım (${text.split('\n').length} satır, ${images} görsel).\n\n- Ayar klasörü: \`${cfg}\`\n- Çalışma klasörü: \`${process.cwd()}\`\n- Devam edilen sohbet: ${resumed || 'yok'}\n- Model bayrağı: ${args.includes('--model') ? args[args.indexOf('--model') + 1] : 'yok'}\n- Efor: ${args.includes('--effort') ? args[args.indexOf('--effort') + 1] : 'varsayılan'}
- İzin kipi: ${permMode}\n\n> ${text.split('\n').join('\n> ')}\n\nÖnce klasöre bakayım.`);
  const cmd = { command: 'ls -la', description: 'Klasördeki dosyaları listele' };
  out({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'tu-1', name: 'Bash', input: cmd }] }, parent_tool_use_id: null, session_id: sid });
  const r = await ask('Bash', cmd, { permission_suggestions: [{ type: 'addRules', rules: [{ toolName: 'Bash', ruleContent: 'ls:*' }], behavior: 'allow', destination: 'session' }] });
  if (r.behavior !== 'allow') {
    out({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu-1', is_error: true, content: 'Reddedildi: ' + (r.message || '') }] }, parent_tool_use_id: null, session_id: sid });
    await streamText('Tamam, komutu çalıştırmıyorum.');
  } else {
    await wait(300);
    out({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu-1', content: 'total 3\ndrwxr-xr-x  src\n-rw-r--r--  package.json\n-rw-r--r--  README.md' + (r.updatedPermissions ? '\n(hep izin verildi)' : '') }] }, parent_tool_use_id: null, session_id: sid });
    out({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'tu-2', name: 'Edit', input: { file_path: require('path').join(process.cwd(), 'src', 'app.ts'), old_string: 'const a = 1;', new_string: 'const a = 2;' } }] }, parent_tool_use_id: null, session_id: sid });
    await wait(200);
    out({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu-2', content: 'ok' }] }, parent_tool_use_id: null, session_id: sid });
    await streamText('## Özet\n\nÜç dosya var. **Türkçe** karakterler: çğıöşü ÇĞİÖŞÜ.\n\n| Dosya | Tür |\n|---|---|\n| `src` | klasör |\n| `package.json` | dosya |\n\n```js\nconst selam = "merhaba";\nconsole.log(selam);\n```\n\n1. Birinci adım\n2. İkinci adım — ayrıntı için [belgelere](https://code.claude.com/docs) bak.');
  }
  out({ type: 'result', subtype: 'success', is_error: false, result: 'ok', duration_ms: 3400, num_turns: 3, usage: { input_tokens: 10, output_tokens: 20 } });
}

let buf = '';
let chain = Promise.resolve();
process.stdin.on('data', (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const m = JSON.parse(line);
    if (m.type === 'control_request') {
      const st = m.request.subtype;
      let response = {};
      if (st === 'interrupt') stopped = true;
      if (st === 'set_permission_mode') permMode = m.request.mode;
      if (st === 'initialize') response = { commands: [{ name: 'compact', description: 'Sohbeti özetleyip bağlamı boşalt' }, { name: 'context', description: 'Bağlam kullanımını göster' }, { name: 'code-review', description: 'Değişiklikleri gözden geçir' }], models: [{ value: 'default', displayName: 'Varsayılan (Opus 5.5)', description: '', supportsEffort: true, supportedEffortLevels: ['low', 'medium', 'high', 'xhigh', 'max'] }, { value: 'fable', displayName: 'Fable', description: '', supportsEffort: true, supportedEffortLevels: ['low', 'medium', 'high'] }], current_permission_mode: 'default' };
      if (st === 'get_usage') response = { subscription_type: 'max', rate_limits_available: true, rate_limits: { five_hour: { utilization: 37, resets_at: new Date(Date.now() + 2.4 * 3600e3).toISOString() }, seven_day: { utilization: 82, resets_at: new Date(Date.now() + 3.2 * 86400e3).toISOString() }, seven_day_opus: null, seven_day_sonnet: { utilization: 12, resets_at: new Date(Date.now() + 3.2 * 86400e3).toISOString() }, extra_usage: { is_enabled: false } } };
      if (st === 'get_context_usage') response = { percentage: 12, totalTokens: 118320, maxTokens: 1000000, model: 'claude-opus-5-5', isAutoCompactEnabled: true, categories: [{ name: 'System prompt', tokens: 1964 }, { name: 'System tools', tokens: 11396 }, { name: 'System tools (deferred)', tokens: 15994 }, { name: 'MCP tools', tokens: 8200 }, { name: 'Memory files', tokens: 2893 }, { name: 'Skills', tokens: 2067 }, { name: 'Messages', tokens: 58800 }, { name: 'Autocompact buffer', tokens: 33000 }, { name: 'Free space', tokens: 881680 }], memoryFiles: [{ path: 'C:/proje/CLAUDE.md', type: 'Project', tokens: 2100 }, { path: 'C:/Users/x/.claude/CLAUDE.md', type: 'User', tokens: 793 }], mcpTools: [{ name: 'create_issue', serverName: 'github', tokens: 5200 }, { name: 'list_prs', serverName: 'github', tokens: 3000 }], agents: [], skills: { skillFrontmatter: [{ name: 'code-review', source: 'project', tokens: 1200 }, { name: 'upscale', source: 'project', tokens: 867 }] }, messageBreakdown: { userMessageTokens: 4200, assistantMessageTokens: 21000, toolCallTokens: 9600, toolResultTokens: 24000, attachmentTokens: 0 } };
      if (st === 'mcp_status') response = { mcpServers: [{ name: 'github', status: 'connected', tools: [{}, {}, {}] }, { name: 'veritabani', status: 'failed', tools: [] }] };
      if (st === 'remote_control') response = m.request.enabled ? { session_url: 'https://claude.ai/code/session_TEST', bridge_session_id: 'x' } : {};
      // Gerçek CLI gibi: bilinmeyen model kimliği reddedilir.
      if (st === 'set_model' && /yok/.test(m.request.model)) { out({ type: 'control_response', response: { subtype: 'error', request_id: m.request_id, error: `Model '${m.request.model}' not found` } }); continue; }
      out({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response } });
    } else if (m.type === 'control_response') {
      const r = m.response; const f = pending.get(r.request_id); if (f) { pending.delete(r.request_id); f(r.response); }
    } else if (m.type === 'user') chain = chain.then(() => turn(m));
  }
});
process.stdin.on('end', () => process.exit(0));
