'use strict';
/* global A, $, el, btn, T, icon, toast, baseName, locale, ikili, activate, newSession, resumeConversation, updateSession, refreshCodeConvs, ownConv, lsAdd, fmtAgo */
// Claude Code sohbetleri: hesabın bu bilgisayardaki tüm eski sohbetleri (her klasörden). Bir sohbete tıklayınca
// o klasörde yeni bir oturum açılır ve sohbet kaldığı yerden sürer. Kayıtlar Claude Code'un kendi dosyalarından okunur.

const hist = { aid: null, items: [], query: '', known: false, all: false };
const foldHist = (t) => String(t || '').replace(/[İIı]/g, 'i').toLowerCase();

// Sohbetlerin içinde arama: sonuçlar eşleşen bölümle birlikte listelenir.
async function searchInside(q) {
  const aid = hist.aid;
  hist.found = { q, loading: true, results: [] };
  renderAllConversations();
  const r = await ikili.convSearch(aid, q).catch(() => null);
  if (hist.aid !== aid || !hist.found || hist.found.q !== q) return;
  hist.found = { q, loading: false, results: (r && r.results) || [], partial: !!(r && r.partial), failed: !r || !r.ok };
  renderAllConversations();
}
function renderFound() {
  const list = $('#histList'); const f = hist.found;
  list.textContent = '';
  $('#histOthers').hidden = true;
  if (f.loading) { $('#histCount').textContent = ''; list.append(el('div', 'none', T('Sohbetlerin içinde aranıyor…'))); return; }
  $('#histCount').textContent = T('{0} sohbet', f.results.length);
  if (f.failed) { list.append(el('div', 'none', T('Arama yapılamadı.'))); return; }
  if (!f.results.length) list.append(el('div', 'none', T('"{0}" hiçbir sohbette geçmiyor.', f.q)));
  for (const c of f.results) {
    const row = btn('conv found', null, () => openOldConversation(c, hist.aid));
    const when = Date.now() - c.mtime < 7 * 864e5 ? fmtAgo(c.mtime) : new Date(c.mtime).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' });
    const main = el('span', 'ct');
    main.append(el('b', '', c.title), el('small', '', (c.role === 'user' ? T('Sen') : 'Claude') + ': ' + c.snippet));
    row.append(main, el('span', 'cw', baseName(c.cwd) + ' · ' + (c.hits > 1 ? T('{0} yerde', c.hits) + ' · ' : '') + when));
    if (!c.exists && !c.openSid) { row.disabled = true; row.title = T('Bu sohbetin klasörü artık yok: {0}', c.cwd); }
    list.append(row);
  }
  if (f.partial) list.append(el('div', 'none', T('Süre doldu; yalnız en yeni sohbetler arandı.')));
}

function renderAllConversations() {
  if (hist.found) { renderFound(); return; }
  const list = $('#histList');
  list.textContent = '';
  const q = foldHist(hist.query).split(/\s+/).filter(Boolean);
  // Varsayılan: yalnız bu yuvaya girişli hesabın sohbetleri. Onay kutusu başka hesaba ait ve sahibi belirsiz olanları da gösterir.
  const pool = hist.all ? hist.items : hist.items.filter((c) => ownConv(hist, c));
  const others = hist.items.length - hist.items.filter((c) => ownConv(hist, c)).length;
  $('#histOthers').hidden = !others;
  $('#histOthersText').textContent = T('Başka hesaba ait ya da sahibi belirsiz {0} sohbeti de göster', others);
  const shown = pool.filter((c) => { const hay = foldHist(c.title + ' ' + c.cwd); return q.every((w) => hay.includes(w)); });
  $('#histCount').textContent = hist.items.length ? T('{0} sohbet', shown.length) : '';
  if (!shown.length) { list.append(el('div', 'none', hist.items.length ? T('Eşleşen sohbet yok.') : T('Bu hesapla bu bilgisayarda kayıtlı Claude Code sohbeti yok.'))); return; }
  // Klasöre göre gruplar; en son konuşulan klasör üstte.
  const groups = new Map();
  for (const c of shown) { const k = c.cwd.toLowerCase(); if (!groups.has(k)) groups.set(k, { cwd: c.cwd, list: [] }); groups.get(k).list.push(c); }
  for (const g of groups.values()) {
    const head = el('div', 'histhead');
    head.append(el('b', '', baseName(g.cwd)), el('span', '', g.cwd));
    head.title = g.cwd;
    list.append(head);
    for (const c of g.list) {
      const row = btn('conv', null, () => openOldConversation(c, hist.aid));
      const when = Date.now() - c.mtime < 7 * 864e5 ? fmtAgo(c.mtime) : new Date(c.mtime).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' });
      const tag = (c.archived ? T('arşiv') + ' · ' : '') + (hist.known && c.own === 'no' ? T('başka hesap') + ' · ' : (hist.known && c.own === 'unknown' ? T('sahibi belirsiz') + ' · ' : ''));
      row.append(el('span', 'ct', c.title), el('span', 'cw', tag + (c.openSid ? T('açık') + ' · ' + when : (c.exists ? when : T('klasör bulunamadı')))));
      if (!c.exists && !c.openSid) { row.disabled = true; row.title = T('Bu sohbetin klasörü artık yok: {0}', c.cwd); }
      list.append(row);
    }
  }
}

// Eski sohbeti kendi klasöründe yeni bir Tandem oturumu olarak açar (zaten açıksa ona geçer).
async function openOldConversation(c, aid) {
  closeAllConversations();
  if (c.openSid && A.sess.has(c.openSid)) { activate(c.openSid); return; }
  if (c.openElsewhere && A.sess.has(c.openElsewhere)) { activate(c.openElsewhere); toast(T('Bu sohbet başka bir hesabın oturumunda açık.')); return; }
  // Başka hesaba ait bir sohbet pencereden bilerek açıldıysa kendiliğinden kaldırılmaz; gizlenmiş bir sohbet yeniden açılabilir.
  if (c.own === 'no') lsAdd('duo.allowForeign', c.id);
  const s = await newSession(aid, c.cwd);
  if (s) {
    await resumeConversation(s, c.id);
    // Oturum, sohbetin Claude Code'daki adını taşır.
    // Claude masaüstü uygulamasında sabitliyse burada da sabitlenir.
    const patch = {};
    if (c.title && c.title !== '(başlıksız sohbet)') patch.title = c.title.slice(0, 60);
    if (c.starred) patch.pinned = true;
    if (Object.keys(patch).length) await updateSession(s, patch);
  }
  refreshCodeConvs(aid, true); // açılan sohbet soldaki eski sohbetler listesinden düşer
}

async function loadAllConversations(aid) {
  hist.aid = aid; hist.items = []; hist.found = null;
  for (const b of $('#histAccounts').children) b.setAttribute('aria-checked', String(b.dataset.aid === aid));
  $('#histList').textContent = '';
  $('#histList').append(el('div', 'none', T('Yükleniyor…')));
  $('#histCount').textContent = '';
  const r = await ikili.allConversations(aid).catch(() => null);
  if ($('#allconvs').hidden || hist.aid !== aid) return;
  if (!r || !r.ok) { $('#histList').textContent = ''; $('#histList').append(el('div', 'none', (r && r.error) || T('Sohbetler okunamadı.'))); return; }
  hist.items = r.items; hist.known = !!r.known;
  renderAllConversations();
}

function openAllConversations(aid) {
  let modal = $('#allconvs');
  if (!modal) {
    modal = el('div', 'modal'); modal.id = 'allconvs'; modal.hidden = true;
    const box = el('div', 'dialog histdlg');
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-labelledby', 'histTitle');
    const head = el('div', 'dhead');
    const title = el('b', '', T('Claude Code sohbetleri')); title.id = 'histTitle';
    const close = btn('tool icon', null, closeAllConversations); close.append(icon('close')); close.setAttribute('aria-label', T('Kapat'));
    head.append(title, close);
    const bar = el('div', 'histbar');
    const accounts = el('div', 'seg'); accounts.id = 'histAccounts';
    const input = el('input'); input.id = 'histSearch'; input.type = 'search'; input.spellcheck = false; input.autocomplete = 'off';
    input.placeholder = T('Adlarda ara… (Enter: sohbetlerin içinde ara)'); input.setAttribute('aria-label', T('Sohbetlerde ara'));
    input.addEventListener('input', () => { hist.query = input.value; hist.found = null; renderAllConversations(); });
    // Enter: yalnız adlarda değil, sohbetlerin içinde arar.
    input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && input.value.trim().length >= 2) { ev.preventDefault(); searchInside(input.value.trim()); } });
    const count = el('span', 'histcount'); count.id = 'histCount';
    bar.append(accounts, input, count);
    const list = el('div', 'histlist'); list.id = 'histList';
    const others = el('label', 'histothers'); others.id = 'histOthers'; others.hidden = true;
    const check = el('input'); check.type = 'checkbox';
    check.addEventListener('change', () => { hist.all = check.checked; renderAllConversations(); });
    const otext = el('span'); otext.id = 'histOthersText';
    others.append(check, otext);
    const foot = el('div', 'histfoot', T('Bir sohbete tıklayınca kendi klasöründe yeni bir oturum açılır ve sohbet kaldığı yerden sürer. Sohbetler hesaplar arasında taşınmaz.'));
    box.append(head, bar, list, others, foot);
    modal.append(box);
    modal.addEventListener('mousedown', (ev) => { if (ev.target === modal) closeAllConversations(); });
    document.body.append(modal);
  }
  // Hesap seçici (birden çok hesap varsa).
  const seg = $('#histAccounts');
  seg.textContent = '';
  const ids = Object.keys(A.accounts);
  seg.hidden = ids.length < 2;
  for (const id of ids) { const b = btn('segbtn', A.accounts[id].label, () => loadAllConversations(id)); b.dataset.aid = id; seg.append(b); }
  hist.query = ''; $('#histSearch').value = '';
  modal.hidden = false;
  loadAllConversations(A.accounts[aid] ? aid : A.current);
  $('#histSearch').focus();
}
function closeAllConversations() {
  const m = $('#allconvs');
  if (!m || m.hidden) return false;
  m.hidden = true;
  return true;
}
