'use strict';
/* global renderMd, ikili */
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
  const toolName = (n) => TOOL_NAMES[n] || String(n || '').replace(/^mcp__/, '').replace(/__/g, ' › ');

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
      case 'TodoWrite': return Array.isArray(i.todos) ? `${i.todos.length} madde` : '';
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
      for (const t of i.todos) { const li = el('li', t.status || '', t.content || ''); ul.append(li); }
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
    const typing = el('div', 'typing'); typing.hidden = true;
    typing.append(el('span', 'dots'), el('span', 'tlabel', 'Claude çalışıyor…'));
    const tools = new Map();  // tool_use_id -> { card, statusEl, body }
    const perms = new Map();  // request_id -> kart
    let live = null;          // akan metin: { node, text, raf }
    let empty = null;

    const nearBottom = () => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 140;
    const scrollDown = (force) => { if (force || nearBottom()) scroller.scrollTop = scroller.scrollHeight; };
    function add(node) {
      const stick = nearBottom();
      if (empty) { empty.remove(); empty = null; }
      inner.insertBefore(node, typing.parentNode === inner ? typing : null);
      if (stick) scroller.scrollTop = scroller.scrollHeight;
      return node;
    }
    function showEmpty() {
      if (inner.children.length > (typing.parentNode === inner ? 1 : 0)) return;
      empty = el('div', 'chat-empty');
      empty.append(el('h2', '', hooks.emptyTitle ? hooks.emptyTitle() : 'Nasıl yardımcı olabilirim?'), el('p', '', hooks.emptyText ? hooks.emptyText() : ''));
      inner.insertBefore(empty, inner.firstChild);
    }
    inner.append(typing);
    showEmpty();

    function addUser(text, files) {
      const row = el('div', 'msg user');
      const bubble = el('div', 'bubble');
      const imgs = (files || []).filter((f) => /\.png$/i.test(f));
      const others = (files || []).filter((f) => !/\.png$/i.test(f));
      if (imgs.length) {
        const strip = el('div', 'thumbs');
        for (const f of imgs) { const im = el('img'); im.src = ikili.tmpUrl(f); im.alt = 'Ek görsel'; im.loading = 'lazy'; strip.append(im); }
        bubble.append(strip);
      }
      if (text) bubble.append(el('div', 'utext', text));
      for (const f of others) bubble.append(el('div', 'ufile', f.split(/[\\/]/).pop()));
      row.append(bubble);
      add(row);
      scrollDown(true);
    }

    function addText(text, isError, authFailed) {
      const row = el('div', 'msg asst' + (isError ? ' err' : ''));
      const md = el('div', 'md');
      md.append(renderMd(text));
      row.append(md);
      if (authFailed && hooks.login) {
        const b = btn('primary', 'Giriş yap', () => hooks.login());
        b.style.marginTop = '10px';
        row.append(b);
      }
      return add(row);
    }

    function endLive(finalText) {
      if (!live) return false;
      cancelAnimationFrame(live.raf);
      const text = finalText != null ? finalText : live.text;
      live.node.textContent = '';
      if (text.trim()) { live.node.append(renderMd(text)); live.node.parentNode.classList.remove('streaming'); }
      else live.node.parentNode.remove();
      live = null;
      return true;
    }

    function addTool(id, name, input) {
      if (tools.has(id)) return;
      if (hooks.onTask && /^(Task|Agent)$/.test(name)) hooks.onTask(id, toolSummary(name, input) || 'Alt ajan', input);
      if (hooks.onFile && /^(Write|Edit|MultiEdit|NotebookEdit)$/.test(name) && input && (input.file_path || input.notebook_path)) hooks.onFile(input.file_path || input.notebook_path);
      const card = el('div', 'tool');
      const head = btn('tool-head');
      const st = el('span', 'tstatus run');
      head.append(st, el('span', 'tname', toolName(name)), el('span', 'tsum', toolSummary(name, input)), el('span', 'chev', '›'));
      const body = el('div', 'tool-body'); body.hidden = true;
      body.append(toolDetail(name, input));
      head.addEventListener('click', () => { body.hidden = !body.hidden; card.classList.toggle('open', !body.hidden); });
      card.append(head, body);
      tools.set(id, { card, st, body });
      add(card);
    }

    function setToolResult(id, content, isError) {
      const t = tools.get(id);
      if (!t) return;
      if (hooks.onTaskDone) hooks.onTaskDone(id, !!isError);
      t.st.className = 'tstatus ' + (isError ? 'bad' : 'ok');
      if (content) {
        const pre = el('pre', 'tresult' + (isError ? ' bad' : ''));
        pre.textContent = content;
        t.body.append(el('div', 'tnote', isError ? 'Hata' : 'Sonuç'), pre);
      }
    }

    function handle(m, replay) {
      if (m.type === 'ikili_user') { addUser(m.text, m.files); return; }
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
        } else if (e.type === 'content_block_delta' && e.delta) {
          if (e.delta.type === 'text_delta' && live) {
            live.text += e.delta.text;
            const cur = live;
            cancelAnimationFrame(cur.raf);
            cur.raf = requestAnimationFrame(() => {
              const stick = nearBottom();
              cur.node.textContent = '';
              cur.node.append(renderMd(cur.text));
              if (stick) scroller.scrollTop = scroller.scrollHeight;
            });
          } else if (e.delta.type === 'thinking_delta') setTyping(true, 'Düşünüyor…');
        }
        return;
      }
      if (m.type === 'assistant') {
        const msg = m.message || {};
        const isError = !!m.error || !!m.is_api_error_message;
        for (const b of msg.content || []) {
          if (b.type === 'text') {
            if (!b.text || !b.text.trim()) { endLive(''); continue; }
            if (isError) { endLive(); addText(b.text, true, m.error === 'authentication_failed'); }
            else if (!endLive(b.text)) addText(b.text);
          } else if (b.type === 'tool_use') {
            endLive();
            addTool(b.id, b.name, b.input);
            if (!replay) setTyping(true, toolName(b.name) + ' çalışıyor…');
          } else if (b.type === 'thinking' && b.thinking && b.thinking.trim()) {
            const d = el('details', 'think');
            d.append(el('summary', '', 'Düşünce'), el('div', 'thinktext', b.thinking));
            add(d);
          }
        }
        return;
      }
      if (m.type === 'user') {
        for (const b of (m.message && m.message.content) || []) {
          if (b.type === 'tool_result') setToolResult(b.tool_use_id, typeof b.content === 'string' ? b.content : '', b.is_error);
        }
        if (!replay) setTyping(true, 'Claude çalışıyor…');
        return;
      }
      if (m.type === 'system') {
        if (m.subtype === 'compact_boundary') add(el('div', 'divider', 'Bağlam sıkıştırıldı'));
        else if (m.subtype === 'status' && m.status === 'requesting' && !replay) setTyping(true, 'Claude çalışıyor…');
        return;
      }
      if (m.type === 'result') {
        endLive();
        for (const t of tools.values()) if (t.st.classList.contains('run')) t.st.className = 'tstatus idle';
        if (hooks.onTurnEnd) hooks.onTurnEnd(!!replay);
        if (m.subtype && m.subtype !== 'success' && m.is_error) addText(m.result || 'Tur bir hatayla bitti (' + m.subtype + ').', true);
        if (m.duration_ms > 1500) add(el('div', 'turnmeta', (m.duration_ms / 1000).toFixed(m.duration_ms < 10000 ? 1 : 0).replace('.', ',') + ' sn'));
        if (!replay) setTyping(false);
      }
    }

    function setTyping(on, label) {
      typing.hidden = !on;
      if (label) typing.querySelector('.tlabel').textContent = label;
      if (on) scrollDown();
    }

    // ---------- izin soruları ----------
    function permCard(p) {
      const card = el('div', 'perm');
      const answer = (ans) => { card.classList.add('sending'); hooks.answer(p.request_id, ans); };

      if (p.tool === 'AskUserQuestion' && Array.isArray(p.input.questions)) {
        card.classList.add('ask');
        const picks = new Map(); // soru -> Set(etiket) | serbest metin
        const send = btn('primary', 'Yanıtla', () => {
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
          other.type = 'text'; other.placeholder = 'Başka bir yanıt yaz…'; other.setAttribute('aria-label', 'Başka bir yanıt');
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
        row.append(send, btn('ghost', 'Geç', () => answer({ behavior: 'deny', message: 'Kullanıcı soruyu yanıtlamadan geçti.' })));
        card.append(row);
        refresh();
        return card;
      }

      const isPlan = p.tool === 'ExitPlanMode';
      card.append(el('div', 'ptitle', isPlan ? 'Claude bu planı uygulamak istiyor' : `Claude izin istiyor: ${toolName(p.tool)}`));
      if (p.description && !isPlan) card.append(el('div', 'tnote', short(p.description, 300)));
      card.append(toolDetail(p.tool, p.input));
      const note = el('input', 'qother');
      note.type = 'text'; note.placeholder = isPlan ? 'Neyi değiştirsin? (reddederken)' : 'Reddederken Claude\'a not (isteğe bağlı)';
      note.setAttribute('aria-label', 'Reddetme notu');
      const row = el('div', 'pbtns');
      row.append(btn('primary', isPlan ? 'Planı onayla' : 'İzin ver', () => answer({ behavior: 'allow' })));
      if (p.suggestions && p.suggestions.length && !isPlan) row.append(btn('ghost', 'Hep izin ver', () => answer({ behavior: 'allow', always: true })));
      row.append(btn('ghost deny', isPlan ? 'Düzeltme iste' : 'Reddet', () => answer({ behavior: 'deny', message: note.value.trim() || undefined })));
      card.append(note, row);
      return card;
    }

    function addPerm(p) {
      if (perms.has(p.request_id)) return;
      endLive();
      const card = permCard(p);
      perms.set(p.request_id, card);
      add(card);
      setTyping(false);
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
      tools.clear(); perms.clear();
      inner.textContent = '';
      inner.append(typing);
      typing.hidden = true;
      empty = null;
      showEmpty();
    }

    function loadHistory(entries) {
      for (const m of entries) handle(m, true);
      for (const t of tools.values()) if (t.st.classList.contains('run')) t.st.className = 'tstatus idle';
      scrollDown(true);
    }

    function note(text, isError) { add(el('div', 'divider' + (isError ? ' bad' : ''), text)); scrollDown(); }

    return { addUser, handle, addPerm, removePerm, clear, loadHistory, setTyping, note, hasPerms: () => perms.size > 0, scrollDown };
  };
})();
