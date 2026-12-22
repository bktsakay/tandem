'use strict';
/* global A, $, el, btn, T, toast, baseName, sessName, fillIcons, translateDom, closeMenu, ikili,
   createSession, activate, syncComposer, renderSide, renderAccounts, renderCtx, closeDetail,
   refreshAuth, refreshUsage, openPicker, startNewSession, wireDialogs, closeTopDialog, closeLogin, login, sessionMenu,
   toggleTerminal, wireTerminalEvents, openSettings, closeSettings, applyDuoSettings, openMenu */
// Başlangıç: sunucu olaylarını bağlar, kısayolları ve bildirimleri kurar.

// Üst çubuk: oturumun adı, hesabı ve (git deposuysa) üzerinde çalışılan dal.
function renderTitle() {
  const s = A.sess.get(A.activeSid);
  const name = $('#titleName');
  name.textContent = '';
  if (s) name.append(sessName(s), el('i', '', A.accounts[s.account].label));
  else name.textContent = 'Tandem';
  name.title = s ? s.cwd : '';
  const br = $('#titleBranch');
  const branch = s && s.git && s.git.branch;
  br.hidden = !branch;
  br.textContent = '';
  if (branch) { br.append(icon('branch'), el('span', '', branch)); br.title = T('Dal: {0}', branch); }
}

function syncAll() {
  const s = A.sess.get(A.activeSid);
  $('#welcome').hidden = !!s;
  renderTitle();
  $('#titleMore').hidden = !s;
  $('#termBtn').hidden = !s;
  applyPanes();
  const waiting = [...A.sess.values()].filter((x) => x.unread || x.st.perms.length).length;
  document.title = (waiting ? `(${waiting}) ` : '') + 'Tandem';
  for (const x of A.sess.values()) { x.pane.style.setProperty('--acc', A.accounts[x.account].color); syncComposer(x); }
  renderWelcome();
  renderSide();
  renderAccounts();
  renderCtx();
}

function renderWelcome() {
  const wb = $('#welcomeBtns');
  wb.textContent = '';
  // Seçili hesap önce gelir.
  const order = Object.entries(A.accounts).sort((x, y) => (y[0] === A.current) - (x[0] === A.current));
  for (const [aid, acc] of order) {
    const b = btn('wbtn', null, () => openPicker({ mode: 'new', account: aid }));
    b.style.setProperty('--gc', acc.color);
    b.append(el('b', '', acc.label), el('small', '', acc.configDir));
    wb.append(b);
  }
}

// ---------- bildirimler ----------
// Pencere arkadayken iş bitince ya da izin beklenince Windows bildirimi gösterilir.
function notify(s, title, body) {
  if (!A.settings.notify || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  if (document.hasFocus() && s.sid === A.activeSid) return;
  try {
    const n = new Notification(title, { body, icon: '/icon.png', tag: 'duo-' + s.sid });
    n.onclick = () => { window.focus(); activate(s.sid); n.close(); };
  } catch { /* bildirim gösterilemedi */ }
}
// Oturuma bağlı olmayan bildirim (kullanım eşiği gibi).
function notifyRaw(title, body, tag) {
  if (!A.settings.notify || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  try { const n = new Notification(title, { body, icon: '/icon.png', tag }); n.onclick = () => { window.focus(); n.close(); }; } catch { /* gösterilemedi */ }
}
async function requestNotify(on) {
  if (on) {
    if (typeof Notification === 'undefined') { toast(T('Bu pencere bildirimleri desteklemiyor.')); return; }
    const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    if (perm !== 'granted') { toast(T('Bildirim izni verilmedi. Pencerenin adres/kilit simgesinden izin verebilirsin.')); return; }
  }
  A.settings.notify = on;
  await ikili.saveSettings({ notify: on });
  toast(on ? T('Bildirimler açık: pencere arkadayken iş bitince haber verilir.') : T('Bildirimler kapalı.'));
}

function setSide(show) { document.body.classList.toggle('no-side', !show); $('#sideShow').hidden = show; }
function setCtx(show) {
  if (window.innerWidth <= 1100) document.body.classList.toggle('force-ctx', show);
  else document.body.classList.toggle('no-ctx', !show);
  $('#ctxShow').hidden = show;
}

// Pencere kabuğuna tepsi kipini ve menü yazılarını bildirir (arayüz diline göre).
function syncTray() {
  const host = window.chrome && window.chrome.webview;
  if (!host) return;
  const clean = (t) => t.replace(/\|/g, ' ');
  host.postMessage(A.settings.closeToTray
    ? ['tray:on', clean(T('Tandem\'i aç')), clean(T('Çıkış')), clean(T('Tandem arka planda çalışmaya devam ediyor. Açmak için simgesine tıkla; kapatmak için sağ tıkla.'))].join('|')
    : 'tray:off');
}

async function main() {
  const init = await ikili.init();
  A.accounts = init.accounts;
  A.recents = init.recents;
  A.homeDir = init.home;
  A.settings = init.settings || A.settings;
  // Dil hiç seçilmediyse sistem diline bakılır: Türkçe ise Türkçe, değilse İngilizce.
  if (A.settings.lang !== 'tr' && A.settings.lang !== 'en') A.settings.lang = String(navigator.language || '').toLowerCase().startsWith('tr') ? 'tr' : 'en';
  A.openers = init.openers || [];
  A.prompts = init.prompts || []; A.projects = init.projects || {};
  A.usage = { ...(init.usage || {}) }; // son okunan sınırlar: halkalar açılışta hemen görünür, arkada tazelenir
  A.current = A.accounts[A.settings.account] ? A.settings.account : Object.keys(A.accounts)[0];
  applyDuoSettings();
  document.documentElement.lang = A.settings.lang;
  fillIcons(document);
  translateDom(document.body);
  translateDom($('#paneTpl').content);

  // Başlıksız pencerede (WebView2) küçült / büyüt / kapat düğmelerini sayfa çizer.
  const host = window.chrome && window.chrome.webview;
  if (host) {
    document.body.classList.add('host-frame');
    $('#winbtns').hidden = false;
    $('#winMin').addEventListener('click', () => host.postMessage('min'));
    $('#winMax').addEventListener('click', () => host.postMessage('max'));
    $('#winClose').addEventListener('click', (ev) => {
      // Claude çalışırken kapatmadan önce sor (Ayarlar › Genel'den kapatılabilir).
      const busy = [...A.sess.values()].filter((s) => s.st.busy).length;
      // Tepsi kipinde kapatmak yalnız gizler; Claude çalışmaya devam eder, sormaya gerek yok.
      if (!busy || A.settings.confirmClose === false || A.settings.closeToTray) { host.postMessage('close'); return; }
      openMenu(ev.currentTarget, [
        { head: T('Claude {0} oturumda çalışıyor. Yine de kapatılsın mı?', busy) },
        { label: T('Evet, kapat'), danger: true, onClick: () => host.postMessage('close') },
        { label: T('Vazgeç'), onClick: () => {} },
      ], { alignRight: true });
    });
    host.addEventListener('message', (ev) => {
      const max = ev.data === 'maximized';
      document.body.classList.toggle('maximized', max);
      $('#winMax').title = max ? T('Önceki boyut') : T('Büyüt');
      $('#winMax').setAttribute('aria-label', $('#winMax').title);
    });
    host.postMessage('state');
    syncTray();
  }

  for (const meta of init.sessions) createSession(meta);
  wireDialogs();

  ikili.on('ev', ({ id, m }) => {
    const s = A.sess.get(id);
    if (!s || !s.loaded) return; // yüklenmemişse geçmişten gelecek
    s.view.handle(m);
    if (m.type === 'result' && id !== A.activeSid && !inSplit(id)) { s.unread = true; syncAll(); }
  });
  ikili.on('state', ({ id, s: st }) => {
    const s = A.sess.get(id);
    if (!s) return;
    const was = s.st;
    s.st = st;
    if (!st.busy) s.view.setTyping(false);
    syncComposer(s);
    if (was.busy !== st.busy || was.perms.length !== st.perms.length) renderSide();
    if (id === A.activeSid) renderCtx();
  });
  ikili.on('perm', ({ id, p }) => {
    const s = A.sess.get(id);
    if (!s) return;
    s.st.perms = [...s.st.perms.filter((x) => x.request_id !== p.request_id), p];
    if (s.loaded) s.view.addPerm(p);
    syncAll();
    notify(s, p.tool === 'AskUserQuestion' ? T('Claude bir şey soruyor') : T('Claude izin bekliyor'), sessName(s) + ' · ' + A.accounts[s.account].label);
  });
  ikili.on('permdone', ({ id, request_id: rid }) => {
    const s = A.sess.get(id);
    if (!s) return;
    s.st.perms = s.st.perms.filter((x) => x.request_id !== rid);
    s.view.removePerm(rid);
    if (s.st.busy) s.view.setTyping(true);
    syncAll();
  });
  ikili.on('exit', ({ id, code, stderr }) => {
    const s = A.sess.get(id);
    if (!s) return;
    s.opened = false;
    s.view.setTyping(false);
    if (code) s.view.note(T('Claude beklenmedik biçimde kapandı (kod {0}).', code) + (stderr ? ' ' + stderr.split('\n').pop() : '') + ' ' + T('Yeni iletide yeniden başlar.'), true);
  });
  ikili.on('note', ({ id, text }) => { const s = A.sess.get(id); if (s) s.view.note(TE(text)); });
  // Boşta kaldığı için süreci kapatılan oturum: bir sonraki açılışta ya da iletide kaldığı yerden sürer.
  ikili.on('idle-stop', ({ id }) => { const s = A.sess.get(id); if (s) { s.opened = false; s.st = { ...s.st, running: false, busy: false }; syncComposer(s); } });
  ikili.on('raise', () => { const h = window.chrome && window.chrome.webview; if (h) h.postMessage('show'); else window.focus(); });
  ikili.on('reset-account', ({ account }) => { for (const s of A.sess.values()) if (s.account === account) s.opened = false; });
  ikili.on('auth-out', ({ d }) => { if (login.term) login.term.write(d); });
  ikili.on('auth-exit', ({ account, code }) => {
    if (login.account === account) {
      if (code === 0) { closeLogin(false); toast(T('{0}: giriş tamamlandı.', A.accounts[account].label)); }
      else if (login.term) login.term.write('\r\n\x1b[33m' + T('Giriş tamamlanmadı. Pencereyi kapatıp yeniden deneyebilirsin.') + '\x1b[0m\r\n');
    }
    refreshAuth(account);
    refreshCodeConvs(account, true); // giriş değiştiyse soldaki eski sohbetler yeni hesaba göre süzülür
  });
  ikili.on('lost', ({ replaced }) => {
    if (replaced) {
      $('#lostTitle').textContent = T('Başka pencerede açıldı');
      $('#lostText').textContent = T('Tandem başka bir pencerede açık. Bu pencereyi kapatabilirsin.');
    }
    $('#lost').hidden = false;
  });
  ikili.on('hello', ({ states }) => {
    for (const s of A.sess.values()) if (states[s.sid]) { s.st = states[s.sid]; s.opened = true; }
    restoreArms();
    maybeShowGuide();
    const first = A.sess.get(init.active) || [...A.sess.values()].find((s) => !s.archived) || [...A.sess.values()][0];
    if (first) activate(first.sid); else syncAll();
  });

  $('#newBtn').addEventListener('click', () => startNewSession());
  $('#newBtnTop').addEventListener('click', () => startNewSession());
  $('#histBtn').addEventListener('click', () => openAllConversations(A.current));
  $('#modeChat').addEventListener('click', () => openChatWindow(A.current));
  $('#settingsBtn').addEventListener('click', () => openSettings());
  $('#setClose').addEventListener('click', closeSettings);
  $('#settings').addEventListener('mousedown', (ev) => { if (ev.target === $('#settings')) closeSettings(); });
  wireTerminalEvents();
  $('#termBtn').addEventListener('click', () => { const s = A.sess.get(A.activeSid); if (s) toggleTerminal(s); });
  $('#splitBtn').addEventListener('click', () => toggleSplit());
  const search = $('#sessSearch');
  search.addEventListener('input', () => { A.query = search.value; renderSide(); });
  search.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') { ev.stopPropagation(); search.value = ''; A.query = ''; renderSide(); const s = A.sess.get(A.activeSid); if (s) s.ta.focus(); }
    if (ev.key === 'Enter') { const s = A.sess.get((A.order || [])[0]); if (s) { search.value = ''; A.query = ''; activate(s.sid); } }
  });
  $('#titleMore').addEventListener('click', (ev) => { const s = A.sess.get(A.activeSid); if (s) sessionMenu(s, ev.currentTarget); });
  $('#sideToggle').addEventListener('click', () => setSide(false));
  $('#sideShow').addEventListener('click', () => setSide(true));
  $('#ctxToggle').addEventListener('click', () => setCtx(false));
  $('#ctxShow').addEventListener('click', () => setCtx(true));
  $('#ctxBack').addEventListener('click', () => closeDetail());
  document.addEventListener('mousedown', menuPointerDown);
  wireContextMenu();
  wirePanelResize();
  // Sohbetteki bağlantılar varsayılan tarayıcıda açılır.
  document.addEventListener('click', (ev) => {
    const a = ev.target.closest && ev.target.closest('a[data-ext]');
    if (a) { ev.preventDefault(); ikili.openExternal(a.href); }
  });
  window.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && !$('#menu').hidden) { closeMenu(); ev.preventDefault(); ev.stopPropagation(); return; }
    if (ev.key === 'Escape' && closeLightbox()) { ev.preventDefault(); ev.stopPropagation(); return; }
    if (ev.ctrlKey && !ev.shiftKey && !ev.altKey && ev.key.toLowerCase() === 'f') { const s = A.sess.get(A.activeSid); if (s) { ev.preventDefault(); ev.stopPropagation(); openFind(s); } return; }
    if (ev.key === 'Escape' && $('#ask').hidden && !$('#settings').hidden && $('#menu').hidden) { closeSettings(); ev.preventDefault(); ev.stopPropagation(); return; }
    if (ev.key === 'Escape' && $('#ask').hidden && closeTopDialog()) { ev.preventDefault(); ev.stopPropagation(); return; }
    if (ev.key === 'Escape' && (closePalette() || closeShortcuts() || closeAllConversations() || closeGuide())) { ev.preventDefault(); ev.stopPropagation(); return; }
    if (ev.ctrlKey && !ev.shiftKey && !ev.altKey && ev.key.toLowerCase() === 'k') { ev.preventDefault(); ev.stopPropagation(); openPalette(); return; }
    if (ev.ctrlKey && !ev.shiftKey && !ev.altKey && ev.key === '\\') { ev.preventDefault(); ev.stopPropagation(); toggleSplit(); return; }
    if ((ev.ctrlKey && !ev.altKey && ev.key === '/') || ev.key === 'F1') { ev.preventDefault(); ev.stopPropagation(); if (!closeShortcuts()) openShortcuts(); return; }
    if (ev.ctrlKey && !ev.shiftKey && !ev.altKey && ev.key.toLowerCase() === 'j') { ev.preventDefault(); ev.stopPropagation(); const s = A.sess.get(A.activeSid); if (s) toggleTerminal(s); return; }
    if (ev.ctrlKey && !ev.shiftKey && !ev.altKey && /^[1-9]$/.test(ev.key) && $('#login').hidden) {
      const s = A.sess.get((A.order || [])[Number(ev.key) - 1]);
      ev.preventDefault(); ev.stopPropagation();
      if (s) activate(s.sid);
    }
  }, true);
  window.addEventListener('resize', closeMenu);
  window.addEventListener('focus', () => { const s = A.sess.get(A.activeSid); if (s && s.unread) { s.unread = false; syncAll(); } refreshCodeConvs(A.current); });
  // Pencereye bölme dışında bırakılan dosya sayfayı değiştirmesin.
  window.addEventListener('dragover', (ev) => ev.preventDefault());
  window.addEventListener('drop', (ev) => ev.preventDefault());
  // Yanlışlıkla kapatmaya (Ctrl+W) karşı: Claude çalışırken tarayıcı onay sorar.
  window.addEventListener('beforeunload', (ev) => {
    if (!window.__skipUnloadPrompt && [...A.sess.values()].some((s) => s.st.busy)) { ev.preventDefault(); ev.returnValue = ''; }
  });

  if (!init.claudeFound) toast(T('claude komutu bulunamadı. Önce Claude Code\'u kur.'));
  syncAll();
  maybeCheckUpdate();
  refreshCodeConvs(A.current);
  for (const aid of Object.keys(A.accounts)) refreshAuth(aid);
  // Kullanım halkaları ara sıra tazelenir.
  setInterval(() => { for (const aid of Object.keys(A.accounts)) refreshUsage(aid); }, 10 * 60 * 1000);
  ikili.connect();
}

window.__sess = A.sess;
main();
