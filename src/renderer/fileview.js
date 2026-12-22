'use strict';
/* global A, $, el, btn, T, toast, ikili, baseName, showDetail, highlightLine, langOf, openMenu, refreshGit */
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

// Gözden geçirme notları: dosya -> [{ line, code, text }]. Satır numarasına tıklayınca not yazılır;
// "Claude'a gönder" notları yazı kutusuna derli toplu koyar.
const review = new Map();
function reviewNotes(file) { if (!review.has(file)) review.set(file, []); return review.get(file); }
function noteEditor(file, r, row, onChange) {
  const line = r.n || r.o;
  const notes = reviewNotes(file);
  const existing = notes.find((x) => x.line === line && x.kind === r.kind);
  const box = el('div', 'rnote');
  const input = el('textarea'); input.rows = 2; input.spellcheck = false; input.placeholder = T('Bu satır için Claude\'a not…'); input.setAttribute('aria-label', T('Satır notu'));
  input.value = existing ? existing.text : '';
  const save = () => {
    const text = input.value.trim();
    const i = notes.findIndex((x) => x.line === line && x.kind === r.kind);
    if (i !== -1) notes.splice(i, 1);
    if (text) notes.push({ line, kind: r.kind, code: r.text.trim().slice(0, 120), text });
    row.classList.toggle('noted', !!text);
    box.remove();
    onChange();
  };
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); save(); }
    if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); box.remove(); }
  });
  const acts = el('div', 'rnacts');
  acts.append(btn('ghost', T('Notu kaydet'), save), btn('ghost', T('Vazgeç'), () => box.remove()));
  box.append(input, acts);
  row.after(box);
  input.focus();
}

function codeView(rows, lang, isDiff, file, onChange) {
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
    if (file) {
      // Satır numarasına tıklayınca o satıra not düşülür.
      if (reviewNotes(file).some((x) => x.line === (r.n || r.o) && x.kind === r.kind)) row.classList.add('noted');
      for (const ln of row.querySelectorAll('.ln')) { ln.title = T('Bu satıra not ekle'); ln.addEventListener('click', () => { const open = row.nextElementSibling; if (open && open.classList.contains('rnote')) open.remove(); else noteEditor(file, r, row, onChange); }); }
    }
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
  // Gözden geçirme çubuğu: not sayısı, notları Claude'a gönderme, dosyayı son kayda döndürme.
  const rbar = el('div', 'fbar rbar');
  const sync = () => {
    rbar.textContent = '';
    const notes = reviewNotes(file);
    rbar.append(el('span', 'fnote', notes.length ? T('{0} not', notes.length) : T('Not eklemek için satır numarasına tıkla')), el('span', 'grow'));
    if (notes.length) {
      rbar.append(btn('ghost', T('Notları sil'), () => { review.set(file, []); openDiff(file); }));
      rbar.append(btn('primary', T('Claude\'a gönder'), () => {
        const lines = notes.slice().sort((a, b) => a.line - b.line).map((x) => `- ${T('satır {0}', x.line)}${x.code ? ' (`' + x.code.replace(/`/g, "'") + '`)' : ''}: ${x.text}`);
        const text = T('`{0}` dosyası için notlarım:', sp.dirs.filter((d) => d !== '…').concat(sp.name).join('/')) + '\n' + lines.join('\n');
        s.ta.value = (s.ta.value.trim() ? s.ta.value.replace(/\s+$/, '') + '\n\n' : '') + text;
        s.ta.dispatchEvent(new Event('input')); s.ta.focus();
        review.set(file, []);
        toast(T('Notlar yazı kutusuna eklendi.'));
        openDiff(file);
      }));
    }
    if (r.kind === 'diff') {
      const undo = btn('ghost deny', T('Dosyayı geri al'), () => openMenu(undo, [
        { head: T('Bu dosyadaki kaydedilmemiş değişiklikler silinsin mi?') },
        { label: T('Evet, son kayda döndür'), sub: T('Geri alınamaz'), danger: true, onClick: async () => {
          const res = await ikili.revertFile(s.sid, file);
          if (!res.ok) { toast(res.error || T('Geri alınamadı')); return; }
          toast(T('Dosya son kayda döndürüldü.'));
          refreshGit(s);
          openDiff(file);
        } },
        { label: T('Vazgeç'), onClick: () => {} },
      ], { alignRight: true }));
      rbar.append(undo);
    }
  };
  sync();
  box.append(rbar, codeView(rows, lang, r.kind === 'diff', file, sync));
  if (r.cut) box.append(el('div', 'dnote', T('Çok uzun; yalnız başı gösteriliyor.')));
}
