'use strict';
/* global A, $, el, btn, T, icon, toast, baseName, locale, ikili, activate, newSession, resumeConversation, updateSession, refreshCodeConvs, fmtAgo */
// Claude Code sohbetleri: hesabın bu bilgisayardaki tüm eski sohbetleri (her klasörden). Bir sohbete tıklayınca
// o klasörde yeni bir oturum açılır ve sohbet kaldığı yerden sürer. Kayıtlar Claude Code'un kendi dosyalarından okunur.

const hist = { aid: null, items: [], query: '' };
const foldHist = (t) => String(t || '').replace(/[İIı]/g, 'i').toLowerCase();

function renderAllConversations() {
  const list = $('#histList');
  list.textContent = '';
  const q = foldHist(hist.query).split(/\s+/).filter(Boolean);
  const shown = hist.items.filter((c) => { const hay = foldHist(c.title + ' ' + c.cwd); return q.every((w) => hay.includes(w)); });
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
      row.append(el('span', 'ct', c.title), el('span', 'cw', c.openSid ? T('açık') + ' · ' + when : (c.exists ? when : T('klasör bulunamadı'))));
      if (!c.exists && !c.openSid) { row.disabled = true; row.title = T('Bu sohbetin klasörü artık yok: {0}', c.cwd); }
      list.append(row);
    }
  }
}

// Eski sohbeti kendi klasöründe yeni bir Tandem oturumu olarak açar (zaten açıksa ona geçer).
async function openOldConversation(c, aid) {
  closeAllConversations();
  if (c.openSid && A.sess.has(c.openSid)) { activate(c.openSid); return; }
  const s = await newSession(aid, c.cwd);
  if (s) {
    await resumeConversation(s, c.id);
    // Oturum, sohbetin Claude Code'daki adını taşır.
    if (c.title && c.title !== '(başlıksız sohbet)') await updateSession(s, { title: c.title.slice(0, 60) });
  }
  refreshCodeConvs(aid, true); // açılan sohbet soldaki eski sohbetler listesinden düşer
}

async function loadAllConversations(aid) {
  hist.aid = aid; hist.items = [];
  for (const b of $('#histAccounts').children) b.setAttribute('aria-checked', String(b.dataset.aid === aid));
  $('#histList').textContent = '';
  $('#histList').append(el('div', 'none', T('Yükleniyor…')));
  $('#histCount').textContent = '';
  const r = await ikili.allConversations(aid).catch(() => null);
  if ($('#allconvs').hidden || hist.aid !== aid) return;
  if (!r || !r.ok) { $('#histList').textContent = ''; $('#histList').append(el('div', 'none', (r && r.error) || T('Sohbetler okunamadı.'))); return; }
  hist.items = r.items;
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
    input.placeholder = T('Sohbetlerde ara…'); input.setAttribute('aria-label', T('Sohbetlerde ara'));
    input.addEventListener('input', () => { hist.query = input.value; renderAllConversations(); });
    const count = el('span', 'histcount'); count.id = 'histCount';
    bar.append(accounts, input, count);
    const list = el('div', 'histlist'); list.id = 'histList';
    const foot = el('div', 'histfoot', T('Bir sohbete tıklayınca kendi klasöründe yeni bir oturum açılır ve sohbet kaldığı yerden sürer. Sohbetler hesaplar arasında taşınmaz.'));
    box.append(head, bar, list, foot);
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
