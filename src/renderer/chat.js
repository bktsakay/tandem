'use strict';
/* global renderMd, ikili, T, createBusy, activityLabel, fmtClock */
// Sohbet görünümü: Claude Code'un stream-json iletilerini balonlara, araç
// kartlarına ve izin sorularına çevirir.
(() => {
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const btn = (cls, text, onClick) => {
    const b = el('button', cls, text);
    b.type = 'button';
    if (onClick) b.addEventListener('click', onClick);
    return b;
  };
  const short = (s, n = 140) => { s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
  const tail = (p) => { const parts = String(p || '').split(/[\\/]/).filter(Boolean); return parts.length > 3 ? '…/' + parts.slice(-3).join('/') : String(p || ''); };

  const TOOL_NAMES = {
    Bash: 'Komut', PowerShell: 'Komut', Read: 'Dosya oku', Write: 'Dosya yaz', Edit: 'Düzenle', MultiEdit: 'Düzenle',
    NotebookEdit: 'Defter düzenle', Grep: 'İçerik ara', Glob: 'Dosya bul', Task: 'Alt ajan', Agent: 'Alt ajan',
    WebSearch: 'Web araması', WebFetch: 'Sayfa oku', TodoWrite: 'Yapılacaklar', Skill: 'Beceri',
    AskUserQuestion: 'Soru', ExitPlanMode: 'Plan', ToolSearch: 'Araç ara',
  };
  const toolName = (n) => (TOOL_NAMES[n] ? T(TOOL_NAMES[n]) : String(n || '').replace(/^mcp__/, '').replace(/__/g, ' › '));
  const EDIT_TOOLS = /^(Write|Edit|MultiEdit|NotebookEdit)$/;
  const toolKind = (n) => (EDIT_TOOLS.test(n) ? 'edit' : (/^(Bash|PowerShell)$/.test(n) ? 'cmd' : (n === 'Read' ? 'read' : (/^(Grep|Glob|WebSearch|WebFetch|ToolSearch)$/.test(n) ? 'search' : (/^(Task|Agent)$/.test(n) ? 'agent' : 'other')))));

  const lineCount = (x) => (x ? String(x).split('\n').length : 0);
  // Düzenleme araçlarının eklediği / sildiği satır sayısı (girdiden hesaplanır).
  function toolDelta(name, i) {
    i = i || {};
    if (name === 'Write') return { add: lineCount(i.content), del: 0 };
    if (name === 'Edit') return { add: lineCount(i.new_string), del: lineCount(i.old_string) };
    if (name === 'MultiEdit' && Array.isArray(i.edits)) return i.edits.reduce((a, e) => ({ add: a.add + lineCount(e.new_string), del: a.del + lineCount(e.old_string) }), { add: 0, del: 0 });
    return null;
  }
  function deltaNode(d) {
    const n = el('span', 'tdelta');
    if (d.add) n.append(el('span', 'da', '+' + d.add));
    if (d.del) n.append(el('span', 'dd', '−' + d.del));
    return n;
  }

  function toolSummary(name, input) {
    const i = input || {};
    switch (name) {
      case 'Bash': case 'PowerShell': return short(i.command, 160);
      case 'Read': case 'Write': case 'Edit': case 'MultiEdit': case 'NotebookEdit': return tail(i.file_path || i.notebook_path);
      case 'Grep': return short(`${i.pattern || ''}${i.path ? '  ·  ' + tail(i.path) : ''}`);
      case 'Glob': return short(i.pattern);
      case 'Task': case 'Agent': return short(i.description || i.prompt);
      case 'WebSearch': return short(i.query);
      case 'WebFetch': return short(i.url);
      case 'TodoWrite': return Array.isArray(i.todos) ? T('{0} madde', i.todos.length) : '';
      case 'Skill': return short(i.skill);
      default: { const v = Object.values(i).find((x) => typeof x === 'string'); return short(v || ''); }
    }
  }

  // Aracın girdisini okunur biçimde gösterir (komut, fark, liste…).
  function toolDetail(name, input) {
    const i = input || {};
    const box = el('div', 'tdetail');
    const pre = (text, cls) => { const p = el('pre', cls || ''); p.textContent = text; return p; };
    if ((name === 'Bash' || name === 'PowerShell') && i.command) {
      if (i.description) box.append(el('div', 'tnote', i.description));
      box.append(pre(i.command, 'cmd'));
    } else if (name === 'Edit' && (i.old_string != null || i.new_string != null)) {
      box.append(el('div', 'tnote', i.file_path || ''));
      if (i.old_string) box.append(pre(i.old_string, 'del'));
      if (i.new_string) box.append(pre(i.new_string, 'add'));
    } else if (name === 'MultiEdit' && Array.isArray(i.edits)) {
      box.append(el('div', 'tnote', i.file_path || ''));
      for (const e of i.edits.slice(0, 20)) { if (e.old_string) box.append(pre(e.old_string, 'del')); if (e.new_string) box.append(pre(e.new_string, 'add')); }
    } else if (name === 'Write' && i.content != null) {
      box.append(el('div', 'tnote', i.file_path || ''));
      box.append(pre(String(i.content).slice(0, 6000), 'add'));
    } else if (name === 'TodoWrite' && Array.isArray(i.todos)) {
      const ul = el('ul', 'todos');
      for (const t of i.todos) ul.append(el('li', t.status || '', t.content || ''));
      box.append(ul);
    } else if (name === 'ExitPlanMode' && i.plan) {
      const md = el('div', 'md'); md.append(renderMd(i.plan)); box.append(md);
    } else {
      let text; try { text = JSON.stringify(i, null, 2); } catch { text = String(i); }
      if (text && text !== '{}') box.append(pre(text.slice(0, 6000)));
    }
    return box;
  }

  window.createChatView = function createChatView(scroller, hooks) {
    const inner = el('div', 'chat-inner');
    scroller.append(inner);
    const busy = createBusy();
    const typing = busy.node;
    const tools = new Map();  // tool_use_id -> araç kaydı
    const perms = new Map();  // request_id -> kart
    let live = null;          // akan metin: { node, text, raf }
    let empty = null;
    let group = null;         // art arda gelen araçların toplandığı kutu
    let turnEdits = new Map(); // bu turda düzenlenen dosyalar: yol -> { add, del }
    let turnUuid = null;       // bu turu başlatan iletinin kimliği (geri alma için)

    const nearBottom = () => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 140;
    let insertAt = null;      // eski iletiler üste eklenirken: önüne eklenecek düğüm (normalde sona eklenir)
    let older = [];           // henüz gösterilmeyen eski geçmiş kayıtları
    let moreBtn = null;
    const scrollDown = (force) => { if (insertAt) return; if (force || nearBottom()) scroller.scrollTop = scroller.scrollHeight; };
    function add(node, keepGroup) {
      const stick = !insertAt && nearBottom();
      if (!keepGroup) group = null;
      if (empty) { empty.remove(); empty = null; }
      inner.insertBefore(node, insertAt || typing);
      if (stick) scroller.scrollTop = scroller.scrollHeight;
      return node;
    }
    function showEmpty() {
      if (inner.children.length > 1) return;
      empty = el('div', 'chat-empty');
      empty.append(el('h2', '', hooks.emptyTitle ? hooks.emptyTitle() : ''), el('p', '', hooks.emptyText ? hooks.emptyText() : ''));
      inner.insertBefore(empty, inner.firstChild);
    }
    inner.append(typing);
    showEmpty();

    function addUser(text, files, images, uuid, ts) {
      turnEdits = new Map();
      turnUuid = uuid || null;
      const row = el('div', 'msg user');
      const bubble = el('div', 'bubble');
      const imgs = (files || []).filter((f) => /\.png$/i.test(f));
      const others = (files || []).filter((f) => !/\.png$/i.test(f));
      if (imgs.length) {
        const strip = el('div', 'thumbs');
        for (const f of imgs) { const im = el('img'); im.src = ikili.tmpUrl(f); im.alt = T('Ek görsel'); im.loading = 'lazy'; strip.append(im); }
        bubble.append(strip);
      }
      if (images) bubble.append(el('div', 'uimg', T('{0} görsel eklendi', images)));
      if (text) bubble.append(el('div', 'utext', text));
      for (const f of others) bubble.append(el('div', 'ufile', f.split(/[\\/]/).pop()));
      row.append(bubble);
      row.rawText = text || '';
      // İletinin üzerine gelince: kopyala ve düzenle (metni yazı kutusuna geri koyar).
      if (text) {
        const acts = el('div', 'uacts');
        const copy = btn('copymsg', T('Kopyala'), () => navigator.clipboard.writeText(text).then(() => { copy.textContent = T('Kopyalandı'); setTimeout(() => { copy.textContent = T('Kopyala'); }, 1400); }));
        acts.append(copy);
        if (hooks.editMessage) acts.append(btn('copymsg', T('Düzenle'), () => hooks.editMessage(text)));
        if (ts) acts.append(el('span', 'utime', fmtClock(ts)));
        row.append(acts);
      }
      add(row);
      scrollDown(true);
    }

    // ---------- Claude'un gönderdiği görseller ----------
    // Yanıttaki ![açıklama](yol) görselleri: sunucu yerel dosyanın kopyasını saklar ve iletiye
    // yol -> { f: saklanan ad, p: tam yol } eşlemesi ekler. Eşleme yokken (yanıt hâlâ akıyor) yer tutucu görünür.
    const DATA_IMG = /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/;
    const picNode = (name, alt, cls, file) => {
      const im = el('img', cls);
      im.alt = alt || T('Görsel'); im.loading = 'lazy';
      if (file) { im.dataset.path = file; im.title = file; }
      im.addEventListener('load', () => scrollDown());
      im.addEventListener('error', () => im.replaceWith(el('span', 'imgmiss', T('Görsel gösterilemedi: {0}', file || alt || ''))));
      im.src = name;
      return im;
    };
    const drawImage = (map) => (src, alt) => {
      if (DATA_IMG.test(src)) return picNode(src, alt, 'mdimg');
      if (!map) return el('span', 'imgwait', alt || T('Görsel'));
      const hit = map[src];
      if (!hit || !hooks.picUrl) return el('span', 'imgmiss', T('Görsel gösterilemedi: {0}', src));
      return picNode(hooks.picUrl(hit.f), alt, 'mdimg', hit.p);
    };

    // Yanıtın üzerine gelince görünen kopyalama düğmesi (ham Markdown kopyalanır).
    function attachCopy(row, text) {
      const b = btn('copymsg', T('Kopyala'), () => navigator.clipboard.writeText(text).then(() => { b.textContent = T('Kopyalandı'); setTimeout(() => { b.textContent = T('Kopyala'); }, 1400); }));
      row.append(b);
      row.rawText = text; // sağ tık menüsündeki "İletiyi kopyala" için
    }

    function addText(text, isError, authFailed, imgs) {
      const row = el('div', 'msg asst' + (isError ? ' err' : ''));
      const md = el('div', 'md');
      md.append(renderMd(text, drawImage(imgs || {})));
      row.append(md);
      if (!isError) attachCopy(row, text);
      if (authFailed && hooks.login) {
        const b = btn('primary', T('Giriş yap'), () => hooks.login());
        b.style.marginTop = '10px';
        row.append(b);
      }
      return add(row);
    }

    function endLive(finalText, imgs) {
      if (!live) return false;
      cancelAnimationFrame(live.raf);
      const text = finalText != null ? finalText : live.text;
      live.node.textContent = '';
      if (text.trim()) { live.node.append(renderMd(text, drawImage(finalText != null ? (imgs || {}) : null))); live.node.parentNode.classList.remove('streaming'); attachCopy(live.node.parentNode, text); }
      else live.node.parentNode.remove();
      live = null;
      return true;
    }

    // ---------- araç kartları (art arda gelenler tek satırda toplanır) ----------
    function groupSummary(g) {
      const c = { edit: new Set(), cmd: 0, read: 0, search: 0, agent: 0, other: 0 };
      let run = 0; let bad = 0;
      for (const t of g.items) {
        const k = toolKind(t.name);
        if (k === 'edit') c.edit.add(t.file || t.id); else c[k]++;
        if (t.st.classList.contains('run')) run++;
        if (t.st.classList.contains('bad')) bad++;
      }
      // Tek satırlık özet: "Düzenledi app.ts, çalıştırdı 3 komut, okudu 2 dosya".
      const base = (p) => String(p).split(/[\\/]/).pop();
      const parts = [];
      if (g.items.length === 1) {
        const t = g.items[0];
        const k = toolKind(t.name);
        const what = k === 'edit' || k === 'read' ? base(t.file || t.sum) : t.sum;
        const verb = { edit: 'Düzenledi {0}', cmd: 'Çalıştırdı {0}', read: 'Okudu {0}', search: 'Aradı {0}', agent: 'Alt ajan: {0}' }[k];
        parts.push(verb ? T(verb, what) : (toolName(t.name) + (what ? ' ' + what : '')));
      } else {
        if (c.edit.size) parts.push(c.edit.size === 1 ? T('düzenledi {0}', base([...c.edit][0])) : T('düzenledi {0} dosya', c.edit.size));
        if (c.cmd) parts.push(T('çalıştırdı {0} komut', c.cmd));
        if (c.read) parts.push(T('okudu {0} dosya', c.read));
        if (c.search) parts.push(T('{0} arama yaptı', c.search));
        if (c.agent) parts.push(T('{0} alt ajan çalıştırdı', c.agent));
        if (c.other) parts.push(T('{0} diğer araç', c.other));
      }
      if (bad) parts.push(T('{0} başarısız', bad));
      const text = parts.join(', ');
      g.sum.textContent = text ? text[0].toLocaleUpperCase(document.documentElement.lang || 'tr') + text.slice(1) : '';
      const tot = g.items.reduce((a, t) => (t.delta ? { add: a.add + t.delta.add, del: a.del + t.delta.del } : a), { add: 0, del: 0 });
      g.delta.textContent = '';
      if (tot.add || tot.del) g.delta.append(deltaNode(tot));
      const pics = g.items.reduce((a, t) => a + (t.pics || 0), 0);
      g.pics.textContent = pics ? T('{0} görsel', pics) : '';
      g.dot.className = 'tstatus ' + (run ? 'run' : (bad ? 'bad' : 'ok'));
      // Tek araçta satıra tıklayınca doğrudan ayrıntısı açılır; birden çok araçta önce liste.
      const single = g.items.length < 2;
      g.root.classList.toggle('single', single);
      if (single) g.items[0].body.hidden = false;
      else if (g.wasSingle) { g.items[0].body.hidden = true; g.items[0].card.classList.remove('open'); }
      g.wasSingle = single;
      g.body.hidden = !g.open;
      g.root.classList.toggle('open', g.open);
    }
    // ---------- yanıtlanmış soru: sohbetin içinde soru ve verilen yanıt ----------
    // Soru sorulurken etkileşimli kart (permCard) görünür; yanıt gelince yerini bu kart alır ve sohbette kalır.
    // Araç grubuna girmez: ham girdi ve ham sonuç yerine "ne soruldu, ne yanıtlandı" okunur.
    function addAsked(id, input) {
      const card = el('div', 'asked');
      card.hidden = true; // yanıt gelene kadar: soru zaten etkileşimli kartta duruyor
      card.append(el('div', 'acap', T('Claude sordu')));
      const rows = [];
      for (const q of input.questions) {
        const qb = el('div', 'q');
        if (q.header) qb.append(el('div', 'qhead', q.header));
        qb.append(el('div', 'qtext', q.question || ''));
        const opts = el('div', 'aopts');
        const marks = [];
        for (const o of q.options || []) {
          const row = el('div', 'aopt');
          const text = el('div', 'atext');
          text.append(el('b', '', o.label || ''));
          if (o.description) text.append(el('small', '', o.description));
          row.append(el('span', 'amark', ''), text);
          opts.append(row);
          marks.push({ label: o.label || '', row });
        }
        const ans = el('div', 'ans');
        const value = el('span', 'anstext', '');
        ans.append(el('span', 'anslabel', T('Yanıtın')), value);
        qb.append(opts, ans);
        card.append(qb);
        rows.push({ q, marks, ans, value });
      }
      const show = (answers, skipped, raw) => {
        const stick = nearBottom();
        card.hidden = false;
        card.classList.toggle('skipped', !!skipped);
        for (const r of rows) {
          const a = skipped ? '' : (answers.get(r.q.question) || '');
          const parts = r.q.multiSelect ? a.split(', ') : [a];
          let hit = 0;
          for (const m of r.marks) { const on = !!a && (a === m.label || parts.includes(m.label)); m.row.classList.toggle('on', on); m.row.firstChild.textContent = on ? '✓' : ''; if (on) hit++; }
          // Seçenek seçildiyse yanıt satırı seçeneğin adını yineler; serbest yazıldıysa yazılan metni gösterir.
          r.value.textContent = skipped ? T('Yanıtlanmadı') : (a || raw || T('Yanıtlanmadı'));
          r.ans.classList.toggle('free', !skipped && !!a && !hit);
        }
        if (stick) scroller.scrollTop = scroller.scrollHeight;
      };
      add(card);
      tools.set(id, { id, name: 'AskUserQuestion', asked: { input, show }, st: el('span', 'tstatus run') });
    }
    // Sonuç metninden her sorunun yanıtını ayıklar: … "Soru"="Yanıt", "Soru 2"="Yanıt 2". …
    function parseAnswers(text, questions) {
      const out = new Map();
      const at = questions.map((q) => ({ q, i: text.indexOf('"' + q.question + '"="') })).filter((x) => x.i >= 0).sort((a, b) => a.i - b.i);
      at.forEach((x, n) => {
        const start = x.i + x.q.question.length + 4;
        let seg;
        if (n + 1 < at.length) seg = text.slice(start, at[n + 1].i).replace(/,\s*$/, '');
        else { const rest = text.slice(start); const end = rest.lastIndexOf('". '); seg = end >= 0 ? rest.slice(0, end + 1) : rest.replace(/\.\s*$/, ''); }
        const close = seg.lastIndexOf('"');
        const extra = close >= 0 ? seg.slice(close + 1).trim() : '';
        out.set(x.q.question, (close >= 0 ? seg.slice(0, close) : seg).trim() + (extra ? ' — ' + extra : ''));
      });
      return out;
    }

    function addTool(id, name, input) {
      if (tools.has(id)) return;
      if (name === 'AskUserQuestion' && input && Array.isArray(input.questions) && input.questions.length) { addAsked(id, input); return; }
      if (hooks.onTask && /^(Task|Agent)$/.test(name)) hooks.onTask(id, toolSummary(name, input) || T('Alt ajan'), input);
      const file = input && (input.file_path || input.notebook_path);
      if (hooks.onFile && EDIT_TOOLS.test(name) && file) hooks.onFile(file);
      if (!group) {
        const root = el('div', 'tgroup');
        const ghead = btn('tg-head');
        const dot = el('span', 'tstatus run');
        const sum = el('span', 'tgsum');
        const gdelta = el('span', 'tgdelta');
        const gpics = el('span', 'tgpics');
        ghead.append(dot, sum, gpics, gdelta, el('span', 'chev', '›'));
        const gbody = el('div', 'tg-body');
        const g = { root, dot, sum, delta: gdelta, pics: gpics, body: gbody, items: [], open: false };
        ghead.addEventListener('click', () => { g.open = !g.open; groupSummary(g); });
        root.append(ghead, gbody);
        add(root, true);
        group = g;
      }
      const card = el('div', 'tcard');
      const head = btn('tool-head');
      const st = el('span', 'tstatus run');
      const delta = toolDelta(name, input);
      head.append(st, el('span', 'tname', toolName(name)), el('span', 'tsum', toolSummary(name, input)));
      if (delta && (delta.add || delta.del)) head.append(deltaNode(delta));
      head.append(el('span', 'chev', '›'));
      const body = el('div', 'tool-body'); body.hidden = true;
      body.append(toolDetail(name, input));
      head.addEventListener('click', () => { body.hidden = !body.hidden; card.classList.toggle('open', !body.hidden); });
      card.append(head, body);
      const stick = nearBottom();
      group.body.append(card);
      const item = { id, name, file, st, body, card, group, delta, sum: toolSummary(name, input) };
      if (file && delta) { const cur = turnEdits.get(file) || { add: 0, del: 0 }; turnEdits.set(file, { add: cur.add + delta.add, del: cur.del + delta.del }); }
      group.items.push(item);
      tools.set(id, item);
      groupSummary(group);
      if (stick) scroller.scrollTop = scroller.scrollHeight;
    }

    function setToolResult(id, content, isError, images) {
      const t = tools.get(id);
      if (!t) return;
      if (t.asked) {
        t.st.className = 'tstatus ok';
        const answers = isError ? new Map() : parseAnswers(content || '', t.asked.input.questions);
        // Yanıt ayıklanamadıysa (biçim değişmiş olabilir) sonuç metni olduğu gibi gösterilir.
        t.asked.show(answers, !!isError, answers.size ? '' : short(content || '', 400));
        return;
      }
      if (hooks.onTaskDone) hooks.onTaskDone(id, !!isError);
      t.st.className = 'tstatus ' + (isError ? 'bad' : 'ok');
      const pics = hooks.picUrl && Array.isArray(images) ? images : [];
      if (content || pics.length) t.body.append(el('div', 'tnote', isError ? T('Hata') : T('Sonuç')));
      if (content) {
        const pre = el('pre', 'tresult' + (isError ? ' bad' : ''));
        pre.textContent = content;
        t.body.append(pre);
      }
      if (pics.length) { // aracın döndürdüğü görseller (okunan resim, ekran görüntüsü…)
        const strip = el('div', 'timgs');
        for (const n of pics) strip.append(picNode(hooks.picUrl(n), T('Araç sonucundaki görsel'), 'timg'));
        t.body.append(strip);
        t.pics = pics.length;
      }
      groupSummary(t.group);
    }
    function settleTools() {
      const seen = new Set();
      for (const t of tools.values()) {
        // Tur bitti ama soru yanıtsız kaldıysa (ör. tur durduruldu) kart "yanıtlanmadı" diye görünür.
        if (t.asked) { if (t.st.classList.contains('run')) { t.st.className = 'tstatus idle'; t.asked.show(new Map(), true); } continue; }
        if (t.st.classList.contains('run')) t.st.className = 'tstatus idle';
        if (!seen.has(t.group)) { seen.add(t.group); groupSummary(t.group); }
      }
    }

    function handle(m, replay) {
      if (m.type === 'ikili_user') { addUser(m.text, m.files, m.images, m.uuid, m.ts); return; }
      if (m.type === 'ikili_note') { add(el('div', 'divider', T('Sohbet uzun olduğu için yalnız son bölümü gösteriliyor. Claude kaldığı yerden devam eder.'))); return; }
      if (m.type === 'rate_limit_event') { if (!replay && hooks.onRateLimit) hooks.onRateLimit(m.rate_limit_info || {}); return; }
      if (m.parent_tool_use_id) { if (hooks.onSub) hooks.onSub(m.parent_tool_use_id, m); return; } // alt ajan yazışmaları sağ panelde
      if (m.type === 'stream_event') {
        const e = m.event || {};
        if (e.type === 'content_block_start' && e.content_block && e.content_block.type === 'text') {
          endLive();
          const row = el('div', 'msg asst streaming');
          const md = el('div', 'md');
          row.append(md);
          add(row);
          live = { node: md, text: '', raf: 0 };
          if (!replay) setTyping(true, T('Yazıyor'));
        } else if (e.type === 'content_block_delta' && e.delta) {
          if (e.delta.type === 'text_delta' && live) {
            live.text += e.delta.text;
            const cur = live;
            cancelAnimationFrame(cur.raf);
            cur.raf = requestAnimationFrame(() => {
              const stick = nearBottom();
              cur.node.textContent = '';
              cur.node.append(renderMd(cur.text, drawImage(null)));
              if (stick) scroller.scrollTop = scroller.scrollHeight;
            });
          } else if (e.delta.type === 'thinking_delta' && !replay) setTyping(true, T('Düşünüyor'));
        }
        return;
      }
      if (m.type === 'assistant') {
        const msg = m.message || {};
        const isError = !!m.error || !!m.is_api_error_message;
        if (m.error === 'rate_limit' && !replay && hooks.onRateLimit) hooks.onRateLimit({ status: 'rejected' });
        for (const b of msg.content || []) {
          if (b.type === 'text') {
            if (!b.text || !b.text.trim()) { endLive(''); continue; }
            if (isError) { endLive(); addText(b.text, true, m.error === 'authentication_failed'); }
            else if (!endLive(b.text, m.ikili_imgs)) addText(b.text, false, false, m.ikili_imgs);
            // Metin bitti ama tur sürüyorsa gösterge "Yazıyor"da kalmasın.
            if (!replay && !isError) setTyping(true, T('Düşünüyor'));
          } else if (b.type === 'tool_use') {
            endLive();
            addTool(b.id, b.name, b.input);
            if (b.name === 'TodoWrite' && hooks.onTodos && b.input && Array.isArray(b.input.todos)) hooks.onTodos(b.input.todos);
            if (!replay) setTyping(true, activityLabel(b.name, b.input, toolName(b.name)));
          } else if (b.type === 'thinking' && b.thinking && b.thinking.trim()) {
            const d = el('details', 'think');
            d.append(el('summary', '', T('Düşünce')), el('div', 'thinktext', b.thinking));
            add(d);
          }
        }
        return;
      }
      if (m.type === 'user') {
        for (const b of (m.message && m.message.content) || []) {
          if (b.type === 'tool_result') setToolResult(b.tool_use_id, typeof b.content === 'string' ? b.content : '', b.is_error, b.images);
        }
        if (!replay) setTyping(true, T('Düşünüyor'));
        return;
      }
      if (m.type === 'system') {
        if (m.subtype === 'init' && !replay && hooks.onInit) hooks.onInit();
        if (m.subtype === 'compact_boundary') add(el('div', 'divider', T('Bağlam sıkıştırıldı')));
        else if (m.subtype === 'status' && m.status === 'requesting' && !replay) setTyping(true);
        return;
      }
      if (m.type === 'result') {
        endLive();
        settleTools();
        turnCard();
        if (hooks.onTurnEnd) hooks.onTurnEnd(!!replay);
        if (m.subtype && m.subtype !== 'success' && m.is_error) addText(m.result || T('Tur bir hatayla bitti ({0}).', m.subtype), true);
        // Ondalık ayırıcı dile göre: Türkçede virgül, İngilizcede nokta.
        const secs = (m.duration_ms / 1000).toFixed(m.duration_ms < 10000 ? 1 : 0);
        const took = m.duration_ms > 1500 ? (document.documentElement.lang === 'en' ? secs : secs.replace('.', ',')) + ' ' + T('sn') : '';
        const meta = [fmtClock(m.ts), took].filter(Boolean).join('  ·  ');
        if (meta) add(el('div', 'turnmeta', meta));
        if (!replay) setTyping(false);
      }
    }

    // Tur bitince o turda değişen dosyaların özeti; dosyaya tıklayınca farkı açılır.
    function turnCard() {
      const files = [...turnEdits];
      turnEdits = new Map();
      if (!files.length) return;
      const tot = files.reduce((a, [, d]) => ({ add: a.add + d.add, del: a.del + d.del }), { add: 0, del: 0 });
      const card = el('div', 'turncard');
      const head = el('div', 'tchead');
      head.append(el('span', '', T('{0} dosya değişti', files.length)), deltaNode(tot), el('span', 'grow'));
      // Geri al: bu turun dosya değişikliklerini Claude Code'un denetim noktasından eski haline döndürür.
      if (turnUuid && hooks.rewind) { const uuid = turnUuid; const b = btn('undo', T('Geri al'), () => hooks.rewind(uuid, b)); head.append(b); }
      card.append(head);
      const max = Math.max(1, ...files.map(([, d]) => d.add + d.del));
      for (const [file, d] of files.slice(0, 12)) {
        const row = btn('tcrow', null, () => { if (hooks.openFile) hooks.openFile(file); });
        row.title = file + '\n+' + d.add + ' −' + d.del;
        // Değişikliğin büyüklüğü: yeşil eklenen, kırmızı silinen satırlar.
        const bar = el('span', 'tcbar');
        const total = Math.max(1, d.add + d.del);
        const width = Math.max(10, Math.round(64 * total / max));
        const a = el('i', 'a'); a.style.width = Math.round(width * d.add / total) + 'px';
        const r = el('i', 'd'); r.style.width = Math.round(width * d.del / total) + 'px';
        bar.append(a, r);
        row.append(el('span', 'tcicon', '‹›'), el('span', 'tcname', file.split(/[\\/]/).pop()), bar);
        card.append(row);
      }
      if (files.length > 12) card.append(el('div', 'tnote', T('ve {0} dosya daha', files.length - 12)));
      add(card);
    }

    function setTyping(on, label, keep) {
      busy.set(on, label, keep);
      if (on) scrollDown();
    }

    // ---------- izin soruları ----------
    function permCard(p) {
      const card = el('div', 'perm');
      const answer = (ans) => { card.classList.add('sending'); hooks.answer(p.request_id, ans); };

      if (p.tool === 'AskUserQuestion' && Array.isArray(p.input.questions)) {
        card.classList.add('ask');
        const picks = new Map(); // soru -> Set(etiket) | serbest metin
        const send = btn('primary', T('Yanıtla'), () => {
          const answers = {};
          for (const q of p.input.questions) {
            const v = picks.get(q.question);
            answers[q.question] = v instanceof Set ? [...v].join(', ') : (v || '');
          }
          answer({ behavior: 'allow', updatedInput: { ...p.input, answers } });
        });
        const refresh = () => { send.disabled = p.input.questions.some((q) => { const v = picks.get(q.question); return !v || (v instanceof Set && !v.size); }); };
        for (const q of p.input.questions) {
          const qb = el('div', 'q');
          if (q.header) qb.append(el('div', 'qhead', q.header));
          qb.append(el('div', 'qtext', q.question));
          const opts = el('div', 'qopts');
          const other = el('input', 'qother');
          other.type = 'text'; other.placeholder = T('Başka bir yanıt yaz…'); other.setAttribute('aria-label', T('Başka bir yanıt'));
          for (const o of q.options || []) {
            const b = btn('qopt');
            b.append(el('b', '', o.label));
            if (o.description) b.append(el('small', '', o.description));
            b.setAttribute('aria-pressed', 'false');
            b.addEventListener('click', () => {
              let set = picks.get(q.question);
              if (!(set instanceof Set)) set = new Set();
              if (q.multiSelect) { if (set.has(o.label)) set.delete(o.label); else set.add(o.label); }
              else { set = new Set([o.label]); }
              picks.set(q.question, set);
              other.value = '';
              for (const x of opts.children) x.setAttribute('aria-pressed', String(set.has(x.firstChild.textContent)));
              refresh();
            });
            opts.append(b);
          }
          other.addEventListener('input', () => {
            if (other.value.trim()) { picks.set(q.question, other.value.trim()); for (const x of opts.children) x.setAttribute('aria-pressed', 'false'); }
            else picks.delete(q.question);
            refresh();
          });
          qb.append(opts, other);
          card.append(qb);
        }
        const row = el('div', 'pbtns');
        row.append(send, btn('ghost', T('Geç'), () => answer({ behavior: 'deny', message: 'Kullanıcı soruyu yanıtlamadan geçti.' })));
        card.append(row);
        refresh();
        return card;
      }

      const isPlan = p.tool === 'ExitPlanMode';
      card.append(el('div', 'ptitle', isPlan ? T('Claude bu planı uygulamak istiyor') : permTitle(p)));
      if (p.description && !isPlan) card.append(el('div', 'tnote', short(p.description, 300)));
      card.append(toolDetail(p.tool, p.input));
      const note = el('input', 'qother');
      note.type = 'text'; note.placeholder = isPlan ? T('Neyi değiştirsin? (reddederken)') : T('Reddederken Claude\'a not (isteğe bağlı)');
      note.setAttribute('aria-label', T('Reddetme notu'));
      const row = el('div', 'pbtns');
      const allow = btn('primary', isPlan ? T('Planı onayla') : T('İzin ver'), () => answer({ behavior: 'allow' }));
      allow.append(el('kbd', '', 'Enter'));
      row.append(allow);
      // Yazı kutusu boşken Enter izin verir, Esc reddeder (composer.js).
      card.allow = () => answer({ behavior: 'allow' });
      card.deny = () => answer({ behavior: 'deny', message: note.value.trim() || undefined });
      card.born = Date.now();
      if (p.suggestions && p.suggestions.length && !isPlan) row.append(btn('ghost', T('Hep izin ver'), () => answer({ behavior: 'allow', always: true })));
      const deny = btn('ghost deny', isPlan ? T('Düzeltme iste') : T('Reddet'), () => answer({ behavior: 'deny', message: note.value.trim() || undefined }));
      deny.append(el('kbd', '', 'Esc'));
      row.append(deny);
      card.append(note, row);
      return card;
    }

    // Aracın ne yapmak istediğini düz bir cümleyle söyler.
    function permTitle(p) {
      const i = p.input || {};
      const file = String(i.file_path || i.notebook_path || '').split(/[\\/]/).pop();
      if (p.tool === 'Bash' || p.tool === 'PowerShell') return T('Claude bir komut çalıştırmak istiyor');
      if (p.tool === 'Write') return T('Claude {0} dosyasını yazmak istiyor', file);
      if (EDIT_TOOLS.test(p.tool)) return T('Claude {0} dosyasını düzenlemek istiyor', file);
      if (p.tool === 'Read') return T('Claude {0} dosyasını okumak istiyor', file);
      if (p.tool === 'WebFetch') return T('Claude bir web sayfasını okumak istiyor');
      if (p.tool === 'WebSearch') return T('Claude web\'de arama yapmak istiyor');
      return T('Claude izin istiyor: {0}', toolName(p.tool));
    }
    // Klavyeden yanıt: en yeni izin kartına izin verir ya da reddeder. Kart yeni çıktıysa (yanlışlıkla basmaya karşı) yok sayılır.
    function permKey(kind) {
      const card = [...perms.values()].reverse().find((c) => c.allow && !c.classList.contains('sending'));
      if (!card || Date.now() - card.born < 600) return false;
      if (kind === 'allow') card.allow(); else card.deny();
      return true;
    }

    function addPerm(p) {
      if (perms.has(p.request_id)) return;
      endLive();
      const card = permCard(p);
      perms.set(p.request_id, card);
      add(card, true);
      setTyping(false, null, true);
      scrollDown(true);
    }
    function removePerm(requestId) {
      const card = perms.get(requestId);
      if (!card) return;
      perms.delete(requestId);
      card.remove();
    }

    function clear() {
      endLive();
      tools.clear(); perms.clear(); group = null; turnEdits = new Map(); older = []; moreBtn = null; insertAt = null;
      inner.textContent = '';
      inner.append(typing);
      setTyping(false);
      empty = null;
      showEmpty();
    }

    // Geçmişin yalnız son bölümü çizilir; daha eskiler üstteki düğmeyle parça parça eklenir (uzun sohbetlerde hız için).
    const PAGE = 150;
    const cutAt = (list) => { let from = Math.max(0, list.length - PAGE); while (from > 0 && list[from].type !== 'ikili_user') from--; return from; };
    function syncMore() {
      if (!older.length) { if (moreBtn) { moreBtn.remove(); moreBtn = null; } return; }
      if (!moreBtn) { moreBtn = btn('olderbtn', null, showOlder); inner.insertBefore(moreBtn, inner.firstChild); }
      moreBtn.textContent = T('Daha eski iletileri göster ({0})', older.filter((m) => m.type === 'ikili_user').length);
    }
    function showOlder() {
      if (!older.length || !moreBtn) return;
      const from = cutAt(older);
      const chunk = older.slice(from); older = older.slice(0, from);
      // Süren turun durumu saklanır; eski bölüm kendi durumuyla, düğmenin hemen altına çizilir.
      const saved = { group, turnEdits, turnUuid, live };
      group = null; turnEdits = new Map(); turnUuid = null; live = null;
      const had = new Set(tools.keys());
      const before = scroller.scrollHeight; const top = scroller.scrollTop;
      insertAt = moreBtn.nextSibling || typing;
      for (const m of chunk) handle(m, true);
      for (const [id, t] of tools) if (!had.has(id) && t.st.classList.contains('run')) { t.st.className = 'tstatus idle'; if (t.asked) t.asked.show(new Map(), true); }
      insertAt = null;
      ({ group, turnEdits, turnUuid, live } = saved);
      syncMore();
      scroller.scrollTop = top + (scroller.scrollHeight - before); // görünen yer kaymasın
    }
    function loadHistory(entries) {
      const from = cutAt(entries);
      older = entries.slice(0, from);
      for (const m of entries.slice(from)) handle(m, true);
      settleTools();
      syncMore();
      scrollDown(true);
    }

    function note(text, isError) { add(el('div', 'divider' + (isError ? ' bad' : ''), text)); scrollDown(); }
    function addNode(node) { endLive(); add(node); setTyping(false, null, true); scrollDown(true); }

    return { addUser, handle, addPerm, removePerm, clear, loadHistory, setTyping, note, addNode, hasPerms: () => perms.size > 0, scrollDown, permKey };
  };
})();
