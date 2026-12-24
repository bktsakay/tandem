'use strict';
// Küçük ve güvenli bir Markdown çizici: yalnız DOM düğümleri üretir (innerHTML yok).
// Destek: başlık, paragraf, kalın/italik, satır içi kod, kod bloğu, liste,
// alıntı, tablo, yatay çizgi, bağlantı, görsel.
(() => {
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };

  const INLINE = /(`+)([\s\S]+?)\1|\*\*([\s\S]+?)\*\*|__([\s\S]+?)__|\*([^\s*][\s\S]*?)\*|\b_([^\s_][\s\S]*?)_\b|~~([\s\S]+?)~~|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>)\]]+[^\s<>)\].,;:!?])|!\[([^\]\n]*)\]\((<[^>\n]+>|[^()\n]*(?:\([^()\n]*\)[^()\n]*)*)\)/g;

  // Görsel: ![açıklama](yol). Yerel dosyayı çağıran taraf çizer (sohbet görünümü saklanan kopyayı gösterir).
  // Uzak adresteki görsel kendiliğinden yüklenmez, bağlantı olarak kalır: yüklemek, adresin içine
  // gömülmüş bilgiyi kullanıcı görmeden dışarı gönderirdi.
  let drawImage = null;
  function imageNode(alt, raw) {
    const src = String(raw).trim().replace(/\s+"[^"]*"$/, '').replace(/^<|>$/g, '').trim();
    if (/^https?:\/\//i.test(src)) {
      const a = el('a', 'imglink', alt || src);
      a.href = src; a.dataset.ext = '1';
      return a;
    }
    return (drawImage && drawImage(src, alt)) || el('span', 'imgmiss', alt || src);
  }

  function inline(text, parent) {
    let last = 0;
    let m;
    const re = new RegExp(INLINE.source, 'g'); // iç içe çağrılar birbirinin konumunu bozmasın
    while ((m = re.exec(text))) {
      if (m.index > last) parent.append(text.slice(last, m.index));
      if (m[1]) parent.append(el('code', 'ic', m[2]));
      else if (m[3] != null || m[4] != null) { const b = el('strong'); inline(m[3] != null ? m[3] : m[4], b); parent.append(b); }
      else if (m[5] != null || m[6] != null) { const i = el('em'); inline(m[5] != null ? m[5] : m[6], i); parent.append(i); }
      else if (m[7] != null) { const s = el('s'); inline(m[7], s); parent.append(s); }
      else if (m[12] != null) parent.append(imageNode(m[11], m[12]));
      else {
        const a = el('a', '', m[8] != null ? m[8] : m[10]);
        a.href = m[9] || m[10];
        a.dataset.ext = '1';
        parent.append(a);
      }
      last = m.index + m[0].length;
    }
    if (last < text.length) parent.append(text.slice(last));
  }

  function codeBlock(lang, code) {
    const wrap = el('div', 'codeblock');
    const head = el('div', 'codehead');
    head.append(el('span', '', lang || 'kod'));
    const copy = el('button', 'copy', T('Kopyala'));
    copy.type = 'button';
    copy.addEventListener('click', () => {
      navigator.clipboard.writeText(code).then(() => { copy.textContent = T('Kopyalandı'); setTimeout(() => { copy.textContent = T('Kopyala'); }, 1400); });
    });
    head.append(copy);
    const pre = el('pre');
    const body = el('code');
    highlightCode(body, code, lang);
    pre.append(body);
    wrap.append(head, pre);
    return wrap;
  }

  const isTableSep = (l) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);
  const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

  function render(src) {
    const root = document.createDocumentFragment();
    const lines = String(src || '').replace(/\r\n?/g, '\n').split('\n');
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (!line.trim()) { i++; continue; }

      const fence = /^\s*(```+|~~~+)\s*([\w+#.-]*)\s*$/.exec(line);
      if (fence) {
        const buf = [];
        i++;
        while (i < lines.length && !new RegExp('^\\s*' + fence[1][0] + '{' + fence[1].length + ',}\\s*$').test(lines[i])) buf.push(lines[i++]);
        i++; // kapanış (akış sırasında henüz gelmemiş olabilir)
        root.append(codeBlock(fence[2], buf.join('\n')));
        continue;
      }

      const h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
      if (h) { const n = el('h' + Math.min(4, h[1].length)); inline(h[2], n); root.append(n); i++; continue; }

      if (/^\s*([-*_])\s*(\1\s*){2,}$/.test(line)) { root.append(el('hr')); i++; continue; }

      if (/^\s*>/.test(line)) {
        const buf = [];
        while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ''));
        const q = el('blockquote');
        q.append(render(buf.join('\n')));
        root.append(q);
        continue;
      }

      if (line.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) {
        const table = el('table');
        const thead = el('thead'); const tr = el('tr');
        for (const c of cells(line)) { const th = el('th'); inline(c, th); tr.append(th); }
        thead.append(tr); table.append(thead);
        const tbody = el('tbody');
        i += 2;
        while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
          const r = el('tr');
          for (const c of cells(lines[i])) { const td = el('td'); inline(c, td); r.append(td); }
          tbody.append(r); i++;
        }
        table.append(tbody);
        const wrap = el('div', 'tablewrap'); wrap.append(table);
        root.append(wrap);
        continue;
      }

      const li = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(line);
      if (li) {
        const ordered = /\d/.test(li[2]);
        const list = el(ordered ? 'ol' : 'ul');
        const base = li[1].length;
        while (i < lines.length) {
          const m = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(lines[i]);
          if (!m || m[1].length < base) break;
          if (m[1].length > base) { // iç içe liste: son maddeye ekle
            const sub = [];
            while (i < lines.length && (/^\s*$/.test(lines[i]) ? false : (lines[i].match(/^\s*/)[0].length > base))) sub.push(lines[i++].slice(base + 2));
            if (list.lastChild) list.lastChild.append(render(sub.join('\n')));
            continue;
          }
          const item = el('li');
          let text = m[3];
          i++;
          while (i < lines.length && lines[i].trim() && !/^(\s*)([-*+]|\d+[.)])\s+/.test(lines[i]) && !/^\s*(```|~~~|#{1,6}\s|>)/.test(lines[i])) text += '\n' + lines[i++].trim();
          const box = /^\[([ xX])\]\s+/.exec(text);
          if (box) { item.className = 'task'; item.append(el('span', 'box' + (box[1] === ' ' ? '' : ' on'), box[1] === ' ' ? '' : '✓')); text = text.slice(box[0].length); }
          inline(text, item);
          list.append(item);
        }
        root.append(list);
        continue;
      }

      const buf = [line];
      i++;
      while (i < lines.length && lines[i].trim() && !/^\s*(```|~~~|#{1,6}\s|>|([-*+]|\d+[.)])\s)/.test(lines[i]) && !(lines[i].includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1]))) buf.push(lines[i++]);
      const p = el('p');
      buf.forEach((l, k) => { if (k) p.append(el('br')); inline(l, p); });
      root.append(p);
    }
    return root;
  }

  // image(src, alt): yerel görsel için düğüm döndürür (yoksa yalnız açıklama yazılır).
  window.renderMd = (src, image) => {
    const prev = drawImage;
    drawImage = image || null;
    try { return render(src); } finally { drawImage = prev; }
  };
})();
