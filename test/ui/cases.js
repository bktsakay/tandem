'use strict';
/* eslint-disable no-undef */
// Arayüz taramasının durumları. Her işlev sayfanın içinde çalışır (X: yardımcılar); bir şey beklenmedikse hata fırlatır.

const PRELUDE = `window.__X = (() => {
  const w = (ms) => new Promise((r) => setTimeout(r, ms));
  const q = (s, root) => (root || document).querySelector(s);
  const qa = (s, root) => [...(root || document).querySelectorAll(s)];
  const ok = (cond, msg) => { if (!cond) throw new Error(msg); };
  const until = async (fn, ms = 15000, msg = 'beklenen olmadı') => { window.__last = msg; const t = Date.now(); for (;;) { let v; try { v = fn(); } catch { v = null; } if (v) return v; if (Date.now() - t > ms) throw new Error(msg); await w(80); } };
  const S = () => A.sess.get(A.activeSid);
  const pane = () => S().pane;
  const idle = (ms = 25000) => until(() => !S().st.busy && !S().st.perms.length, ms, 'tur bitmedi');
  const type = (text) => { const ta = S().ta; ta.value = text; ta.dispatchEvent(new Event('input', { bubbles: true })); };
  const send = async (text) => { type(text); await submit(S()); };
  const btnBy = (root, text) => qa('button', root).find((b) => b.innerText.includes(text));
  const chatText = () => q('.chat-inner', pane()).innerText;
  const menuItems = () => qa('#menu button').map((b) => b.innerText.replace(/\\n/g, ' / '));
  const reset = async () => {
    closeMenu();
    for (const f of ['closeSettings', 'closeUsage', 'closeAllConversations', 'closePalette', 'closeShortcuts', 'closeGuide', 'closeLightbox', 'closeConversations', 'closePicker']) { try { if (window[f]) window[f](); } catch (e) { /* geç */ } }
    try { closeDetail(); } catch (e) { /* geç */ }
    try { if (A.split) closeSplit(A.activeSid); } catch (e) { /* geç */ }
    try { if (!q('#login').hidden) closeLogin(); } catch (e) { /* geç */ }
    try { q('#ask').hidden = true; } catch (e) { /* geç */ }
    if (A.sess.has('aaaaaaaaaa') && A.activeSid !== 'aaaaaaaaaa') await activate('aaaaaaaaaa');
    const s = S();
    if (s) {
      s.queue = []; renderQueue(s);
      for (let i = 0; i < 80 && (s.st.busy || s.st.perms.length); i++) { const p = q('.perm', s.pane); if (p) { const b = btnBy(p, 'Reddet') || btnBy(p, 'Geç') || btnBy(p, 'Deny') || btnBy(p, 'Skip'); if (b) b.click(); } await w(250); }
      s.ta.value = ''; s.ta.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return 'ok';
  };
  return { w, q, qa, ok, until, S, pane, idle, type, send, btnBy, chatText, menuItems, reset };
})(); 'hazır'`;

const list = [
  ['açılış: oturumlar, sol çubuk, sağ panel', async (X) => {
    X.ok(A.sess.size === 3, 'oturum sayısı ' + A.sess.size);
    X.ok(X.q('#lost').hidden, 'bağlantı koptu ekranı açık');
    await X.until(() => X.qa('#groups .srow').length >= 2, 8000, 'sol çubukta satır yok');
    X.ok(X.q('#titleName').innerText.includes('Ana oturum'), 'başlık: ' + X.q('#titleName').innerText);
    await X.until(() => X.q('#titleBranch') && !X.q('#titleBranch').hidden, 8000, 'dal rozeti yok');
    await X.until(() => X.qa('#ctxBody .crow').length >= 4, 8000, 'sağ panel boş');
    await X.until(() => X.qa('#groups .srow.old').length >= 1 || X.qa('#groups .group.closed').length, 8000, 'eski sohbetler gelmedi');
    return X.qa('#groups .gtoggle').map((g) => g.innerText.trim());
  }],
  ['ileti: izin kartı, izin ver, tur kartı', async (X) => {
    await X.send('değeri güncelle');
    const p = await X.until(() => X.q('.perm', X.pane()), 12000, 'izin kartı gelmedi');
    X.ok(X.q('.ptitle', p).innerText.includes('komut'), 'kart başlığı: ' + X.q('.ptitle', p).innerText);
    X.ok(X.q('.typing', X.pane()).hidden, 'izin beklerken çalışma göstergesi açık');
    X.btnBy(p, 'İzin ver').click();
    await X.idle();
    X.ok(X.q('.turncard', X.pane()), 'tur kartı yok');
    X.ok(X.S().files.length >= 1, 'çıktılar boş');
    X.ok(X.q('.typing', X.pane()).hidden, 'tur bitti ama gösterge açık');
    // Araç grubu ve kartları açılınca her şey kendi kutusunda kalır (ayrıntı başka öğenin üstüne binmez).
    const g = X.qa('.tgroup', X.pane()).pop();
    X.q('.tg-head', g).click();
    const cards = X.qa('.tcard', g);
    X.ok(cards.length === 2, 'gruptaki araç sayısı ' + cards.length);
    for (const c of cards) X.q('.tool-head', c).click();
    await X.w(150);
    const box = (el) => el.getBoundingClientRect();
    for (const c of cards) {
      const body = X.q('.tool-body', c);
      X.ok(box(body).height > 20 && box(body).top >= box(X.q('.tool-head', c)).bottom - 1 && box(body).bottom <= box(c).bottom + 1, 'araç ayrıntısı kartından taşıyor');
      for (const pre of X.qa('pre', body)) X.ok(box(pre).top >= box(body).top - 1 && box(pre).bottom <= box(body).bottom + 1, 'ayrıntı metni kutusundan taşıyor');
    }
    X.ok(box(cards[1]).top >= box(cards[0]).bottom - 1, 'araç kartları üst üste');
    X.ok(box(g.nextElementSibling).top >= box(g).bottom - 1, 'araç grubu sonraki öğenin üstüne biniyor');
    X.q('.tg-head', g).click();
    return X.qa('.msg', X.pane()).length + ' ileti';
  }],
  ['izin: notla reddetme', async (X) => {
    await X.send('değeri güncelle');
    const p = await X.until(() => X.q('.perm', X.pane()), 12000, 'izin kartı gelmedi');
    X.q('input.qother', p).value = 'şimdi değil';
    X.btnBy(p, 'Reddet').click();
    await X.idle();
    X.ok(X.chatText().includes('çalıştırmıyorum'), 'reddetme yanıtı yok');
  }],
  ['izin: boş kutuda Enter ile izin ver', async (X) => {
    await X.send('değeri güncelle');
    await X.until(() => X.q('.perm', X.pane()), 12000, 'izin kartı gelmedi');
    await X.w(800);
    X.S().ta.focus();
    X.S().ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await X.until(() => !X.q('.perm', X.pane()), 6000, 'Enter izin vermedi');
    await X.idle();
  }],
  ['soru kartı (AskUserQuestion)', async (X) => {
    await X.send('bir soru sor');
    const p = await X.until(() => X.q('.perm.ask', X.pane()), 12000, 'soru kartı gelmedi');
    X.ok(X.btnBy(p, 'Yanıtla').disabled, 'seçmeden Yanıtla etkin');
    const qs = X.qa('.q', p);
    X.ok(qs.length === 2, 'soru sayısı ' + qs.length);
    X.q('.qopt', qs[0]).click();
    X.ok(X.btnBy(p, 'Yanıtla').disabled, 'tek soru yanıtlanınca Yanıtla etkin');
    X.q('.qopt', qs[1]).click(); X.qa('.qopt', qs[1])[1].click();
    X.ok(!X.btnBy(p, 'Yanıtla').disabled, 'seçince Yanıtla etkin olmadı');
    X.btnBy(p, 'Yanıtla').click();
    await X.idle();
    X.ok(X.chatText().includes('tsc, export'), 'çoklu seçim yanıta yansımadı');
    // Yanıtlanan soru araç grubuna gömülmez; sohbette soru ve yanıt kartı olarak kalır.
    X.ok(!X.q('.perm.ask', X.pane()), 'soru kartı kapanmadı');
    const asked = X.q('.asked', X.pane());
    X.ok(asked && !asked.hidden, 'yanıtlanmış soru kartı görünmüyor');
    const rows = X.qa('.q', asked);
    X.ok(rows.length === 2, 'karttaki soru sayısı ' + rows.length);
    X.ok(X.q('.qtext', rows[0]).textContent === 'Hangi dosyaları düzenleyeyim?', 'soru metni yok');
    X.ok(X.qa('.aopt.on', rows[0]).length === 1 && X.q('.anstext', rows[0]).textContent === 'Yalnız mobil', 'tek seçim işaretlenmedi: ' + X.q('.anstext', rows[0]).textContent);
    X.ok(X.qa('.aopt.on', rows[1]).length === 2 && X.q('.anstext', rows[1]).textContent === 'tsc, export', 'çoklu seçim işaretlenmedi: ' + X.q('.anstext', rows[1]).textContent);
    X.ok(![...X.qa('.tgsum', X.pane())].some((n) => /diğer araç|Soru/.test(n.textContent)), 'soru araç grubunda da görünüyor');
  }],
  ['alt ajan: görev ayrıntısı', async (X) => {
    await X.send('bir ajan çalıştır');
    await X.idle();
    const t = [...X.S().tasks.values()].pop();
    X.ok(t, 'görev kaydı yok');
    openTask(t.id);
    await X.until(() => !X.q('#ctxTask').hidden && X.q('#ctxTask .chat-inner'), 5000, 'görev ayrıntısı açılmadı');
    X.ok(document.body.classList.contains('ctx-wide'), 'panel genişlemedi');
    closeDetail();
    X.ok(!document.body.classList.contains('ctx-wide'), 'panel eski genişliğine dönmedi');
  }],
  ['yapılacaklar: şerit ve sağ panel', async (X) => {
    await X.send('yapılacak listesi uzun');
    const strip = await X.until(() => { const s = X.q('.todostrip', X.pane()); return s && !s.hidden ? s : null; }, 8000, 'şerit görünmedi');
    X.q('.todohead', strip).click();
    await X.until(() => X.qa('.todostrip .todolist li', X.pane()).length === 3, 3000, 'liste açılmadı');
    X.ok(X.qa('#ctxBody .todolist li').length === 3, 'sağ panelde liste yok');
    await X.idle(30000);
  }],
  ['kuyruk: sıraya al, düzenle, sil, kendiliğinden gönder', async (X) => {
    await X.send('yapılacak listesi uzun');
    await X.until(() => X.S().st.busy, 5000, 'tur başlamadı');
    await X.send('sıradaki bir'); await X.send('sıradaki iki'); await X.send('sıradaki üç');
    X.ok(X.qa('.qrow', X.pane()).length === 3, 'sırada 3 ileti yok');
    X.ok(X.S().ta.value === '', 'kutu boşalmadı');
    X.btnBy(X.qa('.qrow', X.pane())[2], 'Düzenle').click();
    X.ok(X.S().ta.value === 'sıradaki üç', 'düzenle kutuyu doldurmadı');
    X.type('');
    X.q('.qact.icononly', X.qa('.qrow', X.pane())[1]).click();
    X.ok(X.qa('.qrow', X.pane()).length === 1, 'silme çalışmadı');
    await X.until(() => X.qa('.msg.user .utext', X.pane()).some((u) => u.innerText === 'sıradaki bir'), 40000, 'sıradaki ileti gönderilmedi');
    await X.until(() => !X.qa('.qrow', X.pane()).length, 5000, 'sıra boşalmadı');
  }],
  ['sınır kartı: hatırlatma kur ve vazgeç', async (X) => {
    await X.send('sınır dene');
    const card = await X.until(() => X.q('.limitcard', X.pane()), 8000, 'sınır kartı gelmedi');
    X.btnBy(card, 'Yalnız haber ver').click();
    X.ok(JSON.parse(localStorage.getItem('duo.limitArms') || '[]').length === 1, 'hatırlatma kaydedilmedi');
    X.btnBy(card, 'Vazgeç').click();
    X.ok(JSON.parse(localStorage.getItem('duo.limitArms') || '[]').length === 0, 'hatırlatma silinmedi');
    X.ok(X.btnBy(card, 'Sıfırlanınca devam et'), 'düğmeler geri gelmedi');
    await X.idle();
  }],
  ['giriş hatası: sohbette Giriş yap düğmesi', async (X) => {
    await X.send('hata ver');
    await X.until(() => X.btnBy(X.q('.chat-inner', X.pane()), 'Giriş yap'), 8000, 'Giriş yap düğmesi yok');
    await X.idle();
  }],
  ['sohbette arama', async (X) => {
    openFind(X.S());
    const input = X.q('.findbar input', X.pane());
    input.value = 'değeri'; input.dispatchEvent(new Event('input'));
    await X.until(() => /\d+ \/ \d+/.test(X.q('.findcount', X.pane()).innerText), 3000, 'sonuç sayılmadı');
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    input.value = 'bulunmayan-metin-xyz'; input.dispatchEvent(new Event('input'));
    await X.until(() => X.q('.findcount', X.pane()).innerText.includes('yok'), 3000, '"sonuç yok" yazmadı');
    closeFind(X.S());
    X.ok(X.q('.findbar', X.pane()).hidden, 'arama çubuğu kapanmadı');
  }],
  ['dosya görünümü: fark, not, gönder, geri al', async (X) => {
    await openDiff(window.__ENV.repo + '\\a.txt');
    await X.until(() => X.q('.codeview .cl'), 6000, 'fark çizilmedi');
    X.ok(X.qa('.codeview .cl.add').length >= 2 && X.qa('.codeview .cl.del').length >= 1, 'eklenen/silinen satırlar yok');
    const row = X.q('.codeview .cl.add');
    X.qa('.ln', row).pop().click();
    const ta = await X.until(() => X.q('.rnote textarea'), 2000, 'not kutusu açılmadı');
    ta.value = 'neden büyük harf?'; X.q('.rnote .ghost').click();
    await X.until(() => X.q('.rbar').innerText.includes('1 not'), 2000, 'not sayılmadı');
    X.btnBy(X.q('.rbar'), 'gönder').click();
    await X.until(() => X.S().ta.value.includes('neden büyük harf?'), 2000, 'notlar kutuya eklenmedi');
    X.type('');
    await X.until(() => X.q('.rbar') && X.btnBy(X.q('.rbar'), 'Dosyayı geri al'), 4000, 'çubuk yeniden çizilmedi');
    X.btnBy(X.q('.rbar'), 'Dosyayı geri al').click();
    X.qa('#menu button').find((b) => b.innerText.includes('Evet')).click();
    await X.until(() => X.q('#toast').textContent.includes('döndürüldü'), 6000, 'geri alma bildirimi yok');
    await X.until(() => X.q('.fnote') && X.q('.fnote').innerText.includes('tamamı'), 6000, 'geri alınca görünüm yenilenmedi');
  }],
  ['değişiklikler ve bağlam dökümü', async (X) => {
    await openChanges();
    await X.until(() => X.q('#ctxTask .dnote') || X.q('#ctxTask .chlist'), 6000, 'değişiklikler açılmadı');
    closeDetail();
    await openContext();
    await X.until(() => X.qa('.cxrow').length >= 5, 6000, 'bağlam dökümü boş');
    X.ok(X.qa('.cxbar span').length >= 3, 'çubuk parçaları yok');
  }],
  ['kullanım penceresi ve grafik', async (X) => {
    X.q('.ringbtn').click();
    await X.until(() => !X.q('#usage').hidden && X.qa('#usageBody .meter').length >= 2, 12000, 'sınır çubukları gelmedi');
    await X.until(() => X.q('#usageBody .viz-root'), 6000, 'grafik bölümü yok');
    closeUsage();
  }],
  ['ayarlar: dört sekme açılıyor', async (X) => {
    openSettings();
    const tabs = X.qa('#setNav button');
    X.ok(tabs.length === 4, 'sekme sayısı ' + tabs.length);
    const out = [];
    for (const t of tabs) { t.click(); await X.w(1200); X.ok(X.q('#setPane').children.length > 0, t.innerText + ' boş'); out.push(t.innerText + ':' + X.q('#setPane').children.length); }
    return out;
  }],
  ['ayarlar: Tandem tercihleri uygulanıyor', async (X) => {
    await saveDuo({ theme: 'light' }); X.ok(document.documentElement.dataset.theme === 'light', 'açık tema uygulanmadı');
    await saveDuo({ theme: 'dark' }); X.ok(!document.documentElement.dataset.theme, 'koyu temaya dönmedi');
    await saveDuo({ chatWidth: 'wide' }); X.ok(getComputedStyle(document.documentElement).getPropertyValue('--chat-w').trim() === '1080px', 'genişlik uygulanmadı');
    await saveDuo({ chatWidth: 'normal', zoom: 125 }); X.ok(getComputedStyle(document.documentElement).getPropertyValue('--chat-zoom').trim() === '1.25', 'yazı boyutu uygulanmadı');
    await saveDuo({ zoom: 100, groupByProject: false }); renderSide();
    X.ok(X.qa('#groups .gtoggle').some((g) => g.innerText.includes('Son oturumlar')), 'gruplama kapanmadı');
    await saveDuo({ groupByProject: true }); renderSide();
    await saveDuo({ sendKey: 'ctrlEnter' });
    X.type('gitmemeli'); X.S().ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await X.w(400); X.ok(!X.S().st.busy, 'Ctrl+Enter kipinde Enter gönderdi');
    await saveDuo({ sendKey: 'enter' }); X.type('');
  }],
  ['ayarlar: Claude Code ayarı, izin kuralı, bağdaştırıcılar', async (X) => {
    openSettings('claude');
    const sel = await X.until(() => X.qa('#setPane .setrow select')[0], 5000, 'Claude Code sekmesi gelmedi');
    sel.value = 'high'; sel.dispatchEvent(new Event('change'));
    await X.until(() => X.q('#toast').textContent.includes('Kaydedildi'), 5000, 'kaydedildi bildirimi yok');
    openSettings('rules');
    const form = await X.until(() => X.q('#setPane .ruleform'), 5000, 'kural formu yok');
    X.q('input', form).value = 'Bash(echo:*)'; X.q('button', form).click();
    await X.until(() => X.qa('#setPane .rule').some((r) => r.innerText.includes('Bash(echo:*)')), 5000, 'kural eklenmedi');
    X.q('.rulerm', X.qa('#setPane .rule').find((r) => r.innerText.includes('Bash(echo:*)'))).click();
    await X.until(() => !X.qa('#setPane .rule').some((r) => r.innerText.includes('Bash(echo:*)')), 5000, 'kural kaldırılmadı');
    openSettings('mcp');
    await X.until(() => X.qa('#setPane .rule').length >= 1, 6000, 'bağdaştırıcı listesi boş');
  }],
  ['komut paleti, kısayollar, rehber', async (X) => {
    openPalette();
    X.ok(X.qa('.palrow').length > 10, 'palet boş');
    const input = X.q('#palInput'); input.value = 'ayarlar'; input.dispatchEvent(new Event('input'));
    X.ok(X.qa('.palrow').length >= 1, 'süzme çalışmadı');
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await X.until(() => !X.q('#settings').hidden, 2000, 'paletten ayarlar açılmadı');
    closeSettings();
    openShortcuts(); X.ok(X.qa('#shortcuts .keyrow').length > 10, 'kısayol listesi boş'); closeShortcuts();
    openGuide();
    for (let i = 0; i < 5; i++) { X.q('#guide .primary').click(); await X.w(60); }
    X.ok(X.q('#guide').hidden, 'rehber kapanmadı');
  }],
  ['eski sohbetler: liste, içerik araması, açma, silince gizleme', async (X) => {
    openAllConversations('a1');
    await X.until(() => X.qa('#histList .conv').length >= 2, 8000, 'liste boş');
    X.ok(!X.qa('#histList .conv').some((r) => r.innerText.includes('Başkasının')), 'başka hesabın sohbeti listelendi');
    const input = X.q('#histSearch'); input.value = 'kırmızı elma'; input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    const hit = await X.until(() => X.qa('#histList .conv.found')[0], 8000, 'içerik araması sonuç vermedi');
    X.ok(hit.innerText.includes('Eski sohbet bir'), 'yanlış sonuç: ' + hit.innerText);
    const before = A.sess.size;
    hit.click();
    await X.until(() => A.sess.size === before + 1 && X.qa('.msg', X.pane()).length >= 2, 10000, 'eski sohbet açılmadı');
    await X.until(() => X.q('#titleName').innerText.includes('Eski sohbet bir'), 4000, 'oturum adı taşınmadı: ' + X.q('#titleName').innerText);
    const s = X.S();
    await closeSession(s);
    await X.w(900);
    X.ok(!X.qa('#groups .srow.old').some((r) => r.innerText.includes('Eski sohbet bir')), 'silinen sohbet sol çubukta yeniden belirdi');
    lsClear('duo.hiddenConvs');
  }],
  ['yan yana görünüm', async (X) => {
    await openSplit('bbbbbbbbbb');
    X.ok(document.body.classList.contains('split'), 'yan yana açılmadı');
    X.q('.pane.right .chat').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    await X.until(() => A.activeSid === 'bbbbbbbbbb', 3000, 'tıklanan bölme etkin olmadı');
    toggleSplit();
    X.ok(!document.body.classList.contains('split'), 'kapanmadı');
    X.ok(X.qa('.pane').filter((p) => getComputedStyle(p).visibility === 'visible').length === 1, 'birden çok bölme görünüyor');
  }],
  ['oturum işlemleri: sabitle, adlandır, arşivle, dallandır, taşı', async (X) => {
    const s = A.sess.get('bbbbbbbbbb');
    await updateSession(s, { pinned: true }); X.ok(X.qa('#groups .gtoggle').some((g) => g.innerText.includes('Sabitlenmiş')), 'sabitlenmedi');
    await updateSession(s, { pinned: false, title: 'Yeni ad' }); X.ok(X.qa('#groups .srow .nm').some((n) => n.innerText === 'Yeni ad'), 'ad değişmedi');
    await archiveSession(s, true); X.ok(X.qa('#groups .gtoggle').some((g) => g.innerText.includes('Arşiv')), 'arşivlenmedi');
    await archiveSession(s, false);
    const n = A.sess.size;
    await forkSession(A.sess.get('aaaaaaaaaa'));
    await X.until(() => A.sess.size === n + 1, 5000, 'dallanma oturum açmadı');
    await closeSession(X.S());
    await moveSession(s, 'a2'); X.ok(s.account === 'a2', 'taşınmadı');
    await moveSession(s, 'a1'); X.ok(s.account === 'a1', 'geri taşınmadı');
  }],
  ['oturum ve klasör menüleri, sağ tık', async (X) => {
    const row = X.q('#groups .srow.active');
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 80, clientY: 200 }));
    X.ok(X.menuItems().length >= 8, 'oturum menüsü eksik: ' + X.menuItems().length);
    closeMenu();
    const head = X.q('#groups .group[data-key^="p:"] .ghead');
    head.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 80, clientY: 200 }));
    X.ok(X.menuItems().some((m) => m.includes('çalışma ağacında')), 'klasör menüsü eksik');
    closeMenu();
    X.S().ta.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 400, clientY: 600 }));
    X.ok(X.menuItems().some((m) => m.includes('Yapıştır')), 'yazı kutusu menüsü eksik');
    closeMenu();
    X.q('#titleMore').dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); X.q('#titleMore').click();
    X.ok(!X.q('#menu').hidden, 'başlık menüsü açılmadı');
    X.q('#titleMore').dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); X.q('#titleMore').click();
    X.ok(X.q('#menu').hidden, 'ikinci tıklama menüyü kapatmadı');
  }],
  ['model, efor ve izin kipi menüleri', async (X) => {
    await X.until(() => X.S().st.models && X.S().st.models.length, 10000, 'model listesi gelmedi');
    X.q('.f-model', X.pane()).click();
    X.ok(X.menuItems().length >= 2, 'model menüsü boş');
    // Listede olmayan model adıyla eklenir: "Opus 5.6" → claude-opus-5-6; sonra menüde durur.
    const typeModel = async (text) => {
      if (X.q('#menu').hidden) X.q('.f-model', X.pane()).click();
      X.btnBy(X.q('#menu'), 'Başka bir model').click();
      await X.until(() => !X.q('#ask').hidden, 3000, 'model adı sorulmadı');
      X.q('#askInput').value = text;
      X.q('#askOk').click();
    };
    await typeModel('Opus 5.6');
    await X.until(() => X.S().st.choice === 'claude-opus-5-6', 8000, 'yazılan model seçilmedi: ' + X.S().st.choice + ' / ' + X.q('#toast').textContent);
    await X.until(() => X.q('.f-model', X.pane()).innerText.includes('Opus 5.6'), 3000, 'alt satırda model adı yok: ' + X.q('.f-model', X.pane()).innerText);
    X.q('.f-model', X.pane()).click();
    X.ok(X.menuItems().some((t) => t.includes('Opus 5.6') && t.includes('claude-opus-5-6')), 'eklenen model menüde yok: ' + X.menuItems().join(' | '));
    // Olmayan model reddedilir ve seçim değişmez.
    await typeModel('yok-model-1');
    await X.until(() => X.q('#toast').textContent.includes('bulunamadı'), 6000, 'olmayan model için bildirim yok: ' + X.q('#toast').textContent);
    X.ok(X.S().st.choice === 'claude-opus-5-6', 'olmayan model seçildi');
    X.q('.f-model', X.pane()).click();
    X.ok(!X.menuItems().some((t) => t.includes('yok-model-1')), 'olmayan model menüye eklendi');
    X.qa('#menu button')[0].click();
    await X.until(() => !X.S().st.choice, 8000, 'varsayılan modele dönülmedi');
    X.q('.f-effort', X.pane()).click();
    const hi = X.qa('#menu button').find((b) => /Yüksek/.test(b.innerText));
    X.ok(hi, 'efor menüsünde Yüksek yok: ' + X.menuItems().join(','));
    hi.click();
    await X.until(() => X.S().st.effort === 'high', 8000, 'efor değişmedi');
    X.q('.f-mode', X.pane()).click();
    X.qa('#menu button')[1].click();
    await X.until(() => X.S().st.mode !== 'default', 8000, 'izin kipi değişmedi');
    await ikili.setMode(X.S().sid, 'default');
  }],
  ['Remote Control anahtarı', async (X) => {
    const sw = await X.until(() => X.q('#ctxBody .switch'), 5000, 'anahtar yok');
    sw.click();
    await X.until(() => X.S().st.rc && X.S().st.rc.state === 'on', 8000, 'açılmadı');
    X.q('#ctxBody .switch').click();
    await X.until(() => X.S().st.rc.state !== 'on', 8000, 'kapanmadı');
  }],
  ['hesaplar: menü, ekle, yeniden adlandır, kaldır, giriş penceresi', async (X) => {
    X.q('.acctbar .acct').click();
    X.ok(X.menuItems().some((m) => m.includes('Claude sohbeti')), 'hesap menüsü eksik'); closeMenu();
    const r = await ikili.addAccount('Deneme hesabı');
    X.ok(r.ok && Object.keys(r.accounts).length === 3, 'hesap eklenmedi');
    A.accounts = r.accounts; syncAll();
    const id = Object.keys(r.accounts).find((k) => r.accounts[k].label === 'Deneme hesabı');
    const rn = await ikili.renameAccount(id, 'Yeni hesap'); X.ok(rn.ok, 'yeniden adlandırılmadı');
    const rm = await ikili.removeAccount(id); X.ok(rm.ok && Object.keys(rm.accounts).length === 2, 'kaldırılmadı');
    A.accounts = rm.accounts; syncAll();
    openLogin('a2');
    await X.until(() => !X.q('#login').hidden, 3000, 'giriş penceresi açılmadı');
    await X.w(1500);
    closeLogin();
    X.ok(X.q('#login').hidden, 'giriş penceresi kapanmadı');
  }],
  ['terminal bölmesi', async (X) => {
    toggleTerminal(X.S());
    await X.until(() => X.S().termOn, 10000, 'terminal başlamadı').catch((e) => { throw new Error(e.message + ' / bildirim: ' + X.q('#toast').textContent); });
    X.ok(!X.q('.termpane', X.pane()).hidden, 'bölme görünmüyor');
    toggleTerminal(X.S(), false);
    X.ok(X.q('.termpane', X.pane()).hidden, 'bölme kapanmadı');
    stopTerminal(X.S());
  }],
  ['çalışma ağacı: aç ve kaldır', async (X) => {
    const res = await ikili.newWorktree('a1', window.__ENV.repo, 'Tarama denemesi');
    X.ok(res.ok, 'açılamadı: ' + res.error);
    const s = createSession(res.session); s.loaded = true;
    await activate(s.sid);
    X.ok(X.qa('#groups .srow .wtag').length === 1, 'çalışma ağacı işareti yok');
    X.ok(X.q('#groups .srow.active').closest('.group').querySelector('.gtoggle').innerText.includes('proje'), 'asıl projenin grubunda değil');
    await closeSession(s, { removeWorktree: true });
    await X.until(() => X.q('#toast').textContent.includes('kaldırıldı'), 8000, 'kaldırma bildirimi yok: ' + X.q('#toast').textContent);
  }],
  ['uyutulan oturum yeniden uyanıyor', async (X) => {
    await activate('bbbbbbbbbb');
    await X.until(() => X.S().st.running, 10000, 'oturum açılmadı');
    await activate('aaaaaaaaaa');
    const r = await fetch('/api/idle/reap', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ now: Date.now() + 20 * 60000 }) }).then((x) => x.json());
    X.ok(r.stopped >= 1, 'hiçbir oturum uyutulmadı');
    await X.until(() => !A.sess.get('bbbbbbbbbb').st.running, 5000, 'arayüz uyutmayı görmedi');
    await activate('bbbbbbbbbb');
    await X.send('değeri güncelle');
    const p = await X.until(() => X.q('.perm', X.pane()), 15000, 'uyanınca yanıt gelmedi');
    X.btnBy(p, 'Reddet').click();
    await X.idle();
    await activate('aaaaaaaaaa');
  }],
  ['taslak, görsel önizleme, çubuk genişliği, sürükleme', async (X) => {
    X.type('yarım kalan');
    await X.w(500);
    X.ok(localStorage.getItem('duo.draft.aaaaaaaaaa') === 'yarım kalan', 'taslak kaydedilmedi');
    X.type(''); await X.w(500);
    X.ok(!localStorage.getItem('duo.draft.aaaaaaaaaa'), 'boş taslak silinmedi');
    openLightbox('/icon.png', 'deneme'); X.ok(!X.q('#lightbox').hidden, 'önizleme açılmadı'); closeLightbox();
    X.q('#side .resizer').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    const dt = new DataTransfer();
    const from = X.qa('#groups .srow:not(.old):not(.morerow)').find((r) => r.dataset.sid === 'bbbbbbbbbb');
    from.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
    from.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt }));
  }],
];

module.exports = { PRELUDE, list };
