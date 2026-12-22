'use strict';
/* global Terminal, FitAddon, ikili, createChatView */
// Kabuk: solda oturumlar ve hesaplar, ortada sohbet, sağda ortam paneli.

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
const baseName = (p) => (p || '').replace(/[\\/]+$/, '').split(/[\\/]/).pop() || p;
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp)$/i;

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
  dots: '<circle cx="5" cy="10" r=".9" fill="currentColor"/><circle cx="10" cy="10" r=".9" fill="currentColor"/><circle cx="15" cy="10" r=".9" fill="currentColor"/>',
  chev: '<path d="m5.5 8 4.5 4.5L14.5 8"/>',
  right: '<path d="m8 5.5 4.5 4.5L8 14.5"/>',
  back: '<path d="M12 5.5 7.5 10l4.5 4.5"/>',
  up: '<path d="M10 15.5v-11M5.5 9 10 4.5 14.5 9"/>',
  close: '<path d="m5.5 5.5 9 9M14.5 5.5l-9 9"/>',
  task: '<rect x="3.5" y="4.5" width="13" height="11" rx="2"/><path d="m7 8.5 2 1.8-2 1.8M11 12.2h2.5"/>',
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

const MODES = [
  ['default', 'Her işlemde sor', 'Dosya değişikliği ve komutlardan önce izin ister'],
  ['acceptEdits', 'Düzenlemeleri kabul et', 'Dosya düzenlemeleri sorulmadan yapılır'],
  ['plan', 'Plan kipi', 'Önce plan yapar, değişiklik yapmaz'],
  ['auto', 'Otomatik', 'Güvenli işlemleri kendisi onaylar'],
];
const EFFORTS = { low: 'Düşük', medium: 'Orta', high: 'Yüksek', xhigh: 'Çok yüksek', max: 'En yüksek' };
const EFFORT_HINT = { low: 'En hızlı, en az düşünür', medium: 'Dengeli', high: 'Daha derin düşünür', xhigh: 'Zor işler için', max: 'En derin; en yavaş ve en çok kullanım' };
const modeName = (m) => (MODES.find((x) => x[0] === m) || [m, m])[1];

let accounts = {};            // a1/a2 -> { label, configDir }
const auth = {};              // a1/a2 -> { loggedIn, email, plan, loading }
const sess = new Map();       // sid -> oturum
const closedGroups = new Set();
let activeSid = null;
let recents = [];
let homeDir = '';
let openTaskId = null;        // sağ panelde açık arka plan görevi
let taskView = null;

// ---------- bildirim ----------
let toastTimer = 0;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 3800);
}

// ---------- açılır menü ----------
// items: { label, sub, checked, danger, onClick } | { head } | 'hr'
function openMenu(anchor, items, opts = {}) {
  const menu = $('#menu');
  menu.textContent = '';
  for (const it of items) {
    if (it === 'hr') { menu.append(el('hr')); continue; }
    if (it.head) { menu.append(el('div', 'mhead', it.head)); continue; }
    const b = btn(it.danger ? 'danger' : '', null, () => { closeMenu(); it.onClick(); });
    b.setAttribute('role', 'menuitem');
    if ('checked' in it) b.append(el('span', 'chk', it.checked ? '✓' : ''));
    const ml = el('span', 'ml', it.label);
    if (it.sub) ml.append(el('small', '', it.sub));
    b.append(ml);
    menu.append(b);
  }
  menu.hidden = false;
  const r = anchor.getBoundingClientRect();
  const mw = menu.offsetWidth; const mh = menu.offsetHeight;
  let left = opts.alignRight ? r.right - mw : r.left;
  left = Math.max(8, Math.min(left, window.innerWidth - mw - 8));
  let top = opts.up ? r.top - mh - 6 : r.bottom + 6;
  if (top < 8) top = r.bottom + 6;
  if (top + mh > window.innerHeight - 8) top = Math.max(8, r.top - mh - 6);
  menu.style.left = left + 'px'; menu.style.top = top + 'px';
  const first = menu.querySelector('button');
  if (first) first.focus();
}
function closeMenu() { $('#menu').hidden = true; }

// ---------- oturum ----------
function createSession(meta) {
  const { sid, account } = meta;
  const pane = $('#paneTpl').content.firstElementChild.cloneNode(true);
  pane.dataset.acc = account;
  pane.id = 'pane-' + sid;
  fillIcons(pane);
  $('#panes').appendChild(pane);
  const s = {
    sid, account, cwd: meta.cwd, pane, loaded: false, opened: false,
    st: { running: false, busy: false, model: null, mode: 'default', models: [], rc: { state: 'off', url: '', detail: '' }, perms: [], effort: meta.effort || null },
    ctxUse: null,
    atts: [], unread: false, rcBusy: false, git: {}, files: [], tasks: new Map(),
    ta: $('.composer textarea', pane), sendBtn: $('.send', pane), composer: $('.composer', pane), attsBox: $('.atts', pane),
  };
  s.view = createChatView($('.chat', pane), {
    answer: async (requestId, ans) => { const r = await ikili.answer(sid, requestId, ans); if (!r.ok) { toast(r.error || 'Yanıt gönderilemedi'); s.view.removePerm(requestId); } },
    login: () => openLogin(account),
    emptyTitle: () => 'Bugün ne yapalım?',
    emptyText: () => `${accounts[account].label} · ${s.cwd}`,
    onFile: (file) => { s.files = [file, ...s.files.filter((f) => f !== file)].slice(0, 40); if (sid === activeSid) renderCtx(); },
    onTask: (id, title) => { if (!s.tasks.has(id)) s.tasks.set(id, { id, title, status: 'run', events: [] }); if (sid === activeSid) renderCtx(); },
    onTaskDone: (id, bad) => { const t = s.tasks.get(id); if (t) { t.status = bad ? 'bad' : 'ok'; if (sid === activeSid) renderCtx(); } },
    onSub: (id, m) => {
      const t = s.tasks.get(id);
      if (!t) return;
      t.events.push(m);
      if (sid === activeSid && openTaskId === id && taskView) taskView.handle({ ...m, parent_tool_use_id: null });
    },
    onTurnEnd: (replay) => {
      for (const t of s.tasks.values()) if (t.status === 'run') t.status = 'ok';
      if (!replay) { refreshGit(s); refreshContext(s); }
    },
  });
  sess.set(sid, s);
  wireComposer(s);
  wireDrop(s);
  return s;
}

async function newSession(account, cwd) {
  const res = await ikili.newSession(account, cwd);
  if (!res.ok) { toast(res.error); return; }
  const s = createSession(res.session);
  s.loaded = true;
  recents = await ikili.recents();
  activate(s.sid);
}

async function closeSession(s) {
  await ikili.close(s.sid);
  for (const f of s.atts) if (f.url && f.url.startsWith('blob:')) URL.revokeObjectURL(f.url);
  s.pane.remove();
  sess.delete(s.sid);
  if (activeSid === s.sid) {
    activeSid = null;
    const next = [...sess.values()].find((x) => x.account === s.account) || [...sess.values()][0];
    if (next) activate(next.sid); else syncAll();
  } else syncAll();
}

async function resetSession(s, cwd) {
  const res = await ikili.reset(s.sid, cwd);
  if (!res.ok) { toast(res.error); return; }
  s.cwd = res.session.cwd;
  s.st = { ...s.st, running: false, busy: false, rc: { state: 'off', url: '', detail: '' }, perms: [] };
  s.files = []; s.tasks.clear(); s.git = {};
  s.view.clear();
  s.opened = false;
  if (s.sid === activeSid) closeTask();
  recents = await ikili.recents();
  syncAll();
  ensureOpen(s);
  refreshGit(s);
}

// CLI'ı arka planda hazırla (model listesi, izin kipi için).
async function ensureOpen(s) {
  if (s.opened || !auth[s.account] || !auth[s.account].loggedIn) return;
  s.opened = true;
  const res = await ikili.openSession(s.sid);
  if (res.ok) { s.st = res.state; syncFoot(s); if (s.sid === activeSid) renderCtx(); }
  else { s.opened = false; s.view.note(res.error, true); }
}

async function refreshGit(s) {
  s.git = await ikili.git(s.sid).catch(() => ({})) || {};
  syncFoot(s);
  if (s.sid === activeSid) renderCtx();
}

async function refreshContext(s) {
  const r = await ikili.context(s.sid).catch(() => null);
  s.ctxUse = r && r.ok ? r : null;
  if (s.sid === activeSid) renderCtx();
}

async function activate(sid) {
  const s = sess.get(sid);
  if (!s) return;
  activeSid = sid;
  s.unread = false;
  closeTask(true);
  ikili.setActive(sid);
  for (const x of sess.values()) x.pane.classList.toggle('active', x.sid === sid);
  syncAll();
  if (!s.loaded) {
    s.loaded = true;
    s.view.loadHistory(await ikili.history(sid));
    for (const p of s.st.perms) s.view.addPerm(p);
    renderCtx();
  }
  ensureOpen(s);
  refreshGit(s);
  refreshContext(s);
  s.view.scrollDown(true);
  s.ta.focus();
}

// ---------- görünümü eşitle ----------
function modelLabel(s) {
  const m = s.st.models.find((x) => x.value === s.st.model) || s.st.models.find((x) => x.value === 'default');
  if (m) return m.name.replace(/\s*\(recommended\)/i, '').replace(/^Default$/i, 'Varsayılan');
  return s.st.model || 'Model';
}

function syncFoot(s) {
  $('.f-folder .t', s.pane).textContent = baseName(s.cwd);
  const br = $('.f-branch', s.pane);
  br.hidden = !s.git.branch;
  $('.t', br).textContent = s.git.branch || '';
  $('.f-model .t', s.pane).textContent = modelLabel(s);
  $('.f-mode .t', s.pane).textContent = modeName(s.st.mode);
  $('.f-effort .t', s.pane).textContent = s.st.effort ? EFFORTS[s.st.effort] || s.st.effort : 'Efor: varsayılan';
}

function syncComposer(s) {
  const has = s.ta.value.trim().length > 0 || s.atts.length > 0;
  const stop = s.st.busy && !has;
  s.sendBtn.textContent = '';
  s.sendBtn.append(icon(stop ? 'stop' : 'send'));
  s.sendBtn.classList.toggle('stop', stop);
  s.sendBtn.title = stop ? 'Durdur (Esc)' : 'Gönder (Enter)';
  s.sendBtn.setAttribute('aria-label', stop ? 'Durdur' : 'Gönder');
  s.sendBtn.disabled = !stop && (!has || s.atts.some((x) => x.busy));
  s.ta.placeholder = s.st.busy ? 'Claude çalışırken de yazabilirsin; ileti sıraya girer' : 'Claude\'a yaz…';
  syncFoot(s);
}

function renderSide() {
  const box = $('#groups');
  box.textContent = '';
  let n = 0;
  for (const [aid, acc] of Object.entries(accounts)) {
    const g = el('div', 'group' + (closedGroups.has(aid) ? ' closed' : ''));
    g.style.setProperty('--gc', `var(--${aid})`);
    const head = el('div', 'ghead');
    const tg = btn('gtoggle', null, () => { if (closedGroups.has(aid)) closedGroups.delete(aid); else closedGroups.add(aid); renderSide(); });
    tg.setAttribute('aria-expanded', String(!closedGroups.has(aid)));
    tg.append(el('span', 'gdot'), acc.label, icon('chev'));
    const add = btn('add', null, () => openPicker({ mode: 'new', account: aid }), `${acc.label} için yeni oturum`);
    add.append(icon('plus')); add.setAttribute('aria-label', `${acc.label} için yeni oturum`);
    head.append(tg, el('span', 'grow'), add);
    g.append(head);
    const mine = [...sess.values()].filter((s) => s.account === aid);
    if (!mine.length) g.append(el('div', 'gempty', 'Oturum yok'));
    for (const s of mine) {
      n++;
      const row = btn('srow' + (s.sid === activeSid ? ' active' : ''), null, () => activate(s.sid));
      row.dataset.state = s.st.perms.length ? 'ask' : (s.st.busy ? 'busy' : (s.unread ? 'unread' : 'idle'));
      row.title = `${s.cwd}${n <= 9 ? `  (Ctrl+${n})` : ''}`;
      const more = el('span', 'more');
      more.append(icon('dots'));
      more.title = 'Oturum seçenekleri'; more.setAttribute('role', 'button'); more.setAttribute('aria-label', 'Oturum seçenekleri');
      more.addEventListener('click', (ev) => {
        ev.stopPropagation();
        openMenu(more, [
          { label: 'Yeni sohbet', sub: 'Bu klasörde sıfırdan başlar', onClick: () => resetSession(s) },
          { label: 'Klasörü değiştir', onClick: () => openPicker({ mode: 'change', sid: s.sid }) },
          { label: 'Klasörü aç', onClick: () => ikili.openFolder(s.cwd) },
          'hr',
          { label: 'Oturumu kapat', danger: true, onClick: () => closeSession(s) },
        ]);
      });
      row.append(icon('code'), el('span', 'nm', baseName(s.cwd)), el('span', 'st'), more);
      g.append(row);
    }
    box.append(g);
  }
}

// Sol alt: iki hesap, giriş / çıkış (CLI'ın kendi akışı).
function renderAccounts() {
  const box = $('#accounts');
  box.textContent = '';
  for (const [aid, acc] of Object.entries(accounts)) {
    const a = auth[aid] || { loading: true };
    const row = btn('acct' + (a.loggedIn ? '' : ' off'));
    row.style.setProperty('--gc', `var(--${aid})`);
    row.setAttribute('aria-haspopup', 'menu');
    const name = a.loggedIn ? (a.email ? a.email.split('@')[0] : 'Giriş yapıldı') : (a.loading ? 'Denetleniyor…' : 'Giriş yapılmadı');
    row.title = `${acc.label}${a.email ? ' — ' + a.email : ''}\nAyar klasörü: ${acc.configDir}`;
    const who = el('span', 'who');
    who.append(el('b', '', name), el('span', '', ' · ' + acc.label));
    row.append(el('span', 'avatar', a.loggedIn && a.email ? a.email[0].toUpperCase() : aid.slice(1)), who, icon('chev'));
    row.addEventListener('click', () => {
      const items = [{ head: a.loggedIn ? (a.email || acc.label) + (a.plan ? ` · ${a.plan}` : '') : `${acc.label} — giriş yapılmadı` }];
      if (a.loggedIn) {
        items.push({ label: 'Hesap değiştir', sub: 'Bu yuvaya başka bir hesapla gir', onClick: () => openLogin(aid) });
        items.push({ label: 'Çıkış yap', danger: true, onClick: async () => { const r = await ikili.logout(aid); if (!r.ok) toast(r.error || 'Çıkış yapılamadı'); refreshAuth(aid); } });
      } else {
        items.push({ label: 'Giriş yap', sub: 'Tarayıcıda açılır; Google ile devam edebilirsin', onClick: () => openLogin(aid) });
      }
      items.push('hr');
      items.push({ label: 'Kullanım ve sınırlar', sub: 'Kalan kullanım ve sıfırlanma zamanı', onClick: () => openUsage(aid) });
      items.push({ label: 'Hesap ayarları', sub: 'claude.ai ayarlar sayfası (tarayıcıda)', onClick: () => ikili.openExternal('https://claude.ai/settings/account') });
      items.push('hr', { label: 'Yeni oturum', onClick: () => openPicker({ mode: 'new', account: aid }) });
      openMenu(row, items, { up: true });
    });
    box.append(row);
  }
}

// ---------- sağ panel ----------
function crow(iconName, label, opts = {}) {
  const row = opts.onClick ? btn('crow', null, opts.onClick, opts.title) : el('div', 'crow');
  const lbl = el('span', 'lbl');
  if (label instanceof Node) lbl.append(label); else lbl.textContent = label;
  if (opts.sub) lbl.append(el('span', '', ' · ' + opts.sub));
  row.append(opts.dot ? el('span', 'tdot ' + opts.dot) : icon(iconName), lbl);
  if (opts.right) row.append(opts.right instanceof Node ? opts.right : el('span', 'right', opts.right));
  return row;
}

function renderCtx() {
  if (openTaskId) return; // görev ayrıntısı açık
  const body = $('#ctxBody');
  body.textContent = '';
  $('#ctxTitle').textContent = '';
  const s = sess.get(activeSid);
  if (!s) { body.append(el('div', 'ctx-none', 'Bir oturum seçince ortamı burada görünür.')); return; }
  const acc = accounts[s.account];
  const a = auth[s.account] || {};
  const sec = (title, right) => {
    const c = el('section', 'sec');
    const h = el('h2', '', title);
    if (right) h.append(el('small', '', right));
    c.append(h); body.append(c);
    return c;
  };

  // --- Ortam ---
  const c1 = sec('Ortam');
  c1.append(crow('monitor', 'Yerel'));
  c1.append(crow('folder', baseName(s.cwd), { sub: s.cwd, onClick: () => ikili.openFolder(s.cwd), title: 'Klasörü Dosya Gezgini\'nde aç' }));
  if (s.git.branch) c1.append(crow('branch', s.git.branch));
  c1.append(crow('user', acc.label, { sub: a.loggedIn ? (a.email || 'giriş yapıldı') : 'giriş yapılmadı' }));
  if (s.ctxUse) c1.append(crow('task', 'Bağlam', { right: `%${s.ctxUse.percentage} · ${Math.round(s.ctxUse.total / 1000).toLocaleString('tr-TR')} B / ${Math.round(s.ctxUse.max / 1000).toLocaleString('tr-TR')} B` }));
  const rc = s.st.rc || { state: 'off' };
  const on = rc.state === 'on';
  const sw = btn('switch', null, async () => {
    s.rcBusy = true; renderCtx();
    const r = await ikili.remoteControl(s.sid, !on);
    s.rcBusy = false;
    if (!r.ok) toast(r.error || 'Remote Control açılamadı');
    renderCtx();
  }, on ? 'Remote Control\'ü kapat' : 'Remote Control\'ü aç');
  sw.setAttribute('role', 'switch'); sw.setAttribute('aria-checked', String(on)); sw.setAttribute('aria-label', 'Remote Control');
  sw.disabled = s.rcBusy;
  c1.append(crow('remote', 'Remote Control', { right: sw }));
  if (s.rcBusy) c1.append(el('div', 'cnote', 'Bağlanıyor…'));
  if (on && rc.url) {
    c1.append(el('div', 'cnote mono', rc.url));
    const links = el('div', 'clinks');
    links.append(
      btn('ghost', 'Kopyala', () => navigator.clipboard.writeText(rc.url).then(() => toast('Bağlantı kopyalandı.'))),
      btn('ghost', 'Tarayıcıda aç', () => ikili.openExternal(rc.url)),
    );
    c1.append(links);
  } else if (on) c1.append(el('div', 'cnote', 'Açık: claude.ai/code ya da telefondaki Claude uygulamasından sürdürebilirsin.'));
  if (rc.state === 'failed' && rc.detail) c1.append(el('div', 'cnote bad', rc.detail));

  // --- Çıktılar: bu sohbette yazılan / düzenlenen dosyalar ---
  if (s.files.length) {
    const c2 = sec('Çıktılar');
    const show = s.showAllFiles ? s.files : s.files.slice(0, 5);
    for (const f of show) c2.append(crow('code', baseName(f), { onClick: () => ikili.reveal(f), title: f }));
    if (s.files.length > 5 && !s.showAllFiles) c2.append(btn('more-link', 'Daha fazla göster', () => { s.showAllFiles = true; renderCtx(); }));
  }

  // --- Değişiklikler (git) ---
  if (s.git.branch && (s.git.added || s.git.removed)) {
    const c3 = sec('Değişiklikler');
    const d = el('span', 'diff');
    d.append(el('span', 'plus-n', '+' + s.git.added.toLocaleString('tr-TR')), el('span', 'minus-n', '−' + s.git.removed.toLocaleString('tr-TR')));
    c3.append(crow('branch', d));
  }

  // --- Arka plan görevleri: alt ajanlar ---
  if (s.tasks.size) {
    const tasks = [...s.tasks.values()];
    const running = tasks.filter((t) => t.status === 'run');
    const c4 = sec('Arka plan görevleri', running.length ? `${running.length} çalışıyor` : '');
    const order = [...running, ...tasks.filter((t) => t.status !== 'run').reverse()].slice(0, s.showAllTasks ? 200 : 6);
    for (const t of order) {
      c4.append(crow('task', t.title, {
        dot: t.status, onClick: () => openTask(t.id), title: 'Görevin ayrıntısını aç',
        right: t.status === 'run' ? 'çalışıyor' : (t.status === 'bad' ? el('span', 'right fail', 'başarısız') : 'bitti'),
      }));
    }
    if (tasks.length > 6 && !s.showAllTasks) c4.append(btn('more-link', `Tümünü göster (${tasks.length})`, () => { s.showAllTasks = true; renderCtx(); }));
  }
}

// Bir arka plan görevinin (alt ajanın) yazışmasını sağ panelde açar.
function openTask(id) {
  const s = sess.get(activeSid);
  const t = s && s.tasks.get(id);
  if (!t) return;
  openTaskId = id;
  $('#ctxBody').hidden = true;
  const box = $('#ctxTask');
  box.textContent = ''; box.hidden = false;
  $('#ctxBack').hidden = false;
  $('#ctxTitle').textContent = t.title;
  taskView = createChatView(box, { answer: () => {}, emptyTitle: () => 'Henüz çıktı yok', emptyText: () => 'Görev çalıştıkça adımları burada görünür.' });
  for (const m of t.events) taskView.handle({ ...m, parent_tool_use_id: null }, true);
  taskView.scrollDown(true);
}
function closeTask(silent) {
  if (!openTaskId && $('#ctxTask').hidden) return;
  openTaskId = null; taskView = null;
  $('#ctxTask').hidden = true; $('#ctxTask').textContent = '';
  $('#ctxBody').hidden = false;
  $('#ctxBack').hidden = true;
  if (!silent) renderCtx();
}

function syncAll() {
  const s = sess.get(activeSid);
  document.body.dataset.acc = s ? s.account : 'a1';
  $('#welcome').hidden = sess.size > 0;
  const name = $('#titleName');
  name.textContent = '';
  if (s) name.append(baseName(s.cwd), el('i', '', '  ·  ' + accounts[s.account].label));
  else name.textContent = 'Claude Duo';
  $('#titlePath').textContent = s ? s.cwd : '';
  document.title = 'Claude Duo';
  for (const x of sess.values()) syncComposer(x);
  renderSide();
  renderAccounts();
  renderCtx();
}

async function refreshAuth(aid) {
  auth[aid] = { ...(auth[aid] || {}), loading: true };
  renderAccounts();
  auth[aid] = await ikili.authStatus(aid);
  syncAll();
  for (const s of sess.values()) if (s.account === aid && s.sid === activeSid) ensureOpen(s);
}

// ---------- giriş penceresi (CLI'ın kendi `claude auth login` akışı) ----------
const login = { term: null, fit: null, account: null };
function openLogin(aid) {
  login.account = aid;
  $('#loginTitle').textContent = `${accounts[aid].label} — giriş`;
  $('#login').hidden = false;
  if (!login.term) {
    login.term = new Terminal({
      fontFamily: '"Cascadia Mono", Consolas, "Courier New", monospace', fontSize: 12.5, lineHeight: 1.25, cursorBlink: true,
      theme: { background: '#191919', foreground: '#d6d6d6', cursor: '#d6d6d6', selectionBackground: '#4a5568' },
    });
    login.fit = new FitAddon.FitAddon();
    login.term.loadAddon(login.fit);
    login.term.open($('#loginTerm'));
    login.term.onData((d) => ikili.authWrite(d));
    login.term.onResize(({ cols, rows }) => ikili.authResize(cols, rows));
    login.term.attachCustomKeyEventHandler((ev) => {
      if (ev.type === 'keydown' && ev.ctrlKey && ev.key.toLowerCase() === 'v') return false; // yapıştırmayı tarayıcı yapar
      if (ev.type === 'keydown' && ev.ctrlKey && ev.key.toLowerCase() === 'c' && login.term.hasSelection()) { navigator.clipboard.writeText(login.term.getSelection()); return false; }
      return true;
    });
  }
  login.term.reset();
  requestAnimationFrame(async () => {
    try { login.fit.fit(); } catch { /* geç */ }
    const r = await ikili.login(aid, login.term.cols, login.term.rows);
    if (!r.ok) { toast(r.error); closeLogin(); return; }
    login.term.focus();
  });
}
function closeLogin(cancel = true) {
  if ($('#login').hidden) return;
  $('#login').hidden = true;
  if (cancel) ikili.loginCancel();
  const aid = login.account;
  login.account = null;
  if (aid) refreshAuth(aid);
}

// ---------- kullanım penceresi ----------
function fmtReset(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const now = new Date();
  const mins = Math.max(0, Math.round((d - now) / 60000));
  const left = mins < 60 ? `${mins} dk` : (mins < 48 * 60 ? `${Math.floor(mins / 60)} sa ${mins % 60} dk` : `${Math.round(mins / 1440)} gün`);
  const sameDay = d.toDateString() === now.toDateString();
  const when = sameDay ? `bugün ${d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}` : d.toLocaleString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  return `Sıfırlanma: ${when} (${left} sonra)`;
}
function meter(title, x) {
  const used = Math.max(0, Math.min(100, Math.round(Number(x.utilization) || 0)));
  const m = el('div', 'meter');
  const top = el('div', 'mtop');
  top.append(el('b', '', title), el('span', '', `%${used} kullanıldı · %${100 - used} kaldı`));
  const track = el('div', 'track');
  const fill = el('div', 'fill' + (used >= 100 ? ' full' : (used >= 80 ? ' warn' : '')));
  fill.style.width = used + '%';
  track.append(fill);
  track.setAttribute('role', 'progressbar'); track.setAttribute('aria-valuenow', String(used)); track.setAttribute('aria-valuemin', '0'); track.setAttribute('aria-valuemax', '100'); track.setAttribute('aria-label', title);
  m.append(top, track);
  const r = fmtReset(x.resets_at);
  if (r) m.append(el('div', 'mreset', r));
  return m;
}
async function openUsage(aid) {
  const body = $('#usageBody');
  $('#usageTitle').textContent = `${accounts[aid].label} — kullanım ve sınırlar`;
  body.textContent = '';
  body.append(el('div', 'plan', 'Claude Code\'dan okunuyor…'));
  $('#usage').hidden = false;
  const u = await ikili.usage(aid);
  if ($('#usage').hidden) return;
  body.textContent = '';
  if (!u.ok) { body.append(el('div', 'err', u.error || 'Kullanım bilgisi alınamadı.')); return; }
  const a = auth[aid] || {};
  const plan = el('div', 'plan');
  plan.append(a.email ? a.email + ' · ' : '', 'Plan: ', el('b', '', u.plan || 'bilinmiyor'));
  body.append(plan);
  if (!u.available || (!u.five_hour && !u.seven_day)) { body.append(el('div', 'plan', 'Bu hesap için sınır bilgisi yok (giriş yapılmamış olabilir ya da plan sınır bildirmiyor).')); return; }
  if (u.five_hour) body.append(meter('5 saatlik oturum', u.five_hour));
  if (u.seven_day) body.append(meter('Haftalık (tüm modeller)', u.seven_day));
  if (u.seven_day_opus) body.append(meter('Haftalık — Opus', u.seven_day_opus));
  if (u.seven_day_sonnet) body.append(meter('Haftalık — Sonnet', u.seven_day_sonnet));
  if (u.extra && u.extra.enabled) body.append(meter('Ek kullanım (aylık)', { utilization: u.extra.utilization }));
}
function closeUsage() { $('#usage').hidden = true; }

// ---------- klasör seçimi ----------
// Önce Windows'un kendi klasör penceresi açılır; açılamazsa uygulamanın penceresine düşülür.
let picking = false;
async function openPicker(opts) {
  if (picking) return;
  const cur = sess.get(opts.sid || activeSid);
  const title = opts.mode === 'new' ? `${accounts[opts.account].label} için proje klasörünü seç` : `${baseName(cur.cwd)} yerine yeni klasör seç`;
  picking = true;
  toast('Klasör penceresi açılıyor…');
  const res = await ikili.pick(title, (opts.mode === 'change' && cur ? cur.cwd : recents[0]) || homeDir);
  picking = false;
  $('#toast').hidden = true;
  if (!res.ok) { openPickerFallback(opts); return; }
  if (!res.path) return; // iptal
  if (opts.mode === 'new') newSession(opts.account, res.path);
  else { const s = sess.get(opts.sid); if (s) resetSession(s, res.path); }
}
// "Yeni oturum": önce hesap sorulur.
function startNewSession(anchor) {
  openMenu(anchor, [{ head: 'Hangi hesapla?' }, ...Object.entries(accounts).map(([aid, acc]) => ({
    label: acc.label, sub: auth[aid] && auth[aid].loggedIn ? (auth[aid].email || 'giriş yapıldı') : 'giriş yapılmadı',
    onClick: () => openPicker({ mode: 'new', account: aid }),
  }))]);
}

const picker = { mode: 'new', account: 'a1', sid: null, dir: '', parent: null };
async function pickerGo(dir) {
  const res = await ikili.ls(dir);
  if (res.error) { toast(res.error); return; }
  picker.dir = res.dir; picker.parent = res.parent;
  $('#pickerPath').value = res.dir;
  $('#pickerSel').textContent = res.dir || 'Bir sürücü seç';
  $('#pickerOk').disabled = !res.dir;
  $('#pickerUp').disabled = res.parent === null;
  const list = $('#pickerList');
  list.textContent = ''; list.scrollTop = 0;
  if (!res.dirs.length) list.append(el('div', 'none', res.denied ? 'Bu klasör okunamıyor.' : 'Alt klasör yok.'));
  for (const d of res.dirs) {
    const b = btn('', null, () => pickerGo(d.path), d.path);
    b.append(icon('folder'), el('span', '', d.name));
    list.append(b);
  }
}
function pickerAccount(aid) {
  picker.account = aid;
  for (const b of $('#pickerAcc').children) b.setAttribute('aria-checked', String(b.dataset.acc === aid));
}
function openPickerFallback(opts) {
  Object.assign(picker, { mode: 'new', sid: null }, opts);
  const cur = sess.get(picker.sid || activeSid);
  if (picker.mode === 'change') picker.account = cur.account;
  $('#pickerTitle').textContent = picker.mode === 'new' ? 'Yeni oturum: proje klasörünü seç' : `${baseName(cur.cwd)} yerine yeni klasör seç`;
  $('#pickerOk').textContent = picker.mode === 'new' ? 'Bu klasörde başlat' : 'Bu klasöre geç';
  $('#pickerAcc').hidden = picker.mode !== 'new';
  pickerAccount(picker.account);
  const side = $('#pickerSide');
  side.textContent = '';
  const link = (label, dir, title) => side.append(btn('', label, () => pickerGo(dir), title || dir));
  if (recents.length) { side.append(el('div', 'mhead', 'Son kullanılanlar')); recents.forEach((d) => link(baseName(d), d)); }
  side.append(el('div', 'mhead', 'Yerler'));
  link('Ana klasör', homeDir);
  link('Sürücüler', '', 'Bu bilgisayardaki sürücüler');
  $('#picker').hidden = false;
  pickerGo((picker.mode === 'change' && cur ? cur.cwd : recents[0]) || homeDir).then(() => $('#pickerPath').focus());
}
function closePicker() {
  $('#picker').hidden = true;
  const s = sess.get(activeSid);
  if (s) s.ta.focus();
}
function wirePicker() {
  const seg = $('#pickerAcc');
  for (const [aid, acc] of Object.entries(accounts)) {
    const b = btn('', acc.label, () => pickerAccount(aid));
    b.dataset.acc = aid; b.setAttribute('role', 'radio'); b.style.setProperty('--gc', `var(--${aid})`);
    seg.append(b);
  }
  $('#pickerClose').addEventListener('click', closePicker);
  $('#pickerCancel').addEventListener('click', closePicker);
  $('#pickerUp').addEventListener('click', () => { if (picker.parent !== null) pickerGo(picker.parent); });
  $('#pickerOk').addEventListener('click', () => {
    if (!picker.dir) return;
    const dir = picker.dir;
    closePicker();
    if (picker.mode === 'new') newSession(picker.account, dir);
    else { const s = sess.get(picker.sid); if (s) resetSession(s, dir); }
  });
  $('#pickerPath').addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') { ev.preventDefault(); pickerGo($('#pickerPath').value.trim().replace(/^"|"$/g, '')); }
  });
  $('#picker').addEventListener('mousedown', (ev) => { if (ev.target === $('#picker')) closePicker(); });
}

// ---------- yazı kutusu ----------
function autoGrow(ta) {
  ta.style.height = 'auto';
  ta.style.height = Math.min(ta.scrollHeight, 240) + 'px';
  ta.style.overflowY = ta.scrollHeight > 240 ? 'auto' : 'hidden';
}

function wireComposer(s) {
  const ta = s.ta;
  const pane = s.pane;
  ta.addEventListener('input', () => { autoGrow(ta); syncComposer(s); });
  ta.addEventListener('keydown', (ev) => {
    if (ev.isComposing || ev.keyCode === 229) return; // IME birleştirmesi sürüyor
    if (ev.key === 'Escape') { if (s.st.busy) { ev.preventDefault(); ikili.interrupt(s.sid); } return; }
    if (ev.key === 'Enter' && !ev.shiftKey && !ev.altKey) { ev.preventDefault(); submit(s); }
  });
  ta.addEventListener('paste', (ev) => onPaste(s, ev));
  s.sendBtn.addEventListener('click', () => {
    if (s.sendBtn.classList.contains('stop')) ikili.interrupt(s.sid); else submit(s);
    ta.focus();
  });
  const pick = $('.filepick', pane);
  $('.plus', pane).addEventListener('click', () => pick.click());
  pick.addEventListener('change', async () => { for (const f of [...pick.files]) await addFile(s, f); pick.value = ''; ta.focus(); });
  $('.f-folder', pane).addEventListener('click', () => ikili.openFolder(s.cwd));
  // Model ve izin kipi yazı kutusunun altından seçilir.
  $('.f-model', pane).addEventListener('click', (ev) => {
    if (!s.st.models.length) { toast(auth[s.account] && auth[s.account].loggedIn ? 'Modeller yükleniyor…' : 'Önce bu hesapla giriş yap.'); ensureOpen(s); return; }
    const cur = s.st.models.find((m) => m.value === s.st.model) ? s.st.model : 'default';
    openMenu(ev.currentTarget, [{ head: 'Model' }, ...s.st.models.map((m) => ({
      label: m.name, sub: (m.desc || '').split(' · ').slice(0, 2).join(' · '), checked: m.value === cur,
      onClick: async () => { const r = await ikili.setModel(s.sid, m.value); if (!r.ok) toast(r.error || 'Model değiştirilemedi'); },
    }))], { up: true, alignRight: true });
  });
  $('.f-effort', pane).addEventListener('click', (ev) => {
    const cur = s.st.models.find((m) => m.value === s.st.model) || s.st.models.find((m) => m.value === 'default');
    const levels = cur && cur.efforts && cur.efforts.length ? cur.efforts : Object.keys(EFFORTS);
    const pick = async (v) => {
      const r = await ikili.setEffort(s.sid, v);
      if (!r.ok) { toast(r.error || 'Efor değiştirilemedi'); return; }
      s.st.effort = v; syncFoot(s);
      if (r.pending) toast('Efor, Claude şu anki işi bitirince uygulanacak.');
    };
    openMenu(ev.currentTarget, [{ head: 'Efor' }, { label: 'Varsayılan', sub: 'Claude Code\'un kendi ayarı', checked: !s.st.effort, onClick: () => pick(null) },
      ...levels.map((v) => ({ label: EFFORTS[v] || v, sub: EFFORT_HINT[v], checked: s.st.effort === v, onClick: () => pick(v) }))], { up: true, alignRight: true });
  });
  $('.f-mode', pane).addEventListener('click', (ev) => {
    openMenu(ev.currentTarget, [{ head: 'İzinler' }, ...MODES.map(([v, label, sub]) => ({
      label, sub, checked: v === s.st.mode,
      onClick: async () => { const r = await ikili.setMode(s.sid, v); if (!r.ok) toast(r.error || 'Kip değiştirilemedi'); },
    }))], { up: true, alignRight: true });
  });
}

let sending = false;
async function submit(s) {
  if (sending) return;
  if (s.atts.some((x) => x.busy)) { toast('Ek kaydediliyor, bir an bekle…'); return; }
  const text = s.ta.value.replace(/\r\n?/g, '\n').replace(/\s+$/, '');
  const files = s.atts.filter((x) => x.path).map((x) => x.path);
  if (!text.trim() && !files.length) return;
  sending = true;
  try {
    // Metin tek bir ileti olarak gider (çok satırlı metin bölünmez); görseller
    // iletinin içine gömülür, diğer dosyalar yol olarak eklenir.
    const res = await ikili.send(s.sid, text, files);
    if (!res.ok) { toast(res.error || 'Gönderilemedi'); return; }
    s.view.addUser(text, files);
    s.view.setTyping(true, 'Claude çalışıyor…');
    s.st.busy = true; s.opened = true;
    s.ta.value = '';
    for (const f of s.atts) if (f.url && f.url.startsWith('blob:')) URL.revokeObjectURL(f.url);
    s.atts = [];
    renderAtts(s);
    autoGrow(s.ta);
  } finally {
    sending = false;
    syncComposer(s);
    renderSide();
  }
}

// ---------- ekler ----------
function renderAtts(s) {
  s.attsBox.textContent = '';
  s.attsBox.hidden = s.atts.length === 0;
  for (const f of s.atts) {
    const box = el('div', 'att' + (f.busy ? ' busy' : ''));
    box.title = f.path || f.name;
    if (f.url) { const img = el('img'); img.src = f.url; img.alt = f.name; box.append(img); }
    else box.append(el('span', 'fname', f.name));
    const rm = btn('rm', '✕', () => {
      s.atts = s.atts.filter((x) => x !== f);
      if (f.path) ikili.removeFile(f.path);
      if (f.url && f.url.startsWith('blob:')) URL.revokeObjectURL(f.url);
      renderAtts(s); syncComposer(s); s.ta.focus();
    }, 'Kaldır');
    rm.setAttribute('aria-label', `${f.name} ekini kaldır`);
    box.append(rm);
    s.attsBox.append(box);
  }
}

async function toPngBytes(blob) {
  if (blob.type === 'image/png') return new Uint8Array(await blob.arrayBuffer());
  const bmp = await createImageBitmap(blob);
  const canvas = new OffscreenCanvas(bmp.width, bmp.height);
  canvas.getContext('2d').drawImage(bmp, 0, 0);
  const out = await canvas.convertToBlob({ type: 'image/png' });
  return new Uint8Array(await out.arrayBuffer());
}

async function addFile(s, file) {
  // Her ek geçici klasöre kaydedilir (görseller PNG olarak); Claude'a oradan gider.
  const isImage = file.type.startsWith('image/') || IMAGE_EXT.test(file.name);
  if (file.size > 40 * 1024 * 1024) { toast('Dosya çok büyük (40 MB sınırı).'); return; }
  const att = { name: file.name || 'görsel.png', path: null, url: isImage ? URL.createObjectURL(file) : null, busy: true };
  s.atts.push(att);
  renderAtts(s); syncComposer(s);
  try {
    const res = isImage ? await ikili.saveImage(await toPngBytes(file)) : await ikili.saveFile(file.name, await file.arrayBuffer());
    if (!res.ok) throw new Error(res.error);
    att.path = res.path; att.busy = false;
  } catch (e) {
    s.atts = s.atts.filter((x) => x !== att);
    toast('Dosya kaydedilemedi: ' + (e && e.message ? e.message : e));
  }
  renderAtts(s); syncComposer(s);
}

async function onPaste(s, ev) {
  const cd = ev.clipboardData;
  if (!cd) return;
  if ((cd.getData('text/plain') || '').length > 0) return; // düz metin: tarayıcı kendisi yapıştırsın
  const files = [...cd.files];
  if (!files.length) return;
  ev.preventDefault();
  for (const f of files) await addFile(s, f);
}

function wireDrop(s) {
  const veil = $('.dropveil', s.pane);
  let depth = 0;
  const hasFiles = (ev) => ev.dataTransfer && [...ev.dataTransfer.types].includes('Files');
  s.pane.addEventListener('dragenter', (ev) => { if (!hasFiles(ev)) return; ev.preventDefault(); depth++; veil.hidden = false; });
  s.pane.addEventListener('dragover', (ev) => { if (!hasFiles(ev)) return; ev.preventDefault(); ev.dataTransfer.dropEffect = 'copy'; });
  s.pane.addEventListener('dragleave', (ev) => { if (!hasFiles(ev)) return; depth = Math.max(0, depth - 1); if (!depth) veil.hidden = true; });
  s.pane.addEventListener('drop', async (ev) => {
    if (!hasFiles(ev)) return;
    ev.preventDefault(); depth = 0; veil.hidden = true;
    for (const f of [...ev.dataTransfer.files]) await addFile(s, f);
    s.ta.focus();
  });
}

// ---------- başlangıç ----------
function setSide(show) { document.body.classList.toggle('no-side', !show); $('#sideShow').hidden = show; }
function setCtx(show) {
  if (window.innerWidth <= 1100) document.body.classList.toggle('force-ctx', show);
  else document.body.classList.toggle('no-ctx', !show);
  $('#ctxShow').hidden = show;
}

async function main() {
  fillIcons(document);
  const init = await ikili.init();
  accounts = init.accounts;
  recents = init.recents;
  homeDir = init.home;

  for (const meta of init.sessions) createSession(meta);
  wirePicker();

  const wb = $('#welcomeBtns');
  for (const [aid, acc] of Object.entries(accounts)) {
    const b = btn('wbtn', null, () => openPicker({ mode: 'new', account: aid }));
    b.style.setProperty('--gc', `var(--${aid})`);
    b.append(el('b', '', acc.label), el('small', '', acc.configDir));
    wb.append(b);
  }

  ikili.on('ev', ({ id, m }) => {
    const s = sess.get(id);
    if (!s || !s.loaded) return; // yüklenmemişse geçmişten gelecek
    s.view.handle(m);
    if (m.type === 'result' && id !== activeSid) { s.unread = true; renderSide(); }
  });
  ikili.on('state', ({ id, s: st }) => {
    const s = sess.get(id);
    if (!s) return;
    const was = s.st;
    s.st = st;
    if (!st.busy) s.view.setTyping(false);
    syncComposer(s);
    if (was.busy !== st.busy || was.perms.length !== st.perms.length) renderSide();
    if (id === activeSid) renderCtx();
  });
  ikili.on('perm', ({ id, p }) => {
    const s = sess.get(id);
    if (!s) return;
    s.st.perms = [...s.st.perms.filter((x) => x.request_id !== p.request_id), p];
    if (s.loaded) s.view.addPerm(p);
    renderSide();
  });
  ikili.on('permdone', ({ id, request_id: rid }) => {
    const s = sess.get(id);
    if (!s) return;
    s.st.perms = s.st.perms.filter((x) => x.request_id !== rid);
    s.view.removePerm(rid);
    if (s.st.busy) s.view.setTyping(true, 'Claude çalışıyor…');
    renderSide();
  });
  ikili.on('exit', ({ id, code, stderr }) => {
    const s = sess.get(id);
    if (!s) return;
    s.opened = false;
    s.view.setTyping(false);
    if (code) s.view.note(`Claude beklenmedik biçimde kapandı (kod ${code}).${stderr ? ' ' + stderr.split('\n').pop() : ''} Yeni iletide yeniden başlar.`, true);
  });
  ikili.on('note', ({ id, text }) => { const s = sess.get(id); if (s) s.view.note(text); });
  ikili.on('reset-account', ({ account }) => { for (const s of sess.values()) if (s.account === account) s.opened = false; });
  ikili.on('auth-out', ({ d }) => { if (login.term) login.term.write(d); });
  ikili.on('auth-exit', ({ account, code }) => {
    if (login.account === account) {
      if (code === 0) { closeLogin(false); toast(`${accounts[account].label}: giriş tamamlandı.`); }
      else if (login.term) login.term.write('\r\n\x1b[33mGiriş tamamlanmadı. Pencereyi kapatıp yeniden deneyebilirsin.\x1b[0m\r\n');
    }
    refreshAuth(account);
  });
  ikili.on('lost', ({ replaced }) => {
    if (replaced) {
      $('#lostTitle').textContent = 'Başka pencerede açıldı';
      $('#lostText').textContent = 'Claude Duo başka bir pencerede açık. Bu pencereyi kapatabilirsin.';
    }
    $('#lost').hidden = false;
  });
  ikili.on('hello', ({ states }) => {
    for (const s of sess.values()) if (states[s.sid]) { s.st = states[s.sid]; s.opened = true; }
    const first = sess.get(init.active) || [...sess.values()][0];
    if (first) activate(first.sid); else syncAll();
  });

  $('#newBtn').addEventListener('click', (ev) => startNewSession(ev.currentTarget));
  $('#newBtnTop').addEventListener('click', (ev) => startNewSession(ev.currentTarget));
  $('#usageClose').addEventListener('click', closeUsage);
  $('#usage').addEventListener('mousedown', (ev) => { if (ev.target === $('#usage')) closeUsage(); });
  $('#usagePage').addEventListener('click', () => ikili.openExternal('https://claude.ai/settings/usage'));
  $('#usageAccount').addEventListener('click', () => ikili.openExternal('https://claude.ai/settings/account'));
  $('#sideToggle').addEventListener('click', () => setSide(false));
  $('#sideShow').addEventListener('click', () => setSide(true));
  $('#ctxToggle').addEventListener('click', () => setCtx(false));
  $('#ctxShow').addEventListener('click', () => setCtx(true));
  $('#ctxBack').addEventListener('click', () => closeTask());
  $('#loginClose').addEventListener('click', () => closeLogin());
  $('#loginDone').addEventListener('click', () => closeLogin());
  document.addEventListener('mousedown', (ev) => { if (!$('#menu').hidden && !$('#menu').contains(ev.target)) closeMenu(); });
  // Sohbetteki bağlantılar varsayılan tarayıcıda açılır.
  document.addEventListener('click', (ev) => {
    const a = ev.target.closest && ev.target.closest('a[data-ext]');
    if (a) { ev.preventDefault(); ikili.openExternal(a.href); }
  });
  window.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && !$('#menu').hidden) { closeMenu(); ev.preventDefault(); ev.stopPropagation(); return; }
    if (ev.key === 'Escape' && !$('#usage').hidden) { closeUsage(); ev.preventDefault(); ev.stopPropagation(); return; }
    if (ev.key === 'Escape' && !$('#picker').hidden) { closePicker(); ev.preventDefault(); ev.stopPropagation(); return; }
    if (ev.ctrlKey && !ev.shiftKey && !ev.altKey && /^[1-9]$/.test(ev.key) && $('#login').hidden) {
      const order = Object.keys(accounts).flatMap((aid) => [...sess.values()].filter((s) => s.account === aid));
      const s = order[Number(ev.key) - 1];
      ev.preventDefault(); ev.stopPropagation();
      if (s) activate(s.sid);
    }
  }, true);
  window.addEventListener('resize', closeMenu);
  // Pencereye bölme dışında bırakılan dosya sayfayı değiştirmesin.
  window.addEventListener('dragover', (ev) => ev.preventDefault());
  window.addEventListener('drop', (ev) => ev.preventDefault());
  // Yanlışlıkla kapatmaya (Ctrl+W) karşı: Claude çalışırken tarayıcı onay sorar.
  window.addEventListener('beforeunload', (ev) => {
    if ([...sess.values()].some((s) => s.st.busy)) { ev.preventDefault(); ev.returnValue = ''; }
  });

  if (!init.claudeFound) toast('claude komutu bulunamadı. Önce Claude Code\'u kur.');
  syncAll();
  for (const aid of Object.keys(accounts)) refreshAuth(aid);
  ikili.connect();
}

window.__sess = sess;
main();
