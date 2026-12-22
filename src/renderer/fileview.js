'use strict';
/* global A, $, el, btn, T, toast, ikili, baseName, showDetail, highlightLine, langOf */
// Sağ paneldeki dosya görünümü: satır numaralı, renklendirilmiş kod; git farkı varsa eklenen ve silinen satırlar.

// Yolu kısaltır: oturumun klasöründeyse ona göre, değilse son üç parça.
function shortPath(file, cwd) {
  const norm = (p) => String(p || '').replace(/\\/g, '/').replace(/\/+$/, '');
  const f = norm(file); const c = norm(cwd);
  let parts;
  if (c && f.toLowerCase().startsWith(c.toLowerCase() + '/')) parts = f.slice(c.length + 1).split('/');
  else { parts = f.split('/'); if (parts.length > 3) parts = ['…', ...parts.slice(-3)]; }
  return { dirs: parts.slice(0, -1), name: parts[parts.length - 1] };
}

// Birleşik fark metnini satır kayıtlarına çevirir.
function parseDiff(text) {
  const rows = [];
  let o = 0; let n = 0; let seen = false;
  for (const line of text.split('\n')) {
    if (/^(diff --git|index |--- |\+\+\+ |new file|deleted file|old mode|new mode|similarity|rename )/.test(line)) continue;
    const h = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)$/.exec(line);
    if (h) { o = +h[1]; n = +h[2]; if (seen || o > 1) rows.push({ kind: 'hunk', text: h[3] }); seen = true; continue; }
    if (!seen || line.startsWith('\\')) continue;
    if (line.startsWith('+')) rows.push({ kind: 'add', n: n++, text: line.slice(1) });
    else if (line.startsWith('-')) rows.push({ kind: 'del', o: o++, text: line.slice(1) });
    else rows.push({ kind: 'ctx', o: o++, n: n++, text: line.slice(1) });
  }
  while (rows.length && rows[rows.length - 1].kind === 'ctx' && !rows[rows.length - 1].text) rows.pop();
  return rows;
}

function codeView(rows, lang, isDiff) {
  const view = el('div', 'codeview' + (isDiff ? ' isdiff' : ''));
  const inner = el('div', 'cv');
  const max = rows.reduce((m, r) => Math.max(m, r.o || 0, r.n || 0), 1);
  view.style.setProperty('--lnw', (String(max).length + 1) + 'ch');
  for (const r of rows) {
    if (r.kind === 'hunk') { inner.append(el('div', 'cl hunk', '⋯' + (r.text ? '  ' + r.text : ''))); continue; }
    const row = el('div', 'cl ' + r.kind);
    if (isDiff) row.append(el('span', 'ln', r.o || ''), el('span', 'ln', r.n || ''), el('span', 'sg', r.kind === 'add' ? '+' : (r.kind === 'del' ? '−' : '')));
    else row.append(el('span', 'ln', r.n));
    const ct = el('span', 'ct');
    highlightLine(ct, r.text, lang);
    row.append(ct);
    inner.append(row);
  }
  view.append(inner);
  return view;
}

async function openDiff(file) {
  const s = A.sess.get(A.activeSid);
  if (!s) return;
  const box = showDetail(baseName(file), true);
  A.detail = { file };
  const sp = shortPath(file, s.cwd);
  const head = el('div', 'fhead');
  const crumb = el('div', 'fpath');
  crumb.title = file;
  for (const d of sp.dirs) crumb.append(el('span', 'fdir', d), el('span', 'fsep', '›'));
  crumb.append(el('span', 'fname', sp.name));
  const stats = el('span', 'fstats');
  head.append(crumb, stats);
  const bar = el('div', 'fbar');
  const note = el('span', 'fnote', T('Yükleniyor…'));
  bar.append(note, el('span', 'grow'),
    btn('ghost', T('Yolu kopyala'), () => navigator.clipboard.writeText(file).then(() => toast(T('Yol kopyalandı.')))),
    btn('ghost', T('Klasörde göster'), () => ikili.reveal(file)));
  box.append(head, bar);
  const r = await ikili.diff(s.sid, file);
  if (!A.detail || A.detail.file !== file) return;
  if (!r.ok) { note.textContent = ''; box.append(el('div', 'dnote bad', r.error || T('Fark alınamadı.'))); return; }
  const lang = langOf(file);
  let rows;
  if (r.kind === 'diff') {
    rows = parseDiff(r.text);
    const add = rows.filter((x) => x.kind === 'add').length; const del = rows.filter((x) => x.kind === 'del').length;
    if (add) stats.append(el('span', 'plus-n', '+' + add));
    if (del) stats.append(el('span', 'minus-n', '−' + del));
    note.textContent = T('Son kayda göre değişiklikler');
  } else {
    const lines = r.text.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n');
    rows = lines.map((text, i) => ({ kind: 'ctx', n: i + 1, text }));
    stats.append(el('span', 'fcount', T('{0} satır', lines.length)));
    note.textContent = T('Dosyanın tamamı');
    note.title = T('Git\'te karşılaştırılacak sürüm yok; dosyanın tamamı gösteriliyor.');
  }
  box.append(codeView(rows, lang, r.kind === 'diff'));
  if (r.cut) box.append(el('div', 'dnote', T('Çok uzun; yalnız başı gösteriliyor.')));
}
