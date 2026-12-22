'use strict';
/* global A, $, el, T, toast, locale, ikili, showDetail, baseName */
// Bağlam dökümü: sağ paneldeki "Bağlam" satırına tıklayınca açılır. Bağlam penceresinin neyle dolduğunu
// (sistem istemi, araçlar, bellek dosyaları, beceriler, iletiler) Claude Code'un kendi verisiyle gösterir.

const CTX_NAMES = {
  'System prompt': 'Sistem istemi', 'System tools': 'Sistem araçları', 'System tools (deferred)': 'Sistem araçları (ertelenmiş)',
  'MCP tools': 'Bağdaştırıcı araçları', 'MCP tools (deferred)': 'Bağdaştırıcı araçları (ertelenmiş)', 'Memory files': 'Bellek ve talimat dosyaları',
  'Skills': 'Beceriler', 'Custom agents': 'Özel ajanlar', 'Messages': 'İletiler', 'Autocompact buffer': 'Otomatik sıkıştırma payı', 'Free space': 'Boş alan',
};
const CTX_COLORS = ['#d97757', '#5b9fe6', '#55c57a', '#c59bef', '#e0bd6c', '#4fc3c7', '#e58fb1', '#9aa5b1'];
const ctxName = (n) => (CTX_NAMES[n] ? T(CTX_NAMES[n]) : n);
const ctxNum = (n) => Math.round(n || 0).toLocaleString(locale());

async function openContext() {
  const s = A.sess.get(A.activeSid);
  if (!s) return;
  const box = showDetail(T('Bağlam'), false);
  A.detail = { context: true };
  box.append(el('div', 'dnote', T('Yükleniyor…')));
  const r = await ikili.context(s.sid).catch(() => null);
  if (!A.detail || !A.detail.context) return;
  box.textContent = '';
  if (!r || !r.ok) { box.append(el('div', 'dnote bad', (r && r.error) || T('Bağlam bilgisi alınamadı. Claude bu oturumda henüz açılmamış olabilir.'))); return; }
  s.ctxUse = r;
  const max = r.max || 1;
  const cats = (r.categories || []).filter((c) => c.tokens > 0);
  const deferred = (c) => /deferred/i.test(c.name);
  const free = (c) => c.name === 'Free space';
  const used = cats.filter((c) => !free(c) && !deferred(c));

  // Özet ve yığılmış çubuk.
  const head = el('div', 'cxhead');
  head.append(el('b', '', pct(r.percentage)), el('span', '', T('{0} / {1} belirteç dolu', ctxNum(r.total), ctxNum(max))));
  box.append(head);
  const bar = el('div', 'cxbar');
  used.forEach((c, i) => {
    const seg = el('span');
    seg.style.width = Math.max(0.4, (c.tokens / max) * 100) + '%';
    seg.style.background = c.name === 'Autocompact buffer' ? 'var(--faint)' : CTX_COLORS[i % CTX_COLORS.length];
    seg.title = `${ctxName(c.name)}: ${ctxNum(c.tokens)}`;
    bar.append(seg);
  });
  box.append(bar);
  if (r.model) box.append(el('div', 'cxsub', r.model + (r.autoCompact ? ' · ' + T('otomatik sıkıştırma açık') : '')));

  // Kategoriler.
  const list = el('div', 'cxlist');
  const row = (color, name, tokens, dim) => {
    const x = el('div', 'cxrow' + (dim ? ' dim' : ''));
    const dot = el('span', 'cxdot'); if (color) dot.style.background = color; else dot.classList.add('none');
    x.append(dot, el('span', 'cxname', name), el('span', 'cxtok', ctxNum(tokens)), el('span', 'cxpct', pct(((tokens / max) * 100).toFixed(tokens / max < 0.1 ? 1 : 0).replace('.', locale() === 'tr-TR' ? ',' : '.'))));
    return x;
  };
  used.forEach((c, i) => list.append(row(c.name === 'Autocompact buffer' ? 'var(--faint)' : CTX_COLORS[i % CTX_COLORS.length], ctxName(c.name), c.tokens)));
  for (const c of cats.filter(free)) list.append(row(null, ctxName(c.name), c.tokens, true));
  const def = cats.filter(deferred);
  if (def.length) {
    list.append(el('div', 'cxnote', T('Ertelenmiş araçlar gerektiğinde yüklenir; şu an bağlamda yer tutmaz.')));
    for (const c of def) list.append(row(null, ctxName(c.name), c.tokens, true));
  }
  box.append(list);

  // Ayrıntı bölümleri.
  const section = (title, items) => {
    if (!items.length) return;
    box.append(el('h3', 'cxh', title));
    const l = el('div', 'cxlist');
    for (const [name, tokens, tip] of items) { const x = row(null, name, tokens); if (tip) x.title = tip; x.querySelector('.cxdot').remove(); l.append(x); }
    box.append(l);
  };
  const m = r.messages || {};
  section(T('İletiler'), [
    [T('Senin iletilerin'), m.userMessageTokens], [T('Claude\'un yanıtları'), m.assistantMessageTokens], [T('Araç çağrıları'), m.toolCallTokens],
    [T('Araç sonuçları'), m.toolResultTokens], [T('Ekler'), m.attachmentTokens],
  ].filter((x) => x[1] > 0));
  section(T('Bellek ve talimat dosyaları'), (r.memoryFiles || []).map((f) => [baseName(f.path) + (f.type ? ' · ' + f.type : ''), f.tokens, f.path]));
  section(T('Bağdaştırıcı araçları'), (r.mcpTools || []).slice().sort((a, b) => b.tokens - a.tokens).slice(0, 25).map((t) => [(t.serverName ? t.serverName + ' › ' : '') + t.name, t.tokens]));
  section(T('Beceriler'), (r.skills || []).slice().sort((a, b) => b.tokens - a.tokens).slice(0, 25).map((k) => [k.name, k.tokens, k.source || '']));
  section(T('Özel ajanlar'), (r.agents || []).map((a) => [a.agentType || a.name || '', a.tokens]));
  box.append(el('div', 'cxnote', T('Bağlam dolmaya yaklaşınca Claude Code eski iletileri kendiliğinden özetler. Kutuya /compact yazarak elle de sıkıştırabilirsin.')));
}
