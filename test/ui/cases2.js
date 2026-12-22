'use strict';
/* eslint-disable no-undef */
// Taramanın ikinci bölümü: kenar durumlar (durdurma, çökme, zararlı içerik, dar pencere), dil değişimi ve
// en sonda oturumların tümünün kapanması. cases.js'teki durumlardan sonra çalışır.

// Sayfanın yatay taşmadığını ve görünen düğmelerin pencere içinde kaldığını denetler (sayfa içinde çalışır).
const OVERFLOW = `window.__overflow = () => {
  const bad = [];
  const W = window.innerWidth;
  if (document.documentElement.scrollWidth > W + 1) bad.push('sayfa yatay taşıyor: ' + document.documentElement.scrollWidth + ' > ' + W);
  const s = A.sess.get(A.activeSid);
  const chat = s && s.pane.querySelector('.chat');
  if (chat && chat.scrollWidth > chat.clientWidth + 1) bad.push('sohbet yatay taşıyor: ' + chat.scrollWidth + ' > ' + chat.clientWidth);
  for (const b of document.querySelectorAll('.titlebar button, .composer button, .acctbar button, #ctx button')) {
    const r = b.getBoundingClientRect();
    if (!r.width || getComputedStyle(b).visibility !== 'visible' || b.closest('[hidden]')) continue;
    if (r.right > W + 1 || r.left < -1) bad.push('pencere dışında: ' + (b.id || b.className || b.innerText).toString().slice(0, 30) + ' (' + Math.round(r.left) + '–' + Math.round(r.right) + ')');
  }
  return bad;
}; 'ok'`;

const edge = [
  ['durdurma: çalışan tur kesiliyor, sonraki ileti çalışıyor', async (X) => {
    await X.send('bekle biraz');
    await X.until(() => X.S().st.busy && X.S().sendBtn.classList.contains('stop'), 6000, 'durdur düğmesi görünmedi');
    await X.w(900);
    X.S().sendBtn.click();
    await X.until(() => !X.S().st.busy, 8000, 'durdurma turu bitirmedi');
    X.ok(X.q('.typing', X.pane()).hidden, 'durdurunca gösterge açık kaldı');
    X.ok(!X.S().sendBtn.classList.contains('stop'), 'düğme durdur kipinde kaldı');
    await X.send('değeri güncelle');
    const p = await X.until(() => X.q('.perm', X.pane()), 12000, 'durdurmadan sonra yanıt gelmedi');
    X.btnBy(p, 'Reddet').click();
    await X.idle();
  }],
  ['durdurma: Esc ve izin beklerken durdurma', async (X) => {
    await X.send('bekle biraz');
    await X.until(() => X.S().st.busy, 6000, 'tur başlamadı');
    await X.w(600);
    X.S().ta.focus();
    X.S().ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await X.until(() => !X.S().st.busy, 8000, 'Esc turu durdurmadı');
  }],
  ['çökme: süreç ölünce not düşülüyor, yeni iletide yeniden başlıyor', async (X) => {
    await X.send('çök lütfen');
    await X.until(() => !X.S().st.busy && !X.S().st.running, 10000, 'çökünce oturum çalışıyor görünmeye devam etti');
    await X.until(() => X.chatText().includes('beklenmedik biçimde kapandı'), 4000, 'çökme notu yok');
    X.ok(X.q('.typing', X.pane()).hidden, 'çökünce gösterge açık kaldı');
    await X.send('değeri güncelle');
    const p = await X.until(() => X.q('.perm', X.pane()), 15000, 'çökmeden sonra yeniden başlamadı');
    X.btnBy(p, 'Reddet').click();
    await X.idle();
  }],
  ['zararlı içerik: HTML çalışmıyor, uzun satır taşmıyor', async (X) => {
    await X.send('biçim sınaması');
    await X.idle();
    await X.w(300);
    X.ok(window.__xss === undefined, 'yanıttaki HTML çalıştı');
    const inner = X.q('.chat-inner', X.pane());
    X.ok(!inner.querySelector('script, img[onerror], [onclick]'), 'yanıttan HTML öğesi üretildi');
    X.ok(![...inner.querySelectorAll('a')].some((a) => /^javascript:/i.test(a.getAttribute('href') || '')), 'javascript: bağlantısı üretildi');
    X.ok([...inner.querySelectorAll('a')].some((a) => a.href === 'https://example.com/a?b=1&c=2'), 'https bağlantısı yok');
    X.ok(inner.querySelector('table') && inner.querySelector('.codeblock') && inner.querySelector('blockquote') && inner.querySelector('li li'), 'tablo, kod, alıntı ya da iç içe liste çizilmedi');
    const bad = window.__overflow();
    X.ok(!bad.length, bad.join(' | '));
  }],
  ['zararlı içerik: kullanıcı iletisi ve oturum adı', async (X) => {
    const evil = '<img src=x onerror="window.__xss=2"> ' + 'y'.repeat(500) + ' bekle';
    await X.send(evil);
    await X.until(() => X.S().st.busy, 6000, 'tur başlamadı');
    X.S().sendBtn.click();
    await X.until(() => !X.S().st.busy, 8000, 'tur bitmedi');
    const s = A.sess.get('bbbbbbbbbb');
    await updateSession(s, { title: '<img src=x onerror="window.__xss=3">' + 'Çok uzun bir oturum adı '.repeat(8) });
    await X.w(300);
    X.ok(window.__xss === undefined, 'kullanıcı metnindeki HTML çalıştı');
    X.ok(!document.querySelector('#side img[onerror], .chat-inner img[onerror]'), 'HTML öğesi üretildi');
    const bad = window.__overflow();
    const groups = X.q('#groups');
    if (groups.scrollWidth > groups.clientWidth + 1) bad.push('sol çubuk listesi yatay taşıyor: ' + groups.scrollWidth + ' > ' + groups.clientWidth);
    const edge = X.q('#side').getBoundingClientRect().right;
    for (const r of X.qa('#groups .srow, #groups .ghead')) if (r.getBoundingClientRect().right > edge + 1) bad.push('satır çubuktan taşıyor: ' + r.innerText.slice(0, 20));
    const tn = X.q('#titleName').getBoundingClientRect();
    if (tn.right > window.innerWidth) bad.push('başlık pencereden taşıyor');
    await updateSession(s, { title: 'Notlar' });
    X.ok(!bad.length, bad.join(' | '));
  }],
  ['çift gönderim: aynı ileti iki kez gitmiyor', async (X) => {
    const before = X.qa('.msg.user', X.pane()).length;
    X.type('değeri güncelle');
    const a = submit(X.S()); const b = submit(X.S());
    await Promise.all([a, b]);
    const p = await X.until(() => X.q('.perm', X.pane()), 12000, 'izin kartı gelmedi');
    X.btnBy(p, 'Reddet').click();
    await X.idle();
    await X.w(1500);
    const sent = X.qa('.msg.user', X.pane()).length - before;
    X.ok(sent === 1 && !X.S().queue.length, 'ileti ' + sent + ' kez gönderildi, sırada ' + X.S().queue.length);
  }],
  ['öneri kutusu: / komutları ve @ dosyaları', async (X) => {
    const ta = X.S().ta;
    ta.focus();
    const typeAt = (v) => { ta.value = v; ta.selectionStart = ta.selectionEnd = v.length; ta.dispatchEvent(new Event('input', { bubbles: true })); };
    typeAt('/');
    await X.until(() => !X.q('#suggest').hidden && X.qa('#suggest .sitem').length >= 2, 6000, '/ önerileri gelmedi');
    typeAt('/comp');
    await X.until(() => X.qa('#suggest .sitem').length === 1, 4000, '/comp süzülmedi: ' + X.qa('#suggest .sitem').length);
    ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    X.ok(ta.value.startsWith('/compact'), 'Enter öneriyi uygulamadı: ' + ta.value);
    X.ok(!X.S().st.busy, 'öneri seçilirken ileti gönderildi');
    typeAt('şuna bak @a');
    await X.until(() => !X.q('#suggest').hidden && X.qa('#suggest .sitem').some((b) => b.innerText.includes('a.txt')), 6000, '@ dosya önerisi gelmedi');
    ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    X.ok(X.q('#suggest').hidden, 'Esc öneri kutusunu kapatmadı');
    X.type('');
  }],
  ['ekler: dosya ve görsel ekle, kaldır, görselle gönder', async (X) => {
    const s = X.S();
    await addFile(s, new File(['merhaba'], 'not.txt', { type: 'text/plain' }));
    await X.until(() => s.atts.length === 1 && !s.atts[0].busy, 8000, 'dosya eklenmedi');
    X.ok(X.qa('.att', X.pane()).length === 1, 'ek çipi yok');
    X.q('.att .rm', X.pane()).click();
    X.ok(!s.atts.length, 'ek kaldırılmadı');
    const cv = document.createElement('canvas'); cv.width = 40; cv.height = 30; cv.getContext('2d').fillRect(0, 0, 40, 30);
    const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
    await addFile(s, new File([blob], 'ekran.png', { type: 'image/png' }));
    await X.until(() => s.atts.length === 1 && !s.atts[0].busy, 8000, 'görsel eklenmedi');
    X.ok(X.q('.att img', X.pane()), 'görsel önizlemesi yok');
    await X.send('buna bak, değeri güncelle');
    const p = await X.until(() => X.q('.perm', X.pane()), 12000, 'yanıt gelmedi');
    X.ok(X.chatText().includes('1 görsel'), 'görsel Claude\'a ulaşmadı');
    X.ok(!s.atts.length, 'gönderince ekler temizlenmedi');
    X.btnBy(p, 'Reddet').click();
    await X.idle();
  }],
  ['hesap ayrımı: ikinci hesabın oturumu kendi ayar klasörünü kullanıyor', async (X) => {
    await activate('cccccccccc');
    await X.send('değeri güncelle');
    const p = await X.until(() => X.q('.perm', X.pane()), 15000, 'yanıt gelmedi');
    X.ok(/Ayar klasörü: \S*cfg2/.test(X.chatText()), 'ikinci hesap kendi ayar klasörünü kullanmıyor');
    X.btnBy(p, 'Reddet').click();
    await X.idle();
    selectAccount('a2');
    await X.w(400);
    const rows = X.qa('#groups .srow:not(.old) .nm').map((n) => n.innerText);
    X.ok(rows.length === 1 && rows[0] === 'İkinci hesap', 'ikinci hesabın listesi: ' + rows.join(','));
    X.ok(!X.qa('#groups .srow.old').length, 'ikinci hesapta birinci hesabın eski sohbetleri görünüyor');
    selectAccount('a1');
    await activate('aaaaaaaaaa');
  }],
  ['klavye kısayolları', async (X) => {
    const key = (k, extra) => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, ctrlKey: true, bubbles: true, cancelable: true, ...extra }));
    key('k'); X.ok(!X.q('#palette').hidden, 'Ctrl+K paleti açmadı');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    X.ok(X.q('#palette').hidden, 'Esc paleti kapatmadı');
    key('/'); X.ok(!X.q('#shortcuts').hidden, 'Ctrl+/ kısayolları açmadı');
    key('/'); X.ok(X.q('#shortcuts').hidden, 'Ctrl+/ ikinci kez kapatmadı');
    key('f'); X.ok(!X.q('.findbar', X.pane()).hidden, 'Ctrl+F aramayı açmadı'); closeFind(X.S());
    key('\\'); X.ok(document.body.classList.contains('split'), 'Ctrl+ters eğik çizgi yan yana açmadı');
    key('\\'); X.ok(!document.body.classList.contains('split'), 'Ctrl+ters eğik çizgi kapatmadı');
    const first = A.activeSid;
    key('2'); await X.w(400); X.ok(A.activeSid !== first, 'Ctrl+2 oturum değiştirmedi');
    key('1'); await X.w(400);
  }],
  ['silinmiş klasör: oturum açılıyor, sonra klasör siliniyor', async (X) => {
    await newSession('a1', window.__ENV.temp);
    await X.until(() => X.S().cwd === window.__ENV.temp && X.S().st.running, 10000, 'oturum açılmadı');
    // Windows, içinde süreç çalışan klasörü sildirmez: önce oturumlar uyutulur (uygulamayı yeniden açmış gibi).
    await activate('aaaaaaaaaa');
    await fetch('/api/idle/reap', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ now: Date.now() + 60 * 60000 }) });
    await X.w(1500);
    return '@rmdir';
  }],
  ['silinmiş klasör: anlaşılır hata, uygulama takılmıyor', async (X) => {
    const s = [...A.sess.values()].find((x) => x.cwd === window.__ENV.temp);
    X.ok(s, 'oturum yok');
    await activate(s.sid);
    await X.send('değeri güncelle');
    await X.until(() => !X.S().st.busy, 12000, 'klasör yokken oturum çalışıyor görünmeye devam etti');
    await X.w(600);
    const text = X.chatText() + ' ' + X.q('#toast').textContent;
    const fine = /klasör|bulunamadı|yok/i.test(text);
    await closeSession(s);
    X.ok(fine, 'klasör yokken anlaşılır bir hata gösterilmedi: ' + text.slice(-200));
  }],
  ['dar pencere: 760 piksel', async () => '@size 760 560'],
  ['dar pencere: hiçbir şey taşmıyor', async (X) => {
    await X.w(400);
    const bad = window.__overflow();
    const ta = X.S().ta.getBoundingClientRect();
    if (ta.width < 240) bad.push('yazı kutusu çok dar: ' + Math.round(ta.width));
    openSettings(); await X.w(300);
    const dlg = X.q('#settings .dialog') || X.q('#settings > div');
    const r = dlg.getBoundingClientRect();
    if (r.right > window.innerWidth + 1 || r.bottom > window.innerHeight + 1 || r.left < -1 || r.top < -1) bad.push('ayarlar penceresi ekrana sığmıyor: ' + [r.left, r.top, r.right, r.bottom].map(Math.round).join(','));
    closeSettings();
    X.q('.ringbtn').click(); await X.until(() => X.qa('#usageBody .meter').length >= 2, 12000, 'kullanım gelmedi');
    const u = (X.q('#usage .dialog') || X.q('#usage > div')).getBoundingClientRect();
    if (u.right > window.innerWidth + 1 || u.bottom > window.innerHeight + 1 || u.top < -1) bad.push('kullanım penceresi ekrana sığmıyor: ' + [u.left, u.top, u.right, u.bottom].map(Math.round).join(','));
    closeUsage();
    X.ok(!bad.length, bad.join(' | '));
    return '@size 0 0';
  }],
];

const lang = [
  ['dil: İngilizceye geçiş sayfayı yeniliyor', async () => {
    setTimeout(() => setLang('en'), 60);
    return '@reload';
  }],
  ['İngilizce arayüz: çevrilmemiş metin kalmıyor', async (X) => {
    X.ok(X.q('#newBtn').innerText.includes('New session'), 'dil değişmedi: ' + X.q('#newBtn').innerText);
    // Görünen metinlerde Türkçeye özgü harf arıyoruz (oturum adları ve sahte CLI'ın metinleri test verisidir, onlar hariç).
    const skip = /Ana oturum|Notlar|İkinci hesap|Hesap [12]|Eski sohbet|Türkçe|proje|notlar|değeri güncelle|ozellik|Yeni ad|Testler yazılıyor|Varsayılan \(Opus|Belgeleri güncelle|Depoyu tara|Kodu incele|Testleri yaz|veritabani|yapılacak|sıradaki|sınır dene|bir soru sor|bir ajan|hata ver|biçim|bekle|çök|buna bak|Silinecek|Tarama denemesi/;
    const bad = [];
    const scan = (where) => {
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) {
        const n = walk.currentNode; const t = n.nodeValue.trim();
        if (!t || !/[çğıöşüÇĞİÖŞÜ]/.test(t) || skip.test(t)) continue;
        const e = n.parentElement;
        if (!e || e.closest('.chat-inner, script, style, .xterm, .codeview') || !e.getClientRects().length) continue;
        bad.push(where + ': ' + t.slice(0, 50));
      }
      for (const e of document.querySelectorAll('[title],[aria-label],[placeholder]')) for (const a of ['title', 'aria-label', 'placeholder']) { const v = e.getAttribute(a); if (v && /[çğıöşüÇĞİÖŞÜ]/.test(v) && !skip.test(v) && e.getClientRects().length && !e.closest('.chat-inner')) bad.push(where + ': ' + a + '=' + v.slice(0, 40)); }
    };
    scan('ana');
    openSettings();
    for (const t of X.qa('#setNav button')) { t.click(); await X.w(1300); scan('ayarlar ' + t.innerText); }
    closeSettings();
    openPalette(); scan('palet'); closePalette();
    openShortcuts(); scan('kısayollar'); closeShortcuts();
    openGuide(); scan('rehber'); closeGuide();
    X.q('.ringbtn').click(); await X.until(() => X.qa('#usageBody .meter').length >= 2, 12000, 'kullanım gelmedi'); await X.w(500); scan('kullanım'); closeUsage();
    await openContext(); await X.until(() => X.qa('.cxrow').length >= 5, 6000, 'bağlam gelmedi'); scan('bağlam'); closeDetail();
    await openDiff(window.__ENV.repo + '\\a.txt'); await X.until(() => X.q('.codeview .cl') || X.q('.fnote'), 6000, 'dosya görünümü gelmedi'); scan('dosya'); closeDetail();
    openAllConversations('a1'); await X.until(() => X.qa('#histList .conv').length >= 1, 8000, 'sohbet listesi gelmedi'); scan('sohbetler'); closeAllConversations();
    for (const sel of ['#titleMore', '.acctbar .acct', '.f-mode', '.f-effort', '.addbtn']) { const b = X.q(sel) || X.q(sel, X.pane()); if (!b) continue; b.click(); await X.w(120); scan('menü ' + sel); closeMenu(); }
    X.q('#groups .srow.active').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 80, clientY: 200 })); scan('oturum menüsü'); closeMenu();
    X.q('#groups .group[data-key^="p:"] .ghead').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 80, clientY: 200 })); scan('klasör menüsü'); closeMenu();
    await X.send('değeri güncelle');
    const p = await X.until(() => X.q('.perm', X.pane()), 12000, 'izin kartı gelmedi');
    for (const n of X.qa('.ptitle, button', p)) if (/[çğıöşüÇĞİÖŞÜ]/.test(n.innerText)) bad.push('izin kartı: ' + n.innerText.slice(0, 40));
    X.ok(X.btnBy(p, 'Allow'), 'izin kartı İngilizce değil');
    const e1 = await ikili.openSession('olmayan-oturum'); const e2 = await ikili.newSession('a1', 'Q:\\yok\\klasor');
    if (e1.error !== 'Session not found.') bad.push('sunucu hatası çevrilmedi: ' + e1.error);
    if (!/^Folder not found: Q:/.test(e2.error || '')) bad.push('önekli sunucu hatası çevrilmedi: ' + e2.error);
    X.btnBy(p, 'Deny').click();
    await X.idle();
    for (const n of X.qa('.turncard, .turnmeta, .note', X.pane())) if (/[çğıöşüÇĞİÖŞÜ]/.test(n.innerText) && !skip.test(n.innerText)) bad.push('sohbet: ' + n.innerText.slice(0, 50));
    X.ok(!bad.length, 'çevrilmemiş: ' + [...new Set(bad)].slice(0, 14).join(' | '));
  }],
  ['dil: Türkçeye dönüş', async () => {
    setTimeout(() => setLang('tr'), 60);
    return '@reload';
  }],
  ['yenilemeden sonra: oturumlar ve geçmiş yerinde', async (X) => {
    X.ok(X.q('#newBtn').innerText.includes('Yeni oturum'), 'Türkçeye dönmedi');
    X.ok(A.sess.size === 3, 'oturum sayısı ' + A.sess.size);
    await X.until(() => X.qa('.msg', X.pane()).length >= 6, 8000, 'geçmiş geri yüklenmedi: ' + X.qa('.msg', X.pane()).length);
    X.ok(!X.S().st.busy, 'yenilemeden sonra oturum çalışıyor görünüyor');
    X.ok(window.__xss === undefined && !document.querySelector('.chat-inner img[onerror], .chat-inner script'), 'geçmişten yüklenen içerikte HTML çalıştı');
    await X.send('değeri güncelle');
    const p = await X.until(() => X.q('.perm', X.pane()), 15000, 'yenilemeden sonra yanıt gelmedi');
    X.btnBy(p, 'Reddet').click();
    await X.idle();
  }],
];

const last = [
  ['son oturum kapanınca karşılama ekranı, oradan yeni oturum', async (X) => {
    for (const s of [...A.sess.values()]) await closeSession(s);
    await X.w(500);
    X.ok(A.sess.size === 0, 'oturumlar kapanmadı: ' + A.sess.size);
    X.ok(!X.q('#welcome').hidden, 'karşılama ekranı görünmedi');
    X.ok(X.qa('#welcomeBtns .wbtn').length === 2, 'hesap düğmeleri eksik');
    const bad = window.__overflow ? window.__overflow() : [];
    X.ok(!bad.length, bad.join(' | '));
    await newSession('a1', window.__ENV.notes);
    await X.until(() => A.sess.size === 1 && X.q('#welcome').hidden, 6000, 'karşılama ekranından oturum açılmadı');
    const s = A.sess.get(A.activeSid);
    s.ta.value = 'değeri güncelle'; s.ta.dispatchEvent(new Event('input', { bubbles: true }));
    await submit(s);
    const p = await X.until(() => X.q('.perm', s.pane), 15000, 'yeni oturumda yanıt gelmedi');
    X.btnBy(p, 'Reddet').click();
    await X.until(() => !s.st.busy, 15000, 'tur bitmedi');
    await X.until(() => X.q('#titleName').innerText.trim().length > 0, 3000, 'oturum adı boş');
    return X.q('#titleName').innerText;
  }],
];

module.exports = { OVERFLOW, edge, lang, last };
