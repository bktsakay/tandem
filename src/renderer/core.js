'use strict';
/* global EN */
// Ortak durum ve yardımcılar. Diğer arayüz dosyaları `A` üzerinden konuşur.
const A = {
  accounts: {},          // id -> { label, configDir, color, isDefault }
  auth: {},              // id -> { loggedIn, email, plan, loading }
  usage: {},             // id -> get_usage özeti
  sess: new Map(),       // sid -> oturum
  closedGroups: new Set(['arch']),  // Arşiv bölümü kapalı başlar
  openers: [],           // "Şununla aç" seçenekleri
  activeSid: null,
  recents: [],
  homeDir: '',
  settings: { lang: 'tr', notify: false },
  query: '',             // sol çubuktaki oturum araması
  warned: {},            // hesap -> en son uyarılan kullanım eşiği (80 / 95)
};

const $ = (sel, root = document) => root.querySelector(sel);
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
const btn = (cls, text, onClick, title) => {
  const b = el('button', cls, text);
  b.type = 'button';
  if (title) b.title = title;
  if (onClick) b.addEventListener('click', onClick);
  return b;
};
// Oturumun görünen adı: verilmiş ad ya da klasör adı.
const sessName = (s) => s.title || s.autoTitle || baseName(s.cwd);
const baseName = (p) => (p || '').replace(/[\\/]+$/, '').split(/[\\/]/).pop() || p;

// ---------- dil ----------
// Metinler kodda Türkçe yazılır; İngilizce seçiliyse i18n.js'teki karşılığı kullanılır.
const T = (s, ...args) => {
  const en = A.settings.lang === 'en';
  const base = (en && typeof EN !== 'undefined' && EN[s]) || s;
  const text = args.length ? base.replace(/\{(\d)\}/g, (m, i) => (args[i] == null ? '' : args[i])) : base;
  // İngilizce çoğul: "3 file(s)" -> "3 files", "1 file(s)" -> "1 file", "2 search(es)" -> "2 searches".
  return en && text.includes('(') ? text.replace(/\b(\d[\d.,]*) ([A-Za-z-]+)\((e?s)\)/g, (m, n, w, suf) => `${n} ${w}${n === '1' ? '' : suf}`) : text;
};
// Bir sonraki çizimde çalıştırır; pencere başka pencerelerin arkasındaysa çizim karesi hiç gelmeyebilir,
// o zaman kısa bir süre sonra yine de çalışır (terminal ve giriş penceresi açılışı buna takılmasın).
const soon = (fn) => { let done = false; const go = () => { if (!done) { done = true; fn(); } }; requestAnimationFrame(go); setTimeout(go, 250); };
// Sunucudan gelen ileti (çoğunlukla hata): tam karşılığı yoksa bilinen bir önekle başlıyor mu diye bakılır
// ("Klasör bulunamadı: C:\\x" gibi); o zaman yalnız önek çevrilir.
let tePrefixes = null;
const TE = (msg) => {
  if (typeof msg !== 'string' || A.settings.lang !== 'en' || typeof EN === 'undefined') return msg;
  if (EN[msg]) return EN[msg];
  if (!tePrefixes) tePrefixes = Object.keys(EN).filter((k) => /(: | \()$/.test(k)).sort((a, b) => b.length - a.length);
  const pre = tePrefixes.find((k) => msg.startsWith(k));
  return pre ? EN[pre] + msg.slice(pre.length) : msg;
};
// Yüzde yazımı dile göre: Türkçede "%12", İngilizcede "12%".
const pct = (n) => (A.settings.lang === 'en' ? `${n}%` : `%${n}`);
// Sayfadaki sabit metinleri (index.html) çevirir.
function translateDom(root) {
  if (A.settings.lang !== 'en') return;
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walk.nextNode()) nodes.push(walk.currentNode);
  for (const n of nodes) { const k = n.nodeValue.trim(); if (k && EN[k]) n.nodeValue = n.nodeValue.replace(k, EN[k]); }
  for (const e of root.querySelectorAll('[title],[aria-label],[placeholder]')) {
    for (const at of ['title', 'aria-label', 'placeholder']) { const v = e.getAttribute(at); if (v && EN[v]) e.setAttribute(at, EN[v]); }
  }
}
const locale = () => (A.settings.lang === 'en' ? 'en-US' : 'tr-TR');

// ---------- simgeler ----------
const ICONS = {
  sidebar: '<rect x="3" y="4" width="14" height="12" rx="2.5"/><path d="M8 4v12"/>',
  panel: '<rect x="3" y="4" width="14" height="12" rx="2.5"/><path d="M12 4v12"/>',
  plus: '<path d="M10 4.5v11M4.5 10h11"/>',
  code: '<path d="M7 6.5 3.5 10 7 13.5M13 6.5l3.5 3.5-3.5 3.5M11.3 5l-2.6 10"/>',
  folder: '<path d="M3 6.2A1.7 1.7 0 0 1 4.7 4.5h3.2c.5 0 .9.2 1.2.5l1 1h5.2A1.7 1.7 0 0 1 17 7.7v6.6a1.7 1.7 0 0 1-1.7 1.7H4.7A1.7 1.7 0 0 1 3 14.3z"/>',
  monitor: '<rect x="3.5" y="4.5" width="13" height="8.5" rx="1.5"/><path d="M2.5 15.5h15"/>',
  branch: '<circle cx="6" cy="5" r="1.7"/><circle cx="6" cy="15" r="1.7"/><circle cx="14" cy="7" r="1.7"/><path d="M6 6.7v6.6M14 8.7c0 3-8 1.6-8 4.6"/>',
  remote: '<rect x="3" y="4.5" width="14" height="9" rx="1.5"/><path d="M7.5 16.5h5M10 13.5v3"/>',
  user: '<circle cx="10" cy="7.3" r="3"/><path d="M4.5 16c.6-2.7 2.8-4 5.5-4s4.9 1.3 5.5 4"/>',
  pin: '<path d="M12.2 3.5 16.5 7.8l-2.2.6-2.6 2.6.3 3.3-1.2 1.2-3-3-3.6 3.6M7.8 12.5 4.5 9.2l1.2-1.2 3.3.3 2.6-2.6.6-2.2"/>',
  book: '<path d="M4.5 4.5h4a2 2 0 0 1 1.5.7 2 2 0 0 1 1.5-.7h4v10.5h-4a2 2 0 0 0-1.5.7 2 2 0 0 0-1.5-.7h-4zM10 5.2v10.5"/>',
  brain: '<path d="M7.5 4.2a2.3 2.3 0 0 0-2.3 2.6 2.6 2.6 0 0 0-1 4.4 2.6 2.6 0 0 0 2.6 4 2.2 2.2 0 0 0 3.2-.4V5.6a2.2 2.2 0 0 0-2.5-1.4zM12.5 4.2a2.3 2.3 0 0 1 2.3 2.6 2.6 2.6 0 0 1 1 4.4 2.6 2.6 0 0 1-2.6 4 2.2 2.2 0 0 1-3.2-.4"/>',
  plug: '<path d="M7.5 3.5v3.2M12.5 3.5v3.2M5.5 6.7h9v2.6a4.5 4.5 0 0 1-9 0zM10 13.8v2.7"/>',
  dots: '<circle cx="5" cy="10" r=".9" fill="currentColor"/><circle cx="10" cy="10" r=".9" fill="currentColor"/><circle cx="15" cy="10" r=".9" fill="currentColor"/>',
  chev: '<path d="m5.5 8 4.5 4.5L14.5 8"/>',
  back: '<path d="M12 5.5 7.5 10l4.5 4.5"/>',
  up: '<path d="M10 15.5v-11M5.5 9 10 4.5 14.5 9"/>',
  close: '<path d="m5.5 5.5 9 9M14.5 5.5l-9 9"/>',
  bookmark: '<path d="M6 4h8a1 1 0 0 1 1 1v11l-5-3.2L5 16V5a1 1 0 0 1 1-1z"/>',
  chat: '<path d="M4.5 5.5A1.5 1.5 0 0 1 6 4h8a1.5 1.5 0 0 1 1.5 1.5v6A1.5 1.5 0 0 1 14 13H9.5L6 16v-3A1.5 1.5 0 0 1 4.5 11.5z"/>',
  split: '<rect x="3" y="4" width="14" height="12" rx="2"/><path d="M10 4v12"/>',
  arrowdown: '<path d="M10 4.5v11M5.5 11l4.5 4.5 4.5-4.5"/>',
  terminal: '<rect x="3" y="4.5" width="14" height="11" rx="2"/><path d="m6.5 8.3 2 1.7-2 1.7M10.5 12h3"/>',
  search: '<circle cx="9" cy="9" r="4.5"/><path d="m12.5 12.5 3.5 3.5"/>',
  task: '<rect x="3.5" y="4.5" width="13" height="11" rx="2"/><path d="m7 8.5 2 1.8-2 1.8M11 12.2h2.5"/>',
  gauge: '<path d="M4 13.5a6.5 6.5 0 1 1 12 0M10 11l3-3.5"/>',
  history: '<path d="M4 10a6 6 0 1 0 1.9-4.4M4 4.5v3h3M10 7v3.2l2.2 1.3"/>',
  gear: '<circle cx="10" cy="10" r="2.4"/><path d="M10 3.5v1.8M10 14.7v1.8M3.5 10h1.8M14.7 10h1.8M5.4 5.4l1.3 1.3M13.3 13.3l1.3 1.3M5.4 14.6l1.3-1.3M13.3 6.7l1.3-1.3"/>',
  globe: '<circle cx="10" cy="10" r="6.5"/><path d="M3.5 10h13M10 3.5c2 2 2 11 0 13M10 3.5c-2 2-2 11 0 13"/>',
  file: '<path d="M6 3.5h5l3.5 3.5v9a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-11.5a1 1 0 0 1 1-1zM11 3.5V7h3.5"/>',
  send: '<path d="M10 15.5v-11M5.5 9 10 4.5 14.5 9" stroke-width="1.9"/>',
  stop: '<rect x="6" y="6" width="8" height="8" rx="1.5" fill="currentColor" stroke="none"/>',
};
const icon = (name) => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 20 20'); svg.setAttribute('class', 'ic'); svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = ICONS[name] || '';
  return svg;
};
const fillIcons = (root) => { for (const n of root.querySelectorAll('[data-icon]')) { n.textContent = ''; n.append(icon(n.dataset.icon)); } };

// ---------- bildirim çubuğu ----------
let toastTimer = 0;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 3800);
}

// ---------- açılır menü ----------
// items: { label, sub, checked, danger, disabled, right, key, onClick, submenu } | { head } | 'hr'
// key: menü açıkken basılınca öğeyi çalıştıran tuş ('p', 'backspace'…). submenu: alt öğeleri döndüren işlev.
let menuKeys = {};
let menuAnchor = null; // menüyü açan düğme
let menuSkip = null;   // az önce kendi menüsünü kapatan düğme: aynı tıklama menüyü yeniden açmasın
function openMenu(anchor, items, opts = {}) {
  // Menüsü açık olan düğmeye yeniden tıklanınca menü kapanır (yeniden açılmaz).
  if (menuSkip && menuSkip === anchor) { menuSkip = null; return; }
  menuSkip = null;
  menuAnchor = anchor && anchor.nodeType === 1 ? anchor : null;
  const menu = $('#menu');
  menu.textContent = '';
  menuKeys = {};
  for (const it of items) {
    if (!it) continue;
    if (it === 'hr') { menu.append(el('hr')); continue; }
    if (it.head) { menu.append(el('div', 'mhead', it.head)); continue; }
    const run = () => {
      if (it.submenu) {
        const sub = typeof it.submenu === 'function' ? it.submenu() : it.submenu;
        Promise.resolve(sub).then((list) => openMenu(anchor, [{ label: '‹  ' + it.label, back: true, onClick: () => openMenu(anchor, items, opts) }, 'hr', ...list], opts));
        return;
      }
      closeMenu(); it.onClick();
    };
    const b = btn((it.danger ? 'danger' : '') + (it.back ? ' back' : ''), null, run);
    b.setAttribute('role', 'menuitem');
    if (it.disabled) b.disabled = true;
    if ('checked' in it) b.append(el('span', 'chk', it.checked ? '✓' : ''));
    const ml = el('span', 'ml', it.label);
    if (it.sub) ml.append(el('small', '', it.sub));
    b.append(ml);
    const keyText = it.key ? (it.key.length > 1 ? it.key[0].toUpperCase() + it.key.slice(1) : it.key.toUpperCase()) : '';
    const right = it.submenu ? ((it.right ? it.right + '   ' : '') + '›') : (it.right || keyText);
    if (right) b.append(el('span', 'mr', right));
    if (it.key && !it.disabled) menuKeys[it.key.toLowerCase()] = run;
    menu.append(b);
  }
  menu.hidden = false;
  // anchor bir öğe ya da imlecin konumu ({x, y}) olabilir (sağ tık menüsü).
  const r = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y - 6 };
  const mw = menu.offsetWidth; const mh = menu.offsetHeight;
  let left = opts.alignRight ? r.right - mw : r.left;
  left = Math.max(8, Math.min(left, window.innerWidth - mw - 8));
  let top = opts.up ? r.top - mh - 6 : r.bottom + 6;
  if (top < 8) top = r.bottom + 6;
  if (top + mh > window.innerHeight - 8) top = Math.max(8, r.top - mh - 6);
  menu.style.left = left + 'px'; menu.style.top = top + 'px';
  const first = menu.querySelector('button:not(:disabled)');
  if (first && !opts.noFocus) first.focus();
}
function closeMenu() { $('#menu').hidden = true; menuKeys = {}; menuAnchor = null; }
// Menü dışına basılınca menü kapanır. Basılan yer menüyü açan düğmeyse, ardından gelen tıklama menüyü yeniden açmaz.
function menuPointerDown(ev) {
  menuSkip = null;
  const menu = $('#menu');
  if (menu.hidden || menu.contains(ev.target)) return;
  const anchor = menuAnchor;
  closeMenu();
  if (anchor && anchor.contains(ev.target)) {
    menuSkip = anchor;
    setTimeout(() => { if (menuSkip === anchor) menuSkip = null; }, 1500);
  }
}
// Menü açıkken: ok tuşlarıyla gezinme ve öğelerin kısayol tuşları.
document.addEventListener('keydown', (ev) => {
  const menu = $('#menu');
  if (!menu || menu.hidden || ev.ctrlKey || ev.altKey || ev.metaKey) return;
  if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
    const list = [...menu.querySelectorAll('button:not(:disabled)')];
    const i = list.indexOf(document.activeElement);
    const next = list[(i + (ev.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length] || list[0];
    if (next) next.focus();
    ev.preventDefault(); ev.stopPropagation();
    return;
  }
  const run = menuKeys[ev.key.toLowerCase()];
  if (run) { ev.preventDefault(); ev.stopPropagation(); run(); }
}, true);

// ---------- kısa metin sorusu ----------
function askText(title, value, okLabel) {
  return new Promise((resolve) => {
    $('#askTitle').textContent = title;
    const input = $('#askInput');
    input.value = value || '';
    $('#askOk').textContent = okLabel || T('Kaydet');
    $('#ask').hidden = false;
    input.focus(); input.select();
    const done = (v) => { $('#ask').hidden = true; cleanup(); resolve(v); };
    const onKey = (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); done(input.value.trim() || null); } else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); done(null); } };
    const onOk = () => done(input.value.trim() || null);
    const onCancel = () => done(null);
    const cleanup = () => { input.removeEventListener('keydown', onKey); $('#askOk').removeEventListener('click', onOk); $('#askCancel').removeEventListener('click', onCancel); };
    input.addEventListener('keydown', onKey);
    $('#askOk').addEventListener('click', onOk);
    $('#askCancel').addEventListener('click', onCancel);
  });
}

// Sıfırlanma zamanını okunur biçimde yazar.
function fmtReset(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const now = new Date();
  const mins = Math.max(0, Math.round((d - now) / 60000));
  const left = mins < 60 ? T('{0} dk', mins) : (mins < 48 * 60 ? T('{0} sa {1} dk', Math.floor(mins / 60), mins % 60) : T('{0} gün', Math.round(mins / 1440)));
  const time = d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
  const when = d.toDateString() === now.toDateString() ? T('bugün {0}', time) : d.toLocaleString(locale(), { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  return T('Sıfırlanma: {0} ({1} sonra)', when, left);
}
// Bir hesabın en dolu sınırı (0-100) ve hangisi olduğu.
function usagePeak(u) {
  if (!u || !u.ok) return null;
  const all = [[T('5 saatlik'), u.five_hour], [T('haftalık'), u.seven_day], ['Opus', u.seven_day_opus], ['Sonnet', u.seven_day_sonnet]].filter((x) => x[1]);
  if (!all.length) return null;
  const top = all.reduce((a, b) => ((Number(b[1].utilization) || 0) > (Number(a[1].utilization) || 0) ? b : a));
  return { pct: Math.max(0, Math.min(100, Math.round(Number(top[1].utilization) || 0))), name: top[0], resets_at: top[1].resets_at };
}
