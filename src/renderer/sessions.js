'use strict';
/* global A, $, el, btn, T, toast, baseName, sessName, fillIcons, ikili, createChatView, fmtReset, usagePeak,
   wireComposer, wireDrop, syncComposer, syncAll, renderSide, renderCtx, closeDetail, openLogin, refreshUsage, notify, openDiff, openTask,
   openMenu, askText, modeName, MODES, openPicker, openConversations, stopTerminal */
// Oturum yaşam döngüsü: oluşturma, etkinleştirme, sıfırlama, eski sohbete dönme, sınır dolunca geçiş.

function createSession(meta) {
  const { sid, account } = meta;
  const pane = $('#paneTpl').content.firstElementChild.cloneNode(true);
  pane.id = 'pane-' + sid;
  fillIcons(pane);
  $('#panes').appendChild(pane);
  const s = {
    sid, account, cwd: meta.cwd, worktree: meta.worktree || null, title: meta.title || null, autoTitle: meta.autoTitle || null, pinned: !!meta.pinned, archived: !!meta.archived, lastUsed: meta.lastUsed || 0, pane, loaded: false, opened: false, proj: {}, mcp: [],
    st: { running: false, busy: false, model: null, mode: meta.mode || 'default', models: [], rc: { state: 'off', url: '', detail: '' }, perms: [], effort: meta.effort || null, choice: meta.model || null },
    atts: [], unread: false, rcBusy: false, git: {}, files: [], tasks: new Map(), ctxUse: null, commands: null, limitShown: false, lastText: '',
    ta: $('.composer textarea', pane), sendBtn: $('.send', pane), composer: $('.composer', pane), attsBox: $('.atts', pane),
  };
  s.view = createChatView($('.chat', pane), {
    answer: async (requestId, ans) => { const r = await ikili.answer(sid, requestId, ans); if (!r.ok) { toast(r.error || T('Yanıt gönderilemedi')); s.view.removePerm(requestId); } },
    login: () => openLogin(s.account),
    picUrl: (name) => ikili.picUrl(sid, name),
    emptyTitle: () => T('Bugün ne yapalım?'),
    emptyText: () => `${A.accounts[s.account].label} · ${s.cwd}`,
    onInit: () => refreshProject(s),
    onFile: (file) => { s.files = [file, ...s.files.filter((f) => f !== file)].slice(0, 40); if (sid === A.activeSid) renderCtx(); },
    onTask: (id, title) => { if (!s.tasks.has(id)) s.tasks.set(id, { id, title, status: 'run', events: [] }); syncRunChip(s); if (sid === A.activeSid) renderCtx(); },
    onTaskDone: (id, bad) => { const t = s.tasks.get(id); if (t) { t.status = bad ? 'bad' : 'ok'; syncRunChip(s); if (sid === A.activeSid) renderCtx(); } },
    openFile: (file) => openDiff(file),
    editMessage: (text) => { s.ta.value = text; s.ta.dispatchEvent(new Event('input')); s.ta.focus(); s.ta.setSelectionRange(text.length, text.length); },
    rewind: async (uuid, anchor) => {
      const dry = await ikili.rewind(sid, uuid, true);
      if (!dry.ok) { toast(dry.error || T('Bu tur geri alınamıyor.')); return; }
      openMenu(anchor, [
        { head: dry.files != null ? T('{0} dosya eski haline dönecek', dry.files) : T('Bu turun dosya değişiklikleri geri alınsın mı?') },
        { label: T('Evet, geri al'), sub: T('Dosyalar bu iletiden önceki haline döner; sohbet silinmez'), danger: true, onClick: async () => {
          const r = await ikili.rewind(sid, uuid, false);
          if (!r.ok) { toast(r.error || T('Geri alınamadı')); return; }
          s.view.note(T('Dosya değişiklikleri geri alındı.'));
          refreshGit(s);
        } },
        { label: T('Vazgeç'), onClick: () => {} },
      ], { alignRight: true });
    },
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
      refreshGit(s); refreshContext(s); refreshUsage(s.account); refreshSessionUsage(s);
      if (!s.limitShown) notify(s, T('Claude işi bitirdi'), sessName(s) + ' · ' + A.accounts[s.account].label);
      flushQueue(s); // sırada bekleyen ileti varsa gönderilir
    },
    onRateLimit: (info) => onRateLimit(s, info),
    onTodos: (todos) => { s.todos = todos; renderTodos(s); if (sid === A.activeSid) renderCtx(); },
  });
  A.sess.set(sid, s);
  wireComposer(s);
  wireDrop(s);
  wireChatNav(s);
  // Yan yana görünümde öbür bölmeye tıklamak onu etkin yapar.
  pane.addEventListener('pointerdown', () => { if (A.split && sid !== A.activeSid) activate(sid, { soft: true }); }, true);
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

// opts.removeWorktree: oturum kendi çalışma ağacındaysa klasörü de kaldırılır (kaydedilmemiş değişiklik varsa git reddeder).
// Aynı depoda yeni bir oturumu kendi çalışma ağacında (ayrı dal ve klasör) açar.
async function newWorktreeSession(account, cwd) {
  const label = await askText(T('Çalışma ağacının adı (dal adı olur)'), '');
  if (label == null) return null;
  toast(T('Çalışma ağacı hazırlanıyor…'));
  const res = await ikili.newWorktree(account, cwd, label);
  if (!res.ok) { toast(res.error || T('Çalışma ağacı açılamadı')); return null; }
  const s = createSession(res.session);
  s.loaded = true;
  await activate(s.sid);
  toast(T('Yeni dal: {0}', res.session.worktree.branch));
  return s;
}

async function closeSession(s, opts = {}) {
  const closed = await ikili.close(s.sid).catch(() => null);
  if (opts.removeWorktree && closed && closed.worktree) {
    const r = await ikili.removeWorktree(closed.worktree.root, closed.worktree.dir);
    toast(r.ok ? T('Çalışma ağacı kaldırıldı; dalı ({0}) duruyor.', closed.worktree.branch) : T('Çalışma ağacı kaldırılamadı: {0}', r.error || ''));
  }
  // Silinen oturumun sohbeti soldaki eski sohbetler arasında yeniden belirmesin (kayıt Claude Code'da durur).
  if (closed && closed.claudeId) lsAdd('duo.hiddenConvs', closed.claudeId);
  disarmLimit(s.sid);
  dropDraft(s);
  if (s.xterm) s.xterm.dispose();
  for (const f of s.atts) if (f.url && f.url.startsWith('blob:')) URL.revokeObjectURL(f.url);
  s.pane.remove();
  splitOnRemove(s.sid);
  A.sess.delete(s.sid);
  refreshCodeConvs(s.account, true); // kapanan oturumun sohbeti eski sohbetler listesine döner
  if (A.activeSid === s.sid) {
    const next = [...A.sess.values()].filter((x) => x.account === s.account && !x.archived).sort((a, b) => (b.lastUsed || 0) - (a.lastUsed || 0))[0];
    if (next) activate(next.sid); else deactivate();
  } else syncAll();
}

function clearSessionView(s) {
  s.st = { ...s.st, running: false, busy: false, rc: { state: 'off', url: '', detail: '' }, perms: [] };
  s.files = []; s.tasks.clear(); s.ctxUse = null; s.sessUse = null; s.limitShown = false; s.todos = []; renderTodos(s); s.queue = []; renderQueue(s); s.elsewhereOk = false;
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
  if (cwd) { s.git = {}; stopTerminal(s); }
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
  if (res.ok) { s.openError = null; s.st = res.state; syncComposer(s); if (s.sid === A.activeSid) renderCtx(); refreshProject(s); }
  else { s.opened = false; if (s.openError !== res.error) { s.openError = res.error; s.view.note(res.error, true); } } // aynı hata her geçişte yinelenmesin
}

async function refreshGit(s) {
  s.git = await ikili.git(s.sid).catch(() => ({})) || {};
  syncComposer(s);
  if (s.sid === A.activeSid) { renderCtx(); renderTitle(); }
  // Dal için açık bir PR varsa (GitHub CLI kuruluysa) sağ panelde gösterilir.
  if (s.git.branch && s.git.remote) {
    const r = await ikili.pr(s.sid).catch(() => null);
    s.pr = r && r.ok ? r : null;
    if (s.sid === A.activeSid) renderCtx();
  } else s.pr = null;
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
  if (!r.ok) { toast(r.error); return false; }
  const m = r.session;
  s.title = m.title || null; s.pinned = !!m.pinned; s.archived = !!m.archived;
  if (m.account !== s.account) { // başka hesaba taşındı: sohbet o hesapta sıfırdan başlar
    s.account = m.account; s.autoTitle = null;
    clearSessionView(s);
    if (s.sid === A.activeSid) A.current = s.account;
  }
  syncAll();
  return true;
}
async function moveSession(s, aid) {
  if (await updateSession(s, { account: aid })) { toast(T('{0} hesabına taşındı; sohbet sıfırdan başlar.', A.accounts[aid].label)); ensureOpen(s); }
}
async function archiveSession(s, on) {
  if (on) splitOnRemove(s.sid);
  if (!(await updateSession(s, { archived: on }))) return;
  if (on) {
    s.opened = false; s.st = { ...s.st, running: false, busy: false, perms: [] };
    if (s.sid === A.activeSid) {
      const next = [...A.sess.values()].filter((x) => x.account === s.account && !x.archived).sort((a, b) => (b.lastUsed || 0) - (a.lastUsed || 0))[0];
      if (next) activate(next.sid); else deactivate();
    }
  }
}
// Dallandır: aynı sohbetten devam eden ikinci bir oturum (Claude Code'un --fork-session'ı).
async function forkSession(s) {
  const r = await ikili.fork(s.sid);
  if (!r.ok) { toast(r.error); return; }
  const n = createSession(r.session);
  activate(n.sid);
}
function confirmDelete(s, anchor, opts) {
  openMenu(anchor, [
    { head: T('Bu oturum silinsin mi?') },
    { label: T('Evet, sil'), sub: T('Sohbet kaydı Claude Code\'da durur'), danger: true, onClick: () => closeSession(s) },
    s.worktree ? { label: T('Sil ve çalışma ağacını kaldır'), sub: T('Klasör silinir, dalı kalır; kaydedilmemiş değişiklik varsa kaldırılmaz'), danger: true, onClick: () => closeSession(s, { removeWorktree: true }) } : null,
    { label: T('Vazgeç'), onClick: () => {} },
  ], opts);
}

// Oturum menüsü: başlıktaki ve sol çubuktaki "⋯" aynı menüyü açar.
function sessionMenu(s, anchor, opts) {
  const others = Object.entries(A.accounts).filter(([id]) => id !== s.account);
  const rename = async () => { const t = await askText(T('Oturumun adı'), sessName(s)); if (t) updateSession(s, { title: t === baseName(s.cwd) ? '' : t }); };
  openMenu(anchor, [
    { label: T('Şununla aç'), submenu: () => A.openers.map((o) => ({ label: T(o.label), onClick: async () => { const r = await ikili.openWith(s.sid, o.id); if (!r.ok) toast(r.error || T('Açılamadı')); } })) },
    'hr',
    { label: s.pinned ? T('Sabitlemeyi kaldır') : T('Sabitle'), key: 'p', disabled: s.archived, onClick: () => updateSession(s, { pinned: !s.pinned }) },
    { label: T('Okunmamış olarak işaretle'), key: 'u', disabled: s.unread, onClick: () => { s.unread = true; syncAll(); } },
    { label: T('Yeniden adlandır'), key: 'r', onClick: rename },
    'hr',
    others.length ? { label: T('Taşı'), submenu: () => [{ head: T('Başka hesaba taşı (sohbet sıfırdan başlar)') }, ...others.map(([id, x]) => ({ label: x.label, onClick: () => moveSession(s, id) }))] } : null,
    { label: T('Dallandır'), key: 'f', onClick: () => forkSession(s) },
    inSplit(s.sid) ? { label: T('Yan yana görünümü kapat'), onClick: () => closeSplit(A.activeSid) } : (A.activeSid && s.sid !== A.activeSid && !s.archived ? { label: T('Yan yana aç'), sub: T('Etkin oturumun yanında göster'), onClick: () => openSplit(s.sid) } : null),
    { label: T('İzin modu'), right: modeName(s.st.mode), submenu: () => MODES.map(([v, label, sub]) => ({
      label: T(label), sub: T(sub), checked: v === s.st.mode,
      onClick: async () => { const r = await ikili.setMode(s.sid, v); if (!r.ok) toast(r.error || T('Kip değiştirilemedi')); },
    })) },
    { label: T('Diğer'), submenu: () => [
      { label: T('Yeni sohbet'), sub: T('Eskisi Sohbetler\'de durur'), onClick: () => resetSession(s) },
      { label: T('Sohbetler'), sub: T('Bu klasördeki eski sohbetlere dön'), onClick: () => openConversations(s) },
      { label: T('Sohbeti dışa aktar'), sub: T('Markdown dosyası olarak indir'), onClick: () => exportConversation(s) },
      { label: T('Klasörü değiştir'), onClick: () => openPicker({ mode: 'change', sid: s.sid }) },
    ] },
    'hr',
    { label: s.archived ? T('Arşivden çıkar') : T('Arşivle'), key: 'a', onClick: () => archiveSession(s, !s.archived) },
    { label: T('Sil'), key: 'backspace', danger: true, onClick: () => confirmDelete(s, anchor, opts) },
  ], opts);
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

// Bu sohbetin kendi kullanımı (süre, satırlar, belirteçler).
async function refreshSessionUsage(s) {
  const r = await ikili.sessionUsage(s.sid).catch(() => null);
  s.sessUse = r && r.ok ? r.session : s.sessUse || null;
  if (s.sid === A.activeSid) renderCtx();
}

async function refreshContext(s) {
  const r = await ikili.context(s.sid).catch(() => null);
  s.ctxUse = r && r.ok ? r : null;
  if (s.sid === A.activeSid) renderCtx();
}

// Açık oturum kalmadığında (seçili hesabın oturumu yoksa) karşılama ekranına dönülür.
function deactivate() {
  A.activeSid = null;
  A.split = null;
  applyPanes();
  closeDetail(true);
  syncAll();
}

// soft: yan yana görünümde bölmeye tıklanınca; odak ve kaydırma konumu değişmez.
async function activate(sid, opts = {}) {
  const s = A.sess.get(sid);
  if (!s) return;
  splitOnActivate(sid);
  A.activeSid = sid;
  A.current = s.account; // alttaki hesap seçici etkin oturumun hesabını gösterir
  s.unread = false;
  closeDetail(true);
  ikili.setActive(sid);
  applyPanes();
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
  checkElsewhere(s);
  if (opts.soft) return;
  s.view.scrollDown(true);
  s.ta.focus();
}

// ---------- sınır dolunca: bilgi kartı ----------
// Girişli diğer hesaplar, en boş olan önce.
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
  card.append(el('div', 'lsub', T('Sınır sıfırlanınca bu sohbete kaldığın yerden devam edebilirsin.')));
  // Sıfırlanma anında haber verme ya da son iletiyi yeniden gönderme.
  const resetAt = info.resetsAt ? info.resetsAt * (info.resetsAt < 1e12 ? 1000 : 1) : 0;
  if (resetAt > Date.now()) card.append(limitActions(s, resetAt));
  s.view.addNode(card);
  notify(s, T('Kullanım sınırı doldu'), A.accounts[s.account].label);
}
