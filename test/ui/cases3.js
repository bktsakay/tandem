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

// Claude'un gönderdiği görseller: yanıttaki Markdown görseli ve araç sonucundaki görseller.
const pics = [
  ['görsel: Claude yanıtında gönderir', async (X) => {
    await activate('bbbbbbbbbb');
    const file = window.__ENV.notes + '\\grafik.png';
    await X.send('resim göster ' + file);
    await X.idle();
    const msg = X.qa('.msg.asst', X.pane()).pop();
    const img = await X.until(() => { const i = X.q('img.mdimg', msg); return i && i.complete && i.naturalWidth === 320 ? i : null; }, 8000, 'görsel yüklenmedi: ' + msg.innerText.slice(0, 200));
    X.ok(img.dataset.path === file && new URL(img.src).pathname === '/api/pic', 'görsel saklanan kopyadan gelmiyor: ' + img.src);
    X.ok(img.getBoundingClientRect().width > 100 && img.getBoundingClientRect().right <= msg.getBoundingClientRect().right + 1, 'görsel sığmıyor');
    // Uzak adresteki görsel yüklenmez, bağlantı olarak kalır; olmayan dosya ve ağ yolu açıklamayla görünür.
    X.ok(X.qa('img', msg).length === 1, 'beklenmeyen görsel: ' + X.qa('img', msg).map((i) => i.src).join(' '));
    const link = X.q('a.imglink', msg);
    X.ok(link && link.href.startsWith('https://example.com/uzak.png') && link.innerText.includes('uzak görsel'), 'uzak görsel bağlantı olmadı');
    X.ok(!performance.getEntriesByType('resource').some((r) => r.name.includes('example.com')), 'uzak adrese istek gitti');
    X.ok(X.qa('.imgmiss', msg).length === 2, 'gösterilemeyen görsel sayısı ' + X.qa('.imgmiss', msg).length);
    X.ok(!X.q('.imgwait', msg), 'yer tutucu kaldı');
    X.ok(!window.__overflow().length, 'taşma: ' + window.__overflow().join(' | '));
    // Tıklayınca büyür; sağ tık menüsü görseli ve asıl dosyayı sunar.
    img.click();
    const box = await X.until(() => { const b = X.q('#lightbox'); return b && !b.hidden ? b : null; }, 3000, 'büyük önizleme açılmadı');
    X.ok(X.q('img', box).src === img.src && X.q('img', box).dataset.path === file, 'önizleme başka görseli gösteriyor');
    closeLightbox();
    const labels = contextItems(img).filter((i) => i !== 'hr').map((i) => i.label);
    for (const want of ['Görseli kopyala', 'Yolu kopyala', 'Klasörde göster']) X.ok(labels.includes(want), 'menüde yok: ' + want + ' (' + labels.join(', ') + ')');
    X.ok(msg.rawText.includes('![Sahte grafik]('), 'kopyalanan metin Markdown değil');
  }],
  ...[['buyuk-yatay.png', 3200, 1800, 'yatay'], ['buyuk-dikey.png', 1440, 3200, 'dikey']].map(([name, w, h, kind]) => ['görsel: büyük ' + kind + ' görsel sohbete sığar', new Function('X', `return (async () => {
    await activate('bbbbbbbbbb');
    await X.send('resim göster ' + window.__ENV.notes + '\\\\${name}');
    await X.idle();
    const msg = X.qa('.msg.asst', X.pane()).pop();
    const img = await X.until(() => { const i = X.q('img.mdimg', msg); return i && i.complete && i.naturalWidth === ${w} ? i : null; }, 15000, '${name} yüklenmedi');
    const r = img.getBoundingClientRect();
    X.ok(r.width <= 561 && r.height <= 421 && r.width > 150, '${name} sohbette ' + Math.round(r.width) + 'x' + Math.round(r.height));
    X.ok(Math.abs(r.width / r.height - ${w} / ${h}) < 0.02, '${name} oranı bozuldu: ' + (r.width / r.height).toFixed(3));
    X.ok(!window.__overflow().length, 'taşma: ' + window.__overflow().join(' | '));
    msg.previousElementSibling.scrollIntoView();
  })()`)]),
  ['görsel: büyük önizleme pencereye sığar', async (X) => {
    await activate('bbbbbbbbbb');
    const last = X.qa('img.mdimg', X.pane()).pop();
    last.click();
    const big = await X.until(() => { const b = X.q('#lightbox'); return b && !b.hidden ? X.q('img', b) : null; }, 3000, 'büyük önizleme açılmadı');
    await X.until(() => big.complete && big.naturalWidth > 0, 8000, 'önizleme yüklenmedi');
    const r = big.getBoundingClientRect();
    X.ok(r.height > 500 && r.bottom <= innerHeight && r.top >= 0 && r.right <= innerWidth, 'önizleme pencereye sığmıyor: ' + [r.left, r.top, r.width, r.height].map(Math.round).join(','));
  }],
  ['görsel: SVG gösterilir, içindeki betik çalışmaz', async (X) => {
    await activate('bbbbbbbbbb');
    await X.send('resim göster ' + window.__ENV.notes + '\\cizim.svg');
    await X.idle();
    const msg = X.qa('.msg.asst', X.pane()).pop();
    await X.until(() => { const i = X.q('img.mdimg', msg); return i && i.complete && i.naturalWidth === 200; }, 8000, 'SVG yüklenmedi');
    X.ok(!window.__svgRan, 'SVG içindeki betik çalıştı');
  }],
  ['görsel: araç sonucundaki görsel kartta görünür', async (X) => {
    await activate('bbbbbbbbbb');
    await X.send('ekran görüntüsünü oku');
    await X.idle();
    const g = X.qa('.tgroup', X.pane()).pop();
    X.ok(X.q('.tgpics', g).innerText === '1 görsel', 'araç satırında görsel sayısı: ' + X.q('.tgpics', g).innerText);
    X.q('.tg-head', g).click();
    const img = await X.until(() => { const i = X.q('img.timg', g); return i && i.complete && i.naturalWidth === 240 && i.getClientRects().length ? i : null; }, 8000, 'araç sonucundaki görsel görünmedi');
    X.ok(X.q('.tresult', g).innerText.includes('ekran.png okundu'), 'sonuç metni yok');
    X.ok(X.qa('img', g).length === 1, 'geçersiz veri görsel olarak çizildi');
    // Açılan kart kendi kutusunda kalır: içeriği sonraki iletinin üstüne binmez.
    const inside = (el) => { const a = el.getBoundingClientRect(); const b = g.getBoundingClientRect(); return a.top >= b.top - 1 && a.bottom <= b.bottom + 1; };
    for (const sel of ['.tdetail pre', '.tresult', 'img.timg']) X.ok(inside(X.q(sel, g)), 'kart içeriği kutusundan taşıyor: ' + sel);
    X.ok(g.nextElementSibling.getBoundingClientRect().top >= g.getBoundingClientRect().bottom - 1, 'araç kartı sonraki iletinin üstüne biniyor');
    img.click();
    await X.until(() => X.q('#lightbox') && !X.q('#lightbox').hidden, 3000, 'büyük önizleme açılmadı');
    closeLightbox();
    g.previousElementSibling.scrollIntoView();
  }],
  ['görsel: sayfa yenilenir', async () => { setTimeout(() => location.reload(), 150); return '@reload'; }],
  ['görsel: yeniden açılışta geçmişten gelir', async (X) => {
    await activate('bbbbbbbbbb');
    const imgs = await X.until(() => { const l = X.qa('img.mdimg', X.pane()); return l.length === 4 && l.every((i) => i.complete && i.naturalWidth > 0) ? l : null; }, 10000, 'geçmişteki görseller gelmedi: ' + X.qa('img.mdimg', X.pane()).length);
    X.ok(imgs[0].naturalWidth === 320, 'ilk görsel bozuk');
    X.ok(X.qa('.tgpics', X.pane()).some((n) => n.innerText === '1 görsel'), 'araç sonucundaki görsel geçmişte yok');
  }],
];

module.exports = { CONTRAST, more, pics };
