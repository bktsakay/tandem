'use strict';
// Oturum başına terminal bölmesi: oturumun klasöründe açılan bir PowerShell.
// Ortamda o oturumun hesabının ayar klasörü bulunur; burada `claude` yazılırsa aynı hesapla açılır.

const pty = require('@lydell/node-pty');

const terms = new Map(); // sid -> { proc, buf }
const KEEP = 200 * 1024;

function start(sid, cwd, env, cols, rows, push) {
  const cur = terms.get(sid);
  if (cur) return { ok: true, buf: cur.buf };
  let proc;
  try {
    proc = pty.spawn('powershell.exe', ['-NoLogo'], {
      name: 'xterm-256color', cols: Math.min(300, Math.max(20, cols | 0 || 100)), rows: Math.min(100, Math.max(5, rows | 0 || 14)),
      cwd, env: { ...env, TERM: 'xterm-256color' },
    });
  } catch (e) { return { ok: false, error: 'Terminal açılamadı: ' + e.message }; }
  const t = { proc, buf: '' };
  terms.set(sid, t);
  proc.onData((d) => {
    if (terms.get(sid) !== t) return;
    t.buf = (t.buf + d).slice(-KEEP);
    push({ t: 'term-out', id: sid, d });
  });
  proc.onExit(() => {
    if (terms.get(sid) !== t) return;
    terms.delete(sid);
    push({ t: 'term-exit', id: sid });
  });
  return { ok: true, buf: '' };
}

function stop(sid) {
  const t = terms.get(sid);
  if (!t) return;
  terms.delete(sid);
  try { t.proc.kill(); } catch { /* kapanmış */ }
}

function write(sid, data) {
  const t = terms.get(sid);
  if (t && typeof data === 'string') { try { t.proc.write(data); } catch { /* kapanıyor */ } }
}

function resize(sid, cols, rows) {
  const t = terms.get(sid);
  if (t && cols > 1 && rows > 1) { try { t.proc.resize(Math.min(300, cols | 0), Math.min(100, rows | 0)); } catch { /* kapanıyor */ } }
}

function stopAll() { for (const sid of [...terms.keys()]) stop(sid); }

module.exports = { start, stop, write, resize, stopAll };
