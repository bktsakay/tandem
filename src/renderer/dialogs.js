'use strict';
/* global A, $, el, btn, T, toast, icon, baseName, locale, openMenu, fmtReset, ikili, Terminal, FitAddon,
   newSession, resetSession, resumeConversation, refreshAuth, refreshUsage */
// Pencereler: giriş, klasör seçimi, kullanım ve sınırlar, eski sohbetler.

// ---------- giriş (CLI'ın kendi `claude auth login` akışı) ----------
const login = { term: null, fit: null, account: null };
function openLogin(aid) {
  login.account = aid;
  $('#loginTitle').textContent = T('{0} — giriş', A.accounts[aid].label);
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

// ---------- kullanım ve sınırlar ----------
function meter(title, x) {
  const used = Math.max(0, Math.min(100, Math.round(Number(x.utilization) || 0)));
  const m = el('div', 'meter');
  const top = el('div', 'mtop');
  top.append(el('b', '', title), el('span', '', T('%{0} kullanıldı · %{1} kaldı', used, 100 - used)));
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
  $('#usageTitle').textContent = T('{0} — kullanım ve sınırlar', A.accounts[aid].label);
  $('#usage').hidden = false;
  usageDialog.aid = aid;
  // Son okunan değerler hemen gösterilir; yenisi arkada okunup yerine konur.
  const old = A.usage[aid];
  if (old && old.ok) renderUsage(aid, old, T('{0} okundu · yenileniyor…', fmtAgo(old.at)));
  else { body.textContent = ''; body.append(el('div', 'plan', T('Claude Code\'dan okunuyor…'))); }
  const u = await refreshUsage(aid, true);
  if ($('#usage').hidden || usageDialog.aid !== aid) return;
  if (!u || !u.ok) {
    if (old && old.ok) renderUsage(aid, old, T('Yenilenemedi; {0} okunan değerler gösteriliyor.', fmtAgo(old.at)));
    else { body.textContent = ''; body.append(el('div', 'err', (u && u.error) || T('Kullanım bilgisi alınamadı.'))); }
    return;
  }
  renderUsage(aid, u, T('Az önce okundu'));
}
const usageDialog = { aid: null };
// Ne kadar önce okunduğunu kısa söyler.
function fmtAgo(at) {
  const min = Math.floor((Date.now() - (at || 0)) / 60000);
  if (!at) return T('Daha önce');
  if (min < 1) return T('Az önce');
  if (min < 60) return T('{0} dk önce', min);
  const h = Math.floor(min / 60);
  return h < 24 ? T('{0} sa önce', h) : T('{0} gün önce', Math.floor(h / 24));
}
function renderUsage(aid, u, note) {
  const body = $('#usageBody');
  body.textContent = '';
  const a = A.auth[aid] || {};
  const plan = el('div', 'plan');
  plan.append(a.email ? a.email + ' · ' : '', T('Plan') + ': ', el('b', '', u.plan || T('bilinmiyor')));
  body.append(plan);
  if (!u.available || (!u.five_hour && !u.seven_day)) { body.append(el('div', 'plan', T('Bu hesap için sınır bilgisi yok (giriş yapılmamış olabilir ya da plan sınır bildirmiyor).'))); return; }
  if (u.five_hour) body.append(meter(T('5 saatlik oturum'), u.five_hour));
  if (u.seven_day) body.append(meter(T('Haftalık (tüm modeller)'), u.seven_day));
  if (u.seven_day_opus) body.append(meter(T('Haftalık — Opus'), u.seven_day_opus));
  if (u.seven_day_sonnet) body.append(meter(T('Haftalık — Sonnet'), u.seven_day_sonnet));
  if (u.extra && u.extra.enabled) body.append(meter(T('Ek kullanım (aylık)'), { utilization: u.extra.utilization }));
  if (note) body.append(el('div', 'usagenote', note));
  // Kullanım geçmişi grafiği (son 7 gün) ayrı okunur ve hazır olunca eklenir.
  const slot = el('div', 'usagechart');
  body.append(slot);
  ikili.usageHistory(aid).then((r) => { if (r && r.ok && slot.isConnected) slot.append(usageChart(r.points)); }).catch(() => {});
}
function closeUsage() { $('#usage').hidden = true; }

// ---------- eski sohbetler ----------
async function openConversations(s) {
  const list = $('#convList');
  $('#convTitle').textContent = T('{0} — sohbetler', baseName(s.cwd));
  list.textContent = '';
  list.append(el('div', 'none', T('Yükleniyor…')));
  $('#convs').hidden = false;
  const items = await ikili.conversations(s.sid).catch(() => []);
  if ($('#convs').hidden) return;
  list.textContent = '';
  if (!items.length) { list.append(el('div', 'none', T('Bu klasörde bu hesapla kayıtlı sohbet yok.'))); return; }
  for (const c of items) {
    const b = btn('conv' + (c.current ? ' cur' : ''), null, () => { closeConversations(); if (!c.current) resumeConversation(s, c.id); });
    const when = new Date(c.mtime).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    b.append(el('span', 'ct', c.title), el('span', 'cw', c.current ? T('açık') + ' · ' + when : when));
    list.append(b);
  }
}
function closeConversations() { $('#convs').hidden = true; }

// ---------- klasör seçimi ----------
// Önce Windows'un kendi klasör penceresi açılır; açılamazsa uygulamanın penceresine düşülür.
let picking = false;
async function openPicker(opts) {
  if (picking) return;
  const cur = A.sess.get(opts.sid || A.activeSid);
  const title = opts.mode === 'new' ? T('{0} için proje klasörünü seç', A.accounts[opts.account].label) : T('{0} yerine yeni klasör seç', baseName(cur.cwd));
  picking = true;
  toast(T('Klasör penceresi açılıyor…'));
  const res = await ikili.pick(title, (opts.mode === 'change' && cur ? cur.cwd : A.recents[0]) || A.homeDir);
  picking = false;
  $('#toast').hidden = true;
  if (!res.ok) { openPickerFallback(opts); return; }
  if (!res.path) return; // iptal
  if (opts.mode === 'new') newSession(opts.account, res.path);
  else { const s = A.sess.get(opts.sid); if (s) resetSession(s, res.path); }
}
// "Yeni oturum": alttaki hesap seçicide seçili hesapla açılır.
function startNewSession() {
  openPicker({ mode: 'new', account: A.accounts[A.current] ? A.current : Object.keys(A.accounts)[0] });
}

const picker = { mode: 'new', account: 'a1', sid: null, dir: '', parent: null };
async function pickerGo(dir) {
  const res = await ikili.ls(dir);
  if (res.error) { toast(res.error); return; }
  picker.dir = res.dir; picker.parent = res.parent;
  $('#pickerPath').value = res.dir;
  $('#pickerSel').textContent = res.dir || T('Bir sürücü seç');
  $('#pickerOk').disabled = !res.dir;
  $('#pickerUp').disabled = res.parent === null;
  const list = $('#pickerList');
  list.textContent = ''; list.scrollTop = 0;
  if (!res.dirs.length) list.append(el('div', 'none', res.denied ? T('Bu klasör okunamıyor.') : T('Alt klasör yok.')));
  for (const d of res.dirs) {
    const b = btn('', null, () => pickerGo(d.path), d.path);
    b.append(icon('folder'), el('span', '', d.name));
    list.append(b);
  }
}
function openPickerFallback(opts) {
  Object.assign(picker, { mode: 'new', sid: null }, opts);
  const cur = A.sess.get(picker.sid || A.activeSid);
  if (picker.mode === 'change') picker.account = cur.account;
  $('#pickerTitle').textContent = picker.mode === 'new' ? T('{0} için proje klasörünü seç', A.accounts[picker.account].label) : T('{0} yerine yeni klasör seç', baseName(cur.cwd));
  $('#pickerOk').textContent = picker.mode === 'new' ? T('Bu klasörde başlat') : T('Bu klasöre geç');
  const side = $('#pickerSide');
  side.textContent = '';
  const link = (label, dir, title) => side.append(btn('', label, () => pickerGo(dir), title || dir));
  if (A.recents.length) { side.append(el('div', 'mhead', T('Son kullanılanlar'))); A.recents.forEach((d) => link(baseName(d), d)); }
  side.append(el('div', 'mhead', T('Yerler')));
  link(T('Ana klasör'), A.homeDir);
  link(T('Sürücüler'), '', T('Bu bilgisayardaki sürücüler'));
  $('#picker').hidden = false;
  pickerGo((picker.mode === 'change' && cur ? cur.cwd : A.recents[0]) || A.homeDir).then(() => $('#pickerPath').focus());
}
function closePicker() {
  $('#picker').hidden = true;
  const s = A.sess.get(A.activeSid);
  if (s) s.ta.focus();
}
function wireDialogs() {
  $('#pickerClose').addEventListener('click', closePicker);
  $('#pickerCancel').addEventListener('click', closePicker);
  $('#pickerUp').addEventListener('click', () => { if (picker.parent !== null) pickerGo(picker.parent); });
  $('#pickerOk').addEventListener('click', () => {
    if (!picker.dir) return;
    const dir = picker.dir;
    closePicker();
    if (picker.mode === 'new') newSession(picker.account, dir);
    else { const s = A.sess.get(picker.sid); if (s) resetSession(s, dir); }
  });
  $('#pickerPath').addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') { ev.preventDefault(); pickerGo($('#pickerPath').value.trim().replace(/^"|"$/g, '')); }
  });
  for (const [id, close] of [['picker', closePicker], ['usage', closeUsage], ['convs', closeConversations]]) {
    $('#' + id).addEventListener('mousedown', (ev) => { if (ev.target === $('#' + id)) close(); });
  }
  $('#loginClose').addEventListener('click', () => closeLogin());
  $('#loginDone').addEventListener('click', () => closeLogin());
  $('#usageClose').addEventListener('click', closeUsage);
  $('#usagePage').addEventListener('click', () => ikili.openExternal('https://claude.ai/settings/usage'));
  $('#usageAccount').addEventListener('click', () => ikili.openExternal('https://claude.ai/settings/account'));
  $('#convClose').addEventListener('click', closeConversations);
}
// Esc ile en üstteki pencereyi kapatır; kapattıysa true döner.
function closeTopDialog() {
  if (!$('#usage').hidden) { closeUsage(); return true; }
  if (!$('#convs').hidden) { closeConversations(); return true; }
  if (!$('#picker').hidden) { closePicker(); return true; }
  return false;
}
