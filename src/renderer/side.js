'use strict';
/* global A, $, el, btn, T, toast, icon, sessName, openMenu, askText, ikili, usagePeak, fmtReset, sessionMenu,
   activate, deactivate, ensureOpen, openLogin, openUsage, syncAll, requestNotify, notifyRaw */
// Sol çubuk: tek oturum listesi (en son kullanılan üstte, hesap rengi noktayla),
// en altta tek satırlık hesap seçici (giriş, kullanım, hesap yönetimi).

function sessionRow(s, n) {
  const acc = A.accounts[s.account];
  const row = btn('srow' + (s.sid === A.activeSid ? ' active' : ''), null, () => activate(s.sid));
  row.style.setProperty('--gc', acc.color);
  row.dataset.state = s.st.perms.length ? 'ask' : (s.st.busy ? 'busy' : (s.unread ? 'unread' : 'idle'));
  row.title = `${sessName(s)} · ${acc.label}\n${s.cwd}${n <= 9 ? `  (Ctrl+${n})` : ''}`;
  const more = el('span', 'more');
  more.append(icon('dots'));
  more.title = T('Oturum seçenekleri'); more.setAttribute('role', 'button'); more.setAttribute('aria-label', T('Oturum seçenekleri'));
  more.addEventListener('click', (ev) => { ev.stopPropagation(); sessionMenu(s, more); });
  // Soldaki nokta oturumun hesabını gösterir.
  const dot = el('span', 'adot');
  dot.title = acc.label;
  row.append(dot, el('span', 'nm', sessName(s)), el('span', 'st'), more);
  return row;
}

function renderSide() {
  const box = $('#groups');
  box.textContent = '';
  A.order = [];
  // Arama: ad ya da klasörde geçen oturumlar, tüm hesaplardan.
  const q = A.query.trim().toLocaleLowerCase('tr');
  if (q) {
    const hits = [...A.sess.values()].filter((s) => (sessName(s) + ' ' + s.cwd).toLocaleLowerCase('tr').includes(q)).sort((a, b) => (b.lastUsed || 0) - (a.lastUsed || 0));
    if (!hits.length) { box.append(el('div', 'gempty', T('Eşleşen oturum yok'))); return; }
    const g = el('div', 'group');
    const head = el('div', 'ghead');
    head.append(el('span', 'gtoggle', T('{0} sonuç', hits.length)));
    g.append(head);
    for (const s of hits) { A.order.push(s.sid); g.append(sessionRow(s, A.order.length)); }
    box.append(g);
    return;
  }
  // Liste yalnız alttaki seçicide seçili hesabın oturumlarını gösterir.
  const mine = [...A.sess.values()].filter((s) => s.account === A.current);
  const all = mine.filter((s) => !s.archived);
  const archived = mine.filter((s) => s.archived);
  const section = (key, title, list) => {
    if (!list.length) return;
    const g = el('div', 'group' + (A.closedGroups.has(key) ? ' closed' : ''));
    const head = el('div', 'ghead');
    const tg = btn('gtoggle', null, () => { if (A.closedGroups.has(key)) A.closedGroups.delete(key); else A.closedGroups.add(key); renderSide(); });
    tg.setAttribute('aria-expanded', String(!A.closedGroups.has(key)));
    tg.append(title, icon('chev'));
    head.append(tg);
    g.append(head);
    for (const s of list) { A.order.push(s.sid); g.append(sessionRow(s, A.order.length)); }
    box.append(g);
  };
  section('pin', T('Sabitlenmiş'), all.filter((s) => s.pinned));
  // En son ileti gönderilen oturum en üstte.
  section('recent', T('Son oturumlar'), all.filter((s) => !s.pinned).sort((a, b) => (b.lastUsed || 0) - (a.lastUsed || 0)));
  if (!all.length) box.append(el('div', 'gempty', T('Oturum yok')));
  section('arch', T('Arşiv'), archived);
}

// Kullanım halkası: hesabın en dolu sınırı.
function usageRing(aid) {
  const p = usagePeak(A.usage[aid]);
  const wrap = el('span', 'ring');
  if (!p) return wrap;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 20 20'); svg.setAttribute('aria-hidden', 'true');
  const c = 2 * Math.PI * 7;
  svg.innerHTML = `<circle cx="10" cy="10" r="7" class="rt"/><circle cx="10" cy="10" r="7" class="rf" stroke-dasharray="${(c * p.pct / 100).toFixed(2)} ${c.toFixed(2)}" transform="rotate(-90 10 10)"/>`;
  wrap.append(svg);
  wrap.classList.add(p.pct >= 100 ? 'full' : (p.pct >= 80 ? 'warn' : 'ok'));
  wrap.title = T('{0} sınırı: %{1} dolu', p.name, p.pct) + (p.resets_at ? '\n' + fmtReset(p.resets_at) : '');
  return wrap;
}
const accountName = (aid) => {
  const a = A.auth[aid] || { loading: true };
  return a.loggedIn ? (a.email ? a.email.split('@')[0] : T('Giriş yapıldı')) : (a.loading ? T('Denetleniyor…') : T('Giriş yapılmadı'));
};

// Alttaki tek satır: seçili hesap. Tıklayınca hesaplar arasında geçilir ve hesap işlemleri açılır.
function renderAccounts() {
  const box = $('#accounts');
  box.textContent = '';
  if (!A.accounts[A.current]) A.current = Object.keys(A.accounts)[0];
  const aid = A.current;
  const acc = A.accounts[aid];
  const a = A.auth[aid] || { loading: true };
  const row = btn('acct' + (a.loggedIn ? '' : ' off'));
  row.style.setProperty('--gc', acc.color);
  row.setAttribute('aria-haspopup', 'menu');
  row.title = `${acc.label}${a.email ? ' — ' + a.email : ''}\n${T('Ayar klasörü')}: ${acc.configDir}`;
  const who = el('span', 'who');
  const p = usagePeak(A.usage[aid]);
  who.append(el('b', '', acc.label), el('span', '', ' · ' + accountName(aid) + (p ? ` · %${p.pct}` : '')));
  row.append(el('span', 'avatar', a.loggedIn && a.email ? a.email[0].toUpperCase() : acc.label.slice(0, 1).toUpperCase()), who);
  // Başka bir hesapta bekleyen oturum varsa küçük bir nokta gösterilir.
  const others = Object.keys(A.accounts).filter((id) => id !== aid).reduce((n, id) => n + waitingElsewhere(id), 0);
  if (others) { const d = el('span', 'adot wait'); d.title = T('Başka hesapta {0} oturum yanıt bekliyor', others); row.append(d); }
  row.append(usageRing(aid), icon('chev'));
  row.addEventListener('click', () => accountMenu(row));
  box.append(row);
}

// Hesap değişince liste o hesabın oturumlarına döner ve en son kullanılanı açılır;
// o hesabın oturumu yoksa karşılama ekranı gösterilir.
function selectAccount(aid) {
  A.current = aid;
  ikili.saveSettings({ account: aid });
  const cur = A.sess.get(A.activeSid);
  if (cur && cur.account === aid) { syncAll(); return; }
  const next = [...A.sess.values()].filter((s) => s.account === aid && !s.archived).sort((a, b) => (b.lastUsed || 0) - (a.lastUsed || 0))[0];
  if (next) activate(next.sid); else deactivate();
}
// Başka hesaplarda yanıt bekleyen ya da okunmamış oturum sayısı (seçicideki uyarı noktası için).
const waitingElsewhere = (aid) => [...A.sess.values()].filter((s) => s.account === aid && !s.archived && (s.unread || s.st.perms.length)).length;

function accountMenu(anchor) {
  const aid = A.current;
  const acc = A.accounts[aid];
  const a = A.auth[aid] || {};
  const items = [{ head: T('Hesaplar') }];
  for (const [id, x] of Object.entries(A.accounts)) {
    const p = usagePeak(A.usage[id]);
    const au = A.auth[id] || {};
    const wait = id === aid ? 0 : waitingElsewhere(id);
    items.push({ label: x.label, sub: au.loggedIn ? (au.email || T('giriş yapıldı')) : T('giriş yapılmadı'), checked: id === aid, right: (wait ? `● ${wait}   ` : '') + (p ? `%${p.pct}` : ''), onClick: () => selectAccount(id) });
  }
  items.push({ label: T('Hesap ekle'), sub: T('Kendi ayar klasörüyle yeni bir hesap yuvası'), onClick: addAccount });
  items.push('hr', { head: acc.label + (a.loggedIn && a.plan ? ` · ${a.plan}` : '') });
  if (a.loggedIn) {
    items.push({ label: T('Kullanım ve sınırlar'), sub: T('Kalan kullanım ve sıfırlanma zamanı'), onClick: () => openUsage(aid) });
    items.push({ label: T('Hesap ayarları'), sub: T('claude.ai ayarlar sayfası (tarayıcıda)'), onClick: () => ikili.openExternal('https://claude.ai/settings/account') });
    items.push({ label: T('Hesap değiştir'), sub: T('Bu yuvaya başka bir hesapla gir'), onClick: () => openLogin(aid) });
    items.push({ label: T('Çıkış yap'), danger: true, onClick: async () => { const r = await ikili.logout(aid); if (!r.ok) toast(r.error || T('Çıkış yapılamadı')); refreshAuth(aid); } });
  } else {
    items.push({ label: T('Giriş yap'), sub: T('Tarayıcıda açılır; Google ile devam edebilirsin'), onClick: () => openLogin(aid) });
  }
  items.push({ label: T('Yeniden adlandır'), onClick: async () => {
    const label = await askText(T('Hesabın adı'), acc.label);
    if (!label) return;
    const r = await ikili.renameAccount(aid, label);
    if (!r.ok) { toast(r.error); return; }
    A.accounts = r.accounts; syncAll();
  } });
  if (!acc.isDefault) {
    items.push({ label: T('Hesabı listeden kaldır'), sub: T('Giriş ve ayar klasörü silinmez'), danger: true, onClick: async () => {
      const r = await ikili.removeAccount(aid);
      if (!r.ok) { toast(r.error); return; }
      A.accounts = r.accounts; delete A.auth[aid]; delete A.usage[aid]; A.current = Object.keys(A.accounts)[0]; syncAll();
    } });
  }
  openMenu(anchor, items, { up: true });
}

async function addAccount() {
  const label = await askText(T('Yeni hesabın adı'), '', T('Ekle'));
  if (!label) return;
  const r = await ikili.addAccount(label);
  if (!r.ok) { toast(r.error); return; }
  A.accounts = r.accounts;
  selectAccount(r.id);
  syncAll();
  await refreshAuth(r.id);
  if (!A.auth[r.id].loggedIn) openLogin(r.id);
}

// Sol üstteki ayarlar menüsü: bildirimler ve dil.
function settingsMenu(anchor) {
  openMenu(anchor, [
    { label: T('Bildirimler'), sub: T('İş bitince ya da izin beklenince haber ver'), checked: A.settings.notify, onClick: () => requestNotify(!A.settings.notify) },
    'hr',
    { head: T('Dil') },
    { label: 'Türkçe', checked: A.settings.lang === 'tr', onClick: () => setLang('tr') },
    { label: 'English', checked: A.settings.lang === 'en', onClick: () => setLang('en') },
  ]);
}
async function setLang(lang) {
  if (lang === A.settings.lang) return;
  await ikili.saveSettings({ lang });
  window.__skipUnloadPrompt = true;
  location.reload();
}

async function refreshAuth(aid) {
  A.auth[aid] = { ...(A.auth[aid] || {}), loading: true };
  renderAccounts();
  A.auth[aid] = await ikili.authStatus(aid);
  syncAll();
  for (const s of A.sess.values()) if (s.account === aid && s.sid === A.activeSid) ensureOpen(s);
  if (A.auth[aid].loggedIn) refreshUsage(aid); else delete A.usage[aid];
}

// Kullanım halkaları için veri. Çok sık sorulmaz (hesap başına en çok dakikada bir).
const usageAt = {};
async function refreshUsage(aid, force) {
  if (!A.auth[aid] || !A.auth[aid].loggedIn) return null;
  if (!force && usageAt[aid] && Date.now() - usageAt[aid] < 60000) return A.usage[aid];
  usageAt[aid] = Date.now();
  const u = await ikili.usage(aid).catch(() => null);
  if (u && u.ok) { A.usage[aid] = u; renderAccounts(); warnUsage(aid); }
  return u;
}
// Bir hesap %80 ve %95'i geçtiğinde bir kez haber verilir.
function warnUsage(aid) {
  const p = usagePeak(A.usage[aid]);
  if (!p) return;
  const level = p.pct >= 95 ? 95 : (p.pct >= 80 ? 80 : 0);
  const last = A.warned[aid];
  A.warned[aid] = level;
  if (last === undefined || level <= last || !level) return; // ilk okumada ve düşüşte uyarı yok
  const text = T('{0}: {1} sınırı %{2} doldu.', A.accounts[aid].label, p.name, p.pct);
  toast(text);
  notifyRaw(T('Kullanım sınırına yaklaşıyorsun'), text + (p.resets_at ? ' ' + fmtReset(p.resets_at) : ''), 'duo-usage-' + aid);
}
