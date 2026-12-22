'use strict';
/* global A, $, el, btn, T, toast, baseName, sessName, fillIcons, ikili, createChatView, fmtReset, usagePeak,
   wireComposer, wireDrop, syncComposer, syncAll, renderSide, renderCtx, closeDetail, openLogin, refreshUsage, notify, openDiff, openTask */
// Oturum yaşam döngüsü: oluşturma, etkinleştirme, sıfırlama, eski sohbete dönme, sınır dolunca geçiş.

function createSession(meta) {
  const { sid, account } = meta;
  const pane = $('#paneTpl').content.firstElementChild.cloneNode(true);
  pane.id = 'pane-' + sid;
  fillIcons(pane);
  $('#panes').appendChild(pane);
  const s = {
    sid, account, cwd: meta.cwd, title: meta.title || null, autoTitle: meta.autoTitle || null, pinned: !!meta.pinned, lastUsed: meta.lastUsed || 0, pane, loaded: false, opened: false, proj: {}, mcp: [],
    st: { running: false, busy: false, model: null, mode: 'default', models: [], rc: { state: 'off', url: '', detail: '' }, perms: [], effort: meta.effort || null, choice: meta.model || null },
    atts: [], unread: false, rcBusy: false, git: {}, files: [], tasks: new Map(), ctxUse: null, commands: null, limitShown: false, lastText: '',
    ta: $('.composer textarea', pane), sendBtn: $('.send', pane), composer: $('.composer', pane), attsBox: $('.atts', pane),
  };
  s.view = createChatView($('.chat', pane), {
    answer: async (requestId, ans) => { const r = await ikili.answer(sid, requestId, ans); if (!r.ok) { toast(r.error || T('Yanıt gönderilemedi')); s.view.removePerm(requestId); } },
    login: () => openLogin(account),
    emptyTitle: () => T('Bugün ne yapalım?'),
    emptyText: () => `${A.accounts[account].label} · ${s.cwd}`,
    onInit: () => refreshProject(s),
    onFile: (file) => { s.files = [file, ...s.files.filter((f) => f !== file)].slice(0, 40); if (sid === A.activeSid) renderCtx(); },
    onTask: (id, title) => { if (!s.tasks.has(id)) s.tasks.set(id, { id, title, status: 'run', events: [] }); syncRunChip(s); if (sid === A.activeSid) renderCtx(); },
    onTaskDone: (id, bad) => { const t = s.tasks.get(id); if (t) { t.status = bad ? 'bad' : 'ok'; syncRunChip(s); if (sid === A.activeSid) renderCtx(); } },
    openFile: (file) => openDiff(file),
    onSub: (id, m) => {
      const t = s.tasks.get(id);
      if (!t) return;
      t.events.push(m);
      if (sid === A.activeSid && A.detail && A.detail.task === id && A.detail.view) A.detail.view.handle({ ...m, parent_tool_use_id: null });
    },
    onTurnEnd: (replay) => {
      for (const t of s.tasks.values()) if (t.status === 'run') t.status = 'ok';
      syncRunChip(s);
      if (replay) return;
      refreshGit(s); refreshContext(s); refreshUsage(account);
      if (!s.limitShown) notify(s, T('Claude işi bitirdi'), sessName(s) + ' · ' + A.accounts[account].label);
    },
    onRateLimit: (info) => onRateLimit(s, info),
  });
  A.sess.set(sid, s);
  wireComposer(s);
  wireDrop(s);
  return s;
}

async function newSession(account, cwd, draft) {
  const res = await ikili.newSession(account, cwd);
  if (!res.ok) { toast(res.error); return null; }
  const s = createSession(res.session);
  s.loaded = true;
  A.recents = await ikili.recents();
  await activate(s.sid);
  if (draft) { s.ta.value = draft; s.ta.dispatchEvent(new Event('input')); }
  return s;
}

async function closeSession(s) {
  await ikili.close(s.sid);
  for (const f of s.atts) if (f.url && f.url.startsWith('blob:')) URL.revokeObjectURL(f.url);
  s.pane.remove();
  A.sess.delete(s.sid);
  if (A.activeSid === s.sid) {
    A.activeSid = null;
    const next = [...A.sess.values()].find((x) => x.account === s.account) || [...A.sess.values()][0];
    if (next) activate(next.sid); else syncAll();
  } else syncAll();
}

function clearSessionView(s) {
  s.st = { ...s.st, running: false, busy: false, rc: { state: 'off', url: '', detail: '' }, perms: [] };
  s.files = []; s.tasks.clear(); s.ctxUse = null; s.limitShown = false;
  syncRunChip(s);
  s.view.clear();
  s.opened = false;
  if (s.sid === A.activeSid) closeDetail(true);
}

// Yeni sohbet (cwd verilirse klasör de değişir). Eski sohbet Claude Code'da durur; "Sohbetler"den dönülebilir.
async function resetSession(s, cwd) {
  const res = await ikili.reset(s.sid, cwd);
  if (!res.ok) { toast(res.error); return; }
  s.cwd = res.session.cwd;
  s.autoTitle = null;
  if (cwd) s.git = {};
  clearSessionView(s);
  A.recents = await ikili.recents();
  syncAll();
  ensureOpen(s);
  refreshGit(s);
}

// Eski bir sohbete dön: kaydı yüklenir, sonraki ileti o sohbete devam eder.
async function resumeConversation(s, id) {
  const res = await ikili.resume(s.sid, id);
  if (!res.ok) { toast(res.error || T('Sohbet açılamadı')); return; }
  s.autoTitle = res.autoTitle || null;
  clearSessionView(s);
  s.view.loadHistory(await ikili.history(s.sid));
  syncAll();
  ensureOpen(s);
}

// Çalışan alt ajan sayısını yazı kutusunun üstünde gösterir; tıklayınca ilkinin yazışması açılır.
function syncRunChip(s) {
  const chip = $('.runchip', s.pane);
  const running = [...s.tasks.values()].filter((t) => t.status === 'run');
  chip.hidden = !running.length;
  chip.textContent = running.length ? T('{0} alt ajan çalışıyor', running.length) : '';
  chip.onclick = () => { if (running[0]) openTask(running[0].id); };
}

// CLI'ı arka planda hazırla (model listesi, izin kipi, komutlar için).
async function ensureOpen(s) {
  if (s.opened || !A.auth[s.account] || !A.auth[s.account].loggedIn) return;
  s.opened = true;
  const res = await ikili.openSession(s.sid);
  if (res.ok) { s.st = res.state; syncComposer(s); if (s.sid === A.activeSid) renderCtx(); refreshProject(s); }
  else { s.opened = false; s.view.note(res.error, true); }
}

async function refreshGit(s) {
  s.git = await ikili.git(s.sid).catch(() => ({})) || {};
  syncComposer(s);
  if (s.sid === A.activeSid) renderCtx();
}
// Talimat dosyası, bellek klasörü ve bağlı bağdaştırıcılar (sağ panel).
async function refreshProject(s) {
  const [proj, mcp] = await Promise.all([ikili.project(s.sid).catch(() => ({})), ikili.mcp(s.sid).catch(() => [])]);
  s.proj = proj || {};
  if (mcp && mcp.length) s.mcp = mcp;
  if (s.sid === A.activeSid) renderCtx();
}
async function updateSession(s, patch) {
  const r = await ikili.updateSession(s.sid, patch);
  if (!r.ok) { toast(r.error); return; }
  s.title = r.session.title || null; s.pinned = !!r.session.pinned;
  syncAll();
}
// Sohbeti Markdown dosyası olarak indirir.
async function exportConversation(s) {
  const entries = await ikili.history(s.sid).catch(() => []);
  const out = [`# ${sessName(s)}`, '', `${A.accounts[s.account].label} · ${s.cwd}`, ''];
  for (const m of entries) {
    if (m.parent_tool_use_id) continue;
    if (m.type === 'ikili_user') out.push('## ' + T('Sen'), '', m.text || '', '');
    else if (m.type === 'assistant') {
      for (const b of (m.message && m.message.content) || []) {
        if (b.type === 'text' && b.text.trim()) out.push('## Claude', '', b.text, '');
        else if (b.type === 'tool_use') { const v = Object.values(b.input || {}).find((x) => typeof x === 'string') || ''; out.push(`> ${T('Araç')}: **${b.name}** ${String(v).replace(/\s+/g, ' ').slice(0, 160)}`, ''); }
      }
    }
  }
  if (out.length <= 4) { toast(T('Dışa aktarılacak ileti yok.')); return; }
  const a = el('a');
  a.href = URL.createObjectURL(new Blob([out.join('\n')], { type: 'text/markdown;charset=utf-8' }));
  a.download = sessName(s).replace(/[\\/:*?"<>|]+/g, '-') + '-sohbet.md';
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast(T('Sohbet İndirilenler klasörüne kaydedildi.'));
}

async function refreshContext(s) {
  const r = await ikili.context(s.sid).catch(() => null);
  s.ctxUse = r && r.ok ? r : null;
  if (s.sid === A.activeSid) renderCtx();
}

async function activate(sid) {
  const s = A.sess.get(sid);
  if (!s) return;
  A.activeSid = sid;
  A.current = s.account; // alttaki hesap seçici etkin oturumun hesabını gösterir
  s.unread = false;
  closeDetail(true);
  ikili.setActive(sid);
  for (const x of A.sess.values()) x.pane.classList.toggle('active', x.sid === sid);
  syncAll();
  if (!s.loaded) {
    s.loaded = true;
    s.view.loadHistory(await ikili.history(sid));
    for (const p of s.st.perms) s.view.addPerm(p);
    renderCtx();
  }
  ensureOpen(s);
  refreshGit(s);
  refreshContext(s);
  refreshProject(s);
  s.view.scrollDown(true);
  s.ta.focus();
}

// ---------- sınır dolunca öbür hesaba geçiş ----------
// Girişli diğer hesaplar, en boş olan önce.
function otherAccounts(aid) {
  return Object.keys(A.accounts)
    .filter((id) => id !== aid && A.auth[id] && A.auth[id].loggedIn)
    .map((id) => ({ id, peak: usagePeak(A.usage[id]) }))
    .sort((a, b) => (a.peak ? a.peak.pct : 0) - (b.peak ? b.peak.pct : 0));
}
function switchAccount(s, targetId) {
  // Aynı klasörde öbür hesapla yeni bir oturum açılır; son ileti kutuya taşınır.
  // Sohbet geçmişi hesaplar arasında taşınmaz.
  const same = [...A.sess.values()].find((x) => x.account === targetId && x.cwd.toLowerCase() === s.cwd.toLowerCase());
  if (same) { activate(same.sid).then(() => { if (s.lastText && !same.ta.value) { same.ta.value = s.lastText; same.ta.dispatchEvent(new Event('input')); } }); return; }
  newSession(targetId, s.cwd, s.lastText);
}
function onRateLimit(s, info) {
  const status = info && info.status;
  if (status === 'allowed_warning' && !s.warned) { s.warned = true; toast(T('{0}: kullanım sınırına yaklaşıyorsun.', A.accounts[s.account].label)); }
  if (status !== 'rejected' || s.limitShown) return;
  s.limitShown = true;
  refreshUsage(s.account);
  const card = el('div', 'limitcard');
  const resets = info.resetsAt ? fmtReset(new Date(info.resetsAt * (info.resetsAt < 1e12 ? 1000 : 1)).toISOString()) : '';
  card.append(el('b', '', T('{0} kullanım sınırına ulaştı.', A.accounts[s.account].label)));
  if (resets) card.append(el('div', 'lsub', resets));
  const others = otherAccounts(s.account);
  const row = el('div', 'pbtns');
  if (others.length) {
    for (const o of others.slice(0, 3)) {
      const label = T('{0} ile devam et', A.accounts[o.id].label) + (o.peak ? ` (%${o.peak.pct})` : '');
      row.append(btn(o === others[0] ? 'primary' : 'ghost', label, () => switchAccount(s, o.id)));
    }
    card.append(el('div', 'lsub', T('Aynı klasörde yeni bir sohbet açılır; bu sohbetin geçmişi öbür hesaba taşınmaz.')), row);
  } else card.append(el('div', 'lsub', T('Geçilecek girişli başka hesap yok. Sol alttan başka bir hesaba giriş yapabilirsin.')));
  s.view.addNode(card);
  notify(s, T('Kullanım sınırı doldu'), A.accounts[s.account].label);
}
