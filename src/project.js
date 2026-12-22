'use strict';
// Proje klasörüyle ilgili salt okunur yardımcılar: git özeti ve farkı, dosya
// arama (@ ile anma) ve Claude Code'un o klasördeki eski sohbetleri.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const HOME = os.homedir();
const MAX_DIFF = 200 * 1024;
const MAX_FILES = 6000;

const git = (cwd, args, max = 1024 * 1024) => new Promise((resolve) => {
  execFile('git', ['-C', cwd, ...args], { timeout: 6000, windowsHide: true, maxBuffer: max }, (err, out) => resolve(err ? null : String(out)));
});

// Dal adı ve değişen satır sayısı (sağ panel).
async function gitInfo(cwd) {
  const branch = ((await git(cwd, ['rev-parse', '--abbrev-ref', 'HEAD'])) || '').trim();
  if (!branch) return {};
  const stat = (await git(cwd, ['diff', '--shortstat', 'HEAD'])) || '';
  // GitHub deposuysa tarayıcıda açılabilecek adresi (alt satırdaki klasör menüsü için).
  const remoteRaw = ((await git(cwd, ['remote', 'get-url', 'origin'])) || '').trim();
  const gh = /github\.com[:/]([\w.-]+)\/([\w.-]+?)(?:\.git)?$/.exec(remoteRaw);
  return {
    branch,
    remote: gh ? `https://github.com/${gh[1]}/${gh[2]}` : null,
    added: Number((/(\d+) insertion/.exec(stat) || [])[1] || 0),
    removed: Number((/(\d+) deletion/.exec(stat) || [])[1] || 0),
  };
}

// Tek dosyanın farkı. Git yoksa ya da dosya izlenmiyorsa içeriğin tamamı "eklendi" sayılır.
async function fileDiff(cwd, file) {
  const full = path.resolve(cwd, file);
  const rel = path.relative(cwd, full);
  const inside = rel && !rel.startsWith('..') && !path.isAbsolute(rel);
  if (inside) {
    const d = await git(cwd, ['diff', 'HEAD', '--', rel], MAX_DIFF * 2);
    if (d && d.trim()) return { ok: true, kind: 'diff', text: d.slice(0, MAX_DIFF), cut: d.length > MAX_DIFF };
  }
  try {
    const st = fs.statSync(full);
    if (!st.isFile()) return { ok: false, error: 'Dosya bulunamadı.' };
    if (st.size > 2 * 1024 * 1024) return { ok: false, error: 'Dosya gösterilemeyecek kadar büyük.' };
    const text = fs.readFileSync(full, 'utf8');
    if (text.includes('\u0000')) return { ok: false, error: 'İkili dosya.' };
    return { ok: true, kind: 'file', text: text.slice(0, MAX_DIFF), cut: text.length > MAX_DIFF };
  } catch { return { ok: false, error: 'Dosya okunamadı (silinmiş olabilir).' }; }
}

// ---------- dosya arama (@) ----------
const fileCache = new Map(); // cwd -> { at, files }
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.expo', '__pycache__', '.venv', 'venv', 'target', '.gradle', 'Library']);
function walk(root) {
  const out = [];
  const stack = [''];
  while (stack.length && out.length < MAX_FILES) {
    const rel = stack.pop();
    let entries;
    try { entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name) && r.split('/').length <= 6) stack.push(r); }
      else if (e.isFile()) { out.push(r); if (out.length >= MAX_FILES) break; }
    }
  }
  return out;
}
async function listFiles(cwd) {
  const hit = fileCache.get(cwd);
  if (hit && Date.now() - hit.at < 20000) return hit.files;
  let files;
  const g = await git(cwd, ['ls-files', '-co', '--exclude-standard'], 8 * 1024 * 1024);
  if (g !== null) files = g.split('\n').filter(Boolean).slice(0, MAX_FILES);
  else files = walk(cwd);
  fileCache.set(cwd, { at: Date.now(), files });
  return files;
}
async function searchFiles(cwd, query) {
  const q = String(query || '').toLowerCase().replace(/\\/g, '/');
  const files = await listFiles(cwd);
  const scored = [];
  for (const f of files) {
    const l = f.toLowerCase();
    const base = l.slice(l.lastIndexOf('/') + 1);
    let score;
    if (!q) score = f.split('/').length; // boş sorguda sığ dosyalar önce
    else if (base.startsWith(q)) score = 0;
    else if (base.includes(q)) score = 1;
    else if (l.includes(q)) score = 2;
    else continue;
    scored.push([score, f.length, f]);
  }
  scored.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return scored.slice(0, 30).map((x) => x[2]);
}

// ---------- Claude Code'un eski sohbetleri ----------
// CLI sohbetleri <ayar klasörü>/projects/<klasör yolu, harf-rakam dışı her şey "-">/<kimlik>.jsonl
// dosyalarında tutar. Buradan yalnız okunur.
const projectDir = (configDir, cwd) => path.join(configDir || path.join(HOME, '.claude'), 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'));

function readChunk(file, start, length) {
  const fd = fs.openSync(file, 'r');
  try { const buf = Buffer.alloc(length); const n = fs.readSync(fd, buf, 0, length, start); return buf.slice(0, n).toString('utf8'); }
  finally { fs.closeSync(fd); }
}
// Eşzamansız okuma: büyük kayıtlar (ilk açılışta yavaş olabilir) sunucuyu bekletmesin.
async function readChunkA(file, start, length) {
  const fh = await fs.promises.open(file, 'r');
  try { const buf = Buffer.alloc(length); const { bytesRead } = await fh.read(buf, 0, length, start); return buf.slice(0, bytesRead).toString('utf8'); }
  finally { await fh.close(); }
}
const userText = (o) => {
  const c = o.message && o.message.content;
  if (typeof c === 'string') return c;
  if (!Array.isArray(c) || c.some((b) => b.type === 'tool_result')) return '';
  return c.filter((b) => b.type === 'text' && !/^\s*</.test(b.text)).map((b) => b.text).join('\n');
};

// Sohbetin başlığı: Claude Code'daki oturum adı (varsa), yoksa son yazılan istem ya da ilk kullanıcı iletisi.
async function conversationTitle(file, size) {
  let title = '';
  try {
    const tail = await readChunkA(file, Math.max(0, size - 96 * 1024), 96 * 1024);
    // Oturum adı kayda "custom-title" satırı olarak yazılır; en sonuncusu geçerlidir.
    const named = [...tail.matchAll(/"type":"custom-title","customTitle":("(?:[^"\\]|\\.)*")/g)].pop()
      || (size > 96 * 1024 ? [...(await readChunkA(file, 0, 256 * 1024)).matchAll(/"type":"custom-title","customTitle":("(?:[^"\\]|\\.)*")/g)].pop() : null);
    if (named) { const t = String(JSON.parse(named[1]) || '').replace(/\s+/g, ' ').trim(); if (t) return t.slice(0, 120); }
    const m = [...tail.matchAll(/"type":"last-prompt","lastPrompt":("(?:[^"\\]|\\.)*")/g)].pop();
    if (m) title = JSON.parse(m[1]);
    if (!title) {
      for (const line of (await readChunkA(file, 0, 256 * 1024)).split('\n')) {
        if (!line.includes('"type":"user"')) continue;
        let o; try { o = JSON.parse(line); } catch { continue; }
        if (o.isSidechain || o.isMeta) continue;
        title = userText(o);
        if (title) break;
      }
    }
  } catch { /* başlıksız */ }
  return String(title || '').replace(/\s+/g, ' ').trim().slice(0, 120) || '(başlıksız sohbet)';
}

// Bu ayar klasörüne girişli hesabın kimliği (belirteç değil): Claude Code'un kendi ".claude.json" dosyasındaki
// hesap bilgisinden okunur. Varsayılan hesapta dosya kullanıcı klasöründe, diğerlerinde ayar klasörünün içindedir.
function accountUuidOf(configDir) {
  try {
    const cj = JSON.parse(fs.readFileSync(configDir ? path.join(configDir, '.claude.json') : path.join(HOME, '.claude.json'), 'utf8'));
    return String((cj.oauthAccount && cj.oauthAccount.accountUuid) || '');
  } catch { return ''; }
}

// Bir sohbet kaydından liste için gerekenler: klasör, ad, kaydı oluşturan hesap ve hangi uygulamadan açıldığı.
// Dosya değişmedikçe yeniden okunmaz.
const convCache = new Map(); // dosya|boyut|değişiklik zamanı -> bilgi
async function conversationInfo(file, size, mtime) {
  const key = `${file}|${size}|${mtime}`;
  if (convCache.has(key)) return convCache.get(key);
  const info = { cwd: '', title: '', owner: '', entry: '' };
  try {
    const head = await readChunkA(file, 0, 64 * 1024);
    const m = /"cwd":("(?:[^"\\]|\\.)*")/.exec(head);
    if (m) info.cwd = JSON.parse(m[1]);
    const e = /"entrypoint":"([^"]+)"/.exec(head);
    if (e) info.entry = e[1];
    // Aynı ayar klasörünü birden çok hesap kullanmış olabilir (ör. Claude masaüstü uygulaması başka hesapla açıkken).
    // Kaydı oluşturan hesap "ownerAccountUuid" alanında yazar; çoğunlukla dosyanın sonuna yakındır.
    const own = /"ownerAccountUuid":"([^"]+)"/;
    const o = own.exec(await readChunkA(file, Math.max(0, size - 256 * 1024), 256 * 1024)) || (size > 64 * 1024 ? own.exec(await readChunkA(file, 0, 2 * 1024 * 1024)) : own.exec(head));
    if (o) info.owner = o[1];
  } catch { /* okunamadı */ }
  info.title = await conversationTitle(file, size);
  if (convCache.size > 4000) convCache.clear();
  convCache.set(key, info);
  return info;
}

// Hesabın bu bilgisayardaki tüm Claude Code sohbetleri (her klasörden), en yenisi üstte.
// Klasör adı kayıpsız çözülemediği için sohbetin klasörü kaydın içindeki "cwd" alanından okunur.
// own: 'yes' (bu hesabın), 'no' (başka hesabın), 'cli' (sahibi yazmıyor ama komut satırından, yani bu ayar klasörünün
// girişiyle açılmış), 'unknown' (sahibi yazmıyor).
async function listAllConversations(configDir, limit = 400) {
  const root = path.join(configDir || path.join(HOME, '.claude'), 'projects');
  const me = accountUuidOf(configDir);
  let dirs;
  try { dirs = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch { return { known: !!me, items: [] }; }
  const files = [];
  for (const d of dirs) {
    let names;
    try { names = fs.readdirSync(path.join(root, d)); } catch { continue; }
    for (const n of names) {
      if (!/^[0-9a-f-]{36}\.jsonl$/i.test(n)) continue;
      try { const st = fs.statSync(path.join(root, d, n)); if (st.size > 0) files.push({ dir: d, id: n.slice(0, -6), mtime: st.mtimeMs, size: st.size }); } catch { /* geç */ }
    }
  }
  files.sort((a, b) => b.mtime - a.mtime);
  const items = [];
  // Dosyalar sekizerli gruplar halinde okunur.
  const top = files.slice(0, limit);
  const infos = new Array(top.length);
  for (let i = 0; i < top.length; i += 8) {
    await Promise.all(top.slice(i, i + 8).map(async (f, k) => { infos[i + k] = await conversationInfo(path.join(root, f.dir, f.id + '.jsonl'), f.size, f.mtime); }));
  }
  for (let i = 0; i < top.length; i++) {
    const f = top[i]; const info = infos[i];
    // Kayıt başka bir klasörün dizininde duruyorsa oradan devam edilemez; listelenmez.
    if (!info.cwd || info.cwd.replace(/[^a-zA-Z0-9]/g, '-').toLowerCase() !== f.dir.toLowerCase()) continue;
    const own = info.owner ? (me ? (info.owner === me ? 'yes' : 'no') : 'unknown') : (/cli/.test(info.entry) ? 'cli' : 'unknown');
    items.push({ id: f.id, cwd: info.cwd, mtime: f.mtime, title: info.title, exists: isDirSafe(info.cwd), own });
  }
  return { known: !!me, me, items };
}
const isDirSafe = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

async function listConversations(configDir, cwd) {
  const dir = projectDir(configDir, cwd);
  let names;
  try { names = fs.readdirSync(dir).filter((n) => /^[0-9a-f-]{36}\.jsonl$/i.test(n)); } catch { return []; }
  const items = names.map((n) => { try { const st = fs.statSync(path.join(dir, n)); return { id: n.slice(0, -6), mtime: st.mtimeMs, size: st.size }; } catch { return null; } })
    .filter(Boolean).sort((a, b) => b.mtime - a.mtime).slice(0, 40);
  for (const it of items) { it.title = await conversationTitle(path.join(dir, it.id + '.jsonl'), it.size); delete it.size; }
  return items;
}

// Bir sohbet kaydını arayüzün geçmiş biçimine çevirir (sohbete geri dönünce gösterilir).
function loadConversation(configDir, cwd, id, slimToolResults) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const file = path.join(projectDir(configDir, cwd), id + '.jsonl');
  // Çok büyük kayıtlarda (yüzlerce MB olabilir) yalnız son bölüm okunur; ilk yarım satır atılır.
  const MAX_LOAD = 40 * 1024 * 1024;
  let raw; let cut = false;
  try {
    const size = fs.statSync(file).size;
    if (size > MAX_LOAD) { raw = readChunk(file, size - MAX_LOAD, MAX_LOAD); raw = raw.slice(raw.indexOf('\n') + 1); cut = true; }
    else raw = fs.readFileSync(file, 'utf8');
  } catch { return null; }
  const out = [];
  for (const line of raw.split('\n')) {
    if (!line || (!line.includes('"type":"user"') && !line.includes('"type":"assistant"'))) continue;
    let o; try { o = JSON.parse(line); } catch { continue; }
    if (o.isSidechain || o.isMeta || !o.message) continue;
    if (o.type === 'user') {
      const c = o.message.content;
      if (Array.isArray(c) && c.some((b) => b.type === 'tool_result')) { out.push(slimToolResults({ type: 'user', message: o.message })); continue; }
      const text = userText(o);
      const images = Array.isArray(c) ? c.filter((b) => b.type === 'image').length : 0;
      if (text || images) out.push({ type: 'ikili_user', text, files: [], images });
    } else if (o.type === 'assistant' && Array.isArray(o.message.content)) {
      const content = o.message.content.filter((b) => b.type === 'text' || b.type === 'tool_use' || b.type === 'thinking')
        .map((b) => (b.type === 'thinking' ? { type: 'thinking', thinking: b.thinking || '' } : b));
      if (content.length) out.push({ type: 'assistant', message: { role: 'assistant', content } });
    }
  }
  const list = out.slice(-3000);
  // Baştaki bölüm gösterilmiyorsa sohbetin üstüne bir not düşülür (Claude yine de sohbetin tamamından devam eder).
  if (cut || out.length > 3000) list.unshift({ type: 'ikili_note', code: 'tail' });
  return list;
}

// Değişen dosyalar (sağ paneldeki "Değişiklikler" görünümü): izlenen dosyalardaki fark + izlenmeyen yeni dosyalar.
async function listChanges(cwd) {
  const num = await git(cwd, ['diff', '--numstat', 'HEAD']);
  if (num === null) return null; // git deposu değil
  const out = [];
  for (const line of num.split('\n')) {
    const m = /^(\d+|-)\t(\d+|-)\t(.+)$/.exec(line);
    if (m) out.push({ file: m[3], add: Number(m[1]) || 0, del: Number(m[2]) || 0, isNew: false });
  }
  const un = (await git(cwd, ['ls-files', '-o', '--exclude-standard'])) || '';
  for (const f of un.split('\n').filter(Boolean).slice(0, 200)) {
    let add = 0;
    try { const st = fs.statSync(path.join(cwd, f)); if (st.size < 512 * 1024) add = fs.readFileSync(path.join(cwd, f), 'utf8').split('\n').length; } catch { /* okunamadı */ }
    out.push({ file: f, add, del: 0, isNew: true });
  }
  return out.slice(0, 300);
}

// Yerel dallar (alt satırdaki dal menüsü) ve dal değiştirme.
async function listBranches(cwd) {
  const out = await git(cwd, ['branch', '--format=%(refname:short)', '--sort=-committerdate']);
  return out ? out.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 40) : [];
}
// Tek bir dosyadaki kaydedilmemiş değişiklikleri son kayda (HEAD) döndürür. Yalnız klasörün içindeki, izlenen dosyalar için.
async function revertFile(cwd, file) {
  const full = path.resolve(cwd, file);
  const rel = path.relative(cwd, full);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return { ok: false, error: 'Dosya bu klasörün dışında.' };
  const tracked = await git(cwd, ['ls-files', '--error-unmatch', '--', rel]);
  if (tracked === null) return { ok: false, error: 'Dosya git tarafından izlenmiyor; geri alınacak sürümü yok.' };
  return new Promise((resolve) => {
    execFile('git', ['-C', cwd, 'checkout', 'HEAD', '--', rel], { timeout: 15000, windowsHide: true }, (err, out, stderr) => {
      resolve(err ? { ok: false, error: String(stderr || err.message).trim().split('\n').slice(0, 2).join(' ') } : { ok: true });
    });
  });
}

// ---------- git çalışma ağaçları ----------
// Aynı depoda her oturum kendi dalında ve kendi klasöründe çalışabilsin diye. Klasörler deponun yanında,
// "<depo>.worktrees/<ad>" altında açılır (deponun içini kirletmez).
const gitRun = (cwd, args, timeout = 30000) => new Promise((resolve) => {
  execFile('git', ['-C', cwd, ...args], { timeout, windowsHide: true }, (err, out, stderr) => {
    resolve(err ? { ok: false, error: String(stderr || err.message).trim().split('\n').slice(0, 3).join(' ') } : { ok: true, out: String(out) });
  });
});
const worktreeBase = (root) => path.join(path.dirname(root), path.basename(root) + '.worktrees');
async function createWorktree(cwd, label) {
  const top = ((await git(cwd, ['rev-parse', '--show-toplevel'])) || '').trim();
  if (!top) return { ok: false, error: 'Bu klasör bir git deposu değil.' };
  const root = path.resolve(top);
  const slug = String(label || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'oturum';
  const name = `${slug}-${Math.random().toString(16).slice(2, 6)}`;
  const dir = path.join(worktreeBase(root), name);
  const branch = 'tandem/' + name;
  const r = await gitRun(root, ['worktree', 'add', '-b', branch, dir]);
  return r.ok ? { ok: true, root, dir, branch } : r;
}
// Yalnız bu uygulamanın açtığı çalışma ağaçları kaldırılır. Kaydedilmemiş değişiklik varsa git reddeder (zorlanmaz); dal silinmez.
async function removeWorktree(root, dir) {
  const full = path.resolve(dir);
  if (path.dirname(full).toLowerCase() !== worktreeBase(path.resolve(root)).toLowerCase()) return { ok: false, error: 'Bu klasör Tandem\'in açtığı bir çalışma ağacı değil.' };
  return gitRun(root, ['worktree', 'remove', full]);
}

async function switchBranch(cwd, branch) {
  const all = await listBranches(cwd);
  if (!all.includes(branch)) return { ok: false, error: 'Dal bulunamadı.' };
  return new Promise((resolve) => {
    execFile('git', ['-C', cwd, 'switch', branch], { timeout: 15000, windowsHide: true }, (err, out, stderr) => {
      resolve(err ? { ok: false, error: String(stderr || err.message).trim().split('\n').slice(0, 3).join(' ') } : { ok: true });
    });
  });
}

// Klasörün talimat dosyası (CLAUDE.md) ve Claude Code'un o klasör için tuttuğu bellek klasörü.
function projectInfo(configDir, cwd) {
  const instr = ['CLAUDE.md', path.join('.claude', 'CLAUDE.md')].map((f) => path.join(cwd, f)).find((f) => { try { return fs.statSync(f).isFile(); } catch { return false; } }) || null;
  const mem = path.join(projectDir(configDir, cwd), 'memory');
  let memory = null;
  try { if (fs.statSync(mem).isDirectory() && fs.readdirSync(mem).length) memory = mem; } catch { /* yok */ }
  return { instructions: instr, memory };
}

const recordFile = (configDir, cwd, id) => path.join(projectDir(configDir, cwd), id + '.jsonl');

module.exports = { recordFile, revertFile, createWorktree, removeWorktree, gitInfo, fileDiff, searchFiles, listConversations, listAllConversations, loadConversation, projectInfo, listBranches, switchBranch, listChanges };
