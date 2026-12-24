'use strict';
/* global A, $, el, btn, T, toast, icon, baseName, locale, ikili, createChatView, openSettings */
// Sağ panel: ortam, çıktılar, değişiklikler, arka plan görevleri; bir göreve ya da dosyaya tıklanınca ayrıntısı.

function crow(iconName, label, opts = {}) {
  const row = opts.onClick ? btn('crow', null, opts.onClick, opts.title) : el('div', 'crow');
  const lbl = el('span', 'lbl');
  if (label instanceof Node) lbl.append(label); else lbl.textContent = label;
  if (opts.sub) lbl.append(el('span', '', ' · ' + opts.sub));
  row.append(opts.dot ? el('span', 'tdot ' + opts.dot) : icon(iconName), lbl);
  if (opts.right) row.append(opts.right instanceof Node ? opts.right : el('span', 'right', opts.right));
  return row;
}

function renderCtx() {
  if (A.detail) return; // ayrıntı görünümü açık
  const body = $('#ctxBody');
  body.textContent = '';
  $('#ctxTitle').textContent = '';
  const s = A.sess.get(A.activeSid);
  if (!s) { body.append(el('div', 'ctx-none', T('Bir oturum seçince ortamı burada görünür.'))); return; }
  const acc = A.accounts[s.account];
  const a = A.auth[s.account] || {};
  const sec = (title, right) => {
    const c = el('section', 'sec');
    const h = el('h2', '', title);
    if (right) h.append(el('small', '', right));
    c.append(h); body.append(c);
    return c;
  };
  const num = (n) => Math.round(n / 1000).toLocaleString(locale());

  // --- Ortam ---
  const c1 = sec(T('Ortam'));
  c1.append(crow('monitor', T('Yerel')));
  c1.append(crow('folder', baseName(s.cwd), { sub: s.cwd, onClick: () => ikili.openFolder(s.cwd), title: T('Klasörü Dosya Gezgini\'nde aç') }));
  if (s.git.branch) c1.append(crow('branch', s.git.branch));
  if (s.pr && s.pr.pr) {
    const pr = s.pr.pr;
    const state = pr.state === 'MERGED' ? T('birleştirildi') : (pr.state === 'CLOSED' ? T('kapalı') : (pr.draft ? T('taslak') : T('açık')));
    const checks = !pr.checks ? '' : (pr.bad ? T('{0} denetim başarısız', pr.bad) : (pr.pending ? T('{0} denetim sürüyor', pr.pending) : T('denetimler geçti')));
    c1.append(crow('branch', 'PR #' + pr.number, { sub: state, right: checks, onClick: () => ikili.openExternal(pr.url), title: pr.title + '\n' + T('GitHub\'da aç') }));
  } else if (s.pr && s.pr.compare && !/^(main|master)$/.test(s.git.branch)) {
    c1.append(crow('branch', T('PR aç'), { sub: T('GitHub\'da karşılaştırma sayfası'), onClick: () => ikili.openExternal(s.pr.compare) }));
  }
  c1.append(crow('user', acc.label, { sub: a.loggedIn ? (a.email || T('giriş yapıldı')) : T('giriş yapılmadı') }));
  if (s.proj.instructions) c1.append(crow('book', T('Talimatlar'), { sub: 'CLAUDE.md', onClick: () => ikili.openFile(s.sid, s.proj.instructions), title: s.proj.instructions + '\n' + T('Düzenleyicide aç') }));
  else c1.append(crow('book', T('Talimatlar'), { sub: T('yok'), onClick: () => toast(T('Bu klasörde CLAUDE.md yok. Kutuya /init yazarak oluşturabilirsin.')) }));
  if (s.proj.memory) c1.append(crow('brain', T('Bellek'), { onClick: () => ikili.openFolder(s.proj.memory), title: s.proj.memory + '\n' + T('Klasörü aç') }));
  if (s.ctxUse) c1.append(crow('gauge', T('Bağlam'), { right: `${pct(s.ctxUse.percentage)} · ${num(s.ctxUse.total)} / ${num(s.ctxUse.max)} ${T('B')}`, onClick: () => openContext(), title: T('Bağlamın neyle dolduğunu göster') }));
  const rc = s.st.rc || { state: 'off' };
  const on = rc.state === 'on';
  const sw = btn('switch', null, async () => {
    s.rcBusy = true; renderCtx();
    const r = await ikili.remoteControl(s.sid, !on);
    s.rcBusy = false;
    if (!r.ok) toast(r.error || T('Remote Control açılamadı'));
    renderCtx();
  }, on ? T('Remote Control\'ü kapat') : T('Remote Control\'ü aç'));
  sw.setAttribute('role', 'switch'); sw.setAttribute('aria-checked', String(on)); sw.setAttribute('aria-label', 'Remote Control');
  sw.disabled = s.rcBusy;
  c1.append(crow('remote', 'Remote Control', { right: sw }));
  if (s.rcBusy) c1.append(el('div', 'cnote', T('Bağlanıyor…')));
  if (on && rc.url) {
    c1.append(el('div', 'cnote mono', rc.url));
    const links = el('div', 'clinks');
    links.append(
      btn('ghost', T('Kopyala'), () => navigator.clipboard.writeText(rc.url).then(() => toast(T('Bağlantı kopyalandı.')))),
      btn('ghost', T('Tarayıcıda aç'), () => ikili.openExternal(rc.url)),
    );
    c1.append(links);
  } else if (on) c1.append(el('div', 'cnote', T('Açık: claude.ai/code ya da telefondaki Claude uygulamasından sürdürebilirsin.')));
  if (rc.state === 'failed' && rc.detail) c1.append(el('div', 'cnote bad', rc.detail));

  // --- Bağdaştırıcılar: bağlı MCP sunucuları ---
  if (s.mcp.length) {
    const okCount = s.mcp.filter((m) => m.status === 'connected').length;
    const c5 = el('section', 'sec');
    const h = btn('sechead', null, () => { s.showMcp = !s.showMcp; renderCtx(); });
    h.append(el('span', '', T('Bağdaştırıcılar')), icon('chev'), el('small', '', T('{0} bağlı', okCount)));
    const manage = btn('more-link', T('Bağdaştırıcıları yönet'), () => openSettings('mcp'));
    h.classList.toggle('open', !!s.showMcp);
    h.setAttribute('aria-expanded', String(!!s.showMcp));
    c5.append(h); body.append(c5);
    if (s.showMcp) c5.append(manage);
    if (s.showMcp) for (const m of s.mcp) c5.append(crow('plug', m.name, { dot: m.status === 'connected' ? 'ok' : (m.status === 'failed' ? 'bad' : ''), right: m.status === 'connected' ? T('{0} araç', m.tools) : m.status }));
  }

  // --- Çıktılar: bu sohbette yazılan / düzenlenen dosyalar; tıklayınca farkı açılır ---
  if (s.files.length) {
    const c2 = sec(T('Çıktılar'));
    const show = s.showAllFiles ? s.files : s.files.slice(0, 5);
    const kind = (f) => (/\.(html?|svg)$/i.test(f) ? 'globe' : (/\.(md|txt|json|ya?ml|toml|csv)$/i.test(f) ? 'file' : 'code'));
    for (const f of show) c2.append(crow(kind(f), baseName(f), { onClick: () => openDiff(f), title: f + '\n' + T('Değişiklikleri göster') }));
    if (s.files.length > 5 && !s.showAllFiles) c2.append(btn('more-link', T('Daha fazla göster'), () => { s.showAllFiles = true; renderCtx(); }));
  }

  // --- Değişiklikler (git) ---
  if (s.git.branch && (s.git.added || s.git.removed)) {
    const c3 = sec(T('Değişiklikler'));
    const d = el('span', 'diff');
    d.append(el('span', 'plus-n', '+' + s.git.added.toLocaleString(locale())), el('span', 'minus-n', '−' + s.git.removed.toLocaleString(locale())));
    c3.append(crow('branch', d, { onClick: () => openChanges(), title: T('Değişen dosyaları göster'), right: '›' }));
  }

  // --- Bu sohbet: süre, yazılan satırlar, belirteçler ---
  if (s.sessUse && (s.sessUse.api_ms || s.sessUse.added || s.sessUse.removed)) {
    const u = s.sessUse;
    const c6 = sec(T('Bu sohbet'));
    const secs = Math.round((u.api_ms || 0) / 1000);
    if (secs) c6.append(crow('gauge', T('Claude\'un çalışma süresi'), { right: secs >= 60 ? T('{0} dk {1} sn', Math.floor(secs / 60), secs % 60) : T('{0} sn', secs) }));
    if (u.added || u.removed) {
      const d = el('span', 'diff');
      d.append(el('span', 'plus-n', '+' + (u.added || 0).toLocaleString(locale())), el('span', 'minus-n', '−' + (u.removed || 0).toLocaleString(locale())));
      c6.append(crow('code', T('Yazılan satırlar'), { right: d }));
    }
    // Model başına belirteçler (alan adları sürüme göre değişebildiği için giriş/çıkış adlı sayılar toplanır).
    let tin = 0; let tout = 0;
    for (const m of Object.values(u.models || {})) {
      for (const [k, v] of Object.entries(m || {})) { if (typeof v !== 'number') continue; if (/output/i.test(k)) tout += v; else if (/input/i.test(k)) tin += v; }
    }
    if (tin || tout) c6.append(crow('task', T('Belirteçler'), { right: T('{0} B giriş · {1} B çıkış', num(tin), num(tout)) }));
  }

  // --- Yapılacaklar: Claude'un iş planı ---
  if (s.todos && s.todos.length) {
    const tc = todoCounts(s.todos);
    const c7 = sec(T('Yapılacaklar'), `${tc.done} / ${tc.total}`);
    c7.append(todoList(s.todos));
  }

  // --- Arka plan görevleri: alt ajanlar ---
  if (s.tasks.size) {
    const tasks = [...s.tasks.values()];
    const running = tasks.filter((t) => t.status === 'run');
    const c4 = sec(T('Arka plan görevleri'), running.length ? T('{0} çalışıyor', running.length) : '');
    const order = [...running, ...tasks.filter((t) => t.status !== 'run').reverse()].slice(0, s.showAllTasks ? 200 : 6);
    for (const t of order) {
      c4.append(crow('task', t.title, {
        dot: t.status, onClick: () => openTask(t.id), title: T('Görevin ayrıntısını aç'),
        right: t.status === 'run' ? T('çalışıyor') : (t.status === 'bad' ? el('span', 'right fail', T('başarısız')) : T('bitti')),
      }));
    }
    if (tasks.length > 6 && !s.showAllTasks) c4.append(btn('more-link', T('Tümünü göster ({0})', tasks.length), () => { s.showAllTasks = true; renderCtx(); }));
  }
}

// ---------- ayrıntı görünümü (görev yazışması ya da dosya farkı) ----------
// wide: dosya ve görev ayrıntısında panel genişler; kapanınca eski genişliğine döner.
function showDetail(title, wide) {
  document.body.classList.toggle('ctx-wide', !!wide);
  $('#ctxBody').hidden = true;
  const box = $('#ctxTask');
  box.textContent = ''; box.hidden = false; box.className = 'ctx-task';
  $('#ctxBack').hidden = false;
  $('#ctxTitle').textContent = title;
  return box;
}
function openTask(id) {
  const s = A.sess.get(A.activeSid);
  const t = s && s.tasks.get(id);
  if (!t) return;
  const box = showDetail(t.title, true);
  box.classList.add('chat');
  const view = createChatView(box, { answer: () => {}, picUrl: (name) => ikili.picUrl(s.sid, name), emptyTitle: () => T('Henüz çıktı yok'), emptyText: () => T('Görev çalıştıkça adımları burada görünür.') });
  A.detail = { task: id, view };
  for (const m of t.events) view.handle({ ...m, parent_tool_use_id: null }, true);
  view.scrollDown(true);
}
// Değişen dosyaların listesi (git); bir dosyaya tıklayınca farkı açılır.
async function openChanges() {
  const s = A.sess.get(A.activeSid);
  if (!s) return;
  const box = showDetail(T('Değişiklikler'));
  A.detail = { changes: true };
  box.append(el('div', 'dnote', T('Yükleniyor…')));
  const list = await ikili.changes(s.sid).catch(() => []);
  if (!A.detail || !A.detail.changes) return;
  box.textContent = '';
  if (!list.length) { box.append(el('div', 'dnote', T('Kaydedilmemiş değişiklik yok.'))); return; }
  const wrap = el('div', 'chlist');
  for (const f of list) {
    const d = el('span', 'diff');
    if (f.add) d.append(el('span', 'plus-n', '+' + f.add));
    if (f.del) d.append(el('span', 'minus-n', '−' + f.del));
    const dir = f.file.includes('/') ? f.file.slice(0, f.file.lastIndexOf('/')) : '';
    wrap.append(crow(f.isNew ? 'plus' : 'code', baseName(f.file), { sub: dir + (f.isNew ? (dir ? ' · ' : '') + T('yeni') : ''), right: d, onClick: () => openDiff(f.file), title: f.file }));
  }
  box.append(wrap);
}

function closeDetail(silent) {
  if (!A.detail && $('#ctxTask').hidden) return;
  A.detail = null;
  document.body.classList.remove('ctx-wide');
  $('#ctxTask').hidden = true; $('#ctxTask').textContent = '';
  $('#ctxBody').hidden = false;
  $('#ctxBack').hidden = true;
  if (!silent) renderCtx();
}
