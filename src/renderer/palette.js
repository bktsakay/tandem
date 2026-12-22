'use strict';
/* global A, $, el, btn, T, icon, sessName, baseName, activate, startNewSession, openFind, toggleTerminal, resetSession,
   openConversations, exportConversation, openPicker, setSide, setCtx, openSettings, openUsage, selectAccount, saveDuo, toggleSplit */
// Komut paleti (Ctrl+K): oturumlar ve tüm eylemler tek yerden aranır. Kısayol listesi (Ctrl+/ ya da F1).

const foldKey = (t) => String(t || '').replace(/[İIı]/g, 'i').toLowerCase();
const pal = { items: [], shown: [], index: 0 };

function paletteItems() {
  const s = A.sess.get(A.activeSid);
  const out = [];
  const act = (label, key, run) => out.push({ kind: 'act', label, key, run });
  const later = (fn) => () => setTimeout(fn, 0); // menü açan eylemler palet kapandıktan sonra çalışır
  // Oturumlar: en son kullanılan üstte, tüm hesaplardan.
  const sessions = [...A.sess.values()].filter((x) => !x.archived).sort((a, b) => (b.lastUsed || 0) - (a.lastUsed || 0));
  for (const x of sessions) {
    if (x.sid === A.activeSid) continue;
    out.push({ kind: 'sess', label: sessName(x), sub: A.accounts[x.account].label + ' · ' + baseName(x.cwd), color: A.accounts[x.account].color, run: () => activate(x.sid) });
  }
  act(T('Yeni oturum'), '', () => startNewSession());
  act(T('Claude Code sohbetleri'), '', () => openAllConversations(A.current));
  act(T('Claude sohbeti (ayrı pencere)'), '', () => openChatWindow(A.current));
  for (const [id, acc] of Object.entries(A.accounts)) if (id !== A.current) act(T('Claude sohbeti: {0}', acc.label), '', () => openChatWindow(id));
  if (s) {
    act(T('Sohbette ara'), 'Ctrl+F', () => openFind(s));
    act(T('Terminali aç ya da kapat'), 'Ctrl+J', () => toggleTerminal(s));
    if (typeof toggleSplit === 'function') act(T('Yan yana görünümü aç ya da kapat'), 'Ctrl+\\', () => toggleSplit());
    act(T('Model değiştir'), '', later(() => $('.f-model', s.pane).click()));
    act(T('Efor değiştir'), '', later(() => $('.f-effort', s.pane).click()));
    act(T('İzin kipini değiştir'), '', later(() => $('.f-mode', s.pane).click()));
    act(T('Yeni sohbet'), '', () => resetSession(s));
    act(T('Eski sohbetler'), '', () => openConversations(s));
    act(T('Sohbeti dışa aktar'), '', () => exportConversation(s));
    act(T('Klasörü değiştir'), '', () => openPicker({ mode: 'change', sid: s.sid }));
  }
  act(T('Sol çubuğu göster ya da gizle'), '', () => setSide(document.body.classList.contains('no-side')));
  act(T('Sağ paneli göster ya da gizle'), '', () => setCtx(!$('#ctxShow').hidden));
  act(T('Kullanım ve sınırlar'), '', () => openUsage(A.current));
  act(T('Ayarlar'), '', () => openSettings());
  act(T('Kısayollar'), 'Ctrl+/', () => openShortcuts());
  act(T('Tanıtım turu'), '', () => openGuide());
  if (window.chrome && window.chrome.webview) act(T('Tandem\'den çık'), '', () => window.chrome.webview.postMessage('quit'));
  act(T('Tema: koyu'), '', () => saveDuo({ theme: 'dark' }));
  act(T('Tema: açık'), '', () => saveDuo({ theme: 'light' }));
  act(T('Tema: sistemle aynı'), '', () => saveDuo({ theme: 'system' }));
  for (const [id, acc] of Object.entries(A.accounts)) if (id !== A.current) act(T('Hesaba geç: {0}', acc.label), '', () => selectAccount(id));
  return out;
}

function renderPalette() {
  const list = $('#palList');
  const q = foldKey($('#palInput').value).split(/\s+/).filter(Boolean);
  const match = (it) => { const hay = foldKey(it.label + ' ' + (it.sub || '')); return q.every((w) => hay.includes(w)); };
  let shown = pal.items.filter(match);
  // Arama yokken: son oturumlardan birkaçı, sonra eylemler.
  if (!q.length) shown = [...shown.filter((x) => x.kind === 'sess').slice(0, 6), ...shown.filter((x) => x.kind === 'act')];
  pal.shown = shown;
  pal.index = Math.max(0, Math.min(pal.index, shown.length - 1));
  list.textContent = '';
  if (!shown.length) { list.append(el('div', 'palempty', T('Eşleşen bir şey yok'))); return; }
  let lastKind = '';
  shown.forEach((it, i) => {
    if (it.kind !== lastKind) { list.append(el('div', 'palhead', it.kind === 'sess' ? T('Oturumlar') : T('Eylemler'))); lastKind = it.kind; }
    const row = btn('palrow' + (i === pal.index ? ' on' : ''), null, () => runPalette(i));
    row.setAttribute('role', 'option'); row.setAttribute('aria-selected', String(i === pal.index));
    if (it.kind === 'sess') { const d = el('span', 'adot'); d.style.background = it.color; row.append(d); }
    const main = el('span', 'pallabel', it.label);
    if (it.sub) main.append(el('small', '', it.sub));
    row.append(main);
    if (it.key) row.append(el('kbd', '', it.key));
    row.addEventListener('mousemove', () => { if (pal.index !== i) { pal.index = i; for (const x of list.querySelectorAll('.palrow')) x.classList.toggle('on', x === row); } });
    list.append(row);
  });
  const on = list.querySelector('.palrow.on');
  if (on) on.scrollIntoView({ block: 'nearest' });
}
function runPalette(i) {
  const it = pal.shown[i];
  closePalette();
  if (it) it.run();
}
function ensurePalette() {
  if ($('#palette')) return;
  const modal = el('div', 'modal palmodal'); modal.id = 'palette'; modal.hidden = true;
  const box = el('div', 'palbox');
  box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', T('Komut paleti'));
  const input = el('input'); input.id = 'palInput'; input.type = 'text'; input.spellcheck = false; input.autocomplete = 'off';
  input.placeholder = T('Oturum ya da eylem ara…'); input.setAttribute('aria-label', T('Oturum ya da eylem ara'));
  const list = el('div', 'pallist'); list.id = 'palList'; list.setAttribute('role', 'listbox');
  box.append(input, list);
  modal.append(box);
  document.body.append(modal);
  modal.addEventListener('mousedown', (ev) => { if (ev.target === modal) closePalette(); });
  input.addEventListener('input', () => { pal.index = 0; renderPalette(); });
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); const n = pal.shown.length; if (n) { pal.index = (pal.index + (ev.key === 'ArrowDown' ? 1 : n - 1)) % n; renderPalette(); } }
    else if (ev.key === 'Enter') { ev.preventDefault(); runPalette(pal.index); }
    else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); closePalette(); }
  });
}
function openPalette() {
  ensurePalette();
  if (!$('#palette').hidden) { closePalette(); return; }
  pal.items = paletteItems(); pal.index = 0;
  $('#palInput').value = '';
  $('#palette').hidden = false;
  renderPalette();
  $('#palInput').focus();
}
function closePalette() {
  const m = $('#palette');
  if (!m || m.hidden) return false;
  m.hidden = true;
  const s = A.sess.get(A.activeSid);
  if (s) s.ta.focus();
  return true;
}

// ---------- kısayol listesi ----------
function openShortcuts() {
  let modal = $('#shortcuts');
  if (!modal) {
    modal = el('div', 'modal'); modal.id = 'shortcuts';
    modal.addEventListener('mousedown', (ev) => { if (ev.target === modal) closeShortcuts(); });
    document.body.append(modal);
  }
  modal.textContent = '';
  const box = el('div', 'dialog keysdlg');
  box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
  const head = el('div', 'dhead');
  const close = btn('tool icon', null, closeShortcuts); close.append(icon('close')); close.setAttribute('aria-label', T('Kapat'));
  head.append(el('b', '', T('Kısayollar')), close);
  const body = el('div', 'keysbody');
  const send = A.settings.sendKey === 'ctrlEnter';
  const groups = [
    [T('Genel'), [
      ['Ctrl+K', T('Komut paleti: oturum ya da eylem ara')],
      ['Ctrl+1 … 9', T('Listedeki oturuma geç')],
      ['Ctrl+\\', T('Yan yana görünümü aç ya da kapat')],
      ['Ctrl+J', T('Terminali aç ya da kapat')],
      ['Ctrl+F', T('Sohbette ara')],
      ['Ctrl+/', T('Bu listeyi göster')],
    ]],
    [T('Yazı kutusu'), [
      [send ? 'Ctrl+Enter' : 'Enter', T('İletiyi gönder')],
      [send ? 'Enter' : 'Shift+Enter', T('Yeni satır')],
      ['/', T('Komut önerileri')],
      ['@', T('Dosya önerileri')],
      ['Ctrl+V', T('Panodaki görseli ekle')],
      ['Esc', T('Claude\'u durdur')],
    ]],
    [T('İzin kartı (yazı kutusu boşken)'), [
      ['Enter', T('İzin ver')],
      ['Esc', T('Reddet')],
    ]],
    [T('Oturum menüsü açıkken'), [
      ['P', T('Sabitle')], ['R', T('Yeniden adlandır')], ['F', T('Dallandır')], ['A', T('Arşivle')], ['Backspace', T('Sil')],
    ]],
  ];
  for (const [title, rows] of groups) {
    const sec = el('section', 'keysec');
    sec.append(el('h3', '', title));
    for (const [key, text] of rows) { const r = el('div', 'keyrow'); r.append(el('span', '', text), el('kbd', '', key)); sec.append(r); }
    body.append(sec);
  }
  box.append(head, body);
  modal.append(box);
  modal.hidden = false;
}
function closeShortcuts() {
  const m = $('#shortcuts');
  if (!m || m.hidden) return false;
  m.hidden = true;
  return true;
}
