'use strict';
/* global A, $, T, toast, ikili, Terminal, FitAddon */
// Terminal bölmesi: oturumun klasöründe açılan PowerShell (başlıktaki düğme ya da Ctrl+J).

function toggleTerminal(s, force) {
  const pane = $('.termpane', s.pane);
  const show = force != null ? force : pane.hidden;
  pane.hidden = !show;
  if (!show) { s.ta.focus(); return; }
  if (!s.xterm) {
    s.xterm = new Terminal({
      fontFamily: '"Cascadia Mono", Consolas, "Courier New", monospace', fontSize: 13, lineHeight: 1.2, cursorBlink: true, scrollback: 5000,
      theme: { background: '#141414', foreground: '#d6d6d6', cursor: '#d6d6d6', selectionBackground: '#4a5568' },
    });
    s.xfit = new FitAddon.FitAddon();
    s.xterm.loadAddon(s.xfit);
    s.xterm.open($('.termbox', s.pane));
    s.xterm.onData((d) => ikili.termWrite(s.sid, d));
    s.xterm.onResize(({ cols, rows }) => ikili.termResize(s.sid, cols, rows));
    s.xterm.attachCustomKeyEventHandler((ev) => {
      if (ev.type !== 'keydown') return true;
      const k = ev.key.toLowerCase();
      if (ev.ctrlKey && k === 'v') return false; // yapıştırmayı tarayıcı yapar
      if (ev.ctrlKey && k === 'j') return false; // bölmeyi kapatma kısayolu
      if (ev.ctrlKey && k === 'c' && s.xterm.hasSelection()) { navigator.clipboard.writeText(s.xterm.getSelection()); s.xterm.clearSelection(); return false; }
      return true;
    });
    let raf = 0;
    new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => { if (!pane.hidden) { try { s.xfit.fit(); } catch { /* geç */ } } });
    }).observe($('.termbox', s.pane));
    $('.termclose', s.pane).addEventListener('click', () => toggleTerminal(s, false));
  }
  requestAnimationFrame(async () => {
    try { s.xfit.fit(); } catch { /* geç */ }
    if (!s.termOn) {
      const r = await ikili.termStart(s.sid, s.xterm.cols, s.xterm.rows);
      if (!r.ok) { toast(r.error || T('Terminal açılamadı')); pane.hidden = true; return; }
      s.termOn = true;
      s.xterm.reset();
      if (r.buf) s.xterm.write(r.buf);
    }
    s.xterm.focus();
  });
}

// Klasör değişince ya da oturum kapanınca terminal de kapanır.
function stopTerminal(s) {
  if (s.termOn) ikili.termStop(s.sid);
  s.termOn = false;
  $('.termpane', s.pane).hidden = true;
}

function wireTerminalEvents() {
  ikili.on('term-out', ({ id, d }) => { const s = A.sess.get(id); if (s && s.xterm) s.xterm.write(d); });
  ikili.on('term-exit', ({ id }) => {
    const s = A.sess.get(id);
    if (!s) return;
    s.termOn = false;
    if (s.xterm) s.xterm.write('\r\n\x1b[90m' + T('Terminal kapandı. Bölmeyi kapatıp açınca yeniden başlar.') + '\x1b[0m\r\n');
  });
}
