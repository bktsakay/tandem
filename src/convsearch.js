'use strict';
// Sohbet kayıtlarının içinde arama: hesabın bu bilgisayardaki Claude Code sohbetlerinde, senin iletilerinde ve
// Claude'un yanıtlarında geçen metni bulur. Kayıtlar çok büyük olabildiği için satır satır okunur, en yeni
// sohbetten başlanır ve süre sınırı dolunca arama yarıda kesilir (sonuç "kısmi" işaretlenir).
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const project = require('./project');

const fold = (t) => t.replace(/[İIı]/g, 'i').toLowerCase();
const textOf = (o) => {
  const c = o.message && o.message.content;
  if (typeof c === 'string') return c;
  if (!Array.isArray(c)) return '';
  return c.filter((b) => b.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('\n');
};

// Tek kayıtta arar; ilk eşleşmenin çevresini (snippet) ve eşleşme sayısını döndürür.
function searchFile(file, needle, deadline) {
  return new Promise((resolve) => {
    let hits = 0; let snippet = ''; let role = '';
    const stream = fs.createReadStream(file, { encoding: 'utf8', highWaterMark: 1024 * 1024 });
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
    const done = () => { rl.close(); stream.destroy(); resolve(hits ? { hits, snippet, role } : null); };
    rl.on('line', (line) => {
      if (Date.now() > deadline) { done(); return; }
      // Önce ham satırda hızlı eleme; yalnız ileti satırları ayrıştırılır.
      if (line.length > 4 * 1024 * 1024 || (!line.includes('"type":"user"') && !line.includes('"type":"assistant"'))) return;
      if (!fold(line).includes(needle)) return;
      let o; try { o = JSON.parse(line); } catch { return; }
      if (o.isSidechain || o.isMeta) return;
      const text = textOf(o);
      const at = fold(text).indexOf(needle);
      if (at === -1) return;
      hits++;
      if (!snippet) {
        const from = Math.max(0, at - 60);
        snippet = (from ? '…' : '') + text.slice(from, at + needle.length + 100).replace(/\s+/g, ' ').trim() + (at + needle.length + 100 < text.length ? '…' : '');
        role = o.type;
      }
      if (hits >= 20) done();
    });
    rl.on('close', () => resolve(hits ? { hits, snippet, role } : null));
    stream.on('error', () => resolve(null));
  });
}

// items: listAllConversations çıktısındaki sohbetler (aranacak olanlar). En yeni önce.
async function searchConversations(configDir, items, query, budgetMs = 12000) {
  const needle = fold(String(query || '').trim());
  if (needle.length < 2) return { ok: true, results: [], partial: false };
  const deadline = Date.now() + budgetMs;
  const results = [];
  let scanned = 0;
  for (const c of items) {
    if (Date.now() > deadline || results.length >= 60) break;
    const r = await searchFile(project.recordFile(configDir, c.cwd, c.id), needle, deadline);
    scanned++;
    if (r) results.push({ id: c.id, cwd: c.cwd, title: c.title, mtime: c.mtime, exists: c.exists, own: c.own, openSid: c.openSid || null, openElsewhere: c.openElsewhere || null, starred: !!c.starred, hits: r.hits, snippet: r.snippet, role: r.role });
  }
  return { ok: true, results, partial: scanned < items.length, scanned, total: items.length };
}

module.exports = { searchConversations, baseName: (p) => path.basename(p) };
