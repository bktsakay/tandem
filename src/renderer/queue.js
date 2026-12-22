'use strict';
/* global A, $, el, btn, T, toast, icon, ikili, deliver, notifyRaw, notify, sessName, fmtReset, renderSide */
// Yazı kutusunun üstündeki şeritler:
//  - ileti kuyruğu: Claude çalışırken yazılan iletiler sırada bekler; düzenlenir, silinir ya da hemen gönderilir
//  - "başka yerde açık" uyarısı: aynı sohbet kaydına başka bir uygulama da yazıyorsa
//  - sınır sıfırlanınca haber verme ve kaldığı yerden devam

// ---------- ileti kuyruğu ----------
function renderQueue(s) {
  const box = $('.queuestrip', s.pane);
  if (!box) return;
  const q = s.queue || [];
  box.textContent = '';
  box.hidden = !q.length;
  if (!q.length) return;
  box.append(el('div', 'qhead2', T('Sırada {0} ileti · Claude bu işi bitirince gönderilir', q.length)));
  q.forEach((item, i) => {
    const row = el('div', 'qrow');
    const text = el('span', 'qtxt', item.text || T('({0} ek)', item.files.length));
    const now = btn('qact', T('Şimdi gönder'), async () => { s.queue.splice(s.queue.indexOf(item), 1); renderQueue(s); await deliver(s, item.text, item.files); });
    now.title = T('Sırayı beklemeden Claude\'a iletilir; Claude bir sonraki adımında görür');
    const edit = btn('qact', T('Düzenle'), () => {
      s.queue.splice(s.queue.indexOf(item), 1); renderQueue(s);
      s.ta.value = item.text; s.ta.dispatchEvent(new Event('input')); s.ta.focus();
    });
    const rm = btn('qact icononly', null, () => { s.queue.splice(s.queue.indexOf(item), 1); renderQueue(s); });
    rm.append(icon('close')); rm.title = T('Sıradan çıkar'); rm.setAttribute('aria-label', T('Sıradan çıkar'));
    row.append(el('span', 'qnum', String(i + 1)), text, now, edit, rm);
    box.append(row);
  });
}
function enqueue(s, text, files) {
  s.queue = s.queue || [];
  s.queue.push({ text, files });
  renderQueue(s);
}
// Tur bitince sıradaki ileti gönderilir. Sınır dolduysa ya da izin bekleniyorsa sıra bekler.
async function flushQueue(s) {
  if (!s.queue || !s.queue.length || s.limitShown || s.st.perms.length) return;
  const item = s.queue.shift();
  renderQueue(s);
  const ok = await deliver(s, item.text, item.files);
  if (!ok) { s.queue.unshift(item); renderQueue(s); }
}

// ---------- aynı sohbet başka yerde açık ----------
async function checkElsewhere(s) {
  if (s.elsewhereOk) return false;
  const r = await ikili.convBusy(s.sid).catch(() => null);
  const foreign = !!(r && r.foreign);
  const box = $('.warnstrip', s.pane);
  if (!box) return foreign;
  box.textContent = '';
  box.hidden = !foreign;
  if (foreign) {
    box.append(el('span', 'wtext', T('Bu sohbet başka bir yerde de açık görünüyor ({0} sn önce yazılmış). İki yerden yazılırsa sohbet kaydı karışabilir.', r.ago)),
      btn('qact', T('Yine de buradan yaz'), () => { s.elsewhereOk = true; box.hidden = true; s.ta.focus(); }));
  }
  return foreign;
}

// ---------- sınır sıfırlanınca ----------
// Kurulan hatırlatmalar bu bilgisayarda saklanır; uygulama yeniden açılınca yeniden kurulur.
const limitTimers = new Map(); // sid -> zamanlayıcı
function loadArms() { try { const v = JSON.parse(localStorage.getItem('duo.limitArms') || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } }
function saveArms(list) { try { localStorage.setItem('duo.limitArms', JSON.stringify(list)); } catch { /* geç */ } }
function disarmLimit(sid) {
  clearTimeout(limitTimers.get(sid)); limitTimers.delete(sid);
  saveArms(loadArms().filter((a) => a.sid !== sid));
}
async function fireLimit(arm) {
  disarmLimit(arm.sid);
  const s = A.sess.get(arm.sid);
  if (!s) return;
  const label = A.accounts[s.account] ? A.accounts[s.account].label : '';
  toast(T('{0}: kullanım sınırı sıfırlandı.', label));
  notifyRaw(T('Kullanım sınırı sıfırlandı'), `${sessName(s)} · ${label}`, 'duo-limit-' + s.sid);
  s.limitShown = false;
  if (arm.resend && arm.text && !s.st.busy) await deliver(s, arm.text, []);
  else flushQueue(s);
}
// at: sıfırlanma zamanı (ms). resend: sıfırlanınca reddedilen ileti yeniden gönderilsin mi.
function armLimit(s, at, resend) {
  disarmLimit(s.sid);
  const arm = { sid: s.sid, at, resend: !!resend, text: resend ? (s.lastText || '') : '' };
  saveArms([...loadArms(), arm]);
  scheduleArm(arm);
}
function scheduleArm(arm) {
  // Sıfırlanma anından yarım dakika sonra tetiklenir (saat farkı payı). Çok uzun beklemeler parça parça kurulur.
  const wait = Math.max(0, arm.at + 30000 - Date.now());
  limitTimers.set(arm.sid, setTimeout(() => (Date.now() >= arm.at + 30000 ? fireLimit(arm) : scheduleArm(arm)), Math.min(wait, 6 * 3600 * 1000)));
}
function restoreArms() { for (const arm of loadArms()) { if (A.sess.has(arm.sid)) scheduleArm(arm); else disarmLimit(arm.sid); } }

// Sınır kartına eklenen düğmeler.
function limitActions(s, resetAtMs) {
  const row = el('div', 'pbtns');
  if (!resetAtMs) return row;
  const state = el('div', 'lsub');
  const set = (resend) => {
    armLimit(s, resetAtMs, resend);
    row.textContent = '';
    state.textContent = resend ? T('Sıfırlanınca son iletin yeniden gönderilecek. Uygulamanın açık kalması gerekir.') : T('Sıfırlanınca haber verilecek. Uygulamanın açık kalması gerekir.');
    row.append(state, btn('ghost', T('Vazgeç'), () => { disarmLimit(s.sid); row.replaceWith(limitActions(s, resetAtMs)); }));
  };
  row.append(btn('primary', T('Sıfırlanınca devam et'), () => set(true)), btn('ghost', T('Yalnız haber ver'), () => set(false)));
  return row;
}
