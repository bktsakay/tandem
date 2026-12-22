'use strict';
/* global el, T, locale, pct */
// Kullanım geçmişi grafiği (kullanım penceresinde): son 7 günde 5 saatlik ve haftalık sınırın doluluk yüzdesi.
// İki ölçü de aynı birimde (%), tek eksende iki çizgi. Değerler gösterge satırında, imleçle ve tablo görünümünde de okunur.

const SVGNS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs) => { const n = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, v); return n; };

function usageChart(points) {
  const root = el('div', 'viz-root');
  const series = [
    { key: 'h5', name: T('5 saatlik oturum'), cls: 's1' },
    { key: 'd7', name: T('Haftalık'), cls: 's2' },
  ].filter((s) => points.some((p) => p[s.key] != null));
  root.append(el('div', 'viztitle', T('Son 7 gün')));
  if (points.length < 2 || !series.length) {
    root.append(el('div', 'viznote', T('Geçmiş birikiyor; grafik birkaç okumadan sonra görünür.')));
    return root;
  }
  const W = 472; const H = 168; const m = { l: 34, r: 12, t: 10, b: 22 };
  const now = Date.now(); const t0 = now - 7 * 864e5;
  const x = (t) => m.l + ((t - t0) / (now - t0)) * (W - m.l - m.r);
  const y = (v) => m.t + (1 - Math.max(0, Math.min(100, v)) / 100) * (H - m.t - m.b);
  const fmtTime = (t) => new Date(t).toLocaleString(locale(), { weekday: 'short', hour: '2-digit', minute: '2-digit' });

  // Gösterge: çizgi anahtarı + ad + son değer (kimlik yalnız renge bırakılmaz).
  const legend = el('div', 'vizlegend');
  for (const s of series) {
    const last = [...points].reverse().find((p) => p[s.key] != null);
    const item = el('span', 'vizkey');
    item.append(el('i', s.cls), el('b', '', pct(last[s.key])), el('span', '', s.name));
    legend.append(item);
  }
  root.append(legend);

  const wrap = el('div', 'vizplot');
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': T('Son 7 günde kullanım sınırlarının doluluk yüzdesi') });
  // Izgara ve eksen yazıları (geri planda, ince).
  for (const v of [0, 50, 100]) {
    svg.append(svgEl('line', { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), class: 'vizgrid' }));
    const tx = svgEl('text', { x: m.l - 6, y: y(v) + 3.5, class: 'vizaxis', 'text-anchor': 'end' }); tx.textContent = pct(v); svg.append(tx);
  }
  const day = new Date(t0); day.setHours(24, 0, 0, 0);
  for (let d = day.getTime(); d < now; d += 864e5) {
    const tx = svgEl('text', { x: x(d), y: H - 6, class: 'vizaxis', 'text-anchor': 'middle' });
    tx.textContent = new Date(d).toLocaleDateString(locale(), { weekday: 'short' });
    svg.append(tx);
  }
  // Çizgiler: 2 piksel, yuvarlak birleşim; son noktada yüzey halkalı işaret.
  for (const s of series) {
    const pts = points.filter((p) => p[s.key] != null && p.at >= t0);
    if (!pts.length) continue;
    svg.append(svgEl('path', { d: pts.map((p, i) => (i ? 'L' : 'M') + x(p.at).toFixed(1) + ' ' + y(p[s.key]).toFixed(1)).join(' '), class: 'vizline ' + s.cls }));
    const last = pts[pts.length - 1];
    svg.append(svgEl('circle', { cx: x(last.at), cy: y(last[s.key]), r: 4, class: 'vizdot ' + s.cls }));
  }
  // İmleç katmanı: dikey çizgi en yakın okumaya oturur, tek ipucu kutusu iki ölçüyü birlikte gösterir.
  const cross = svgEl('line', { y1: m.t, y2: H - m.b, class: 'vizcross', visibility: 'hidden' });
  const marks = series.map((s) => svgEl('circle', { r: 4, class: 'vizdot ' + s.cls, visibility: 'hidden' }));
  svg.append(cross, ...marks);
  const tip = el('div', 'viztip'); tip.hidden = true;
  const visible = points.filter((p) => p.at >= t0);
  const hit = svgEl('rect', { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b, fill: 'transparent' });
  const show = (ev) => {
    const box = svg.getBoundingClientRect();
    const px = ((ev.clientX - box.left) / box.width) * W;
    let best = null;
    for (const p of visible) if (!best || Math.abs(x(p.at) - px) < Math.abs(x(best.at) - px)) best = p;
    if (!best) return;
    const cx = x(best.at);
    cross.setAttribute('x1', cx); cross.setAttribute('x2', cx); cross.setAttribute('visibility', 'visible');
    tip.textContent = '';
    tip.append(el('div', 'tiptime', fmtTime(best.at)));
    series.forEach((s, i) => {
      const v = best[s.key];
      marks[i].setAttribute('visibility', v == null ? 'hidden' : 'visible');
      if (v == null) return;
      marks[i].setAttribute('cx', cx); marks[i].setAttribute('cy', y(v));
      const row = el('div', 'tiprow');
      row.append(el('i', s.cls), el('b', '', pct(v)), el('span', '', s.name));
      tip.append(row);
    });
    tip.hidden = false;
    const left = (cx / W) * box.width;
    tip.style.left = Math.max(0, Math.min(left + 10, box.width - tip.offsetWidth - 2)) + 'px';
  };
  const hide = () => { cross.setAttribute('visibility', 'hidden'); for (const k of marks) k.setAttribute('visibility', 'hidden'); tip.hidden = true; };
  hit.addEventListener('pointermove', show);
  hit.addEventListener('pointerleave', hide);
  svg.append(hit);
  wrap.append(svg, tip);
  root.append(wrap);

  // Tablo görünümü: aynı değerler, en yeni üstte.
  const details = el('details', 'viztable');
  details.append(el('summary', '', T('Tablo olarak göster')));
  const table = el('table');
  const head = el('tr'); head.append(el('th', '', T('Zaman')), ...series.map((s) => el('th', '', s.name)));
  table.append(head);
  for (const p of [...visible].reverse().slice(0, 60)) {
    const tr = el('tr'); tr.append(el('td', '', fmtTime(p.at)), ...series.map((s) => el('td', '', p[s.key] == null ? '–' : pct(p[s.key]))));
    table.append(tr);
  }
  details.append(table);
  root.append(details);
  return root;
}
