'use strict';
/* global A, $, T, toast, ikili, openMenu, closeMenu, sessionMenu, accountMenu, addFile */
// Sağ tık: tarayıcının menüsü yerine, tıklanan yere göre uygulamanın kendi menüsü.
// (Oturum satırları kendi menülerini side.js'te açar.)

function copyText(text, done) {
  navigator.clipboard.writeText(text).then(() => toast(done || T('Kopyalandı')), () => toast(T('Kopyalanamadı.')));
}

// Görseli panoya koyar (pano yalnız PNG kabul eder; başka türler önce PNG'ye çevrilir).
async function copyImage(img) {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
    canvas.getContext('2d').drawImage(img, 0, 0);
    const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    toast(T('Görsel kopyalandı.'));
  } catch { toast(T('Görsel kopyalanamadı.')); }
}

// Panodakini yazı alanına yapıştırır; oturumun yazı kutusunda panodaki görsel ek olarak eklenir.
async function pasteInto(field) {
  const s = A.sess.get(A.activeSid);
  if (s && field === s.ta && navigator.clipboard.read) {
    try {
      let added = false;
      for (const it of await navigator.clipboard.read()) {
        const type = it.types.find((t) => t.startsWith('image/'));
        if (!type || it.types.includes('text/plain')) continue;
        await addFile(s, new File([await it.getType(type)], 'pano.png', { type }));
        added = true;
      }
      if (added) { field.focus(); return; }
    } catch { /* görsel okunamadıysa metni dene */ }
  }
  let text = '';
  try { text = await navigator.clipboard.readText(); } catch { toast(T('Pano okunamadı.')); return; }
  field.focus();
  if (text) document.execCommand('insertText', false, text);
}

const TEXT_INPUTS = /^(text|search|url|email|tel|password|number|)$/;

function contextItems(target) {
  const s = A.sess.get(A.activeSid);

  // Terminal bölmesi: seçim xterm'in kendisinde tutulur.
  if (target.closest('.termbox') && s && s.xterm) {
    const picked = s.xterm.hasSelection() ? s.xterm.getSelection() : '';
    return [
      { label: T('Kopyala'), right: 'Ctrl+C', disabled: !picked, onClick: () => { copyText(picked); s.xterm.clearSelection(); } },
      { label: T('Yapıştır'), right: 'Ctrl+V', onClick: async () => { try { s.xterm.paste(await navigator.clipboard.readText()); } catch { toast(T('Pano okunamadı.')); } s.xterm.focus(); } },
      'hr',
      { label: T('Temizle'), onClick: () => { s.xterm.clear(); s.xterm.focus(); } },
    ];
  }

  // Yazı alanları.
  const field = target.closest('textarea, input');
  if (field && !field.disabled && (field.tagName === 'TEXTAREA' || TEXT_INPUTS.test(field.type))) {
    const picked = field.selectionStart !== field.selectionEnd;
    const run = (cmd) => () => { field.focus(); document.execCommand(cmd); };
    return [
      { label: T('Kes'), right: 'Ctrl+X', disabled: !picked || field.readOnly, onClick: run('cut') },
      { label: T('Kopyala'), right: 'Ctrl+C', disabled: !picked, onClick: run('copy') },
      { label: T('Yapıştır'), right: 'Ctrl+V', disabled: field.readOnly, onClick: () => pasteInto(field) },
      'hr',
      { label: T('Tümünü seç'), right: 'Ctrl+A', disabled: !field.value, onClick: () => { field.focus(); field.select(); } },
    ];
  }

  const items = [];
  const group = (...list) => { if (items.length) items.push('hr'); items.push(...list); };
  const picked = String(window.getSelection() || '');
  if (picked.trim()) group({ label: T('Kopyala'), right: 'Ctrl+C', onClick: () => copyText(picked) });

  const link = target.closest('a[href]');
  if (link) {
    group(
      { label: T('Bağlantıyı aç'), onClick: () => link.click() },
      { label: T('Bağlantıyı kopyala'), onClick: () => copyText(link.href, T('Bağlantı kopyalandı.')) },
    );
  }
  // Claude'un gönderdiği görsel: panoya kopyala, asıl dosyanın yolunu kopyala, klasöründe göster.
  const pic = target.closest('img.mdimg, img.timg, #lightbox img');
  if (pic && pic.src) {
    const file = pic.dataset.path || '';
    group({ label: T('Görseli kopyala'), onClick: () => copyImage(pic) });
    if (file) items.push({ label: T('Yolu kopyala'), onClick: () => copyText(file, T('Yol kopyalandı.')) }, { label: T('Klasörde göster'), onClick: () => ikili.reveal(file) });
  }
  const code = target.closest('.codeblock');
  if (code && code.querySelector('pre')) group({ label: T('Kodu kopyala'), onClick: () => copyText(code.querySelector('pre').innerText) });

  const msg = target.closest('.msg');
  if (msg) {
    const raw = msg.rawText || (msg.querySelector('.md, .utext') || msg).innerText;
    if (raw && raw.trim()) group({ label: T('İletiyi kopyala'), onClick: () => copyText(raw) });
  }
  const chat = target.closest('.chat-inner');
  if (chat && chat.querySelector('.msg')) {
    group({ label: T('Tümünü seç'), onClick: () => window.getSelection().selectAllChildren(chat) });
  }
  return items;
}

function wireContextMenu() {
  document.addEventListener('contextmenu', (ev) => {
    if (ev.defaultPrevented) return; // öğe kendi menüsünü açtı
    ev.preventDefault();
    const target = ev.target instanceof Element ? ev.target : ev.target.parentElement;
    if (!target || target.closest('#menu')) return;
    const at = { x: ev.clientX, y: ev.clientY };
    const s = A.sess.get(A.activeSid);
    if (target.closest('#titleName') && s) { sessionMenu(s, at); return; }
    if (target.closest('#accounts .acct')) { accountMenu(at); return; }
    const items = contextItems(target);
    if (items.length) openMenu(at, items, { noFocus: true }); else closeMenu();
  });
}
