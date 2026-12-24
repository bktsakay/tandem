'use strict';
/* global A, $, el, btn, T, icon, toast, locale, autoGrow */
// Sohbette gezinme: "en alta in" düğmesi, sohbet içinde arama (Ctrl+F), görsel önizleme ve yarım kalan iletinin korunması.

// İletilerin saati: bugünse yalnız saat, değilse gün ve ay ile.
function fmtClock(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const time = d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === new Date().toDateString()) return time;
  return d.toLocaleDateString(locale(), { day: 'numeric', month: 'short' }) + ' ' + time;
}

// ---------- taslak ----------
const draftKey = (s) => 'duo.draft.' + s.sid;
function saveDraft(s) {
  const v = s.ta.value;
  try { if (v.trim()) localStorage.setItem(draftKey(s), v.slice(0, 20000)); else localStorage.removeItem(draftKey(s)); } catch { /* yer yoksa geç */ }
}
function dropDraft(s) { try { localStorage.removeItem(draftKey(s)); } catch { /* geç */ } }

// ---------- arama ----------
// Türkçe büyük/küçük harf ayrımı yapmadan, uzunluğu bozmadan karşılaştırma.
const foldText = (t) => t.replace(/[İIı]/g, 'i').toLowerCase();
const findState = { s: null, ranges: [], idx: -1 };

function clearFindMarks() {
  if (window.CSS && CSS.highlights) { CSS.highlights.delete('find'); CSS.highlights.delete('findcur'); }
  findState.ranges = []; findState.idx = -1;
}
function showFindMatch(s, step) {
  const { ranges } = findState;
  const count = $('.findcount', s.pane);
  if (!ranges.length) { count.textContent = $('.findbar input', s.pane).value ? T('Sonuç yok') : ''; return; }
  findState.idx = (findState.idx + step + ranges.length) % ranges.length;
  const cur = ranges[findState.idx];
  CSS.highlights.set('findcur', new Highlight(cur));
  count.textContent = `${findState.idx + 1} / ${ranges.length}`;
  const chat = $('.chat', s.pane);
  const r = cur.getBoundingClientRect(); const box = chat.getBoundingClientRect();
  if (r.top < box.top + 60 || r.bottom > box.bottom - 60) chat.scrollTop += r.top - box.top - chat.clientHeight / 3;
}
function runFind(s, query) {
  clearFindMarks();
  findState.s = s;
  const q = foldText(query);
  if (!q || !(window.CSS && CSS.highlights)) { showFindMatch(s, 0); return; }
  const inner = $('.chat-inner', s.pane);
  const walker = document.createTreeWalker(inner, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement && n.parentElement.closest('.typing, .uacts, .copymsg, .codehead, .turnmeta, button') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  const ranges = [];
  let node;
  while ((node = walker.nextNode()) && ranges.length < 2000) {
    const text = foldText(node.nodeValue);
    let at = text.indexOf(q);
    while (at !== -1 && ranges.length < 2000) {
      const r = document.createRange();
      r.setStart(node, at); r.setEnd(node, at + q.length);
      if (r.getClientRects().length) ranges.push(r); // kapalı ayrıntıların içindekiler atlanır
      at = text.indexOf(q, at + q.length);
    }
  }
  findState.ranges = ranges;
  if (ranges.length) CSS.highlights.set('find', new Highlight(...ranges));
  findState.idx = -1;
  showFindMatch(s, 1);
}
function openFind(s) {
  const bar = $('.findbar', s.pane);
  bar.hidden = false;
  const input = $('input', bar);
  const picked = String(window.getSelection() || '').trim();
  if (picked && picked.length < 80 && !picked.includes('\n')) input.value = picked;
  input.focus(); input.select();
  runFind(s, input.value);
}
function closeFind(s) {
  const bar = $('.findbar', s.pane);
  if (bar.hidden) return false;
  bar.hidden = true;
  clearFindMarks();
  s.ta.focus();
  return true;
}

// ---------- görsel önizleme ----------
function openLightbox(src, alt, file) {
  let box = $('#lightbox');
  if (!box) {
    box = el('div', 'lightbox'); box.id = 'lightbox';
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
    box.append(el('img'));
    const close = btn('tool icon lbclose', null, () => closeLightbox());
    close.append(icon('close')); close.title = T('Kapat'); close.setAttribute('aria-label', T('Kapat'));
    box.append(close);
    box.addEventListener('click', (ev) => { if (ev.target.tagName !== 'IMG') closeLightbox(); });
    document.body.append(box);
  }
  const img = $('img', box);
  img.src = src; img.alt = alt || '';
  if (file) img.dataset.path = file; else delete img.dataset.path; // sağ tık menüsü asıl dosyayı bilsin
  box.hidden = false;
}
function closeLightbox() {
  const box = $('#lightbox');
  if (!box || box.hidden) return false;
  box.hidden = true;
  $('img', box).removeAttribute('src');
  return true;
}

// Görsele tıklayınca büyük önizleme (sohbet, ekler, araç sonuçları ve sağ paneldeki görev ayrıntısı).
document.addEventListener('click', (ev) => {
  const img = ev.target.closest && ev.target.closest('.thumbs img, .att img, img.mdimg, img.timg');
  if (img && img.src) openLightbox(img.src, img.alt, img.dataset.path);
});

// ---------- bölmeye bağlama ----------
function wireChatNav(s) {
  const stage = $('.stage', s.pane); const chat = $('.chat', s.pane);
  // En alta in: yukarı kaydırılınca görünür.
  const down = btn('tobottom', null, () => chat.scrollTo({ top: chat.scrollHeight, behavior: 'smooth' }));
  down.append(icon('arrowdown')); down.title = T('En alta in'); down.setAttribute('aria-label', T('En alta in'));
  down.hidden = true;
  stage.append(down);
  let raf = 0;
  chat.addEventListener('scroll', () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => { down.hidden = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 360; });
  }, { passive: true });

  // Arama çubuğu.
  const bar = el('div', 'findbar'); bar.hidden = true;
  const input = el('input'); input.type = 'text'; input.spellcheck = false; input.placeholder = T('Sohbette ara…'); input.setAttribute('aria-label', T('Sohbette ara'));
  const prev = btn('tool icon', null, () => showFindMatch(s, -1)); prev.append(icon('arrowdown')); prev.classList.add('flip'); prev.title = T('Önceki (Shift+Enter)'); prev.setAttribute('aria-label', T('Önceki'));
  const next = btn('tool icon', null, () => showFindMatch(s, 1)); next.append(icon('arrowdown')); next.title = T('Sonraki (Enter)'); next.setAttribute('aria-label', T('Sonraki'));
  const close = btn('tool icon', null, () => closeFind(s)); close.append(icon('close')); close.title = T('Kapat'); close.setAttribute('aria-label', T('Kapat'));
  bar.append(input, el('span', 'findcount'), prev, next, close);
  stage.append(bar);
  let timer = 0;
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => runFind(s, input.value), 120); });
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') { ev.preventDefault(); showFindMatch(s, ev.shiftKey ? -1 : 1); }
    if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); closeFind(s); }
  });

  // Taslak: yazılan ileti oturum değişse ya da uygulama kapansa da kalır.
  let dt = 0;
  s.ta.addEventListener('input', () => { clearTimeout(dt); dt = setTimeout(() => saveDraft(s), 300); });
  let draft = '';
  try { draft = localStorage.getItem(draftKey(s)) || ''; } catch { /* geç */ }
  if (draft && !s.ta.value) { s.ta.value = draft; autoGrow(s.ta); }
}
