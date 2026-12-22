'use strict';
/* global A, $, el, btn, T, icon, ikili, toast */
// İlk açılış rehberi (Ayarlar ve komut paletinden yeniden açılabilir) ve güncelleme denetimi.

const GUIDE_STEPS = () => [
  [T('Hesaplar'), T('Sol alttaki hesap satırı hesaplar arasında geçer. Her hesap kendi ayar klasörünü kullanır ve giriş Claude Code\'un kendi akışıyla, tarayıcıda yapılır. Yanındaki halka o hesabın kullanım sınırını gösterir.')],
  [T('Oturumlar'), T('"Yeni oturum" ile bir klasör seçersin; Claude o klasörde çalışır. Oturumlar sol çubukta proje adının altında toplanır. Bu bilgisayardaki eski Claude Code sohbetlerin de orada görünür; tıklayınca kaldığı yerden sürer.')],
  [T('Yazı kutusu'), T('"/" komutları, "@" dosyaları önerir; görsel yapıştırabilir ya da sürükleyebilirsin. Claude çalışırken yazdıkların sıraya girer. Model, efor ve izin kipi kutunun altından seçilir.')],
  [T('İzinler'), T('Claude bir komut çalıştırmak ya da dosya değiştirmek istediğinde sohbette bir kart çıkar. Yazı kutusu boşken Enter izin verir, Esc reddeder. "Hep izin ver" dediklerin Ayarlar › İzin kuralları\'nda durur.')],
  [T('Hızlı erişim'), T('Ctrl+K her şeyi arar (oturumlar ve eylemler), Ctrl+F sohbette arar, Ctrl+\\ iki oturumu yan yana açar, Ctrl+/ tüm kısayolları gösterir. Sağ panelde bağlam, değişiklikler ve yapılacaklar durur.')],
];

function openGuide() {
  let modal = $('#guide');
  if (!modal) { modal = el('div', 'modal'); modal.id = 'guide'; document.body.append(modal); }
  const steps = GUIDE_STEPS();
  let i = 0;
  const done = () => { modal.hidden = true; try { localStorage.setItem('duo.guideSeen', '1'); } catch { /* geç */ } };
  const draw = () => {
    modal.textContent = '';
    const box = el('div', 'dialog guidedlg');
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
    const head = el('div', 'dhead');
    const close = btn('tool icon', null, done); close.append(icon('close')); close.setAttribute('aria-label', T('Kapat'));
    head.append(el('b', '', T('Tandem\'e hoş geldin')), close);
    const body = el('div', 'guidebody');
    body.append(el('div', 'gstep', `${i + 1} / ${steps.length}`), el('h2', '', steps[i][0]), el('p', '', steps[i][1]));
    const foot = el('div', 'guidefoot');
    const dots = el('span', 'gdots');
    steps.forEach((_, k) => dots.append(el('i', k === i ? 'on' : '')));
    foot.append(dots, el('span', 'grow'));
    if (i > 0) foot.append(btn('ghost', T('Geri'), () => { i--; draw(); }));
    const next = btn('primary', i < steps.length - 1 ? T('İleri') : T('Başla'), () => { if (i < steps.length - 1) { i++; draw(); } else done(); });
    foot.append(next);
    box.append(head, body, foot);
    modal.append(box);
    next.focus();
  };
  modal.hidden = false;
  draw();
}
function closeGuide() {
  const m = $('#guide');
  if (!m || m.hidden) return false;
  m.hidden = true;
  try { localStorage.setItem('duo.guideSeen', '1'); } catch { /* geç */ }
  return true;
}
function maybeShowGuide() {
  let seen = '1';
  try { seen = localStorage.getItem('duo.guideSeen'); } catch { /* geç */ }
  if (!seen && !A.sess.size) openGuide(); // yalnız ilk açılışta, henüz oturum yokken
}

// ---------- güncelleme ----------
const update = { state: null, busy: false };
async function checkForUpdate(quiet) {
  update.busy = true;
  const r = await ikili.updateCheck().catch(() => ({ ok: false, error: T('Sunucuya ulaşılamadı') }));
  update.busy = false; update.state = r;
  try { localStorage.setItem('duo.updateChecked', String(Date.now())); } catch { /* geç */ }
  if (r.ok && r.behind && quiet) toast(T('Tandem\'in yeni sürümü var. Ayarlar › Genel\'den güncelleyebilirsin.'));
  return r;
}
// Açılışta günde en çok bir kez, ayar açıksa.
function maybeCheckUpdate() {
  if (A.settings.checkUpdates === false) return;
  let last = 0;
  try { last = Number(localStorage.getItem('duo.updateChecked')) || 0; } catch { /* geç */ }
  if (Date.now() - last > 24 * 3600 * 1000) setTimeout(() => checkForUpdate(true), 8000);
}
function updateSummary() {
  const r = update.state;
  if (update.busy) return T('Denetleniyor…');
  if (!r) return '';
  if (!r.ok) return r.error || T('Denetlenemedi.');
  if (!r.behind) return T('Güncel (sürüm {0}).', r.version || '?');
  return r.git ? T('{0} yeni değişiklik var.', r.behind) : T('Yeni sürüm var: {0}.', r.remoteVersion || '');
}
