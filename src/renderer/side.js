'use strict';
/* global A, $, el, btn, T, toast, icon, baseName, sessName, openMenu, askText, ikili, usagePeak, fmtReset, updateSession, exportConversation,
   activate, closeSession, resetSession, ensureOpen, openPicker, openLogin, openUsage, openConversations, syncAll, requestNotify */
// Sol çubuk: hesap grupları altında oturumlar, en altta hesaplar (giriş, kullanım halkası, yönetim).

function sessionRow(s, n, showAccount) {
  const acc = A.accounts[s.account];
  const row = btn('srow' + (s.sid === A.activeSid ? ' active' : ''), null, () => activate(s.sid));
  row.style.setProperty('--gc', acc.color);
  row.dataset.state = s.st.perms.length ? 'ask' : (s.st.busy ? 'busy' : (s.unread ? 'unread' : 'idle'));
  row.title = `${sessName(s)} · ${acc.label}\n${s.cwd}${n <= 9 ? `  (Ctrl+${n})` : ''}`;
  const more = el('span', 'more');
  more.append(icon('dots'));
  more.title = T('Oturum seçenekleri'); more.setAttribute('role', 'button'); more.setAttribute('aria-label', T('Oturum seçenekleri'));
  more.addEventListener('click', (ev) => {
    ev.stopPropagation();
    openMenu(more, [
      { label: T('Yeni sohbet'), sub: T('Eskisi Sohbetler\'de durur'), onClick: () => resetSession(s) },
      { label: T('Sohbetler'), sub: T('Bu klasördeki eski sohbetlere dön'), onClick: () => openConversations(s) },
      'hr',
      { label: T('Yeniden adlandır'), onClick: async () => { const t = await askText(T('Oturumun adı'), sessName(s)); if (t) updateSession(s, { title: t === baseName(s.cwd) ? '' : t }); } },
      { label: s.pinned ? T('Sabitlemeyi kaldır') : T('Sabitle'), onClick: () => updateSession(s, { pinned: !s.pinned }) },
      { label: T('Sohbeti dışa aktar'), sub: T('Markdown dosyası olarak indir'), onClick: () => exportConversation(s) },
      'hr',
      { label: T('Klasörü değiştir'), onClick: () => openPicker({ mode: 'change', sid: s.sid }) },
      { label: T('Klasörü aç'), onClick: () => ikili.openFolder(s.cwd) },
      'hr',
      { label: T('Oturumu kapat'), danger: true, onClick: () => closeSession(s) },
    ]);
  });
  row.append(icon('code'), el('span', 'nm', sessName(s)));
  if (showAccount) row.append(el('span', 'adot'));
  row.append(el('span', 'st'), more);
  return row;
}

function renderSide() {
  const box = $('#groups');
  box.textContent = '';
  A.order = [];
  // Sabitlenmiş oturumlar en üstte, hesap rengiyle.
  const pinned = [...A.sess.values()].filter((s) => s.pinned);
  if (pinned.length) {
    const g = el('div', 'group' + (A.closedGroups.has('pin') ? ' closed' : ''));
    const head = el('div', 'ghead');
    const tg = btn('gtoggle', null, () => { if (A.closedGroups.has('pin')) A.closedGroups.delete('pin'); else A.closedGroups.add('pin'); renderSide(); });
    tg.append(T('Sabitlenmiş'), icon('chev'));
    head.append(tg);
    g.append(head);
    for (const s of pinned) { A.order.push(s.sid); g.append(sessionRow(s, A.order.length, true)); }
    box.append(g);
  }
  for (const [aid, acc] of Object.entries(A.accounts)) {
    const g = el('div', 'group' + (A.closedGroups.has(aid) ? ' closed' : ''));
    g.style.setProperty('--gc', acc.color);
    const head = el('div', 'ghead');
    const tg = btn('gtoggle', null, () => { if (A.closedGroups.has(aid)) A.closedGroups.delete(aid); else A.closedGroups.add(aid); renderSide(); });
    tg.setAttribute('aria-expanded', String(!A.closedGroups.has(aid)));
    tg.append(el('span', 'gdot'), acc.label, icon('chev'));
    const add = btn('add', null, () => openPicker({ mode: 'new', account: aid }), T('{0} için yeni oturum', acc.label));
    add.append(icon('plus')); add.setAttribute('aria-label', T('{0} için yeni oturum', acc.label));
    head.append(tg, el('span', 'grow'), add);
    g.append(head);
    const mine = [...A.sess.values()].filter((s) => s.account === aid && !s.pinned);
    if (!mine.length) g.append(el('div', 'gempty', [...A.sess.values()].some((s) => s.account === aid) ? T('Hepsi sabitlenmiş') : T('Oturum yok')));
    for (const s of mine) { A.order.push(s.sid); g.append(sessionRow(s, A.order.length, false)); }
    box.append(g);
  }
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

function renderAccounts() {
  const box = $('#accounts');
  box.textContent = '';
  for (const [aid, acc] of Object.entries(A.accounts)) {
    const a = A.auth[aid] || { loading: true };
    const row = btn('acct' + (a.loggedIn ? '' : ' off'));
    row.style.setProperty('--gc', acc.color);
    row.setAttribute('aria-haspopup', 'menu');
    const name = a.loggedIn ? (a.email ? a.email.split('@')[0] : T('Giriş yapıldı')) : (a.loading ? T('Denetleniyor…') : T('Giriş yapılmadı'));
    row.title = `${acc.label}${a.email ? ' — ' + a.email : ''}\n${T('Ayar klasörü')}: ${acc.configDir}`;
    const who = el('span', 'who');
    who.append(el('b', '', name), el('span', '', ' · ' + acc.label));
    row.append(el('span', 'avatar', a.loggedIn && a.email ? a.email[0].toUpperCase() : acc.label.slice(-1).toUpperCase()), who, usageRing(aid), icon('chev'));
    row.addEventListener('click', () => accountMenu(row, aid));
    box.append(row);
  }
}

function accountMenu(anchor, aid) {
  const acc = A.accounts[aid];
  const a = A.auth[aid] || {};
  const items = [{ head: a.loggedIn ? (a.email || acc.label) + (a.plan ? ` · ${a.plan}` : '') : T('{0} — giriş yapılmadı', acc.label) }];
  if (a.loggedIn) {
    items.push({ label: T('Kullanım ve sınırlar'), sub: T('Kalan kullanım ve sıfırlanma zamanı'), onClick: () => openUsage(aid) });
    items.push({ label: T('Hesap ayarları'), sub: T('claude.ai ayarlar sayfası (tarayıcıda)'), onClick: () => ikili.openExternal('https://claude.ai/settings/account') });
    items.push('hr');
    items.push({ label: T('Hesap değiştir'), sub: T('Bu yuvaya başka bir hesapla gir'), onClick: () => openLogin(aid) });
    items.push({ label: T('Çıkış yap'), danger: true, onClick: async () => { const r = await ikili.logout(aid); if (!r.ok) toast(r.error || T('Çıkış yapılamadı')); refreshAuth(aid); } });
  } else {
    items.push({ label: T('Giriş yap'), sub: T('Tarayıcıda açılır; Google ile devam edebilirsin'), onClick: () => openLogin(aid) });
  }
  items.push('hr');
  items.push({ label: T('Yeni oturum'), onClick: () => openPicker({ mode: 'new', account: aid }) });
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
      A.accounts = r.accounts; delete A.auth[aid]; delete A.usage[aid]; syncAll();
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
  syncAll();
  await refreshAuth(r.id);
  if (!A.auth[r.id].loggedIn) openLogin(r.id);
}

// Sol üstteki ayarlar menüsü: hesap ekle, bildirimler, dil.
function settingsMenu(anchor) {
  openMenu(anchor, [
    { label: T('Hesap ekle'), sub: T('Kendi ayar klasörüyle yeni bir hesap yuvası'), onClick: addAccount },
    'hr',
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
  if (u && u.ok) { A.usage[aid] = u; renderAccounts(); }
  return u;
}
