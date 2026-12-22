'use strict';
// Windows kabuğuyla ilgili yardımcılar: klasör seçme penceresi, "Şununla aç" uygulamaları,
// klasör listesi ve kurulu tarayıcının bulunması.
const { execFile, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

// Windows'un kendi klasör seçme penceresi (scripts/klasor-sec.ps1). Seçilen yolu,
// iptalde null döndürür; açılamazsa arayüz kendi klasör penceresine düşer.
function pickFolderNative(title, current) {
  return new Promise((resolve) => {
    const args = ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', path.join(ROOT, 'scripts', 'klasor-sec.ps1'), '-Baslik', title || 'Klasör seç'];
    if (current && isDir(current)) args.push('-Baslangic', current);
    execFile('powershell.exe', args, { windowsHide: true, encoding: 'utf8', timeout: 15 * 60 * 1000 }, (err, out, stderr) => {
      if (err && (stderr || '').trim()) return resolve({ ok: false, error: String(stderr).trim().split('\n')[0] });
      if (err && err.code === 'ENOENT') return resolve({ ok: false, error: 'PowerShell bulunamadı' });
      const dir = String(out || '').trim();
      resolve({ ok: true, path: dir && isDir(dir) ? path.resolve(dir) : null });
    });
  });
}

// ---------- "Şununla aç": klasörü başka bir uygulamada açma ----------
function onPath(name) {
  for (const d of (process.env.PATH || '').split(path.delimiter).filter(Boolean)) {
    const full = path.join(d, name);
    try { if (fs.statSync(full).isFile()) return full; } catch { /* yok */ }
  }
  return null;
}
let openerCache = null;
function openers() {
  if (openerCache) return openerCache;
  const list = [{ id: 'explorer', label: 'Dosya Gezgini', exe: 'explorer.exe', args: (cwd) => [cwd] }];
  // Düzenleyiciler kabuk olmadan, kendi .exe'leriyle açılır (.cmd sarmalayıcısının yanındaki dosya).
  const code = onPath('code.cmd');
  const codeExe = code && path.join(path.dirname(code), '..', 'Code.exe');
  if (codeExe && fs.existsSync(codeExe)) list.push({ id: 'vscode', label: 'VS Code', exe: codeExe, args: (cwd) => [cwd] });
  const cursor = onPath('cursor.cmd');
  const cursorExe = cursor && path.join(path.dirname(cursor), '..', '..', '..', 'Cursor.exe');
  if (cursorExe && fs.existsSync(cursorExe)) list.push({ id: 'cursor', label: 'Cursor', exe: cursorExe, args: (cwd) => [cwd] });
  const wt = onPath('wt.exe');
  if (wt) list.push({ id: 'terminal', label: 'Terminal', exe: wt, args: (cwd) => ['-d', cwd] });
  else list.push({ id: 'terminal', label: 'Terminal', exe: process.env.ComSpec || 'cmd.exe', args: () => ['/c', 'start', '', 'cmd.exe'] });
  openerCache = list;
  return list;
}


// ---------- klasör listesi (klasör seçme penceresi için) ----------
function listDir(dir) {
  if (!dir) {
    const drives = [];
    for (let c = 65; c <= 90; c++) { const d = String.fromCharCode(c) + ':\\'; if (fs.existsSync(d)) drives.push(d); }
    return { dir: '', parent: null, dirs: drives.map((d) => ({ name: d, path: d })) };
  }
  const full = path.resolve(dir);
  if (!isDir(full)) return { error: 'Klasör bulunamadı: ' + dir };
  const parent = path.dirname(full) === full ? '' : path.dirname(full);
  let entries = [];
  try { entries = fs.readdirSync(full, { withFileTypes: true }); }
  catch { return { dir: full, parent, dirs: [], denied: true }; }
  const skip = /^(\$.*|system volume information)$/i;
  const dirs = entries
    .filter((e) => { try { return e.isDirectory() && !skip.test(e.name); } catch { return false; } })
    .map((e) => ({ name: e.name, path: path.join(full, e.name) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'tr', { sensitivity: 'base' }));
  return { dir: full, parent, dirs };
}


// ---------- kurulu tarayıcı (Edge / Chrome) ----------
function findBrowser() {
  const pf = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
  const rels = ['Microsoft\\Edge\\Application\\msedge.exe', 'Google\\Chrome\\Application\\chrome.exe'];
  for (const rel of rels) for (const base of pf) {
    const full = path.join(base, rel);
    if (fs.existsSync(full)) return full;
  }
  return null;
}

// Bağımsız bir program başlatır (düzenleyici, tarayıcı, Dosya Gezgini). Başlatılamazsa (dosya yok, klasör silinmiş,
// Windows engelledi) hata olayı dinlenir: dinlenmeyen hata olayı sunucunun tamamını düşürürdü.
function launch(file, args, opts = {}) {
  try {
    const p = spawn(file, args, { detached: true, stdio: 'ignore', ...opts });
    p.on('error', () => { /* başlatılamadı */ });
    p.unref();
    return true;
  } catch { return false; }
}

module.exports = { pickFolderNative, openers, listDir, findBrowser, launch };
