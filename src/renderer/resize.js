'use strict';
/* global $ */
// Sol oturum çubuğu ile sağ panelin genişliği kenarından sürüklenerek ayarlanır; çift tıklama varsayılana döndürür.
// Genişlikler bu bilgisayarda saklanır. Sağ panelin iki genişliği vardır: normal ve dosya/görev ayrıntısı (geniş).

const PANEL_LIMITS = { side: [210, 460], ctx: [260, 560], ctxWide: [360, 1100] };

function applyPanelWidths() {
  const root = document.documentElement.style;
  for (const key of Object.keys(PANEL_LIMITS)) {
    const v = parseInt(localStorage.getItem('duo.w.' + key) || '', 10);
    const name = '--w-' + key.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
    if (v) root.setProperty(name, v + 'px'); else root.removeProperty(name);
  }
}

function wirePanelResize() {
  applyPanelWidths();
  const make = (panel, edge) => {
    const grip = document.createElement('div');
    grip.className = 'resizer ' + edge;
    grip.setAttribute('role', 'separator');
    grip.setAttribute('aria-orientation', 'vertical');
    panel.append(grip);
    const keyNow = () => (panel.id === 'side' ? 'side' : (document.body.classList.contains('ctx-wide') ? 'ctxWide' : 'ctx'));
    grip.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return;
      ev.preventDefault();
      const key = keyNow();
      const [min, max] = PANEL_LIMITS[key];
      const startX = ev.clientX; const startW = panel.getBoundingClientRect().width;
      let width = startW;
      try { grip.setPointerCapture(ev.pointerId); } catch { /* yakalanamazsa pencere dinleyicileri yeter */ }
      document.body.classList.add('resizing');
      const move = (e) => {
        const delta = (e.clientX - startX) * (edge === 'right' ? 1 : -1);
        // Ortadaki sohbet en az 380 piksel kalsın.
        const room = window.innerWidth - 380 - (panel.id === 'side' ? $('#ctx').offsetWidth : $('#side').offsetWidth);
        width = Math.round(Math.max(min, Math.min(startW + delta, max, Math.max(min, room))));
        panel.style.width = width + 'px';
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
        document.body.classList.remove('resizing');
        panel.style.width = '';
        if (width !== Math.round(startW)) localStorage.setItem('duo.w.' + key, String(width));
        applyPanelWidths();
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    });
    grip.addEventListener('dblclick', () => { localStorage.removeItem('duo.w.' + keyNow()); applyPanelWidths(); });
  };
  make($('#side'), 'right');
  make($('#ctx'), 'left');
}
