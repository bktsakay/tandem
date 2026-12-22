'use strict';
// Tandem — yerel sunucu.
// Resmi `claude` CLI'ını hesap başına ayrı ayar klasörüyle, sohbet kipinde
// çalıştırır ve arayüzü yalnız bu bilgisayara (127.0.0.1) açık, belirteçle
// korunan bir sayfadan sunar. Giriş/çıkış CLI'ın kendi `claude auth` komutuyla
// yapılır; bu uygulama hiçbir kimlik bilgisi okumaz, yazmaz ya da kopyalamaz.

const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const pty = require('@lydell/node-pty');
const { WebSocketServer } = require('ws');
const { Chat, claudeCommand, buildEnv, runOnce } = require('./claude');
const project = require('./project');
const terminal = require('./terminal');
const createSettingsApi = require('./settingsapi');
const { createUsage } = require('./usage');
const { pickFolderNative, openers, listDir, findBrowser, launch } = require('./shell');
const createExtraApi = require('./extraapi');

const HOME = os.homedir();
const ROOT = path.join(__dirname, '..');
const DATA_DIR = process.env.CLAUDE_IKILI_DATA || path.join(HOME, '.claude-ikili');
// Beklenmeyen bir hata açık oturumların hepsini düşürmesin: günlüğe (hata.log) yazılır, sunucu çalışmayı sürdürür.
function logCrash(kind, e) {
  try {
    const file = path.join(DATA_DIR, 'hata.log');
    try { if (fs.statSync(file).size > 512 * 1024) fs.renameSync(file, file + '.eski'); } catch { /* henüz yok */ }
    fs.appendFileSync(file, `${new Date().toISOString()} ${kind}: ${(e && e.stack) || e}\n`);
  } catch { /* günlük yazılamadı */ }
}
process.on('uncaughtException', (e) => logCrash('uncaughtException', e));
process.on('unhandledRejection', (e) => logCrash('unhandledRejection', e));
const HIST_DIR = path.join(DATA_DIR, 'gecmis');
const TMP_DIR = path.join(os.tmpdir(), 'claude-ikili');
const STORE_FILE = path.join(DATA_DIR, 'ayarlar.json');
const LOCK_FILE = path.join(DATA_DIR, 'kilit.json');
const MAX_RECENTS = 10;
const FIXED_PORT = 47615;
const MAX_UPLOAD = 40 * 1024 * 1024;
const MAX_RESULT_TEXT = 12000;
const argv = process.argv.slice(2);
const NO_WINDOW = argv.includes('--pencere-yok'); // test için
const DEBUG_PORT = (argv.find((a) => a.startsWith('--debug-port=')) || '').split('=')[1];

// Hesaplar ayarlardan gelir (eklenip adlandırılabilir). configDir null ise
// CLAUDE_CONFIG_DIR hiç verilmez; CLI kendi varsayılanını (~/.claude) kullanır.
const COLORS = ['#d97757', '#5b9fe6', '#7cc08a', '#c191dd', '#e0bd6c', '#66c4c0', '#e58fb1', '#a3a3a3'];
const DEFAULT_ACCOUNTS = [
  { id: 'a1', label: 'Hesap 1', configDir: null },
  { id: 'a2', label: 'Hesap 2', configDir: path.join(HOME, '.claude-hesap2') },
];
let ACCOUNTS = {};
function buildAccounts() {
  ACCOUNTS = Object.fromEntries(store.accounts.map((a, i) => [a.id, {
    label: a.label, configDir: a.configDir || null, shownDir: a.configDir || path.join(HOME, '.claude'), color: a.color || COLORS[i % COLORS.length], chatInDefault: !!a.chatInDefault,
  }]));
  // Sohbet kayıtları hesaplar arasında ortak klasörde durur (bkz. project.shareProjects). Testte kapatılır.
  if (process.env.CLAUDE_IKILI_SHARE !== '0') for (const a of Object.values(ACCOUNTS)) project.shareProjects(a.configDir);
}
const publicAccounts = () => Object.fromEntries(Object.entries(ACCOUNTS).map(([id, a]) => [id, { label: a.label, configDir: a.shownDir, color: a.color, isDefault: !a.configDir, chatInDefault: !!a.chatInDefault }]));

const TOKEN = crypto.randomBytes(24).toString('hex');
let PORT = 0;
let client = null; // tek pencere
let idleTimer = null;
const chats = new Map(); // sid -> Chat
const ownWrite = new Map(); // sid -> bu uygulamanın sohbete son yazma zamanı
let authPty = null;      // { proc, account }

// ---------- ayarlar ----------
// sessions: soldaki oturum listesi; her biri bir hesap + bir klasör + (varsa) süren sohbetin kimliği.
let store = { accounts: DEFAULT_ACCOUNTS, sessions: [], active: null, recents: [], settings: { lang: 'tr', notify: false } };
function loadStore() {
  let raw = null;
  let text = null;
  try { text = fs.readFileSync(STORE_FILE, 'utf8'); } catch { /* ilk açılış */ }
  if (text != null) { try { raw = JSON.parse(text); } catch { raw = null; } }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    // Dosya var ama okunamıyor: üzerine yazmadan önce bir kopyası saklanır (oturum listesi elle kurtarılabilsin).
    if (text != null && text.trim()) { try { fs.writeFileSync(path.join(DATA_DIR, 'ayarlar.bozuk.json'), text); } catch { /* geç */ } }
    raw = {};
  }
  const accounts = (Array.isArray(raw.accounts) ? raw.accounts : []).filter((a) => a && /^a\d{1,3}$/.test(a.id) && typeof a.label === 'string');
  store.accounts = accounts.length ? accounts : DEFAULT_ACCOUNTS.map((a) => ({ ...a }));
  buildAccounts();
  store.sessions = (Array.isArray(raw.sessions) ? raw.sessions : []).filter((x) => x && ACCOUNTS[x.account] && typeof x.cwd === 'string' && /^[a-f0-9]{10}$/.test(x.sid));
  store.active = typeof raw.active === 'string' ? raw.active : null;
  store.recents = (Array.isArray(raw.recents) ? raw.recents : []).filter((d) => typeof d === 'string');
  // Klasör varsayılanları (model, efor, izin kipi) ve kayıtlı istemler.
  store.projects = raw.projects && typeof raw.projects === 'object' && !Array.isArray(raw.projects) ? raw.projects : {};
  store.prompts = (Array.isArray(raw.prompts) ? raw.prompts : []).filter((x) => x && typeof x.name === 'string' && typeof x.text === 'string').slice(0, 100);
  const rs = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
  store.settings = {
    lang: rs.lang === 'en' || rs.lang === 'tr' ? rs.lang : null, notify: !!rs.notify, // null: henüz seçilmedi, arayüz sistem diline göre karar verir account: ACCOUNTS[rs.account] ? rs.account : null,
    sendKey: rs.sendKey === 'ctrlEnter' ? 'ctrlEnter' : 'enter', zoom: [90, 100, 110, 125].includes(rs.zoom) ? rs.zoom : 100, confirmClose: rs.confirmClose !== false,
    theme: ['dark', 'light', 'system'].includes(rs.theme) ? rs.theme : 'dark', chatWidth: ['narrow', 'normal', 'wide', 'full'].includes(rs.chatWidth) ? rs.chatWidth : 'normal',
    groupByProject: rs.groupByProject !== false, showCodeConvs: rs.showCodeConvs !== false, useDesktopIndex: rs.useDesktopIndex === true, checkUpdates: rs.checkUpdates !== false,
    idleMinutes: [0, 5, 15, 30, 60].includes(rs.idleMinutes) ? rs.idleMinutes : 15, closeToTray: rs.closeToTray === true,
  };
}
function saveStore() {
  // Önce geçici dosyaya yazılır, sonra yerine taşınır: yazma yarıda kesilirse (elektrik, çökme) eski dosya bozulmaz.
  try { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(STORE_FILE + '.tmp', JSON.stringify(store, null, 2)); fs.renameSync(STORE_FILE + '.tmp', STORE_FILE); }
  catch (e) { console.error('ayarlar yazılamadı', e.message); }
}
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const findSession = (sid) => store.sessions.find((x) => x.sid === sid);
function pushRecent(dir) {
  store.recents = [dir, ...store.recents.filter((d) => d.toLowerCase() !== dir.toLowerCase())].slice(0, MAX_RECENTS);
}

function push(msg) {
  if (client && client.readyState === 1) client.send(JSON.stringify(msg));
}

// ---------- sohbet geçmişi (sayfa yenilenince ve yeniden açılışta gösterilir) ----------
const histFile = (sid) => path.join(HIST_DIR, sid + '.jsonl');
function logHist(sid, entry) {
  try { fs.mkdirSync(HIST_DIR, { recursive: true }); fs.appendFileSync(histFile(sid), JSON.stringify(entry) + '\n'); } catch { /* geç */ }
}
function readHist(sid) {
  try {
    const lines = fs.readFileSync(histFile(sid), 'utf8').split('\n').filter(Boolean).slice(-3000);
    return lines.map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  } catch { return []; }
}
const clearHist = (sid) => { try { fs.unlinkSync(histFile(sid)); } catch { /* yok */ } };

// Araç sonuçlarını arayüz ve geçmiş için kısalt (görseller yer tutucuya döner).
function slimToolResults(m) {
  if (m.type !== 'user' || !m.message || !Array.isArray(m.message.content)) return m;
  const cut = (s) => (s.length > MAX_RESULT_TEXT ? s.slice(0, MAX_RESULT_TEXT) + `\n… (${s.length - MAX_RESULT_TEXT} karakter daha)` : s);
  const content = m.message.content.map((b) => {
    if (b.type !== 'tool_result') return b.type === 'image' ? { type: 'text', text: '[görsel]' } : b;
    let c = b.content;
    if (typeof c === 'string') c = cut(c);
    else if (Array.isArray(c)) c = cut(c.map((x) => (x.type === 'text' ? x.text : `[${x.type}]`)).join('\n'));
    else c = '';
    return { type: 'tool_result', tool_use_id: b.tool_use_id, is_error: !!b.is_error, content: c };
  });
  return { type: 'user', parent_tool_use_id: m.parent_tool_use_id || null, message: { role: 'user', content } };
}

function getChat(sid) {
  let chat = chats.get(sid);
  if (chat) return chat;
  const meta = findSession(sid);
  if (!meta) return null;
  ownWrite.set(sid, Date.now());
  chat = new Chat({
    sid, account: ACCOUNTS[meta.account], cwd: meta.cwd, resumeId: meta.claudeId || null, effort: meta.effort || null, model: meta.model || null, fork: !!meta.fork,
    startMode: meta.mode || null, // sohbetin kayıtlı izin kipi: süreç her açıldığında uygulanır
    on: (ev, data) => {
      ownWrite.set(sid, Date.now()); // sohbet kaydına en son ne zaman biz yazdık (başka yerde açık mı denetimi için)
      if (ev === 'msg') {
        let m = data;
        if (m.type === 'user') {
          if (!Array.isArray(m.message && m.message.content) || !m.message.content.some((b) => b.type === 'tool_result')) return; // kendi iletimizin yankısı
          m = slimToolResults(m);
        }
        if (m.type === 'system' && m.subtype === 'init') m = { type: 'system', subtype: 'init', model: m.model, permissionMode: m.permissionMode, session_id: m.session_id };
        if (m.type === 'result') m = { type: 'result', subtype: m.subtype, is_error: !!m.is_error, result: typeof m.result === 'string' ? m.result.slice(0, 2000) : '', duration_ms: m.duration_ms, num_turns: m.num_turns, usage: m.usage ? { input_tokens: m.usage.input_tokens, output_tokens: m.usage.output_tokens, cache_read_input_tokens: m.usage.cache_read_input_tokens, cache_creation_input_tokens: m.usage.cache_creation_input_tokens } : null, ts: Date.now() };
        const keep = (m.type === 'assistant' || m.type === 'user' || m.type === 'result' || (m.type === 'system' && m.subtype === 'compact_boundary'));
        if (keep) logHist(sid, m);
        push({ t: 'ev', id: sid, m });
      } else if (ev === 'state') {
        const mt = findSession(sid);
        if (mt && data.claudeId && mt.claudeId !== data.claudeId) { mt.claudeId = data.claudeId; saveStore(); }
        if (mt && mt.fork && !data.fork) { mt.fork = false; saveStore(); }
        push({ t: 'state', id: sid, s: data });
      } else if (ev === 'mode') { // izin kipi sohbetle birlikte saklanır (uygulama kapatılıp açılınca korunur)
        const mt = findSession(sid);
        if (mt && mt.mode !== data) { mt.mode = data; saveStore(); }
      } else if (ev === 'perm') push({ t: 'perm', id: sid, p: data });
      else if (ev === 'permdone') push({ t: 'permdone', id: sid, request_id: data.request_id });
      else if (ev === 'exit') push({ t: 'exit', id: sid, code: data.code, stderr: data.stderr });
      else if (ev === 'note') push({ t: 'note', id: sid, text: data });
    },
  });
  chats.set(sid, chat);
  return chat;
}
function dropChat(sid) {
  const c = chats.get(sid);
  if (c) { c.stop(); chats.delete(sid); }
}
// Boşta kalan oturumların Claude süreci kapatılır (bellek için). Oturum yeniden açıldığında ya da ileti gönderildiğinde
// kaldığı sohbetten sürer. Etkin oturuma, çalışan, izin bekleyen ya da Remote Control'ü açık oturumlara dokunulmaz.
function reapIdle(now = Date.now()) {
  const min = store.settings.idleMinutes;
  if (!min) return 0;
  let n = 0;
  for (const [sid, c] of [...chats]) {
    if (!c.running || c.busy || c.perms.size || sid === store.active) continue;
    if (c.rc && c.rc.state && c.rc.state !== 'off') continue;
    if (now - (ownWrite.get(sid) || now) < min * 60000) continue;
    dropChat(sid);
    push({ t: 'idle-stop', id: sid });
    n++;
  }
  return n;
}
setInterval(() => reapIdle(), 60000).unref();
const settingsApi = createSettingsApi({
  accounts: () => ACCOUNTS, sessions: () => store.sessions, settings: () => store.settings, findSession, chats, dropChat: (sid) => dropChat(sid), openWithShell: (t) => openWithShell(t), runOnce,
});
function stopAccountChats(accountId) {
  for (const s of store.sessions) if (s.account === accountId) dropChat(s.sid);
  usage.forget(accountId);
  push({ t: 'reset-account', account: accountId });
}

function newSession(body) {
  if (!ACCOUNTS[body.account]) return { ok: false, error: 'Bilinmeyen hesap.' };
  if (typeof body.cwd !== 'string' || !isDir(body.cwd)) return { ok: false, error: 'Klasör bulunamadı: ' + body.cwd };
  if (store.sessions.length >= 60) return { ok: false, error: 'En çok 60 oturum açılabilir. Kullanmadıklarını silebilirsin.' };
  const meta = { sid: crypto.randomBytes(5).toString('hex'), account: body.account, cwd: path.resolve(body.cwd), claudeId: null, lastUsed: Date.now() };
  // Kendi çalışma ağacında açılan oturum: asıl depo ve dal hatırlanır (sol çubukta asıl projenin altında görünür).
  if (body.worktree && typeof body.worktree.root === 'string') meta.worktree = { root: path.resolve(body.worktree.root), branch: String(body.worktree.branch || '') };
  // Klasörün kayıtlı varsayılanları (çalışma ağacındaysa asıl deponunkiler) yeni oturuma uygulanır.
  const def = store.projects[(meta.worktree ? meta.worktree.root : meta.cwd).toLowerCase()];
  if (def) { if (def.model) meta.model = def.model; if (def.effort) meta.effort = def.effort; if (def.mode) meta.mode = def.mode; }
  store.sessions.push(meta);
  store.active = meta.sid;
  pushRecent(meta.cwd);
  saveStore();
  return { ok: true, session: meta };
}

// ---------- giriş / çıkış (CLI'ın kendi akışı) ----------
async function authStatus(accountId) {
  const acc = ACCOUNTS[accountId];
  if (!acc) return { loggedIn: false };
  const r = await runOnce(acc, ['auth', 'status']);
  try {
    const j = JSON.parse(r.out.slice(r.out.indexOf('{'), r.out.lastIndexOf('}') + 1));
    return { loggedIn: !!j.loggedIn, method: j.authMethod || '', email: j.email || '', org: j.orgName || '', plan: j.subscriptionType || '' };
  } catch { return { loggedIn: false, error: r.error || 'Durum okunamadı' }; }
}
const extraApi = createExtraApi({
  accounts: () => ACCOUNTS, findSession, chats, ownWrite, sessions: () => store.sessions, newSession: (b) => newSession(b), dataDir: DATA_DIR, root: ROOT,
  store: () => store, save: () => saveStore(), rebuildAccounts: () => { buildAccounts(); return publicAccounts(); }, usageHistory: (id) => usage.history(id), openWithShell: (t) => openWithShell(t),
  reapIdle: (now) => reapIdle(now),
});
// Hesap kullanımı: önbellekli ve hızlı okuma (src/usage.js).
const usage = createUsage({
  accounts: () => ACCOUNTS,
  liveChat: (accountId) => store.sessions.filter((s) => s.account === accountId).map((s) => chats.get(s.sid)).find((c) => c && c.running),
  dataDir: DATA_DIR, home: HOME,
});
function killAuth() {
  const a = authPty;
  authPty = null;
  if (a) { try { a.proc.kill(); } catch { /* geç */ } }
}
function startLogin(accountId, cols, rows) {
  const acc = ACCOUNTS[accountId];
  const cmd = claudeCommand();
  if (!acc) return { ok: false, error: 'Bilinmeyen hesap.' };
  if (!cmd) return { ok: false, error: 'claude komutu bulunamadı.' };
  killAuth();
  if (acc.configDir) { try { fs.mkdirSync(acc.configDir, { recursive: true }); } catch { /* geç */ } }
  let proc;
  try {
    proc = pty.spawn(cmd.file, [...cmd.pre, 'auth', 'login'], {
      name: 'xterm-256color', cols: Math.min(200, Math.max(40, cols | 0 || 80)), rows: Math.min(60, Math.max(8, rows | 0 || 16)),
      cwd: HOME, env: { ...buildEnv(acc), TERM: 'xterm-256color' },
    });
  } catch (e) { return { ok: false, error: 'Başlatılamadı: ' + e.message }; }
  const me = { proc, account: accountId };
  authPty = me;
  proc.onData((d) => { if (authPty === me) push({ t: 'auth-out', d }); });
  proc.onExit(({ exitCode }) => {
    if (authPty !== me) return;
    authPty = null;
    stopAccountChats(accountId); // çalışan sohbetler yeni girişi görsün
    push({ t: 'auth-exit', account: accountId, code: exitCode });
  });
  return { ok: true };
}

// ---------- geçici dosyalar ----------
function cleanTmp() {
  try {
    fs.mkdirSync(TMP_DIR, { recursive: true });
    const limit = Date.now() - 7 * 24 * 3600 * 1000;
    for (const f of fs.readdirSync(TMP_DIR)) {
      const full = path.join(TMP_DIR, f);
      try { if (fs.statSync(full).mtimeMs < limit) fs.unlinkSync(full); } catch { /* geç */ }
    }
  } catch { /* geç */ }
}
let fileSeq = 0;
function tmpName(prefix, ext) {
  fs.mkdirSync(TMP_DIR, { recursive: true });
  const d = new Date();
  const p2 = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
  return path.join(TMP_DIR, `${prefix}-${stamp}-${++fileSeq}${ext}`);
}
const isPng = (b) => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
const inTmp = (file) => typeof file === 'string' && path.dirname(path.resolve(file)).toLowerCase() === path.resolve(TMP_DIR).toLowerCase();

// ---------- HTTP ----------
const JS = 'text/javascript; charset=utf-8';
const CSS = 'text/css; charset=utf-8';
const STATIC = {
  '/': ['src/renderer/index.html', 'text/html; charset=utf-8'],
  '/icon.svg': ['build/icon.svg', 'image/svg+xml'],
  '/icon.png': ['build/icon.png', 'image/png'],
  '/manifest.webmanifest': ['src/renderer/manifest.webmanifest', 'application/manifest+json'],
  '/vendor/xterm.css': ['node_modules/@xterm/xterm/css/xterm.css', CSS],
  '/vendor/xterm.js': ['node_modules/@xterm/xterm/lib/xterm.js', JS],
  '/vendor/addon-fit.js': ['node_modules/@xterm/addon-fit/lib/addon-fit.js', JS],
};
const cookieOf = (req) => (/(?:^|;\s*)ikili=([a-f0-9]+)/.exec(req.headers.cookie || '') || [])[1] || '';
const safeEq = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
// Yalnız bu sunucunun kendi sayfası konuşabilir: Host ve Origin denetimi + belirteç çerezi.
function authorized(req) {
  if (req.headers.host !== `127.0.0.1:${PORT}`) return false;
  const origin = req.headers.origin;
  if (origin && origin !== `http://127.0.0.1:${PORT}`) return false;
  return safeEq(cookieOf(req), TOKEN);
}
function json(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('çok büyük')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
const openWithShell = (target) => launch('explorer.exe', [target]);

async function api(p, body) {
  const sid = typeof body.sid === 'string' ? body.sid : '';
  switch (p) {
    case '/api/new': return newSession({ account: body.account, cwd: body.cwd });
    case '/api/term/start': {
      const meta = findSession(sid);
      if (!meta || !isDir(meta.cwd)) return { ok: false, error: 'Oturum bulunamadı.' };
      return terminal.start(sid, meta.cwd, buildEnv(ACCOUNTS[meta.account]), body.cols, body.rows, push);
    }
    case '/api/term/stop': { terminal.stop(sid); return { ok: true }; }
    case '/api/rewind': { const c = chats.get(sid); return c ? c.rewind(String(body.uuid || ''), !!body.dry) : { ok: false, error: 'Claude çalışmıyor; önce bir ileti gönder.' }; }
    case '/api/close': {
      const closing = findSession(sid);
      terminal.stop(sid);
      dropChat(sid);
      clearHist(sid);
      store.sessions = store.sessions.filter((x) => x.sid !== sid);
      if (store.active === sid) store.active = null;
      saveStore();
      return { ok: true, claudeId: (closing && closing.claudeId) || null, worktree: (closing && closing.worktree) ? { ...closing.worktree, dir: closing.cwd } : null };
    }
    case '/api/active': { if (findSession(sid)) { store.active = sid; saveStore(); } return { ok: true }; }
    case '/api/send': {
      const chat = getChat(sid);
      if (!chat) return { ok: false, error: 'Oturum bulunamadı.' };
      const text = typeof body.text === 'string' ? body.text : '';
      const files = (Array.isArray(body.files) ? body.files : []).filter(inTmp).map((f) => path.resolve(f));
      const res = chat.send(text, files);
      if (res.ok) {
        logHist(sid, { type: 'ikili_user', text, files, uuid: res.uuid, ts: Date.now() });
        // Sohbetin ilk iletisi oturumun otomatik adı olur (elle ad verilmediyse).
        const meta = findSession(sid);
        if (meta) { meta.lastUsed = Date.now(); res.lastUsed = meta.lastUsed; saveStore(); }
        if (meta && !meta.autoTitle && text.trim()) { meta.autoTitle = text.trim().split('\n')[0].slice(0, 48); saveStore(); res.autoTitle = meta.autoTitle; }
      }
      return res;
    }
    case '/api/perm': {
      const chat = chats.get(sid);
      if (!chat) return { ok: false, error: 'Oturum çalışmıyor.' };
      return chat.answerPerm(String(body.request_id), body.answer || {});
    }
    case '/api/interrupt': { const c = chats.get(sid); return c ? c.interrupt() : { ok: true }; }
    case '/api/mode': { const c = getChat(sid); if (!c) return { ok: false }; const st = c.start(); return st.ok ? c.setMode(String(body.mode)) : st; }
    case '/api/model': {
      const c = getChat(sid);
      const meta = findSession(sid);
      if (!c || !meta) return { ok: false, error: 'Oturum bulunamadı.' };
      const st = c.start();
      if (!st.ok) return st;
      const r = await c.setModel(String(body.model));
      if (r.ok) { meta.model = c.choice; saveStore(); } // seçim kalıcı: yeniden açılışta --model ile verilir
      return r;
    }
    case '/api/effort': {
      const meta = findSession(sid);
      const c = getChat(sid);
      if (!meta || !c) return { ok: false, error: 'Oturum bulunamadı.' };
      const effort = ['low', 'medium', 'high', 'xhigh', 'max'].includes(body.effort) ? body.effort : null;
      meta.effort = effort; saveStore();
      return c.setEffort(effort);
    }
    case '/api/rc': { const c = getChat(sid); return c ? c.setRemoteControl(!!body.enabled) : { ok: false, error: 'Oturum bulunamadı.' }; }
    case '/api/open-session': { // oturumu hazırla (CLI'ı başlat) ve durumunu döndür
      const c = getChat(sid);
      if (!c) return { ok: false, error: 'Oturum bulunamadı.' };
      const st = c.start();
      return st.ok ? { ok: true, state: c.state() } : st;
    }
    case '/api/reset': { // yeni sohbet; body.cwd verilirse klasör de değişir
      const meta = findSession(sid);
      if (!meta) return { ok: false, error: 'Oturum bulunamadı.' };
      if (body.cwd) {
        if (typeof body.cwd !== 'string' || !isDir(body.cwd)) return { ok: false, error: 'Klasör bulunamadı: ' + body.cwd };
        meta.cwd = path.resolve(body.cwd);
        pushRecent(meta.cwd);
        terminal.stop(sid);
      }
      dropChat(sid);
      clearHist(sid);
      meta.claudeId = null;
      meta.autoTitle = null;
      saveStore();
      return { ok: true, session: meta };
    }
    case '/api/account/add': {
      if (store.accounts.length >= 8) return { ok: false, error: 'En çok 8 hesap eklenebilir.' };
      let n = 2;
      while (store.accounts.some((a) => a.id === 'a' + n)) n++;
      const acc = { id: 'a' + n, label: String(body.label || '').trim().slice(0, 30) || `Hesap ${n}`, configDir: path.join(HOME, `.claude-hesap${n}`) };
      acc.color = COLORS.find((c) => !Object.values(ACCOUNTS).some((a) => a.color === c)) || COLORS[n % COLORS.length];
      store.accounts.push(acc); buildAccounts(); saveStore();
      return { ok: true, id: acc.id, accounts: publicAccounts() };
    }
    case '/api/account/rename': {
      const acc = store.accounts.find((a) => a.id === body.id);
      const label = String(body.label || '').trim().slice(0, 30);
      if (!acc || !label) return { ok: false, error: 'Ad boş olamaz.' };
      acc.label = label; buildAccounts(); saveStore();
      return { ok: true, accounts: publicAccounts() };
    }
    case '/api/account/remove': { // yalnız listeden çıkarır; ayar klasörüne ve girişe dokunmaz
      const acc = store.accounts.find((a) => a.id === body.id);
      if (!acc) return { ok: false, error: 'Bilinmeyen hesap.' };
      if (!acc.configDir) return { ok: false, error: 'Varsayılan hesap kaldırılamaz.' };
      if (store.sessions.some((x) => x.account === acc.id)) return { ok: false, error: 'Önce bu hesabın oturumlarını kapat.' };
      store.accounts = store.accounts.filter((a) => a !== acc); buildAccounts(); saveStore();
      return { ok: true, accounts: publicAccounts() };
    }
    case '/api/settings': {
      if (body.lang === 'tr' || body.lang === 'en') store.settings.lang = body.lang;
      if (typeof body.notify === 'boolean') store.settings.notify = body.notify;
      if (typeof body.account === 'string' && ACCOUNTS[body.account]) store.settings.account = body.account;
      if (body.sendKey === 'enter' || body.sendKey === 'ctrlEnter') store.settings.sendKey = body.sendKey;
      if ([90, 100, 110, 125].includes(body.zoom)) store.settings.zoom = body.zoom;
      if (typeof body.confirmClose === 'boolean') store.settings.confirmClose = body.confirmClose;
      if (typeof body.groupByProject === 'boolean') store.settings.groupByProject = body.groupByProject;
      if (typeof body.showCodeConvs === 'boolean') store.settings.showCodeConvs = body.showCodeConvs;
      if (typeof body.useDesktopIndex === 'boolean') store.settings.useDesktopIndex = body.useDesktopIndex;
      if (typeof body.checkUpdates === 'boolean') store.settings.checkUpdates = body.checkUpdates;
      if ([0, 5, 15, 30, 60].includes(body.idleMinutes)) store.settings.idleMinutes = body.idleMinutes;
      if (typeof body.closeToTray === 'boolean') store.settings.closeToTray = body.closeToTray;
      if (['dark', 'light', 'system'].includes(body.theme)) store.settings.theme = body.theme;
      if (['narrow', 'normal', 'wide', 'full'].includes(body.chatWidth)) store.settings.chatWidth = body.chatWidth;
      saveStore();
      return { ok: true, settings: store.settings };
    }
    case '/api/session/update': { // ad ve sabitleme
      const meta = findSession(sid);
      if (!meta) return { ok: false, error: 'Oturum bulunamadı.' };
      if (typeof body.title === 'string') meta.title = body.title.trim().slice(0, 60) || null;
      if (typeof body.pinned === 'boolean') meta.pinned = body.pinned;
      if (typeof body.archived === 'boolean') { meta.archived = body.archived; if (body.archived) { meta.pinned = false; dropChat(sid); } }
      // Başka hesaba taşıma: klasör aynı kalır, sohbet o hesapta sıfırdan başlar (geçmiş hesaplar arasında taşınmaz).
      if (typeof body.account === 'string' && ACCOUNTS[body.account] && body.account !== meta.account) {
        dropChat(sid); clearHist(sid);
        meta.account = body.account; meta.claudeId = null; meta.autoTitle = null; meta.fork = false;
      }
      saveStore();
      return { ok: true, session: meta };
    }
    case '/api/branch': { const meta = findSession(sid); return meta ? project.switchBranch(meta.cwd, String(body.branch || '')) : { ok: false, error: 'Oturum bulunamadı.' }; }
    case '/api/fork': { // dallandır: aynı sohbetten devam eden ikinci bir oturum
      const meta = findSession(sid);
      if (!meta) return { ok: false, error: 'Oturum bulunamadı.' };
      if (!meta.claudeId) return { ok: false, error: 'Dallandırmak için önce bu sohbette en az bir ileti olmalı.' };
      if (store.sessions.length >= 60) return { ok: false, error: 'En çok 60 oturum açılabilir. Kullanmadıklarını silebilirsin.' };
      const copy = { sid: crypto.randomBytes(5).toString('hex'), account: meta.account, cwd: meta.cwd, claudeId: meta.claudeId, fork: true,
        title: null, autoTitle: ((meta.title || meta.autoTitle || path.basename(meta.cwd)) + ' (dal)').slice(0, 60), effort: meta.effort || null, model: meta.model || null, mode: meta.mode || null, lastUsed: Date.now() };
      try { fs.copyFileSync(histFile(sid), histFile(copy.sid)); } catch { /* geçmiş yoksa boş başlar */ }
      store.sessions.push(copy); store.active = copy.sid; saveStore();
      return { ok: true, session: copy };
    }
    case '/api/open-with': {
      const meta = findSession(sid);
      const app = openers().find((o) => o.id === body.app);
      if (!meta || !app || !isDir(meta.cwd)) return { ok: false, error: 'Açılamadı.' };
      return launch(app.exe, app.args(meta.cwd), { cwd: meta.cwd }) ? { ok: true } : { ok: false, error: 'Açılamadı.' };
    }
    case '/api/resume': { // eski bir sohbete dön
      const meta = findSession(sid);
      if (!meta) return { ok: false, error: 'Oturum bulunamadı.' };
      // Kayıtlar hesaplar arasında ortak: aynı sohbete iki hesaptan birden yazılırsa kayıt karışır.
      if (store.sessions.some((x) => x.sid !== sid && x.account !== meta.account && x.claudeId && x.claudeId === String(body.id || ''))) return { ok: false, error: 'Bu sohbet başka bir hesabın oturumunda açık.' };
      const entries = project.loadConversation(ACCOUNTS[meta.account].configDir, meta.cwd, String(body.id || ''), slimToolResults);
      if (!entries) return { ok: false, error: 'Sohbet kaydı bulunamadı.' };
      dropChat(sid);
      clearHist(sid);
      try { fs.mkdirSync(HIST_DIR, { recursive: true }); fs.writeFileSync(histFile(sid), entries.map((e) => JSON.stringify(e)).join('\n') + (entries.length ? '\n' : '')); } catch { /* geç */ }
      meta.claudeId = String(body.id);
      meta.autoTitle = String((entries.find((e) => e.type === 'ikili_user' && e.text) || {}).text || '').split('\n')[0].slice(0, 48) || null;
      saveStore();
      return { ok: true, autoTitle: meta.autoTitle };
    }
    case '/api/pick': return pickFolderNative(typeof body.title === 'string' ? body.title.slice(0, 120) : '', typeof body.current === 'string' ? body.current : '');
    case '/api/forget': { store.recents = store.recents.filter((d) => d !== body.dir); saveStore(); return store.recents.filter(isDir); }
    case '/api/remove': { if (inTmp(body.file)) { try { fs.unlinkSync(path.resolve(body.file)); } catch { /* geç */ } } return { ok: true }; }
    case '/api/open': {
      if (typeof body.url === 'string' && /^https?:\/\/[^\s"]+$/i.test(body.url)) openWithShell(body.url);
      else if (typeof body.reveal === 'string' && fs.existsSync(body.reveal)) launch('explorer.exe', ['/select,' + path.resolve(body.reveal)]);
      else if (typeof body.dir === 'string' && isDir(body.dir)) openWithShell(path.resolve(body.dir));
      else if (typeof body.file === 'string') { // yalnız oturumun talimat dosyası (CLAUDE.md) varsayılan düzenleyicide açılır
        const mt = findSession(sid);
        const info = mt ? project.projectInfo(ACCOUNTS[mt.account].configDir, mt.cwd) : {};
        if (info.instructions && path.resolve(body.file) === path.resolve(info.instructions)) openWithShell(info.instructions);
      }
      return { ok: true };
    }
    case '/api/auth/login': return startLogin(String(body.account), body.cols, body.rows);
    case '/api/auth/cancel': { killAuth(); return { ok: true }; }
    case '/api/auth/logout': {
      const acc = ACCOUNTS[body.account];
      if (!acc) return { ok: false, error: 'Bilinmeyen hesap.' };
      const r = await runOnce(acc, ['auth', 'logout']);
      stopAccountChats(String(body.account));
      return { ok: r.code === 0, error: r.code === 0 ? undefined : (r.out.trim().slice(-300) || 'Çıkış yapılamadı') };
    }
    default: {
      const r = await settingsApi.post(p, body);
      if (r !== undefined) return r;
      const x = await extraApi.post(p, body);
      return x === undefined ? null : x;
    }
  }
}

async function handle(req, res) {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  if (req.headers.host !== `127.0.0.1:${PORT}`) { res.writeHead(403); res.end(); return; }

  // İlk açılış: adresle gelen belirteç çereze çevrilir, adresten silinir.
  if (url.pathname === '/' && url.searchParams.has('t')) {
    if (!safeEq(url.searchParams.get('t') || '', TOKEN)) { res.writeHead(403); res.end('Yetkisiz'); return; }
    res.writeHead(302, { 'Set-Cookie': `ikili=${TOKEN}; HttpOnly; SameSite=Strict; Path=/`, Location: '/' });
    res.end(); return;
  }
  if (!authorized(req)) { res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Yetkisiz. Uygulamayı kısayolundan aç.'); return; }

  const p = url.pathname;
  // Arayüz dosyaları: yalnız src/renderer içindeki düz adlı .js/.css dosyaları.
  const asset = /^\/([a-z0-9-]+)\.(js|css)$/.exec(p);
  if (req.method === 'GET' && (STATIC[p] || asset)) {
    const [rel, type] = STATIC[p] || [`src/renderer/${asset[1]}.${asset[2]}`, asset[2] === 'js' ? JS : CSS];
    fs.readFile(path.join(ROOT, rel), (err, data) => {
      if (err) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, {
        'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self' ws://127.0.0.1:${PORT}; frame-ancestors 'none'`,
      });
      res.end(data);
    });
    return;
  }

  try {
    if (req.method === 'GET') {
      if (p === '/api/init') {
        return json(res, 200, {
          accounts: publicAccounts(),
          settings: store.settings,
          usage: usage.cached(),
          prompts: store.prompts, projects: store.projects,
          openers: openers().map((o) => ({ id: o.id, label: o.label })),
          sessions: store.sessions,
          active: store.active,
          recents: store.recents.filter(isDir),
          claudeFound: !!claudeCommand(),
          home: HOME,
        });
      }
      if (p === '/api/ls') return json(res, 200, listDir(url.searchParams.get('dir') || ''));
      if (p === '/api/recents') return json(res, 200, store.recents.filter(isDir));
      if (p === '/api/history') {
        const mt = findSession(url.searchParams.get('sid') || '');
        if (!mt) return json(res, 200, []);
        let entries = readHist(mt.sid);
        // Eski bir sohbete bağlı ama geçmişi boş kalmış oturum (ör. kayıt çok büyük olduğu için yüklenememiş): kayıttan yeniden yüklenir.
        if (!entries.length && mt.claudeId) {
          const loaded = project.loadConversation(ACCOUNTS[mt.account].configDir, mt.cwd, mt.claudeId, slimToolResults);
          if (loaded && loaded.length) {
            try { fs.mkdirSync(HIST_DIR, { recursive: true }); fs.writeFileSync(histFile(mt.sid), loaded.map((e) => JSON.stringify(e)).join('\n') + '\n'); } catch { /* geç */ }
            entries = loaded;
          }
        }
        return json(res, 200, entries);
      }
      if (p === '/api/git') { const mt = findSession(url.searchParams.get('sid') || ''); return json(res, 200, mt ? await project.gitInfo(mt.cwd) : {}); }
      if (p === '/api/conversations') {
        const mt = findSession(url.searchParams.get('sid') || '');
        if (!mt) return json(res, 200, []);
        return json(res, 200, (await project.listConversations(ACCOUNTS[mt.account].configDir, mt.cwd)).map((c) => ({ ...c, current: c.id === mt.claudeId })));
      }
      if (p === '/api/files') { const mt = findSession(url.searchParams.get('sid') || ''); return json(res, 200, mt ? await project.searchFiles(mt.cwd, url.searchParams.get('q') || '') : []); }
      if (p === '/api/diff') { const mt = findSession(url.searchParams.get('sid') || ''); return json(res, 200, mt ? await project.fileDiff(mt.cwd, url.searchParams.get('file') || '') : { ok: false }); }
      if (p === '/api/changes') { const mt = findSession(url.searchParams.get('sid') || ''); return json(res, 200, mt ? (await project.listChanges(mt.cwd)) || [] : []); }
      if (p === '/api/branches') { const mt = findSession(url.searchParams.get('sid') || ''); return json(res, 200, mt ? await project.listBranches(mt.cwd) : []); }
      if (p === '/api/mcp') { const c = chats.get(url.searchParams.get('sid') || ''); return json(res, 200, c ? await c.mcpStatus() : []); }
      if (p === '/api/project') { const mt = findSession(url.searchParams.get('sid') || ''); return json(res, 200, mt ? project.projectInfo(ACCOUNTS[mt.account].configDir, mt.cwd) : {}); }
      if (p === '/api/commands') { const c = chats.get(url.searchParams.get('sid') || ''); return json(res, 200, c ? c.commands : []); }
      if (p === '/api/context') { const c = chats.get(url.searchParams.get('sid') || ''); return json(res, 200, c ? await c.contextUsage() : { ok: false }); }
      if (p === '/api/usage') return json(res, 200, await usage.read(url.searchParams.get('account') || ''));
      if (p === '/api/auth/status') return json(res, 200, await authStatus(url.searchParams.get('account') || ''));
      { const g = await settingsApi.get(p, url.searchParams); if (g !== undefined) return json(res, 200, g); }
      { const g = await extraApi.get(p, url.searchParams); if (g !== undefined) return json(res, 200, g); }
      if (p === '/api/tmp') { // gönderilmiş görsellerin önizlemesi (yalnız kendi geçici klasörümüz)
        const f = url.searchParams.get('f') || '';
        if (!inTmp(f) || !/\.png$/i.test(f)) { res.writeHead(404); res.end(); return; }
        return fs.readFile(path.resolve(f), (err, data) => {
          if (err) { res.writeHead(404); res.end(); return; }
          res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=3600' }); res.end(data);
        });
      }
      res.writeHead(404); res.end(); return;
    }
    if (req.method !== 'POST') { res.writeHead(405); res.end(); return; }

    if (p === '/api/image' || p === '/api/file') {
      const buf = await readBody(req, MAX_UPLOAD);
      if (p === '/api/image') {
        if (!isPng(buf)) return json(res, 400, { ok: false, error: 'PNG değil' });
        const file = tmpName('gorsel', '.png');
        fs.writeFileSync(file, buf);
        return json(res, 200, { ok: true, path: file });
      }
      const ext = (/\.[a-z0-9]{1,8}$/i.exec(url.searchParams.get('name') || '') || [''])[0].toLowerCase();
      const file = tmpName('dosya', ext === '.png' ? '.bin' : ext);
      fs.writeFileSync(file, buf);
      return json(res, 200, { ok: true, path: file });
    }

    const body = JSON.parse((await readBody(req, 256 * 1024)).toString('utf8') || '{}');
    const out = await api(p, body);
    if (out === null) { res.writeHead(404); res.end(); return; }
    json(res, 200, out);
  } catch (e) {
    json(res, 400, { ok: false, error: e && e.message ? e.message : String(e) });
  }
}

// ---------- pencere (Edge / Chrome uygulama kipi) ----------
// Pencere önce WebView2 ile, başlık çubuğu olmadan açılır (scripts/pencere.ps1);
// SDK dosyaları yoksa ya da açılamazsa Edge / Chrome'un uygulama penceresine düşülür.
function openWindow() {
  const url = `http://127.0.0.1:${PORT}/?t=${TOKEN}`;
  if (NO_WINDOW) { console.log('ADRES ' + url); return; }
  const sdk = path.join(ROOT, 'vendor', 'webview2');
  const haveSdk = ['Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.WinForms.dll', 'WebView2Loader.dll'].every((f) => fs.existsSync(path.join(sdk, f)));
  if (!haveSdk || process.env.CLAUDE_IKILI_EDGE) { openBrowserWindow(url); return; }
  const env = { ...process.env };
  if (DEBUG_PORT) env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = `--remote-debugging-port=${DEBUG_PORT}`;
  const startedAt = Date.now();
  let err = '';
  let fellBack = false;
  const fallback = () => { if (!fellBack && !client) { fellBack = true; openBrowserWindow(url); } };
  let p;
  try {
    p = spawn('powershell.exe', ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', path.join(ROOT, 'scripts', 'pencere.ps1'),
      '-Url', url, '-DataDir', DATA_DIR, '-Sdk', sdk, '-Icon', path.join(ROOT, 'build', 'icon.ico')], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], env });
  } catch { fallback(); return; }
  p.stderr.on('data', (d) => { err = (err + d).slice(-600); });
  p.on('error', fallback);
  p.on('exit', (code) => {
    // Açılırken çöktüyse Edge'e düş; normal kapanışta sunucu da kapanır.
    if (code && Date.now() - startedAt < 25000 && !client) { console.error('WebView2 penceresi açılamadı: ' + err.trim().split('\n')[0]); fallback(); }
    else if (!client) armIdle(1500);
  });
}
function openBrowserWindow(url) {
  const browser = findBrowser();
  if (!browser) { openWithShell(url); return; } // son çare: varsayılan tarayıcı
  const args = [
    `--app=${url}`,
    `--user-data-dir=${path.join(DATA_DIR, 'pencere-profili')}`,
    '--no-first-run', '--no-default-browser-check', '--window-size=1280,860',
    // Bu pencere yalnız arayüzü gösterir: tarayıcı hesabıyla oturum açmasın, eşitlemesin.
    '--disable-sync', '--disable-features=msImplicitSignin,msEdgeSyncConfirmation,Translate',
    // Pencere arkada kalınca sohbet akışı donmasın.
    '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-background-timer-throttling',
  ];
  if (DEBUG_PORT) args.push(`--remote-debugging-port=${DEBUG_PORT}`);
  if (!launch(browser, args)) openWithShell(url);
}

function shutdown() {
  killAuth();
  terminal.stopAll();
  usage.stop();
  for (const sid of [...chats.keys()]) dropChat(sid);
  try { const l = JSON.parse(fs.readFileSync(LOCK_FILE, 'utf8')); if (l.pid === process.pid) fs.unlinkSync(LOCK_FILE); } catch { /* geç */ }
  setTimeout(() => process.exit(0), 500);
}
// Pencere kapanınca (yeniden yükleme için kısa bir pay bırakarak) her şey kapanır.
function armIdle(ms) {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { if (!client) shutdown(); }, ms);
}

async function alreadyRunning() {
  try {
    const l = JSON.parse(fs.readFileSync(LOCK_FILE, 'utf8'));
    const r = await fetch(`http://127.0.0.1:${l.port}/api/ping`, { signal: AbortSignal.timeout(1200) });
    if (r.status !== 204) return false;
    await fetch(`http://127.0.0.1:${l.port}/api/raise`, { signal: AbortSignal.timeout(1200) }).catch(() => {});
    return true;
  } catch { return false; }
}

async function main() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (await alreadyRunning()) process.exit(0); // pencere zaten açık
  loadStore();
  cleanTmp();

  const server = http.createServer((req, res) => {
    if (req.url === '/api/ping' && req.headers.host === `127.0.0.1:${PORT}`) { res.writeHead(204); res.end(); return; }
    // Kısayol yeniden açıldığında çalışan pencere öne gelsin (tepsiye küçülmüş olabilir). Yalnız yerel, tarayıcı dışı istekler.
    if (req.url === '/api/raise' && req.headers.host === `127.0.0.1:${PORT}` && !req.headers.origin && !req.headers['sec-fetch-site']) { push({ t: 'raise' }); res.writeHead(204); res.end(); return; }
    handle(req, res).catch(() => { try { res.writeHead(500); res.end(); } catch { /* geç */ } });
  });
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });
  server.on('upgrade', (req, socket, head) => {
    if (req.url !== '/ws' || !authorized(req) || !req.headers.origin) { socket.destroy(); return; }
    wss.handleUpgrade(req, socket, head, (ws) => {
      if (client && client.readyState === 1) { try { client.close(4000, 'yerine yenisi'); } catch { /* geç */ } }
      client = ws; clearTimeout(idleTimer);
      ws.send(JSON.stringify({ t: 'hello', states: Object.fromEntries([...chats].map(([sid, c]) => [sid, c.state()])) }));
      ws.on('message', (raw) => { // giriş penceresinin ve terminal bölmesinin klavyesi
        let m; try { m = JSON.parse(raw.toString()); } catch { return; }
        if (m.t === 'term-in') { terminal.write(String(m.id), m.d); return; }
        if (m.t === 'term-rs') { terminal.resize(String(m.id), m.c, m.r); return; }
        if (!authPty) return;
        try {
          if (m.t === 'auth-in' && typeof m.d === 'string') authPty.proc.write(m.d);
          else if (m.t === 'auth-rs' && m.c > 1 && m.r > 1) authPty.proc.resize(Math.min(200, m.c | 0), Math.min(60, m.r | 0));
        } catch { /* kapanıyor */ }
      });
      ws.on('close', () => { if (client === ws) { client = null; armIdle(6000); } });
    });
  });

  const ready = () => {
    PORT = server.address().port;
    fs.writeFileSync(LOCK_FILE, JSON.stringify({ port: PORT, pid: process.pid }));
    openWindow();
    armIdle(90000); // pencere hiç bağlanmazsa
  };
  // Sabit kapı: adres değişmesin (uygulama olarak yüklenirse pencere ayarları korunur).
  // Kapı doluysa rastgele bir kapıya düşülür.
  // İlk denemenin 'listening' dinleyicisi kaldırılır; yoksa hazır olunca pencere iki kez açılır.
  server.once('error', () => { server.removeListener('listening', ready); server.listen(0, '127.0.0.1', ready); });
  server.listen(FIXED_PORT, '127.0.0.1', ready);
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main();
