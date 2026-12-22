'use strict';
/* eslint-disable no-undef */
// Taramanın üçüncü bölümü: daha az kullanılan yollar (hep izin ver, geri alma, dal değiştirme, yedek klasör seçici,
// sohbet değiştirme, çalışırken kapatma) ve iki temada okunabilirlik.

// Görünen metinlerin zemine göre karşıtlığını ölçer; açıkça okunmayanları (oran < 3) döndürür (sayfa içinde çalışır).
const CONTRAST = `window.__contrast = (root) => {
  const parse = (c) => { const m = /rgba?\\(([^)]+)\\)/.exec(c); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const over = (top, base) => ({ r: top.r * top.a + base.r * (1 - top.a), g: top.g * top.a + base.g * (1 - top.a), b: top.b * top.a + base.b * (1 - top.a), a: 1 });
  const bgOf = (el) => {
    const stack = [];
    for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a > 0) { stack.push(c); if (c.a >= 1) break; } }
    let base = parse(getComputedStyle(document.documentElement).backgroundColor);
    if (!base || base.a === 0) base = { r: 255, g: 255, b: 255, a: 1 };
    for (const c of stack.reverse()) base = over(c, base);
    return base;
  };
  const bad = new Map();
  const walk = document.createTreeWalker(root || document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const t = walk.currentNode.nodeValue.trim();
    const el = walk.currentNode.parentElement;
    if (t.length < 2 || !el || !el.getClientRects().length) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility !== 'visible' || Number(cs.opacity) < 0.5 || el.closest('[disabled], [aria-disabled="true"], .xterm, svg, .codeview, .codeblock, [hidden]')) continue;
    if (cs.maskImage && cs.maskImage !== 'none' && t.length > 40) continue; // sonu solan uzun adlar
    let fg = parse(cs.color); if (!fg) continue;
    const bg = bgOf(el);
    if (fg.a < 1) fg = over(fg, bg);
    const a = lum(fg); const b = lum(bg);
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    if (ratio < 3) { const key = (el.className || el.tagName).toString().slice(0, 30) + ' «' + t.slice(0, 18) + '»'; if (!bad.has(key)) bad.set(key, ratio.toFixed(1)); }
  }
  return [...bad].map(([k, v]) => k + ' ' + v);
}; 'ok'`;

const more = [
  ['izin: Hep izin ver', async (X) => {
    await X.send('değeri güncelle');
    const p = await X.until(() => X.q('.perm', X.pane()), 12000, 'izin kartı gelmedi');
    const b = X.btnBy(p, 'Hep izin ver');
    X.ok(b, 'Hep izin ver düğmesi yok');
    b.click();
    await X.idle();
    X.ok(!X.q('.perm', X.pane()), 'izin kartı kapanmadı');
    X.ok(X.q('.turncard', X.pane()), 'tur bitmedi');
  }],
  ['geri al: turun dosya değişiklikleri', async (X) => {
    const undo = X.qa('.turncard .undo', X.pane()).pop();
    X.ok(undo, 'Geri al düğmesi yok');
    undo.click();
    await X.until(() => !X.q('#menu').hidden || !X.q('#toast').hidden, 8000, 'geri alma ne menü ne bildirim gösterdi');
    if (!X.q('#menu').hidden) {
      X.ok(!/undefined|null|NaN/.test(X.q('#menu').innerText), 'menüde bozuk metin: ' + X.q('#menu').innerText);
      X.qa('#menu button').find((x) => x.innerText.includes('Evet')).click();
      await X.until(() => X.chatText().includes('geri alındı') || !X.q('#toast').hidden, 8000, 'geri alma sonucu gösterilmedi');
    }
    X.ok(!/undefined|\[object/.test(X.q('#toast').textContent), 'bildirimde bozuk metin: ' + X.q('#toast').textContent);
  }],
  ['izin beklerken yazılan ileti sıraya giriyor', async (X) => {
    await X.send('değeri güncelle');
    const p = await X.until(() => X.q('.perm', X.pane()), 12000, 'izin kartı gelmedi');
    await X.send('sonra şunu da yap, değeri güncelle');
    X.ok(X.S().queue.length === 1, 'ileti sıraya girmedi: ' + X.S().queue.length);
    X.ok(X.q('.perm', X.pane()) === p, 'izin kartı kayboldu');
    X.btnBy(p, 'Reddet').click();
    const p2 = await X.until(() => { const c = X.q('.perm', X.pane()); return c && c !== p ? c : null; }, 20000, 'sıradaki ileti gönderilmedi');
    X.ok(!X.S().queue.length, 'sıra boşalmadı');
    X.btnBy(p2, 'Reddet').click();
    await X.idle();
  }],
  ['dal değiştirme', async (X) => {
    const list = await ikili.branches(X.S().sid);
    const names = (Array.isArray(list) ? list : list.branches || []).map((b) => (typeof b === 'string' ? b : b.name));
    X.ok(names.includes('main') && names.includes('ozellik'), 'dallar: ' + JSON.stringify(list).slice(0, 120));
    const r = await ikili.switchBranch(X.S().sid, 'main');
    X.ok(r.ok, 'dal değişmedi: ' + r.error);
    await refreshGit(X.S());
    await X.until(() => X.q('#titleBranch').innerText.includes('main'), 5000, 'başlıktaki dal güncellenmedi: ' + X.q('#titleBranch').innerText);
    const bad = await ikili.switchBranch(X.S().sid, 'olmayan-dal');
    X.ok(!bad.ok && bad.error, 'olmayan dala geçiş hata vermedi');
    await ikili.switchBranch(X.S().sid, 'ozellik');
    await refreshGit(X.S());
  }],
  ['yedek klasör seçici: gez, seç, oturum aç', async (X) => {
    openPickerFallback({ mode: 'new', account: 'a1' });
    X.ok(!X.q('#picker').hidden, 'seçici açılmadı');
    await pickerGo(window.__ENV.repo);
    await X.until(() => X.qa('#pickerList button, #pickerList .ditem').some((b) => b.innerText.includes('src')), 6000, 'alt klasörler listelenmedi');
    X.ok(X.q('#pickerPath').value.toLowerCase() === window.__ENV.repo.toLowerCase(), 'yol kutusu: ' + X.q('#pickerPath').value);
    await pickerGo('');
    await X.until(() => X.qa('#pickerList button, #pickerList .ditem').some((b) => /^[A-Z]:/.test(b.innerText.trim())), 6000, 'sürücüler listelenmedi');
    await pickerGo(window.__ENV.notes);
    const n = A.sess.size;
    X.q('#pickerOk').click();
    await X.until(() => A.sess.size === n + 1 && X.q('#picker').hidden, 6000, 'seçiciden oturum açılmadı');
    X.ok(X.S().cwd.toLowerCase() === window.__ENV.notes.toLowerCase(), 'yanlış klasör: ' + X.S().cwd);
    await closeSession(X.S());
  }],
  ['sohbet değiştirme: eski sohbete dön, sonra yeni sohbet', async (X) => {
    const s = await (async () => { await newSession('a1', window.__ENV.repo); return X.S(); })();
    await openConversations(s);
    const row = await X.until(() => X.qa('#convList .conv').find((b) => b.innerText.includes('Eski sohbet iki')), 8000, 'sohbet listesi gelmedi');
    row.click();
    await X.until(() => X.qa('.msg', s.pane).length >= 2 && X.q('.chat-inner', s.pane).innerText.includes('başka konu'), 8000, 'eski sohbet yüklenmedi');
    await X.until(() => s.st.running, 8000, 'oturum yeniden açılmadı');
    await resetSession(s);
    await X.until(() => !X.qa('.msg', s.pane).length, 5000, 'yeni sohbette eski iletiler kaldı');
    await X.send('değeri güncelle');
    const p = await X.until(() => X.q('.perm', s.pane), 15000, 'yeni sohbette yanıt gelmedi');
    X.ok(!/Devam edilen sohbet: [0-9a-f]{8}-/.test(X.chatText()), 'yeni sohbet eski kaydı sürdürüyor');
    X.btnBy(p, 'Reddet').click();
    await X.idle();
    await closeSession(s);
    lsClear('duo.hiddenConvs');
  }],
  ['çalışırken kapatılan oturum iz bırakmıyor', async (X) => {
    await newSession('a1', window.__ENV.notes);
    const s = X.S();
    await X.send('bekle biraz');
    await X.until(() => s.st.busy, 6000, 'tur başlamadı');
    await X.send('sırada kalacak');
    await closeSession(s);
    await X.w(1200);
    X.ok(!A.sess.has(s.sid), 'oturum kapanmadı');
    X.ok(!X.qa('#groups .srow').some((r) => r.dataset.sid === s.sid), 'kapanan oturum sol çubukta kaldı');
    X.ok(A.activeSid && A.sess.has(A.activeSid), 'kapanınca etkin oturum kalmadı');
    X.ok(!document.querySelector('.pane[data-sid="' + s.sid + '"]') || !s.pane.isConnected, 'kapanan oturumun bölmesi sayfada kaldı');
  }],
  ['okunabilirlik: koyu ve açık temada metin karşıtlığı', async (X) => {
    const out = [];
    for (const theme of ['dark', 'light']) {
      await saveDuo({ theme }); await X.w(350);
      const scan = (where, root) => { for (const b of window.__contrast(root)) out.push(theme + ' ' + where + ': ' + b); };
      scan('ana');
      openSettings(); await X.w(400); scan('ayarlar', X.q('#settings')); closeSettings();
      openPalette(); scan('palet', X.q('#palette')); closePalette();
      X.q('.ringbtn').click(); await X.until(() => X.qa('#usageBody .meter').length >= 2, 12000, 'kullanım gelmedi'); await X.w(300); scan('kullanım', X.q('#usage')); closeUsage();
      await openContext(); await X.until(() => X.qa('.cxrow').length >= 5, 6000, 'bağlam gelmedi'); scan('bağlam', X.q('#ctx')); closeDetail();
      X.q('#titleMore').click(); await X.w(100); scan('menü', X.q('#menu')); closeMenu();
      await X.send('değeri güncelle');
      const p = await X.until(() => X.q('.perm', X.pane()), 12000, 'izin kartı gelmedi');
      scan('izin kartı', p);
      X.btnBy(p, 'Reddet').click();
      await X.idle();
    }
    await saveDuo({ theme: 'dark' });
    X.ok(!out.length, [...new Set(out)].slice(0, 16).join(' | '));
  }],
  ['açık tema: palet açıkken görünüm', async (X) => {
    await saveDuo({ theme: 'light' });
    openPalette();
    X.ok(document.documentElement.dataset.theme === 'light' && X.qa('.palrow').length > 5, 'açık temada palet açılmadı');
  }],
  ['koyu temaya dönüş: palet açıkken görünüm', async (X) => {
    await saveDuo({ theme: 'dark' });
    openPalette();
    X.ok(!document.documentElement.dataset.theme, 'koyu temaya dönmedi');
  }],
];

module.exports = { CONTRAST, more };
