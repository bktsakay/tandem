'use strict';
// Ek sunucu uçları: sohbetin başka yerde açık olup olmadığı, tek dosyayı geri alma, git çalışma ağaçları,
// hesap başına claude.ai penceresi ve güncelleme denetimi. (server.js'i küçük tutmak için ayrı dosyada.)
const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');
const project = require('./project');
const { findBrowser } = require('./shell');

// claude.ai sayfaları (hesap başına ayrı tarayıcı penceresinde açılır).
const WEB_PAGES = { chat: 'https://claude.ai/new', home: 'https://claude.ai/', usage: 'https://claude.ai/settings/usage', billing: 'https://claude.ai/settings/billing', account: 'https://claude.ai/settings/account' };
const run = (file, args, cwd, timeout = 60000) => new Promise((resolve) => {
  execFile(file, args, { cwd, timeout, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, out, stderr) => resolve({ ok: !err, out: String(out || ''), error: err ? String(stderr || err.message).trim().split('\n').slice(0, 3).join(' ') : '' }));
});

module.exports = function createExtraApi(ctx) {
  // ctx: { accounts(), findSession(sid), chats, ownWrite (Map sid -> zaman) }
  const forSession = (sid) => {
    const meta = ctx.findSession(String(sid || ''));
    return meta ? { meta, acc: ctx.accounts()[meta.account] } : null;
  };

  async function get(p, q) {
    if (p === '/api/conv/busy') {
      // Sohbet kaydına bizim dışımızda biri yakın zamanda yazdıysa (ör. aynı sohbet Claude masaüstü uygulamasında da açık)
      // iki yerden yazmak kaydı karıştırabilir. Kaydın son değişme zamanı kendi son yazmamızla karşılaştırılır.
      const s = forSession(q.get('sid'));
      if (!s || !s.meta.claudeId) return { ok: true, foreign: false };
      const chat = ctx.chats.get(s.meta.sid);
      if (chat && chat.busy) return { ok: true, foreign: false }; // şu an biz yazıyoruz
      let mtime = 0;
      try { mtime = (await fs.promises.stat(project.recordFile(s.acc.configDir, s.meta.cwd, s.meta.claudeId))).mtimeMs; } catch { return { ok: true, foreign: false }; }
      const own = ctx.ownWrite.get(s.meta.sid) || 0;
      const ago = Date.now() - mtime;
      return { ok: true, foreign: ago < 90000 && mtime - own > 5000, ago: Math.round(ago / 1000) };
    }
    if (p === '/api/update/check') return checkUpdate();
    if (p === '/api/usage/history') return { ok: true, points: ctx.usageHistory(q.get('account') || '') };
    if (p === '/api/pr') return prStatus(q.get('sid'));
    return undefined;
  }

  // ---------- dal için açık PR (GitHub CLI kuruluysa) ----------
  // `gh` yoksa ya da girişli değilse yalnız "PR aç" bağlantısı için gereken bilgi döner.
  async function prStatus(sid) {
    const s = forSession(sid);
    if (!s) return { ok: false };
    const info = await project.gitInfo(s.meta.cwd);
    if (!info.branch || !info.remote) return { ok: true, pr: null, compare: null };
    const compare = `${info.remote}/compare/${encodeURIComponent(info.branch)}?expand=1`;
    const test = process.env.CLAUDE_IKILI_GH_CMD ? JSON.parse(process.env.CLAUDE_IKILI_GH_CMD) : null;
    const r = await run(test ? test[0] : 'gh', [...(test ? test.slice(1) : []), 'pr', 'view', '--json', 'number,title,state,url,isDraft,statusCheckRollup'], s.meta.cwd, 15000);
    if (!r.ok) return { ok: true, pr: null, compare, gh: !/ENOENT|not recognized|bulunamad/i.test(r.error) };
    try {
      const j = JSON.parse(r.out);
      const checks = Array.isArray(j.statusCheckRollup) ? j.statusCheckRollup : [];
      const bad = checks.filter((c) => /FAIL|ERROR|CANCELLED|TIMED_OUT/i.test(String(c.conclusion || c.state || ''))).length;
      const pending = checks.filter((c) => !c.conclusion && /PENDING|QUEUED|IN_PROGRESS|EXPECTED/i.test(String(c.status || c.state || ''))).length;
      return { ok: true, compare, gh: true, pr: { number: j.number, title: String(j.title || '').slice(0, 120), state: String(j.state || ''), draft: !!j.isDraft, url: String(j.url || ''), checks: checks.length, bad, pending } };
    } catch { return { ok: true, pr: null, compare, gh: true }; }
  }

  // Sohbet penceresi zaten açıksa öne getirilir (aynı profille açılmış uygulama penceresi aranır).
  function focusChatWindow(profile) {
    const script = "$p = Get-CimInstance Win32_Process | Where-Object { $_.Name -match 'msedge|chrome' -and $_.CommandLine -notmatch '--type=' -and $_.CommandLine -like ('*' + $env:TANDEM_PROFILE + '*') } | Select-Object -First 1; "
      + "if ($p) { $w = Get-Process -Id $p.ProcessId -ErrorAction SilentlyContinue; if ($w -and $w.MainWindowHandle -ne 0) { "
      + "Add-Type -Namespace W -Name U -MemberDefinition '[DllImport(\"user32.dll\")] public static extern bool SetForegroundWindow(IntPtr h); [DllImport(\"user32.dll\")] public static extern bool ShowWindow(IntPtr h, int c); [DllImport(\"user32.dll\")] public static extern bool IsIconic(IntPtr h);'; "
      + "if ([W.U]::IsIconic($w.MainWindowHandle)) { [void][W.U]::ShowWindow($w.MainWindowHandle, 9) }; [void][W.U]::SetForegroundWindow($w.MainWindowHandle); 'ok' } }";
    return new Promise((resolve) => {
      execFile('powershell.exe', ['-NoProfile', '-Command', script], { windowsHide: true, timeout: 8000, env: { ...process.env, TANDEM_PROFILE: profile } }, (err, out) => resolve(!err && String(out).trim() === 'ok'));
    });
  }

  // ---------- güncelleme ----------
  // Depo git ile indirildiyse uzak dal getirilip karşılaştırılır; ZIP ile indirildiyse yalnız sürüm numarasına bakılır.
  // GitHub'a giden istekte kullanıcıya ait hiçbir bilgi yoktur.
  function repoSlug() {
    try { const m = /github:([\w.-]+\/[\w.-]+)/.exec(String(JSON.parse(fs.readFileSync(path.join(ctx.root, 'package.json'), 'utf8')).repository || '')); return m ? m[1] : ''; } catch { return ''; }
  }
  const localVersion = () => { try { return String(JSON.parse(fs.readFileSync(path.join(ctx.root, 'package.json'), 'utf8')).version || ''); } catch { return ''; } };
  async function checkUpdate() {
    const slug = repoSlug();
    if (!slug) return { ok: false, error: 'Depo adresi tanımlı değil.' };
    const url = `https://github.com/${slug}`;
    const isGit = fs.existsSync(path.join(ctx.root, '.git'));
    if (isGit) {
      const f = await run('git', ['-C', ctx.root, 'fetch', '--quiet', `https://github.com/${slug}.git`, 'main'], ctx.root, 30000);
      if (!f.ok) return { ok: false, error: 'GitHub\'a ulaşılamadı: ' + f.error };
      const behind = Number((await run('git', ['-C', ctx.root, 'rev-list', '--count', 'HEAD..FETCH_HEAD'], ctx.root)).out.trim()) || 0;
      const ahead = Number((await run('git', ['-C', ctx.root, 'rev-list', '--count', 'FETCH_HEAD..HEAD'], ctx.root)).out.trim()) || 0;
      const dirty = !!(await run('git', ['-C', ctx.root, 'status', '--porcelain', '--untracked-files=no'], ctx.root)).out.trim();
      return { ok: true, git: true, behind, ahead, dirty, version: localVersion(), url };
    }
    try {
      const r = await fetch(`https://raw.githubusercontent.com/${slug}/main/package.json`, { headers: { 'User-Agent': 'tandem-update-check' }, signal: AbortSignal.timeout(15000) });
      if (!r.ok) return { ok: false, error: 'GitHub yanıt vermedi (' + r.status + ').' };
      const remote = String((await r.json()).version || '');
      return { ok: true, git: false, behind: remote && remote !== localVersion() ? 1 : 0, ahead: 0, dirty: false, version: localVersion(), remoteVersion: remote, url };
    } catch (e) { return { ok: false, error: 'GitHub\'a ulaşılamadı: ' + e.message }; }
  }
  async function applyUpdate() {
    const c = await checkUpdate();
    if (!c.ok) return c;
    if (!c.git) return { ok: false, error: 'Bu kurulum git ile indirilmemiş; yeni sürümü GitHub\'dan indir.', url: c.url };
    if (!c.behind) return { ok: true, updated: false };
    if (c.dirty || c.ahead) return { ok: false, error: 'Yerelde kaydedilmemiş ya da gönderilmemiş değişiklik var; güncelleme elle yapılmalı (git pull).' };
    const before = (await run('git', ['-C', ctx.root, 'rev-parse', 'HEAD'], ctx.root)).out.trim();
    const pull = await run('git', ['-C', ctx.root, 'merge', '--ff-only', 'FETCH_HEAD'], ctx.root, 60000);
    if (!pull.ok) return { ok: false, error: 'Güncelleme uygulanamadı: ' + pull.error };
    // Bağımlılıklar değiştiyse yeniden kurulur.
    const changed = (await run('git', ['-C', ctx.root, 'diff', '--name-only', before, 'HEAD'], ctx.root)).out;
    if (/^package(-lock)?\.json$/m.test(changed)) {
      const npm = await run(process.env.ComSpec || 'cmd.exe', ['/c', 'npm', 'install', '--no-audit', '--no-fund'], ctx.root, 5 * 60 * 1000);
      if (!npm.ok) return { ok: false, error: 'Dosyalar güncellendi ama bağımlılıklar kurulamadı; klasörde "npm install" çalıştır.' };
    }
    return { ok: true, updated: true };
  }

  async function post(p, body) {
    if (p === '/api/update/apply') return applyUpdate();
    if (p === '/api/account/web') {
      // Hesabın claude.ai sayfası, o hesaba özel bir tarayıcı profilinde açılır: iki hesap iki ayrı pencerede girişli kalabilir.
      // Giriş claude.ai'ın kendi sayfasında yapılır; bu uygulama o profile dokunmaz.
      const id = String(body.account || '');
      if (!ctx.accounts()[id]) return { ok: false, error: 'Bilinmeyen hesap.' };
      const url = WEB_PAGES[body.page] || WEB_PAGES.home;
      // Hesap "kendi tarayıcımda aç" olarak ayarlıysa sohbet varsayılan tarayıcıda (kendi girişinle) açılır.
      if (body.page === 'chat' && ctx.accounts()[id].chatInDefault && !process.env.CLAUDE_IKILI_BROWSER_CMD) { ctx.openWithShell(url); return { ok: true, own: true }; }
      // Sınama için: CLAUDE_IKILI_BROWSER_CMD verilirse tarayıcı yerine o komut çalışır.
      const test = process.env.CLAUDE_IKILI_BROWSER_CMD ? JSON.parse(process.env.CLAUDE_IKILI_BROWSER_CMD) : null;
      const browser = test ? test[0] : findBrowser();
      if (!browser) return { ok: false, error: 'Edge ya da Chrome bulunamadı.' };
      const profile = path.join(ctx.dataDir, 'tarayici', id);
      try { fs.mkdirSync(profile, { recursive: true }); } catch { /* geç */ }
      const common = [`--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
        // Bu profil yalnız claude.ai içindir: tarayıcı Windows hesabıyla kendiliğinden oturum açmasın, eşitlemesin.
        '--disable-sync', '--disable-features=msImplicitSignin,msEdgeSyncConfirmation'];
      // Sohbet: claude.ai'ın kendisi, adres çubuğu olmayan ayrı bir uygulama penceresinde (Code penceresinden bağımsız).
      if (body.page === 'chat' && !test && await focusChatWindow(profile)) return { ok: true, focused: true };
      const args = body.page === 'chat' ? [...common, `--app=${url}`, '--window-size=1180,880'] : [...common, '--new-window', url];
      spawn(browser, [...(test ? test.slice(1) : []), ...args], { detached: true, stdio: 'ignore' }).unref();
      return { ok: true };
    }
    if (p === '/api/account/chat-browser') { // sohbet bu hesap için kendi tarayıcıda mı açılsın
      const acc = ctx.store().accounts.find((a) => a.id === body.id);
      if (!acc) return { ok: false, error: 'Bilinmeyen hesap.' };
      acc.chatInDefault = !!body.own;
      const accounts = ctx.rebuildAccounts();
      ctx.save();
      return { ok: true, accounts };
    }
    if (p === '/api/prompts') { // kayıtlı istemler (yazı kutusundaki yer imi düğmesi)
      const list = (Array.isArray(body.prompts) ? body.prompts : []).filter((x) => x && typeof x.name === 'string' && typeof x.text === 'string')
        .map((x) => ({ name: x.name.trim().slice(0, 60), text: x.text.slice(0, 20000) })).filter((x) => x.name && x.text.trim()).slice(0, 100);
      ctx.store().prompts = list; ctx.save();
      return { ok: true, prompts: list };
    }
    if (p === '/api/project/defaults') { // klasör varsayılanları: oturumun şu anki model, efor ve izin kipi; clear ile silinir
      const s = forSession(body.sid);
      if (!s) return { ok: false, error: 'Oturum bulunamadı.' };
      const key = (s.meta.worktree ? s.meta.worktree.root : s.meta.cwd).toLowerCase();
      const projects = ctx.store().projects;
      if (body.clear) delete projects[key];
      else {
        const chat = ctx.chats.get(s.meta.sid);
        const mode = chat && ['default', 'acceptEdits', 'plan'].includes(chat.mode) ? chat.mode : null;
        projects[key] = { model: s.meta.model || null, effort: s.meta.effort || null, mode };
      }
      ctx.save();
      return { ok: true, projects };
    }
    if (p === '/api/idle/reap') return { ok: true, stopped: ctx.reapIdle(Number(body.now) || Date.now()) }; // sınama için
    if (p === '/api/git/revert') { // dosya görünümündeki "Dosyayı geri al"
      const s = forSession(body.sid);
      if (!s) return { ok: false, error: 'Oturum bulunamadı.' };
      return project.revertFile(s.meta.cwd, String(body.file || ''));
    }
    if (p === '/api/worktree/new') { // yeni oturum, kendi çalışma ağacında
      if (!ctx.accounts()[body.account]) return { ok: false, error: 'Bilinmeyen hesap.' };
      const w = await project.createWorktree(String(body.cwd || ''), String(body.label || ''));
      if (!w.ok) return w;
      const made = ctx.newSession({ account: body.account, cwd: w.dir, worktree: { root: w.root, branch: w.branch } });
      if (!made.ok) { await project.removeWorktree(w.root, w.dir); return made; }
      return made;
    }
    if (p === '/api/worktree/remove') { // oturum silinirken, istenirse
      const root = String(body.root || ''); const dir = String(body.dir || '');
      if (ctx.sessions().some((m) => m.cwd.toLowerCase() === path.resolve(dir).toLowerCase())) return { ok: false, error: 'Bu çalışma ağacını kullanan başka bir oturum var.' };
      return project.removeWorktree(root, dir);
    }
    return undefined;
  }

  return { get, post };
};
