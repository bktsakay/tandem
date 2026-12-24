'use strict';
/* global A, $, el, btn, T, toast, icon, baseName, openMenu, ikili, ensureOpen, syncAll, openPicker, newSession, refreshGit, askText */
// Yazı kutusu: gönderme, ekler, "/" komut ve "@" dosya önerileri, alt satırdaki model/efor/izin menüleri.

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp)$/i;
const MODES = [
  ['default', 'Her işlemde sor', 'Dosya değişikliği ve komutlardan önce izin ister'],
  ['acceptEdits', 'Düzenlemeleri kabul et', 'Dosya düzenlemeleri sorulmadan yapılır'],
  ['plan', 'Plan kipi', 'Önce plan yapar, değişiklik yapmaz'],
  ['auto', 'Otomatik', 'Güvenli işlemleri kendisi onaylar'],
];
const EFFORTS = { low: 'Düşük', medium: 'Orta', high: 'Yüksek', xhigh: 'Çok yüksek', max: 'En yüksek' };
const EFFORT_HINT = { low: 'En hızlı, en az düşünür', medium: 'Dengeli', high: 'Daha derin düşünür', xhigh: 'Zor işler için', max: 'En derin; en yavaş ve en çok kullanım' };
const modeName = (m) => T((MODES.find((x) => x[0] === m) || [m, m])[1]);

// Listede olmayan modeller. Menüdeki liste kurulu Claude Code'un bildirdiğidir ve yeni çıkan modellerin gerisinde
// kalabilir; Claude Code yine de kimliği yazılan modeli kabul eder. Kullanıcının eklediği kimlikler hatırlanır.
const EXTRA_MODELS_KEY = 'tandem.extraModels';
function extraModels() {
  try { const l = JSON.parse(localStorage.getItem(EXTRA_MODELS_KEY) || '[]'); return Array.isArray(l) ? l.filter((x) => typeof x === 'string').slice(0, 8) : []; } catch { return []; }
}
function saveExtraModels(list) { try { localStorage.setItem(EXTRA_MODELS_KEY, JSON.stringify(list.slice(0, 8))); } catch { /* saklanamadı */ } }
// "Opus 5.6" → "claude-opus-5-6"; kimlik olarak yazılan olduğu gibi kalır.
function modelId(text) {
  const v = String(text || '').trim();
  const m = /^(?:claude[\s-]+)?(opus|sonnet|haiku|fable|mythos)[\s-]+(\d+)(?:[.\s-](\d{1,2}))?$/i.exec(v);
  return m ? `claude-${m[1].toLowerCase()}-${m[2]}${m[3] ? '-' + m[3] : ''}` : v;
}
// "claude-opus-5-6" → "Opus 5.6"
function modelTitle(id) {
  const m = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?$/.exec(String(id || ''));
  return m ? m[1][0].toUpperCase() + m[1].slice(1) + ' ' + m[2] + (m[3] ? '.' + m[3] : '') : String(id || '');
}
async function pickModel(s, id, typed) {
  const r = await ikili.setModel(s.sid, id);
  if (r.ok) { if (typed) saveExtraModels([id, ...extraModels().filter((x) => x !== id)]); return; }
  const missing = /not found/i.test(r.error || '');
  if (missing) saveExtraModels(extraModels().filter((x) => x !== id));
  toast(missing ? T('Bu model bulunamadı: {0}', id) : (r.error || T('Model değiştirilemedi')));
}

function modelLabel(s) {
  const m = s.st.models.find((x) => x.value === (s.st.choice || 'default'));
  if (m) return m.name.replace(/\s*\(recommended\)/i, '').replace(/^Default$/i, T('Varsayılan'));
  return s.st.choice ? modelTitle(s.st.choice) : T('Model');
}

function syncComposer(s) {
  const has = s.ta.value.trim().length > 0 || s.atts.length > 0;
  const stop = s.st.busy && !has;
  s.sendBtn.textContent = '';
  s.sendBtn.append(icon(stop ? 'stop' : 'send'));
  s.sendBtn.classList.toggle('stop', stop);
  s.sendBtn.title = stop ? T('Durdur (Esc)') : T('Gönder (Enter)');
  s.sendBtn.setAttribute('aria-label', stop ? T('Durdur') : T('Gönder'));
  s.sendBtn.disabled = !stop && (!has || s.atts.some((x) => x.busy));
  s.ta.placeholder = s.st.busy ? T('Claude çalışırken de yazabilirsin; ileti sıraya girer') : T('Claude\'a yaz…  ( / komut, @ dosya )');
  $('.f-folder .t', s.pane).textContent = baseName(s.cwd);
  const br = $('.f-branch', s.pane);
  br.hidden = !s.git.branch;
  $('.t', br).textContent = s.git.branch || '';
  $('.f-model .t', s.pane).textContent = modelLabel(s);
  $('.f-mode .t', s.pane).textContent = modeName(s.st.mode);
  $('.f-effort .t', s.pane).textContent = s.st.effort ? T(EFFORTS[s.st.effort] || s.st.effort) : T('Efor: varsayılan');
}

function autoGrow(ta) {
  ta.style.height = 'auto';
  ta.style.height = Math.min(ta.scrollHeight, 240) + 'px';
  ta.style.overflowY = ta.scrollHeight > 240 ? 'auto' : 'hidden';
}

// ---------- öneriler ("/" komut, "@" dosya) ----------
const sug = { s: null, items: [], index: 0, kind: '', start: 0, timer: 0, seq: 0 };
function closeSuggest() { $('#suggest').hidden = true; sug.s = null; sug.items = []; }
function renderSuggest() {
  const box = $('#suggest');
  box.textContent = '';
  if (!sug.items.length) { box.hidden = true; return; }
  sug.items.forEach((it, i) => {
    const b = btn('sitem' + (i === sug.index ? ' on' : ''), null, () => { sug.index = i; applySuggest(); });
    b.append(icon(sug.kind === 'cmd' ? 'task' : 'file'), el('b', '', it.label));
    if (it.sub) b.append(el('span', '', it.sub));
    b.addEventListener('mousedown', (ev) => ev.preventDefault()); // odak kutuda kalsın
    box.append(b);
  });
  const r = sug.s.composer.getBoundingClientRect();
  box.hidden = false;
  box.style.left = r.left + 'px';
  box.style.width = r.width + 'px';
  box.style.bottom = (window.innerHeight - r.top + 6) + 'px';
  const on = box.querySelector('.on');
  if (on) on.scrollIntoView({ block: 'nearest' });
}
function applySuggest() {
  const s = sug.s; const it = sug.items[sug.index];
  if (!s || !it) return;
  const ta = s.ta;
  const end = ta.selectionStart;
  ta.value = ta.value.slice(0, sug.start) + it.insert + ta.value.slice(end);
  const pos = sug.start + it.insert.length;
  ta.setSelectionRange(pos, pos);
  closeSuggest();
  autoGrow(ta); syncComposer(s);
  ta.focus();
}
async function updateSuggest(s) {
  const ta = s.ta;
  const before = ta.value.slice(0, ta.selectionStart);
  const cmd = /^\/([\w:.-]*)$/.exec(before);
  const file = /(^|\s)@([^\s@]*)$/.exec(before);
  const my = ++sug.seq;
  if (cmd) {
    if (!s.commands || !s.commands.length) { s.commands = await ikili.commands(s.sid).catch(() => []); if (!s.commands.length) ensureOpen(s); }
    if (my !== sug.seq) return;
    const q = cmd[1].toLowerCase();
    const list = (s.commands || []).filter((c) => c.name.toLowerCase().includes(q))
      .sort((a, b) => (a.name.toLowerCase().startsWith(q) ? 0 : 1) - (b.name.toLowerCase().startsWith(q) ? 0 : 1) || a.name.localeCompare(b.name)).slice(0, 40);
    Object.assign(sug, { s, kind: 'cmd', start: 0, index: 0, items: list.map((c) => ({ label: '/' + c.name, sub: c.desc, insert: '/' + c.name + ' ' })) });
    renderSuggest();
  } else if (file) {
    clearTimeout(sug.timer);
    sug.timer = setTimeout(async () => {
      const list = await ikili.files(s.sid, file[2]).catch(() => []);
      if (my !== sug.seq) return;
      const start = before.length - file[2].length - 1;
      Object.assign(sug, { s, kind: 'file', start, index: 0, items: list.map((f) => ({ label: f.split('/').pop(), sub: f, insert: '@' + f + ' ' })) });
      renderSuggest();
    }, 90);
  } else closeSuggest();
}

function wireComposer(s) {
  const ta = s.ta;
  const pane = s.pane;
  ta.addEventListener('input', () => { autoGrow(ta); syncComposer(s); updateSuggest(s); });
  ta.addEventListener('blur', () => setTimeout(() => { if (sug.s === s) closeSuggest(); }, 150));
  ta.addEventListener('keydown', (ev) => {
    if (ev.isComposing || ev.keyCode === 229) return; // IME birleştirmesi sürüyor
    if (sug.s === s && sug.items.length) {
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); sug.index = (sug.index + (ev.key === 'ArrowDown' ? 1 : sug.items.length - 1)) % sug.items.length; renderSuggest(); return; }
      if (ev.key === 'Enter' || ev.key === 'Tab') { ev.preventDefault(); applySuggest(); return; }
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); closeSuggest(); return; }
    }
    // Bekleyen izin kartı varken, kutu boşsa: Enter izin verir, Esc reddeder.
    const idle = !ta.value.trim() && !s.atts.length;
    if (idle && ev.key === 'Enter' && !ev.shiftKey && !ev.ctrlKey && !ev.altKey && s.view.permKey('allow')) { ev.preventDefault(); return; }
    if (idle && ev.key === 'Escape' && s.view.permKey('deny')) { ev.preventDefault(); ev.stopPropagation(); return; }
    if (ev.key === 'Escape') { if (s.st.busy) { ev.preventDefault(); ikili.interrupt(s.sid); } return; }
    // Gönderme tuşu ayara bağlı: "Enter gönderir" (Shift+Enter yeni satır) ya da "Ctrl+Enter gönderir" (Enter yeni satır).
    const sends = A.settings.sendKey === 'ctrlEnter' ? ev.ctrlKey : !ev.shiftKey;
    if (ev.key === 'Enter' && !ev.altKey && sends) { ev.preventDefault(); submit(s); }
  });
  ta.addEventListener('paste', (ev) => onPaste(s, ev));
  s.sendBtn.addEventListener('click', () => {
    if (s.sendBtn.classList.contains('stop')) ikili.interrupt(s.sid); else submit(s);
    ta.focus();
  });
  const pick = $('.filepick', pane);
  $('.plus', pane).addEventListener('click', () => pick.click());
  // Kayıtlı istemler: sık yazılan iletiler bir adla saklanır, buradan yazı kutusuna eklenir.
  $('.savedbtn', pane).addEventListener('click', (ev) => {
    const save = async (list) => { const r = await ikili.savePrompts(list); if (r.ok) A.prompts = r.prompts; else toast(r.error || T('Kaydedilemedi')); };
    const insert = (p) => { ta.value = (ta.value.trim() ? ta.value.replace(/\s+$/, '') + '\n\n' : '') + p.text; ta.dispatchEvent(new Event('input')); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); };
    openMenu(ev.currentTarget, [
      { head: A.prompts.length ? T('Kayıtlı istemler') : T('Henüz kayıtlı istem yok') },
      ...A.prompts.map((p) => ({ label: p.name, sub: p.text.replace(/\s+/g, ' ').slice(0, 70), onClick: () => insert(p) })),
      'hr',
      { label: T('Yazdığımı kaydet…'), disabled: !ta.value.trim(), onClick: async () => {
        const name = await askText(T('İstemin adı'), ta.value.trim().split('\n')[0].slice(0, 40));
        if (!name) return;
        await save([...A.prompts.filter((p) => p.name !== name), { name, text: ta.value.trim() }]);
        toast(T('İstem kaydedildi.'));
      } },
      A.prompts.length ? { label: T('İstem sil'), submenu: () => A.prompts.map((p) => ({ label: p.name, danger: true, onClick: () => save(A.prompts.filter((x) => x !== p)) })) } : null,
    ], { up: true });
  });
  pick.addEventListener('change', async () => { for (const f of [...pick.files]) await addFile(s, f); pick.value = ''; ta.focus(); });
  // Alt satır: klasör, ortam ve dal düğmeleri birer menü açar.
  $('.f-folder', pane).addEventListener('click', (ev) => {
    const open = (id) => async () => { const r = await ikili.openWith(s.sid, id); if (!r.ok) toast(r.error || T('Açılamadı')); };
    const has = (id) => A.openers.some((o) => o.id === id);
    openMenu(ev.currentTarget, [
      { label: T('Gezgin\'de göster'), onClick: () => ikili.openFolder(s.cwd) },
      s.git.remote ? { label: T('Depoyu GitHub\'da aç'), onClick: () => ikili.openExternal(s.git.remote) } : null,
      'hr',
      { label: T('Yolu kopyala'), onClick: () => navigator.clipboard.writeText(s.cwd).then(() => toast(T('Yol kopyalandı.'))) },
      { label: T('Klasörü değiştir…'), onClick: () => openPicker({ mode: 'change', sid: s.sid }) },
      'hr',
      has('terminal') ? { label: T('Terminalde aç'), onClick: open('terminal') } : null,
      has('vscode') ? { label: T('VS Code\'da aç'), onClick: open('vscode') } : null,
      has('cursor') ? { label: T('Cursor\'da aç'), onClick: open('cursor') } : null,
    ], { up: true });
  });
  $('.f-local', pane).addEventListener('click', (ev) => {
    openMenu(ev.currentTarget, [
      { label: T('Yeni oturum'), sub: T('Aynı klasörde, aynı hesapla'), onClick: () => newSession(s.account, s.cwd) },
      { label: T('Şu hesapla yeni oturum'), submenu: () => Object.entries(A.accounts).map(([aid, acc]) => ({
        label: acc.label, sub: A.auth[aid] && A.auth[aid].loggedIn ? (A.auth[aid].email || T('giriş yapıldı')) : T('giriş yapılmadı'),
        checked: aid === s.account, onClick: () => newSession(aid, s.cwd),
      })) },
    ], { up: true });
  });
  $('.f-branch', pane).addEventListener('click', (ev) => {
    openMenu(ev.currentTarget, [
      { label: T('Dal değiştir'), submenu: async () => {
        const list = await ikili.branches(s.sid).catch(() => []);
        if (!list.length) return [{ head: T('Başka dal yok') }];
        return list.map((b) => ({ label: b, checked: b === s.git.branch, onClick: async () => {
          if (b === s.git.branch) return;
          const r = await ikili.switchBranch(s.sid, b);
          if (!r.ok) { toast(r.error || T('Dal değiştirilemedi')); return; }
          toast(T('{0} dalına geçildi.', b));
          refreshGit(s);
        } }));
      } },
      { label: T('Dal adını kopyala'), onClick: () => navigator.clipboard.writeText(s.git.branch || '').then(() => toast(T('Dal adı kopyalandı.'))) },
    ], { up: true });
  });

  // Model, efor ve izin kipi yazı kutusunun altından seçilir.
  $('.f-model', pane).addEventListener('click', (ev) => {
    if (!s.st.models.length) { toast(A.auth[s.account] && A.auth[s.account].loggedIn ? T('Modeller yükleniyor…') : T('Önce bu hesapla giriş yap.')); ensureOpen(s); return; }
    const cur = s.st.choice || 'default';
    const listed = new Set(s.st.models.map((m) => m.value));
    const extra = [...new Set([...(listed.has(cur) ? [] : [cur]), ...extraModels()])].filter((id) => !listed.has(id));
    openMenu(ev.currentTarget, [{ head: T('Model') }, ...s.st.models.map((m) => ({
      label: m.name, sub: (m.desc || '').split(' · ').slice(0, 2).join(' · '), checked: m.value === cur,
      onClick: () => pickModel(s, m.value),
    })), ...extra.map((id) => ({ label: modelTitle(id), sub: id, checked: id === cur, onClick: () => pickModel(s, id, true) })),
    'hr',
    { label: T('Başka bir model…'), sub: T('Listede yoksa adını yaz (ör. Opus 5.6)'), onClick: async () => {
      const v = await askText(T('Model adı ya da kimliği (ör. Opus 5.6)'), '', T('Kullan'));
      const id = modelId(v);
      if (id) pickModel(s, id, true);
    } }], { up: true, alignRight: true });
  });
  $('.f-effort', pane).addEventListener('click', (ev) => {
    const cur = s.st.models.find((m) => m.value === (s.st.choice || 'default'));
    const levels = cur && cur.efforts && cur.efforts.length ? cur.efforts : Object.keys(EFFORTS);
    const pickEffort = async (v) => {
      const r = await ikili.setEffort(s.sid, v);
      if (!r.ok) { toast(r.error || T('Efor değiştirilemedi')); return; }
      s.st.effort = v; syncComposer(s);
      if (r.pending) toast(T('Efor, Claude şu anki işi bitirince uygulanacak.'));
    };
    openMenu(ev.currentTarget, [{ head: T('Efor') }, { label: T('Varsayılan'), sub: T('Claude Code\'un kendi ayarı'), checked: !s.st.effort, onClick: () => pickEffort(null) },
      ...levels.map((v) => ({ label: T(EFFORTS[v] || v), sub: T(EFFORT_HINT[v] || ''), checked: s.st.effort === v, onClick: () => pickEffort(v) }))], { up: true, alignRight: true });
  });
  $('.f-mode', pane).addEventListener('click', (ev) => {
    openMenu(ev.currentTarget, [{ head: T('İzinler') }, ...MODES.map(([v, label, sub]) => ({
      label: T(label), sub: T(sub), checked: v === s.st.mode,
      onClick: async () => { const r = await ikili.setMode(s.sid, v); if (!r.ok) toast(r.error || T('Kip değiştirilemedi')); },
    }))], { up: true, alignRight: true });
  });
}

let sending = false;
// Yazı kutusunu boşaltır (gönderilen ya da sıraya alınan iletiden sonra).
function clearComposer(s) {
  s.ta.value = '';
  dropDraft(s);
  for (const f of s.atts) if (f.url && f.url.startsWith('blob:')) URL.revokeObjectURL(f.url);
  s.atts = [];
  renderAtts(s);
  autoGrow(s.ta);
}
// İletiyi Claude'a gönderir ve sohbete ekler. Metin tek bir ileti olarak gider (çok satırlı metin bölünmez);
// görseller iletinin içine gömülür, diğer dosyalar yol olarak eklenir.
async function deliver(s, text, files) {
  const res = await ikili.send(s.sid, text, files);
  if (!res.ok) { toast(res.error || T('Gönderilemedi')); return false; }
  if (res.autoTitle) s.autoTitle = res.autoTitle;
  s.lastUsed = res.lastUsed || Date.now();
  s.view.addUser(text, files, 0, res.uuid, Date.now());
  s.view.setTyping(true, T('Düşünüyor'));
  s.st.busy = true; s.opened = true; s.limitShown = false; s.lastText = text;
  syncAll();
  return true;
}
async function submit(s) {
  if (sending) return;
  if (s.atts.some((x) => x.busy)) { toast(T('Ek kaydediliyor, bir an bekle…')); return; }
  const text = s.ta.value.replace(/\r\n?/g, '\n').replace(/\s+$/, '');
  const files = s.atts.filter((x) => x.path).map((x) => x.path);
  if (!text.trim() && !files.length) return;
  sending = true;
  closeSuggest();
  try {
    // Aynı sohbet başka bir yerde de açıksa önce uyarı onaylanır.
    if (await checkElsewhere(s)) { toast(T('Bu sohbet başka bir yerde de açık; önce yazı kutusunun üstündeki uyarıya bak.')); return; }
    // Claude çalışıyorsa ileti sıraya girer; tur bitince kendiliğinden gönderilir.
    if (s.st.busy) { enqueue(s, text, files); clearComposer(s); return; }
    if (await deliver(s, text, files)) clearComposer(s);
  } finally {
    sending = false;
    syncAll();
  }
}

// ---------- ekler ----------
function renderAtts(s) {
  s.attsBox.textContent = '';
  s.attsBox.hidden = s.atts.length === 0;
  for (const f of s.atts) {
    const box = el('div', 'att' + (f.busy ? ' busy' : ''));
    box.title = f.path || f.name;
    if (f.url) { const img = el('img'); img.src = f.url; img.alt = f.name; box.append(img); }
    else box.append(el('span', 'fname', f.name));
    const rm = btn('rm', '✕', () => {
      s.atts = s.atts.filter((x) => x !== f);
      if (f.path) ikili.removeFile(f.path);
      if (f.url && f.url.startsWith('blob:')) URL.revokeObjectURL(f.url);
      renderAtts(s); syncComposer(s); s.ta.focus();
    }, T('Kaldır'));
    rm.setAttribute('aria-label', T('{0} ekini kaldır', f.name));
    box.append(rm);
    s.attsBox.append(box);
  }
}

async function toPngBytes(blob) {
  if (blob.type === 'image/png') return new Uint8Array(await blob.arrayBuffer());
  const bmp = await createImageBitmap(blob);
  const canvas = new OffscreenCanvas(bmp.width, bmp.height);
  canvas.getContext('2d').drawImage(bmp, 0, 0);
  const out = await canvas.convertToBlob({ type: 'image/png' });
  return new Uint8Array(await out.arrayBuffer());
}

async function addFile(s, file) {
  // Her ek geçici klasöre kaydedilir (görseller PNG olarak); Claude'a oradan gider.
  const isImage = file.type.startsWith('image/') || IMAGE_EXT.test(file.name);
  if (file.size > 40 * 1024 * 1024) { toast(T('Dosya çok büyük (40 MB sınırı).')); return; }
  const att = { name: file.name || 'görsel.png', path: null, url: isImage ? URL.createObjectURL(file) : null, busy: true };
  s.atts.push(att);
  renderAtts(s); syncComposer(s);
  try {
    const res = isImage ? await ikili.saveImage(await toPngBytes(file)) : await ikili.saveFile(file.name, await file.arrayBuffer());
    if (!res.ok) throw new Error(res.error);
    att.path = res.path; att.busy = false;
  } catch (e) {
    s.atts = s.atts.filter((x) => x !== att);
    toast(T('Dosya kaydedilemedi: {0}', e && e.message ? e.message : e));
  }
  renderAtts(s); syncComposer(s);
}

async function onPaste(s, ev) {
  const cd = ev.clipboardData;
  if (!cd) return;
  if ((cd.getData('text/plain') || '').length > 0) return; // düz metin: tarayıcı kendisi yapıştırsın
  const files = [...cd.files];
  if (!files.length) return;
  ev.preventDefault();
  for (const f of files) await addFile(s, f);
}

function wireDrop(s) {
  const veil = $('.dropveil', s.pane);
  let depth = 0;
  const hasFiles = (ev) => ev.dataTransfer && [...ev.dataTransfer.types].includes('Files');
  s.pane.addEventListener('dragenter', (ev) => { if (!hasFiles(ev)) return; ev.preventDefault(); depth++; veil.hidden = false; });
  s.pane.addEventListener('dragover', (ev) => { if (!hasFiles(ev)) return; ev.preventDefault(); ev.dataTransfer.dropEffect = 'copy'; });
  s.pane.addEventListener('dragleave', (ev) => { if (!hasFiles(ev)) return; depth = Math.max(0, depth - 1); if (!depth) veil.hidden = true; });
  s.pane.addEventListener('drop', async (ev) => {
    if (!hasFiles(ev)) return;
    ev.preventDefault(); depth = 0; veil.hidden = true;
    for (const f of [...ev.dataTransfer.files]) await addFile(s, f);
    s.ta.focus();
  });
}
