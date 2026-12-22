'use strict';
/* global A, $, el, btn, T, toast, icon, baseName, askText, ikili, MODES, EFFORTS, sessName,
   requestNotify, setLang, addAccount, syncAll, ensureOpen, refreshProject, openLogin */
// Ayarlar penceresi: Genel (Tandem'in kendi ayarları), Claude Code (hesabın ayar dosyası),
// İzin kuralları ve Bağdaştırıcılar.

const SET_TABS = [['general', 'Genel'], ['claude', 'Claude Code'], ['rules', 'İzin kuralları'], ['mcp', 'Bağdaştırıcılar']];
const setState = { tab: 'general', account: null, filter: '' };

function openSettings(tab) {
  if (tab) setState.tab = tab;
  setState.account = A.accounts[setState.account] ? setState.account : A.current;
  $('#settings').hidden = false;
  renderSettings();
}
function closeSettings() { $('#settings').hidden = true; }

// ---------- küçük yapı taşları ----------
function setRow(label, hint, control) {
  const row = el('div', 'setrow');
  const text = el('div', 'settext');
  text.append(el('b', '', label));
  if (hint) text.append(el('small', '', hint));
  row.append(text, control);
  return row;
}
function setSelect(options, value, onChange, label) {
  const sel = el('select', 'sel');
  sel.setAttribute('aria-label', label);
  for (const [v, text] of options) { const o = el('option', '', text); o.value = v; if (String(v) === String(value)) o.selected = true; sel.append(o); }
  sel.addEventListener('change', () => onChange(sel.value));
  return sel;
}
function setSwitch(on, onChange, label) {
  const sw = btn('switch', null, () => onChange(sw.getAttribute('aria-checked') !== 'true'));
  sw.setAttribute('role', 'switch'); sw.setAttribute('aria-checked', String(!!on)); sw.setAttribute('aria-label', label);
  return sw;
}
// Hesap seçici (Claude Code ve İzin kuralları sekmelerinde).
function accountSeg() {
  const seg = el('div', 'seg');
  seg.setAttribute('role', 'radiogroup'); seg.setAttribute('aria-label', T('Hesap'));
  for (const [aid, acc] of Object.entries(A.accounts)) {
    const b = btn('', acc.label, () => { setState.account = aid; renderSettings(); });
    b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(aid === setState.account));
    b.style.setProperty('--gc', acc.color);
    seg.append(b);
  }
  return seg;
}
async function saveDuo(patch) {
  const r = await ikili.saveSettings(patch);
  if (r && r.settings) A.settings = { ...A.settings, ...r.settings };
  applyDuoSettings();
}
// Yazı boyutu gibi görünümü etkileyen Tandem ayarlarını uygular.
const CHAT_WIDTHS = { narrow: '720px', normal: '860px', wide: '1080px', full: '100%' };
const lightQuery = window.matchMedia('(prefers-color-scheme: light)');
function applyDuoSettings() {
  const root = document.documentElement;
  root.style.setProperty('--chat-zoom', String((A.settings.zoom || 100) / 100));
  root.style.setProperty('--chat-w', CHAT_WIDTHS[A.settings.chatWidth] || CHAT_WIDTHS.normal);
  // Tema: koyu (varsayılan), açık ya da Windows'un uygulama temasıyla aynı.
  const theme = A.settings.theme === 'system' ? (lightQuery.matches ? 'light' : 'dark') : (A.settings.theme === 'light' ? 'light' : 'dark');
  if (theme === 'light') root.dataset.theme = 'light'; else delete root.dataset.theme;
}
lightQuery.addEventListener('change', () => { if (A.settings && A.settings.theme === 'system') applyDuoSettings(); });

function renderSettings() {
  const nav = $('#setNav');
  nav.textContent = '';
  for (const [id, label] of SET_TABS) {
    const b = btn('setnavbtn' + (id === setState.tab ? ' on' : ''), T(label), () => { setState.tab = id; setState.filter = ''; renderSettings(); });
    nav.append(b);
  }
  const pane = $('#setPane');
  pane.textContent = '';
  ({ general: tabGeneral, claude: tabClaude, rules: tabRules, mcp: tabMcp }[setState.tab])(pane);
}

// ---------- Genel ----------
function tabGeneral(pane) {
  pane.append(el('h3', '', T('Görünüm ve davranış')));
  pane.append(setRow(T('Dil'), null, setSelect([['tr', 'Türkçe'], ['en', 'English']], A.settings.lang, (v) => setLang(v), T('Dil'))));
  pane.append(setRow(T('Tema'), T('Sistem seçeneği Windows\'un uygulama temasını izler'), setSelect([['dark', T('Koyu')], ['light', T('Açık')], ['system', T('Sistemle aynı')]], A.settings.theme || 'dark', (v) => saveDuo({ theme: v }), T('Tema'))));
  pane.append(setRow(T('Sohbet genişliği'), T('Geniş ekranda sohbet sütununun ne kadar yer kaplayacağı'), setSelect([['narrow', T('Dar')], ['normal', T('Normal')], ['wide', T('Geniş')], ['full', T('Tam genişlik')]], A.settings.chatWidth || 'normal', (v) => saveDuo({ chatWidth: v }), T('Sohbet genişliği'))));
  pane.append(setRow(T('Oturumları projeye göre grupla'), T('Sol çubukta oturumlar klasör adının altında toplanır'), setSwitch(A.settings.groupByProject !== false, async (on) => { await saveDuo({ groupByProject: on }); renderSide(); renderSettings(); }, T('Oturumları projeye göre grupla'))));
  pane.append(setRow(T('Claude Code sohbetlerini sol çubukta göster'), T('Hesabın bu bilgisayardaki eski sohbetleri proje gruplarının altında listelenir'), setSwitch(A.settings.showCodeConvs !== false, async (on) => { await saveDuo({ showCodeConvs: on }); if (on) refreshCodeConvs(A.current, true); renderSide(); renderSettings(); }, T('Claude Code sohbetlerini sol çubukta göster'))));
  pane.append(setRow(T('Claude masaüstü uygulamasının oturum listesini kullan'), T('Sohbetin hangi hesaba ait olduğu, adı, sabitli ve arşivli olması uygulamanın kendi dosyalarından salt okunur alınır. Belgelenmemiş bir düzen; uygulama güncellenince çalışmayabilir.'), setSwitch(!!A.settings.useDesktopIndex, async (on) => { await saveDuo({ useDesktopIndex: on }); refreshCodeConvs(A.current, true); renderSettings(); }, T('Claude masaüstü uygulamasının oturum listesini kullan'))));
  const hiddenCount = lsList('duo.hiddenConvs').length + lsList('duo.hiddenProjects').length;
  if (hiddenCount) pane.append(setRow(T('Gizlenen sohbetler ve klasörler'), T('Sol çubuktan kaldırdığın {0} öğe', hiddenCount), btn('ghost', T('Geri getir'), () => { lsClear('duo.hiddenConvs'); lsClear('duo.hiddenProjects'); renderSide(); renderSettings(); })));
  pane.append(setRow(T('Kısayollar'), T('Tüm klavye kısayollarının listesi (Ctrl+/)'), btn('ghost', T('Göster'), () => { closeSettings(); openShortcuts(); })));
  pane.append(setRow(T('Yazı boyutu'), T('Sohbet ve yazı kutusundaki metin'), setSelect([[90, T('Küçük')], [100, T('Normal')], [110, T('Büyük')], [125, T('Çok büyük')]], A.settings.zoom || 100, (v) => saveDuo({ zoom: Number(v) }), T('Yazı boyutu'))));
  pane.append(setRow(T('İleti gönderme tuşu'), T('Diğer tuş yeni satır açar'), setSelect([['enter', T('Enter gönderir')], ['ctrlEnter', T('Ctrl+Enter gönderir')]], A.settings.sendKey || 'enter', (v) => saveDuo({ sendKey: v }), T('İleti gönderme tuşu'))));
  pane.append(setRow(T('Bildirimler'), T('İş bitince ya da izin beklenince haber ver'), setSwitch(A.settings.notify, async (on) => { await requestNotify(on); renderSettings(); }, T('Bildirimler'))));
  pane.append(setRow(T('Boşta kalan oturumları uyut'), T('Kullanılmayan oturumun Claude süreci kapatılır, bellek boşalır; oturum açınca kaldığı yerden sürer'), setSelect([[0, T('Kapalı')], [5, T('5 dakika sonra')], [15, T('15 dakika sonra')], [30, T('30 dakika sonra')], [60, T('1 saat sonra')]], A.settings.idleMinutes == null ? 15 : A.settings.idleMinutes, (v) => saveDuo({ idleMinutes: Number(v) }), T('Boşta kalan oturumları uyut'))));
  if (window.chrome && window.chrome.webview) pane.append(setRow(T('Kapatınca arka planda çalış'), T('Pencere kapanınca Tandem sistem tepsisinde kalır; Claude çalışmaya, bildirimler gelmeye devam eder'), setSwitch(!!A.settings.closeToTray, async (on) => { await saveDuo({ closeToTray: on }); syncTray(); renderSettings(); }, T('Kapatınca arka planda çalış'))));
  pane.append(setRow(T('Kapatırken sor'), T('Claude çalışırken pencere kapatılmadan önce onay ister'), setSwitch(A.settings.confirmClose !== false, async (on) => { await saveDuo({ confirmClose: on }); renderSettings(); }, T('Kapatırken sor'))));

  // Güncelleme: açılışta denetleme ayarı, elle denetleme ve (git ile indirildiyse) tek tıkla güncelleme.
  pane.append(el('h3', '', T('Güncelleme')));
  pane.append(setRow(T('Açılışta güncelleme denetle'), T('Günde bir kez GitHub\'daki depoya bakılır; kişisel bilgi gönderilmez'), setSwitch(A.settings.checkUpdates !== false, async (on) => { await saveDuo({ checkUpdates: on }); renderSettings(); }, T('Açılışta güncelleme denetle'))));
  const upActs = el('div', 'setacts');
  upActs.append(btn('ghost', T('Şimdi denetle'), async () => { const p = checkForUpdate(false); renderSettings(); await p; renderSettings(); }));
  const us = update.state;
  if (us && us.ok && us.behind) {
    if (us.git && !us.dirty && !us.ahead) upActs.append(btn('primary', T('Güncelle'), async () => {
      toast(T('Güncelleniyor…'));
      const r = await ikili.updateApply();
      if (!r.ok) { toast(r.error || T('Güncellenemedi')); return; }
      update.state = { ...us, behind: 0 };
      toast(T('Güncellendi. Değişikliklerin görünmesi için Tandem\'i kapatıp yeniden aç.'));
      renderSettings();
    }));
    else upActs.append(btn('ghost', T('GitHub\'da aç'), () => ikili.openExternal(us.url)));
  }
  pane.append(setRow(T('Sürüm'), updateSummary() || T('Henüz denetlenmedi.'), upActs));
  pane.append(setRow(T('Tanıtım turu'), T('İlk açılıştaki kısa rehberi yeniden göster'), btn('ghost', T('Göster'), () => { closeSettings(); openGuide(); })));

  pane.append(el('h3', '', T('Hesaplar')));
  for (const [aid, acc] of Object.entries(A.accounts)) {
    const a = A.auth[aid] || {};
    const acts = el('div', 'setacts');
    acts.append(
      btn('ghost', T('Yeniden adlandır'), async () => {
        const label = await askText(T('Hesabın adı'), acc.label);
        if (!label) return;
        const r = await ikili.renameAccount(aid, label);
        if (!r.ok) { toast(r.error); return; }
        A.accounts = r.accounts; syncAll(); renderSettings();
      }),
      btn('ghost', a.loggedIn ? T('Hesap değiştir') : T('Giriş yap'), () => { closeSettings(); openLogin(aid); }),
    );
    const row = setRow(acc.label, (a.loggedIn ? (a.email || T('giriş yapıldı')) : T('giriş yapılmadı')) + ' · ' + acc.configDir, acts);
    row.querySelector('b').style.setProperty('--gc', acc.color);
    row.querySelector('b').classList.add('accname');
    pane.append(row);
  }
  const add = el('div', 'setfoot');
  add.append(btn('ghost', T('Hesap ekle'), async () => { closeSettings(); await addAccount(); }));
  pane.append(add);
}

// ---------- Claude Code (hesabın settings.json dosyası) ----------
async function tabClaude(pane) {
  const aid = setState.account;
  pane.append(accountSeg());
  pane.append(el('p', 'setnote', T('Bu ayarlar, bu hesapla açılan tüm Claude Code oturumlarını etkiler (terminaldekiler dahil). Bir Tandem oturumunda alttan seçtiğin model ve efor bunların önüne geçer.')));
  const box = el('div');
  box.append(el('div', 'setload', T('Yükleniyor…')));
  pane.append(box);
  const r = await ikili.ccSettings(aid);
  if (setState.tab !== 'claude' || setState.account !== aid) return;
  box.textContent = '';
  if (!r.ok) {
    box.append(el('p', 'seterr', r.error || T('Ayarlar okunamadı.')));
    box.append(btn('ghost', T('Ayar dosyasını aç'), () => ikili.ccOpen(null, aid, 'user')));
    return;
  }
  const save = async (key, value) => {
    const w = await ikili.ccSet(aid, key, value);
    if (!w.ok) { toast(w.error || T('Kaydedilemedi')); renderSettings(); return; }
    toast(T('Kaydedildi. Yeni açılan oturumlarda geçerli olur.'));
  };
  const dflt = T('Claude Code varsayılanı');
  // Model: bilinen kısa adlar + açık oturumun bildirdiği modeller; serbest metin de yazılabilir.
  const known = new Set(['opus', 'sonnet', 'haiku', 'fable']);
  for (const s of A.sess.values()) if (s.account === aid) for (const m of s.st.models) if (m.value !== 'default') known.add(m.value);
  const modelInput = el('input', 'setinput');
  modelInput.type = 'text'; modelInput.value = r.values.model; modelInput.placeholder = dflt; modelInput.spellcheck = false;
  modelInput.setAttribute('aria-label', T('Varsayılan model')); modelInput.setAttribute('list', 'setModels');
  const dl = el('datalist'); dl.id = 'setModels';
  for (const m of known) { const o = el('option'); o.value = m; dl.append(o); }
  modelInput.addEventListener('change', () => save('model', modelInput.value.trim()));
  const modelWrap = el('div'); modelWrap.append(modelInput, dl);
  box.append(setRow(T('Varsayılan model'), T('Boş bırakırsan Claude Code kendi varsayılanını kullanır'), modelWrap));
  box.append(setRow(T('Varsayılan efor'), null, setSelect([['', dflt], ...['low', 'medium', 'high', 'xhigh'].map((v) => [v, T(EFFORTS[v])])], r.values.effortLevel, (v) => save('effortLevel', v), T('Varsayılan efor'))));
  box.append(setRow(T('Varsayılan izin kipi'), T('Yeni oturumlar bu kipte başlar'), setSelect([['', dflt], ...MODES.map(([v, label]) => [v, T(label)])], r.values.defaultMode, (v) => save('defaultMode', v), T('Varsayılan izin kipi'))));
  box.append(setRow(T('Güncelleme kanalı'), T('Claude Code\'un kendini güncellediği sürüm hattı'), setSelect([['', dflt], ['latest', T('En yeni')], ['stable', T('Kararlı')]], r.values.autoUpdatesChannel, (v) => save('autoUpdatesChannel', v), T('Güncelleme kanalı'))));
  const days = el('input', 'setinput short');
  days.type = 'number'; days.min = '1'; days.max = '3650'; days.value = r.values.cleanupPeriodDays; days.placeholder = '30';
  days.setAttribute('aria-label', T('Sohbet kayıtlarının saklanma süresi (gün)'));
  days.addEventListener('change', () => save('cleanupPeriodDays', days.value === '' ? '' : Number(days.value)));
  box.append(setRow(T('Sohbet kayıtlarının saklanma süresi (gün)'), T('Bu süreden eski sohbet kayıtlarını Claude Code siler'), days));
  const foot = el('div', 'setfoot');
  foot.append(el('span', '', T('{0} kanca, {1} eklenti, {2} ortam değişkeni tanımlı.', r.info.hooks, r.info.plugins, r.info.env) + ' ' + T('Bunlar dosyadan düzenlenir.')), btn('ghost', T('Ayar dosyasını aç'), () => ikili.ccOpen(null, aid, 'user')));
  box.append(foot);
}

// ---------- İzin kuralları ----------
const RULE_LISTS = [['allow', 'İzin ver'], ['deny', 'Reddet'], ['ask', 'Sor']];
const SCOPE_NAMES = { user: 'Hesap (her projede)', local: 'Bu proje (yalnız bu bilgisayar)', project: 'Bu proje (paylaşılan)' };
async function tabRules(pane) {
  const aid = setState.account;
  const active = A.sess.get(A.activeSid);
  const sess = active && active.account === aid ? active : null; // proje kapsamları etkin oturumun klasöründen gelir
  pane.append(accountSeg());
  pane.append(el('p', 'setnote', sess ? T('Hesap kuralları ile "{0}" klasörünün kuralları. "Hep izin ver" dediklerin buraya eklenir.', baseName(sess.cwd)) : T('Yalnız hesap kuralları gösteriliyor. Proje kurallarını görmek için bu hesabın bir oturumunu aç.')));
  const box = el('div');
  box.append(el('div', 'setload', T('Yükleniyor…')));
  pane.append(box);
  const r = await ikili.ccRules(sess ? sess.sid : '', aid);
  if (setState.tab !== 'rules' || setState.account !== aid) return;
  box.textContent = '';
  if (!r.ok) { box.append(el('p', 'seterr', r.error || T('Kurallar okunamadı.'))); return; }
  const reload = () => renderSettings();

  // Yeni kural
  const form = el('div', 'ruleform');
  const listSel = setSelect(RULE_LISTS.map(([v, l]) => [v, T(l)]), 'allow', () => {}, T('Kural türü'));
  const scopeSel = setSelect(r.scopes.map((s) => [s.id, T(SCOPE_NAMES[s.id])]), r.scopes.length > 1 ? 'local' : 'user', () => {}, T('Kapsam'));
  const input = el('input', 'setinput');
  input.type = 'text'; input.spellcheck = false; input.placeholder = 'Bash(npm run test:*)'; input.setAttribute('aria-label', T('Yeni kural'));
  const addRule = async () => {
    if (!input.value.trim()) return;
    const w = await ikili.ccRule(sess ? sess.sid : '', aid, scopeSel.value, listSel.value, input.value, 'add');
    if (!w.ok) { toast(w.error || T('Eklenemedi')); return; }
    reload();
  };
  input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); addRule(); } });
  form.append(listSel, input, scopeSel, btn('ghost', T('Ekle'), addRule));
  box.append(form);

  const filter = el('input', 'setinput');
  filter.type = 'search'; filter.placeholder = T('Kurallarda ara…'); filter.value = setState.filter; filter.setAttribute('aria-label', T('Kurallarda ara'));
  box.append(filter);
  const listBox = el('div');
  box.append(listBox);
  const draw = () => {
    listBox.textContent = '';
    const q = setState.filter.trim().toLowerCase();
    for (const sc of r.scopes) {
      const all = RULE_LISTS.flatMap(([list]) => sc[list].map((rule) => ({ list, rule }))).filter((x) => !q || x.rule.toLowerCase().includes(q));
      const head = el('div', 'rulehead');
      head.append(el('b', '', T(SCOPE_NAMES[sc.id])), el('small', '', sc.error ? sc.error : T('{0} kural', all.length)), el('span', 'grow'),
        btn('linkish', T('Dosyayı aç'), () => ikili.ccOpen(sess ? sess.sid : '', aid, sc.id)));
      listBox.append(head);
      if (!all.length) { listBox.append(el('div', 'ruleempty', q ? T('Eşleşen kural yok.') : T('Kural yok.'))); continue; }
      for (const x of all.slice(0, 300)) {
        const row = el('div', 'rule');
        const rm = btn('rulerm', '✕', async () => {
          const w = await ikili.ccRule(sess ? sess.sid : '', aid, sc.id, x.list, x.rule, 'remove');
          if (!w.ok) { toast(w.error || T('Kaldırılamadı')); return; }
          reload();
        }, T('Kuralı kaldır'));
        rm.setAttribute('aria-label', T('Kuralı kaldır') + ': ' + x.rule);
        row.append(el('span', 'rbadge ' + x.list, T(RULE_LISTS.find((l) => l[0] === x.list)[1])), el('code', '', x.rule), rm);
        listBox.append(row);
      }
      if (all.length > 300) listBox.append(el('div', 'ruleempty', T('İlk 300 kural gösteriliyor; daraltmak için ara.')));
    }
  };
  filter.addEventListener('input', () => { setState.filter = filter.value; draw(); });
  draw();
}

// ---------- Bağdaştırıcılar (MCP) ----------
async function tabMcp(pane) {
  const s = A.sess.get(A.activeSid);
  if (!s) { pane.append(el('p', 'setnote', T('Bağdaştırıcıları görmek ve eklemek için bir oturum aç.'))); return; }
  pane.append(el('p', 'setnote', T('"{0}" oturumunun ({1}) bağdaştırıcıları. Ekleme ve kaldırma Claude Code\'un kendi "claude mcp" komutuyla yapılır; değişiklikten sonra Claude bu oturumda yeniden açılır.', sessName(s), A.accounts[s.account].label)));
  const box = el('div');
  box.append(el('div', 'setload', T('Yükleniyor…')));
  pane.append(box);
  await ensureOpen(s);
  const list = await ikili.mcp(s.sid).catch(() => []);
  if (setState.tab !== 'mcp') return;
  box.textContent = '';
  const after = async (w, okText) => {
    if (!w.ok) { toast(w.error || T('İşlem başarısız')); return; }
    toast(okText);
    s.opened = false; s.mcp = [];
    await ensureOpen(s);
    setTimeout(() => { refreshProject(s); if (!$('#settings').hidden && setState.tab === 'mcp') renderSettings(); }, 2500);
  };
  if (!list.length) box.append(el('div', 'ruleempty', T('Bağlı bağdaştırıcı yok (ya da Claude henüz açılmadı).')));
  for (const m of list) {
    const row = el('div', 'rule');
    const removable = ['user', 'local', 'project'].includes(m.scope);
    row.append(el('span', 'rbadge ' + (m.status === 'connected' ? 'allow' : (m.status === 'failed' ? 'deny' : 'ask')), m.status === 'connected' ? T('bağlı') : m.status),
      el('code', '', m.name), el('small', 'rmeta', [m.kind, m.scope, m.status === 'connected' ? T('{0} araç', m.tools) : ''].filter(Boolean).join(' · ')));
    if (removable) {
      const rm = btn('rulerm', '✕', async () => after(await ikili.mcpRemove(s.sid, m.name), T('Bağdaştırıcı kaldırıldı.')), T('Kaldır'));
      rm.setAttribute('aria-label', T('Kaldır') + ': ' + m.name);
      row.append(rm);
    }
    box.append(row);
  }
  box.append(el('h3', '', T('Bağdaştırıcı ekle')));
  const name = el('input', 'setinput'); name.type = 'text'; name.placeholder = T('ad (ör. sentry)'); name.spellcheck = false; name.setAttribute('aria-label', T('Bağdaştırıcı adı'));
  const target = el('input', 'setinput'); target.type = 'text'; target.spellcheck = false; target.setAttribute('aria-label', T('Adres ya da komut'));
  const kind = setSelect([['http', 'HTTP'], ['sse', 'SSE'], ['stdio', T('Komut (stdio)')]], 'http', () => sync(), T('Tür'));
  const scope = setSelect([['user', T('Bu hesap (her projede)')], ['local', T('Yalnız bu proje')]], 'user', () => {}, T('Kapsam'));
  const sync = () => { target.placeholder = kind.value === 'stdio' ? 'npx -y @modelcontextprotocol/server-filesystem C:\\klasor' : 'https://mcp.ornek.com/mcp'; };
  sync();
  const form1 = el('div', 'ruleform'); form1.append(name, kind, scope);
  const form2 = el('div', 'ruleform');
  form2.append(target, btn('primary', T('Ekle'), async () => after(await ikili.mcpAdd(s.sid, { name: name.value, transport: kind.value, target: target.value, scope: scope.value }), T('Bağdaştırıcı eklendi.'))));
  box.append(form1, form2);
  box.append(el('p', 'setnote', T('Giriş gerektiren bağdaştırıcılar için terminal bölmesinde "claude mcp login <ad>" çalıştır. claude.ai üzerinden gelen bağdaştırıcılar claude.ai ayarlarından yönetilir.')));
}
