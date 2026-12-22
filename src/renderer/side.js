'use strict';
/* global A, $, el, btn, T, toast, icon, sessName, baseName, sparkSvg, newSession, updateSession, openOldConversation, closeSession, openMenu, askText, ikili, usagePeak, fmtReset, sessionMenu,
   activate, deactivate, ensureOpen, openLogin, openUsage, syncAll, requestNotify, notifyRaw */
// Sol çubuk: tek oturum listesi (en son kullanılan üstte, hesap rengi noktayla),
// en altta tek satırlık hesap seçici (giriş, kullanım, hesap yönetimi).

function sessionRow(s, n) {
  const acc = A.accounts[s.account];
  const row = btn('srow' + (s.sid === A.activeSid ? ' active' : '') + (inSplit(s.sid) && s.sid !== A.activeSid ? ' peer' : ''), null, () => activate(s.sid));
  row.style.setProperty('--gc', acc.color);
  row.dataset.state = s.st.perms.length ? 'ask' : (s.st.busy ? 'busy' : (s.unread ? 'unread' : 'idle'));
  row.title = `${sessName(s)} · ${acc.label}\n${s.cwd}${n <= 9 ? `  (Ctrl+${n})` : ''}`;
  const more = el('span', 'more');
  more.append(icon('dots'));
  more.title = T('Oturum seçenekleri'); more.setAttribute('role', 'button'); more.setAttribute('aria-label', T('Oturum seçenekleri'));
  more.addEventListener('click', (ev) => { ev.stopPropagation(); sessionMenu(s, more); });
  row.addEventListener('contextmenu', (ev) => { ev.preventDefault(); sessionMenu(s, { x: ev.clientX, y: ev.clientY }); });
  // Soldaki nokta oturumun hesabını gösterir.
  const dot = el('span', 'adot');
  dot.title = acc.label;
  const state = row.dataset.state;
  const st = el('span', 'st');
  if (state === 'busy') { st.classList.add('spark'); st.innerHTML = sparkSvg(); st.title = T('Claude çalışıyor'); }
  else if (state === 'ask') { st.textContent = '!'; st.title = T('Yanıt bekliyor'); }
  else if (state === 'unread') st.title = T('Okunmamış');
  row.append(dot, el('span', 'nm', sessName(s)));
  if (s.worktree) { const w = el('span', 'wtag'); w.append(icon('branch')); w.title = T('Kendi çalışma ağacında: {0}', s.worktree.branch); row.append(w); }
  row.append(st, more);
  row.draggable = true;
  row.dataset.sid = s.sid;
  row.addEventListener('dragstart', (ev) => { ev.dataTransfer.setData('text/x-session', s.sid); ev.dataTransfer.effectAllowed = 'move'; dragSid = s.sid; row.classList.add('dragging'); });
  row.addEventListener('dragend', () => { dragSid = null; row.classList.remove('dragging'); clearDropMarks(); });
  return row;
}

// Bu bilgisayarda saklanan küçük listeler (gizlenen sohbetler ve klasörler, klasör sırası).
function lsList(key) { try { const v = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } }
function lsAdd(key, value) { const l = lsList(key).filter((x) => x !== value); l.push(value); try { localStorage.setItem(key, JSON.stringify(l.slice(-3000))); } catch { /* geç */ } }
function lsClear(key) { try { localStorage.removeItem(key); } catch { /* geç */ } }

// ---------- sürükleyerek sabitleme ve sıralama ----------
let dragSid = null;
let dragProj = null; // sürüklenen proje grubunun anahtarı
function pinOrder() { try { return JSON.parse(localStorage.getItem('duo.pinorder') || '[]'); } catch { return []; } }
function clearDropMarks() { for (const x of document.querySelectorAll('#groups .dropbefore, #groups .dropafter, #groups .droptarget, #groups .gdropbefore, #groups .gdropafter')) x.classList.remove('dropbefore', 'dropafter', 'droptarget', 'gdropbefore', 'gdropafter'); }
// Bir bölüm bırakma hedefi olur: "pin" bölümüne bırakılan oturum sabitlenir (bırakıldığı sıraya), diğerlerine bırakılan sabitlemeden çıkar.
function wireDropZone(g, key) {
  const target = (ev) => {
    const row = ev.target.closest && ev.target.closest('.srow');
    if (key !== 'pin' || !row || row.dataset.sid === dragSid) return null;
    const r = row.getBoundingClientRect();
    return { row, after: ev.clientY > r.top + r.height / 2 };
  };
  // Proje grubu başka bir grubun üstüne ya da altına bırakılarak sıralanır.
  const projSide = (ev) => { const r = g.getBoundingClientRect(); return ev.clientY > r.top + Math.min(r.height / 2, 60); };
  g.addEventListener('dragover', (ev) => {
    if (dragProj) {
      if (!key.startsWith('p:') || key === dragProj) return;
      ev.preventDefault(); ev.dataTransfer.dropEffect = 'move';
      clearDropMarks();
      g.classList.add(projSide(ev) ? 'gdropafter' : 'gdropbefore');
      return;
    }
    const s = A.sess.get(dragSid);
    if (!s || s.archived || (key !== 'pin' && !s.pinned)) return;
    ev.preventDefault(); ev.dataTransfer.dropEffect = 'move';
    clearDropMarks();
    const t = target(ev);
    if (t) t.row.classList.add(t.after ? 'dropafter' : 'dropbefore'); else g.classList.add('droptarget');
  });
  g.addEventListener('dragleave', (ev) => { if (!g.contains(ev.relatedTarget)) clearDropMarks(); });
  g.addEventListener('drop', async (ev) => {
    if (dragProj) {
      if (!key.startsWith('p:') || key === dragProj) return;
      ev.preventDefault();
      const after = projSide(ev);
      clearDropMarks();
      // Ekrandaki sıra alınır, sürüklenen grup hedefin önüne ya da arkasına konur ve sıra saklanır.
      const order = [...document.querySelectorAll('#groups .group[data-key^="p:"]')].map((x) => x.dataset.key).filter((k) => k !== dragProj);
      order.splice(order.indexOf(key) + (after ? 1 : 0), 0, dragProj);
      try { localStorage.setItem('duo.projorder', JSON.stringify(order)); } catch { /* geç */ }
      dragProj = null;
      renderSide();
      return;
    }
    const s = A.sess.get(dragSid);
    if (!s) return;
    ev.preventDefault();
    const t = target(ev);
    clearDropMarks();
    if (key === 'pin') {
      const order = pinOrder().filter((id) => id !== s.sid && A.sess.has(id));
      for (const x of A.sess.values()) if (x.pinned && x.sid !== s.sid && !order.includes(x.sid)) order.push(x.sid);
      let at = t ? order.indexOf(t.row.dataset.sid) + (t.after ? 1 : 0) : order.length;
      if (at < 0) at = order.length;
      order.splice(at, 0, s.sid);
      localStorage.setItem('duo.pinorder', JSON.stringify(order));
      if (!s.pinned) await updateSession(s, { pinned: true }); else renderSide();
    } else if (s.pinned) await updateSession(s, { pinned: false });
  });
}

// ---------- Claude Code'un eski sohbetleri (sol çubukta) ----------
// Hesabın bu bilgisayardaki Claude Code sohbetleri proje gruplarının altında, henüz açılmamış satırlar olarak
// görünür; tıklanınca Tandem oturumuna dönüşür. Liste Claude Code'un kendi kayıtlarından okunur.
A.codeConvs = {};          // hesap -> sohbetler
A.openGroups = new Set();  // yalnız eski sohbet içeren (varsayılan kapalı) gruplardan açılanlar
A.moreGroups = new Set();  // tüm sohbetleri gösterilen gruplar
const codeAt = {};
async function refreshCodeConvs(aid, force) {
  if (A.settings.showCodeConvs === false || !A.accounts[aid]) return;
  if (!force && codeAt[aid] && Date.now() - codeAt[aid] < 60000) return;
  codeAt[aid] = Date.now();
  const r = await ikili.allConversations(aid).catch(() => null);
  // Aynı ayar klasörünü başka bir hesap da kullanmış olabilir (ör. Claude masaüstü uygulaması başka hesapla açıkken).
  // Sol çubukta yalnız bu yuvaya girişli hesabın sohbetleri gösterilir; sahibi belirsiz olanlar pencereden açılabilir.
  if (r && r.ok) {
    A.codeConvs[aid] = r.items.filter((c) => ownConv(r, c));
    if (aid === A.current) renderSide();
    if (r.known) dropForeignSessions(r.items);
  }
}
// Klasör (proje grubu) menüsü: yeni oturum, klasörü listeden kaldırma.
function projectMenu(anchor, key, cwd, sessions) {
  const base = sessions.find((x) => x.sid === A.activeSid) || sessions[0] || null; // varsayılanların alınacağı oturum
  const hide = async () => {
    for (const s of sessions) await closeSession(s);
    lsAdd('duo.hiddenProjects', key.slice(2));
    renderSide();
  };
  openMenu(anchor, [
    { label: T('Bu klasörde yeni oturum'), onClick: () => newSession(A.current, cwd) },
    { label: T('Yeni oturum, ayrı çalışma ağacında'), sub: T('Git deposuysa: kendi dalı ve klasörüyle, öbür oturumlarla çakışmadan'), onClick: () => newWorktreeSession(A.current, cwd) },
    { label: T('Klasörü aç'), onClick: () => ikili.openFolder(cwd) },
    // Klasör varsayılanları: bu klasörde açılan yeni oturumlar aynı model, efor ve izin kipiyle başlar.
    base ? { label: T('Bu oturumun ayarlarını klasör varsayılanı yap'), sub: T('Model, efor ve izin kipi: {0}', sessName(base)), onClick: async () => {
      const r = await ikili.projectDefaults(base.sid, false);
      if (!r.ok) { toast(r.error || T('Kaydedilemedi')); return; }
      A.projects = r.projects; toast(T('Bu klasörde açılan yeni oturumlar bu ayarlarla başlayacak.'));
    } } : null,
    base && A.projects[key.slice(2)] ? { label: T('Klasör varsayılanlarını temizle'), onClick: async () => { const r = await ikili.projectDefaults(base.sid, true); if (r.ok) { A.projects = r.projects; toast(T('Klasör varsayılanları temizlendi.')); } } } : null,
    'hr',
    sessions.length
      ? { label: T('Klasörü listeden kaldır'), danger: true, submenu: () => [
        { head: T('Bu klasördeki {0} oturum silinecek ve eski sohbetleri gizlenecek', sessions.length) },
        { label: T('Evet, kaldır'), sub: T('Sohbet kayıtları Claude Code\'da durur'), danger: true, onClick: hide },
        { label: T('Vazgeç'), onClick: () => {} },
      ] }
      : { label: T('Klasörü listeden kaldır'), sub: T('Eski sohbetleri gizlenir; kayıtlar Claude Code\'da durur'), onClick: hide },
  ]);
}
// Başka hesabın sohbetine bağlı kalmış oturumlar (ör. hesap ayrımı eklenmeden önce açılmış) listeden kaldırılır.
// Pencereden bilerek açılanlara dokunulmaz.
async function dropForeignSessions(items) {
  const allowed = new Set(lsList('duo.allowForeign'));
  let n = 0;
  for (const c of items) {
    const s = c.openSid && A.sess.get(c.openSid);
    if (!s || c.own !== 'no' || allowed.has(c.id) || s.st.busy) continue;
    await closeSession(s);
    n++;
  }
  if (n) toast(T('Başka hesaba ait {0} sohbet listeden kaldırıldı.', n));
}
const ownConv = (r, c) => !r.known || c.own === 'yes' || c.own === 'cli';
const shortAgo = (ms) => {
  const d = Math.floor((Date.now() - ms) / 864e5);
  if (d < 1) return T('bugün');
  if (d < 30) return T('{0} g', d);
  return d < 365 ? T('{0} ay', Math.floor(d / 30)) : T('{0} y', Math.floor(d / 365));
};
function codeRow(c) {
  const row = btn('srow old', null, () => openOldConversation(c, A.current));
  row.title = `${c.title}\n${c.cwd}\n${T('Claude Code sohbeti: tıklayınca burada açılır')}`;
  row.append(el('span', 'adot hollow'), el('span', 'nm', c.title), el('span', 'when', shortAgo(c.mtime)));
  row.addEventListener('contextmenu', (ev) => {
    ev.preventDefault();
    openMenu({ x: ev.clientX, y: ev.clientY }, [
      { label: T('Aç'), onClick: () => openOldConversation(c, A.current) },
      { label: T('Listeden kaldır'), sub: T('Sohbet kaydı Claude Code\'da durur'), onClick: () => { lsAdd('duo.hiddenConvs', c.id); renderSide(); } },
    ]);
  });
  return row;
}
const projKey = (cwd) => cwd.replace(/[\\/]+$/, '').toLowerCase();

function renderSide() {
  const box = $('#groups');
  box.textContent = '';
  A.order = [];
  const hiddenConvs = new Set(lsList('duo.hiddenConvs')); const hiddenProj = new Set(lsList('duo.hiddenProjects'));
  const convs = (A.settings.showCodeConvs === false ? [] : (A.codeConvs[A.current] || [])).filter((c) => !c.openSid && c.exists && !c.archived && !hiddenConvs.has(c.id) && !hiddenProj.has(projKey(c.cwd)));
  // Arama: ad ya da klasörde geçen oturumlar (tüm hesaplardan) ve seçili hesabın eski sohbetleri.
  const q = A.query.trim().toLocaleLowerCase('tr');
  if (q) {
    const has = (t) => t.toLocaleLowerCase('tr').includes(q);
    const hits = [...A.sess.values()].filter((s) => has(sessName(s) + ' ' + s.cwd)).sort((a, b) => (b.lastUsed || 0) - (a.lastUsed || 0));
    const old = convs.filter((c) => has(c.title + ' ' + c.cwd)).slice(0, 30);
    if (!hits.length && !old.length) { box.append(el('div', 'gempty', T('Eşleşen oturum yok'))); return; }
    const g = el('div', 'group');
    const head = el('div', 'ghead');
    head.append(el('span', 'gtoggle', T('{0} sonuç', hits.length + old.length)));
    g.append(head);
    for (const s of hits) { A.order.push(s.sid); g.append(sessionRow(s, A.order.length)); }
    for (const c of old) g.append(codeRow(c));
    box.append(g);
    return;
  }
  // Liste yalnız alttaki seçicide seçili hesabın oturumlarını gösterir.
  const mine = [...A.sess.values()].filter((s) => s.account === A.current);
  const all = mine.filter((s) => !s.archived);
  const archived = mine.filter((s) => s.archived);
  // opts.old: gruba eklenecek eski sohbetler. Yalnız eski sohbet içeren grup kapalı başlar.
  const section = (key, title, list, opts = {}) => {
    const old = opts.old || [];
    if (!list.length && !old.length) return;
    const codeOnly = !list.length && key !== 'pin';
    const closed = codeOnly ? !A.openGroups.has(key) : A.closedGroups.has(key);
    const g = el('div', 'group' + (closed ? ' closed' : ''));
    g.dataset.key = key;
    wireDropZone(g, key);
    const head = el('div', 'ghead');
    const toggle = () => {
      const set = codeOnly ? A.openGroups : A.closedGroups;
      if (set.has(key)) set.delete(key); else set.add(key);
      renderSide();
    };
    const tg = btn('gtoggle', null, (ev) => { ev.stopPropagation(); toggle(); });
    tg.setAttribute('aria-expanded', String(!closed));
    tg.append(title, icon('chev'));
    if (opts.title) tg.title = opts.title;
    head.append(tg, el('span', 'grow'));
    // Başlığın tamamı tıklanabilir: adın yanındaki boşluk da grubu açıp kapatır.
    head.addEventListener('click', toggle);
    if (opts.cwd) {
      // Proje grubu: başlığından tutup sürükleyerek sıralanır.
      head.draggable = true;
      head.addEventListener('dragstart', (ev) => { dragProj = key; ev.dataTransfer.setData('text/x-project', key); ev.dataTransfer.effectAllowed = 'move'; g.classList.add('dragging'); });
      head.addEventListener('dragend', () => { dragProj = null; g.classList.remove('dragging'); clearDropMarks(); });
      const menu = (anchor) => projectMenu(anchor, key, opts.cwd, list);
      head.addEventListener('contextmenu', (ev) => { ev.preventDefault(); ev.stopPropagation(); menu({ x: ev.clientX, y: ev.clientY }); });
      const more = btn('add', null, (ev) => { ev.stopPropagation(); menu(more); });
      more.append(icon('dots')); more.title = T('Klasör seçenekleri'); more.setAttribute('aria-label', T('Klasör seçenekleri'));
      // Başlıktaki "+": aynı klasörde yeni oturum.
      const add = btn('add', null, (ev) => { ev.stopPropagation(); newSession(A.current, opts.cwd); });
      add.append(icon('plus')); add.title = T('Bu klasörde yeni oturum'); add.setAttribute('aria-label', T('Bu klasörde yeni oturum'));
      head.append(more, add);
    }
    g.append(head);
    for (const s of list) { A.order.push(s.sid); g.append(sessionRow(s, A.order.length)); }
    if (!closed) {
      const full = A.moreGroups.has(key);
      for (const c of (full ? old : old.slice(0, 5))) g.append(codeRow(c));
      if (old.length > 5) {
        const more = btn('srow morerow', full ? T('Daha az göster') : T('{0} sohbet daha', old.length - 5), () => { if (full) A.moreGroups.delete(key); else A.moreGroups.add(key); renderSide(); });
        g.append(more);
      }
    }
    box.append(g);
  };
  const byRecent = (a, b) => (b.lastUsed || 0) - (a.lastUsed || 0);
  // Sabitlenenler: sürükleyerek verilen sırada, sırası olmayanlar sonda.
  const order = pinOrder();
  const rank = (s) => { const i = order.indexOf(s.sid); return i === -1 ? 1e6 : i; };
  // Claude masaüstü uygulamasında sabitlenmiş eski sohbetler de bu bölümde görünür (oturum dizini açıksa).
  section('pin', T('Sabitlenmiş'), all.filter((s) => s.pinned).sort((a, b) => rank(a) - rank(b) || byRecent(a, b)), { old: convs.filter((c) => c.starred) });
  const rest = all.filter((s) => !s.pinned).sort(byRecent);
  if (A.settings.groupByProject === false) {
    section('recent', T('Son oturumlar'), rest);
    section('code', T('Claude Code sohbetleri'), [], { old: convs.filter((c) => !c.starred) });
  } else {
    // Projeye (klasöre) göre gruplar; en son çalışılan proje üstte.
    const groups = new Map();
    const group = (cwd) => { const key = projKey(cwd); if (!groups.has(key)) groups.set(key, { cwd, list: [], old: [], last: 0 }); return groups.get(key); };
    // Kendi çalışma ağacındaki oturum asıl projesinin grubunda görünür.
    for (const s of rest) { const g = group(s.worktree ? s.worktree.root : s.cwd); g.list.push(s); g.last = Math.max(g.last, s.lastUsed || 0); }
    for (const c of convs) { if (c.starred) continue; const g = group(c.cwd); g.old.push(c); g.last = Math.max(g.last, c.mtime || 0); }
    // Elle verilen sıra (sürükleyerek) korunur; sırası olmayan yeni gruplar en üste, en son çalışılan başa gelir.
    const porder = lsList('duo.projorder');
    const prank = (key) => porder.indexOf('p:' + key);
    const sorted = [...groups.entries()].sort((a, b) => {
      const ra = prank(a[0]); const rb = prank(b[0]);
      if (ra !== -1 || rb !== -1) return ra === -1 ? -1 : (rb === -1 ? 1 : ra - rb);
      return (b[1].list.length > 0) - (a[1].list.length > 0) || b[1].last - a[1].last;
    });
    for (const [key, gr] of sorted) section('p:' + key, baseName(gr.cwd), gr.list, { title: gr.cwd, cwd: gr.cwd, old: gr.old });
  }
  if (!all.length && !convs.length) box.append(el('div', 'gempty', T('Oturum yok')));
  section('arch', T('Arşiv'), archived);
}

// Kullanım halkası: hesabın en dolu sınırı.
function usageRing(aid) {
  const p = usagePeak(A.usage[aid]);
  const wrap = el('span', 'ring');
  if (!p) return wrap;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 20 20'); svg.setAttribute('aria-hidden', 'true');
  const c = 2 * Math.PI * 7;
  svg.innerHTML = `<circle cx="10" cy="10" r="7" class="rt"/><circle cx="10" cy="10" r="7" class="rf" stroke-dasharray="${(c * p.pct / 100).toFixed(2)} ${c.toFixed(2)}" transform="rotate(-90 10 10)"/>`;
  wrap.append(svg);
  wrap.classList.add(p.pct >= 100 ? 'full' : (p.pct >= 80 ? 'warn' : 'ok'));
  wrap.title = T('{0} sınırı: %{1} dolu', p.name, p.pct) + (p.resets_at ? '\n' + fmtReset(p.resets_at) : '');
  return wrap;
}
const accountName = (aid) => {
  const a = A.auth[aid] || { loading: true };
  return a.loggedIn ? (a.email ? a.email.split('@')[0] : T('Giriş yapıldı')) : (a.loading ? T('Denetleniyor…') : T('Giriş yapılmadı'));
};

// Alttaki tek satır: seçili hesap. Tıklayınca hesaplar arasında geçilir ve hesap işlemleri açılır.
function renderAccounts() {
  const box = $('#accounts');
  box.textContent = '';
  if (!A.accounts[A.current]) A.current = Object.keys(A.accounts)[0];
  const aid = A.current;
  const acc = A.accounts[aid];
  const a = A.auth[aid] || { loading: true };
  const row = btn('acct' + (a.loggedIn ? '' : ' off'));
  row.style.setProperty('--gc', acc.color);
  row.setAttribute('aria-haspopup', 'menu');
  row.title = `${acc.label}${a.email ? ' — ' + a.email : ''}\n${T('Ayar klasörü')}: ${acc.configDir}`;
  const who = el('span', 'who');
  const p = usagePeak(A.usage[aid]);
  who.append(el('b', '', acc.label), el('span', '', ' · ' + accountName(aid)));
  row.append(el('span', 'avatar', a.loggedIn && a.email ? a.email[0].toUpperCase() : acc.label.slice(0, 1).toUpperCase()), who);
  // Başka bir hesapta bekleyen oturum varsa küçük bir nokta gösterilir.
  const others = Object.keys(A.accounts).filter((id) => id !== aid).reduce((n, id) => n + waitingElsewhere(id), 0);
  if (others) { const d = el('span', 'adot wait'); d.title = T('Başka hesapta {0} oturum yanıt bekliyor', others); row.append(d); }
  row.append(icon('chev'));
  row.addEventListener('click', () => accountMenu(row));
  // Kullanım halkası ayrı bir düğmedir: tıklayınca doğrudan kullanım ve sınırlar açılır.
  const ring = btn('ringbtn', null, () => { if (a.loggedIn) openUsage(aid); else openLogin(aid); });
  const rg = usageRing(aid);
  ring.append(rg);
  ring.title = a.loggedIn ? (rg.title || T('Kullanım ve sınırlar')) : T('Giriş yap');
  ring.setAttribute('aria-label', T('Kullanım ve sınırlar') + (p ? ` (${pct(p.pct)})` : ''));
  rg.removeAttribute('title');
  const bar = el('div', 'acctbar');
  bar.append(row, ring);
  box.append(bar);
}

// Normal Claude sohbeti: claude.ai'ın kendisi, seçili hesaba özel ayrı bir pencerede açılır (Kod penceresinden bağımsız).
// Giriş claude.ai'ın kendi sayfasında, hesap başına bir kez yapılır.
async function openChatWindow(aid) {
  const id = A.accounts[aid] ? aid : A.current;
  const r = await ikili.accountWeb(id, 'chat');
  if (!r.ok) { toast(r.error || T('Sohbet penceresi açılamadı')); return; }
  toast(T('{0} için sohbet penceresi açılıyor…', A.accounts[id].label));
}

// Hesap değişince liste o hesabın oturumlarına döner ve en son kullanılanı açılır;
// o hesabın oturumu yoksa karşılama ekranı gösterilir.
function selectAccount(aid) {
  A.current = aid;
  ikili.saveSettings({ account: aid });
  refreshCodeConvs(aid);
  const cur = A.sess.get(A.activeSid);
  if (cur && cur.account === aid) { syncAll(); return; }
  const next = [...A.sess.values()].filter((s) => s.account === aid && !s.archived).sort((a, b) => (b.lastUsed || 0) - (a.lastUsed || 0))[0];
  if (next) activate(next.sid); else deactivate();
}
// Başka hesaplarda yanıt bekleyen ya da okunmamış oturum sayısı (seçicideki uyarı noktası için).
const waitingElsewhere = (aid) => [...A.sess.values()].filter((s) => s.account === aid && !s.archived && (s.unread || s.st.perms.length)).length;

function accountMenu(anchor) {
  const aid = A.current;
  const acc = A.accounts[aid];
  const a = A.auth[aid] || {};
  const items = [{ head: T('Hesaplar') }];
  for (const [id, x] of Object.entries(A.accounts)) {
    const p = usagePeak(A.usage[id]);
    const au = A.auth[id] || {};
    const wait = id === aid ? 0 : waitingElsewhere(id);
    items.push({ label: x.label, sub: au.loggedIn ? (au.email || T('giriş yapıldı')) : T('giriş yapılmadı'), checked: id === aid, right: (wait ? `● ${wait}   ` : '') + (p ? pct(p.pct) : ''), onClick: () => selectAccount(id) });
  }
  items.push({ label: T('Hesap ekle'), sub: T('Kendi ayar klasörüyle yeni bir hesap yuvası'), onClick: addAccount });
  items.push('hr', { head: acc.label + (a.loggedIn && a.plan ? ` · ${a.plan}` : '') });
  if (a.loggedIn) {
    items.push({ label: T('Kullanım ve sınırlar'), sub: T('Kalan kullanım ve sıfırlanma zamanı'), onClick: () => openUsage(aid) });
    // claude.ai sayfaları bu hesaba özel bir tarayıcı penceresinde açılır (her hesap kendi girişiyle).
    const web = (page) => async () => { const r = await ikili.accountWeb(aid, page); if (!r.ok) toast(r.error || T('Açılamadı')); };
    items.push({ label: T('Claude sohbeti'), sub: acc.chatInDefault ? T('claude.ai sohbeti, kendi tarayıcında') : T('claude.ai sohbeti, bu hesaba özel ayrı pencerede'), onClick: () => openChatWindow(aid) });
    items.push({ label: T('Sohbeti kendi tarayıcımda aç'), sub: T('Tarayıcında claude.ai\'a bu hesapla zaten girişliysen giriş sorulmaz'), checked: !!acc.chatInDefault, onClick: async () => { const r = await ikili.chatBrowser(aid, !acc.chatInDefault); if (r.ok) { A.accounts = r.accounts; syncAll(); } } });
    items.push({ label: T('claude.ai\'da aç'), sub: T('Bu hesaba özel tarayıcı penceresi; ilk seferde bir kez giriş yaparsın'), submenu: () => [
      { label: T('Kullanım'), onClick: web('usage') },
      { label: T('Faturalandırma'), onClick: web('billing') },
      { label: T('Hesap ayarları'), onClick: web('account') },
      { label: T('Ana sayfa'), onClick: web('home') },
    ] });
    items.push({ label: T('Hesap değiştir'), sub: T('Bu yuvaya başka bir hesapla gir'), onClick: () => openLogin(aid) });
    items.push({ label: T('Çıkış yap'), danger: true, onClick: async () => { const r = await ikili.logout(aid); if (!r.ok) toast(r.error || T('Çıkış yapılamadı')); refreshAuth(aid); } });
  } else {
    items.push({ label: T('Giriş yap'), sub: T('Tarayıcıda açılır; Google ile devam edebilirsin'), onClick: () => openLogin(aid) });
  }
  items.push({ label: T('Yeniden adlandır'), onClick: async () => {
    const label = await askText(T('Hesabın adı'), acc.label);
    if (!label) return;
    const r = await ikili.renameAccount(aid, label);
    if (!r.ok) { toast(r.error); return; }
    A.accounts = r.accounts; syncAll();
  } });
  if (!acc.isDefault) {
    items.push({ label: T('Hesabı listeden kaldır'), sub: T('Giriş ve ayar klasörü silinmez'), danger: true, onClick: async () => {
      const r = await ikili.removeAccount(aid);
      if (!r.ok) { toast(r.error); return; }
      A.accounts = r.accounts; delete A.auth[aid]; delete A.usage[aid]; A.current = Object.keys(A.accounts)[0]; syncAll();
    } });
  }
  openMenu(anchor, items, { up: true });
}

async function addAccount() {
  const label = await askText(T('Yeni hesabın adı'), '', T('Ekle'));
  if (!label) return;
  const r = await ikili.addAccount(label);
  if (!r.ok) { toast(r.error); return; }
  A.accounts = r.accounts;
  selectAccount(r.id);
  syncAll();
  await refreshAuth(r.id);
  if (!A.auth[r.id].loggedIn) openLogin(r.id);
}

// Dil değişince sayfa yeniden yüklenir.
async function setLang(lang) {
  if (lang === A.settings.lang) return;
  await ikili.saveSettings({ lang });
  window.__skipUnloadPrompt = true;
  location.reload();
}

async function refreshAuth(aid) {
  A.auth[aid] = { ...(A.auth[aid] || {}), loading: true };
  renderAccounts();
  A.auth[aid] = await ikili.authStatus(aid);
  syncAll();
  for (const s of A.sess.values()) if (s.account === aid && s.sid === A.activeSid) ensureOpen(s);
  if (A.auth[aid].loggedIn) refreshUsage(aid); else delete A.usage[aid];
}

// Kullanım halkaları için veri. Çok sık sorulmaz (hesap başına en çok dakikada bir).
const usageAt = {};
async function refreshUsage(aid, force) {
  if (!A.auth[aid] || !A.auth[aid].loggedIn) return null;
  if (!force && usageAt[aid] && Date.now() - usageAt[aid] < 60000) return A.usage[aid];
  usageAt[aid] = Date.now();
  const u = await ikili.usage(aid).catch(() => null);
  if (u && u.ok) { A.usage[aid] = u; renderAccounts(); warnUsage(aid); }
  return u;
}
// Bir hesap %80 ve %95'i geçtiğinde bir kez haber verilir.
function warnUsage(aid) {
  const p = usagePeak(A.usage[aid]);
  if (!p) return;
  const level = p.pct >= 95 ? 95 : (p.pct >= 80 ? 80 : 0);
  const last = A.warned[aid];
  A.warned[aid] = level;
  if (last === undefined || level <= last || !level) return; // ilk okumada ve düşüşte uyarı yok
  const text = T('{0}: {1} sınırı %{2} doldu.', A.accounts[aid].label, p.name, p.pct);
  toast(text);
  notifyRaw(T('Kullanım sınırına yaklaşıyorsun'), text + (p.resets_at ? ' ' + fmtReset(p.resets_at) : ''), 'duo-usage-' + aid);
}
