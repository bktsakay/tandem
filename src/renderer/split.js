'use strict';
/* global A, $, el, btn, T, icon, toast, sessName, ikili, activate, syncAll, renderCtx */
// Yan yana görünüm: iki oturum aynı anda görünür. Tıklanan bölme etkin olur; üst çubuk ve sağ panel onu izler.
// A.split = null | { left: sid, right: sid }

// Bölmelerin görünürlük sınıflarını ve küçük başlıklarını A.activeSid ile A.split'e göre kurar.
function applyPanes() {
  const sp = A.split;
  document.body.classList.toggle('split', !!sp);
  for (const x of A.sess.values()) {
    x.pane.classList.toggle('active', x.sid === A.activeSid);
    x.pane.classList.toggle('left', !!sp && x.sid === sp.left);
    x.pane.classList.toggle('right', !!sp && x.sid === sp.right);
    const head = $('.panehead', x.pane);
    const shown = !!sp && (x.sid === sp.left || x.sid === sp.right);
    head.hidden = !shown;
    if (!shown) continue;
    head.textContent = '';
    const close = btn('tool icon', null, (ev) => { ev.stopPropagation(); closeSplit(x.sid === sp.left ? sp.right : sp.left); });
    close.append(icon('close')); close.title = T('Bu bölmeyi kapat'); close.setAttribute('aria-label', T('Bu bölmeyi kapat'));
    const dot = el('span', 'adot'); dot.style.background = A.accounts[x.account].color;
    head.append(dot, el('b', '', sessName(x)), el('span', 'phsub', A.accounts[x.account].label), el('span', 'grow'), close);
  }
  const b = $('#splitBtn');
  if (b) { b.hidden = !A.activeSid; b.classList.toggle('on', !!sp); b.title = sp ? T('Yan yana görünümü kapat (Ctrl+\\)') : T('Yan yana görünüm (Ctrl+\\)'); b.setAttribute('aria-label', b.title); }
}

// Etkin oturumun yanına ikinci bir oturum açar.
async function openSplit(sid) {
  const other = A.sess.get(sid);
  if (!other || !A.activeSid || sid === A.activeSid) return;
  A.split = { left: A.activeSid, right: sid };
  other.unread = false;
  applyPanes();
  if (!other.loaded) {
    other.loaded = true;
    other.view.loadHistory(await ikili.history(sid));
    for (const p of other.st.perms) other.view.addPerm(p);
  }
  other.view.scrollDown(true);
  syncAll();
}
// Görünümü kapatır; keep verilirse o oturum etkin kalır.
function closeSplit(keep) {
  if (!A.split) return;
  A.split = null;
  if (keep && keep !== A.activeSid && A.sess.has(keep)) { activate(keep); return; }
  applyPanes();
  syncAll();
}
// Kısayol ve düğme: açıksa kapatır; kapalıysa en son kullanılan başka bir oturumu yana açar.
function toggleSplit() {
  if (A.split) { closeSplit(A.activeSid); return; }
  const cur = A.sess.get(A.activeSid);
  if (!cur) return;
  const next = [...A.sess.values()].filter((x) => x.sid !== cur.sid && !x.archived).sort((a, b) => (b.lastUsed || 0) - (a.lastUsed || 0))[0];
  if (!next) { toast(T('Yana açılacak başka bir oturum yok.')); return; }
  openSplit(next.sid);
}
// Bir oturum etkinleştirilirken: zaten görünen bir bölmeyse yalnız odak değişir, değilse etkin bölmenin yerine geçer.
function splitOnActivate(sid) {
  const sp = A.split;
  if (!sp || sid === sp.left || sid === sp.right) return;
  if (A.activeSid === sp.right) sp.right = sid; else sp.left = sid;
}
// Kapanan ya da arşivlenen oturum bölmelerden biriyse görünüm kapanır.
function splitOnRemove(sid) {
  if (A.split && (A.split.left === sid || A.split.right === sid)) A.split = null;
}
const inSplit = (sid) => !!A.split && (A.split.left === sid || A.split.right === sid);
