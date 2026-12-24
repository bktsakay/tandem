'use strict';
// Sohbette gösterilen görseller. Claude bir görseli iki yoldan gönderir:
//  1) Yanıtına Markdown görseli koyar: ![açıklama](dosya yolu)
//  2) Bir aracın sonucu görsel içerir (ör. Read ile okunan resim, ekran görüntüsü)
// İkisinde de görselin bir kopyası oturumun klasörüne alınır; arayüz yalnız bu
// kopyaları ister. Böylece sohbet, asıl dosya sonradan silinse ya da değişse de
// gönderildiği andaki görseli gösterir ve arayüz diskteki başka dosyalara erişemez.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const TYPES = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml' };
const MAX_FILE = 30 * 1024 * 1024;    // tek görsel
const MAX_PER_MESSAGE = 12;           // bir iletide gösterilen görsel sayısı
const MAX_RESULT_TEXT = 12000;
const NAME = /^[0-9a-f]{40}\.(png|jpg|gif|webp|bmp|svg)$/;
const SID = /^[A-Za-z0-9_-]{1,64}$/;

// İçeriğe bakarak türü bulur (uzantıya güvenilmez).
function sniff(b) {
  if (!b || b.length < 4) return null;
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return 'gif';
  if (b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  if (b[0] === 0x42 && b[1] === 0x4d && b.length > 26) return 'bmp';
  const head = b.toString('utf8', 0, Math.min(b.length, 2048)).replace(/^\uFEFF/, '').trimStart();
  if (head.startsWith('<') && /<svg[\s>]/i.test(head)) return 'svg';
  return null;
}

// Yanıttaki Markdown görselleri: ![açıklama](yol) — yol boşluk ve bir düzey parantez içerebilir.
const MD_IMAGE = /!\[[^\]\n]*\]\((<[^>\n]+>|[^()\n]*(?:\([^()\n]*\)[^()\n]*)*)\)/g;
const cleanSrc = (raw) => String(raw).trim().replace(/\s+"[^"]*"$/, '').replace(/^<|>$/g, '').trim();
function imageSources(text) {
  const out = [];
  let m;
  const re = new RegExp(MD_IMAGE.source, 'g');
  while ((m = re.exec(String(text || '')))) { const s = cleanSrc(m[1]); if (s && !out.includes(s)) out.push(s); }
  return out;
}

// Yanıtta yazılan yolu diskteki dosyaya çevirir. Uzak adresler ve ağ yolları (\\sunucu\…) açılmaz:
// yanıt metni dışarıdan etkilenmiş olabilir ve bir ağ yoluna dokunmak bile bilgi sızdırır.
function resolveLocal(cwd, src) {
  let p = String(src || '');
  if (!p || p.length > 1024 || /[\0\r\n]/.test(p)) return null;
  if (/^file:\/\//i.test(p)) { // yalnız bu bilgisayar: file:///C:/… (başka sunucu adı geçen adres açılmaz)
    try { p = decodeURIComponent(p.replace(/^file:\/\/(localhost)?/i, '')); } catch { return null; }
    if (!p.startsWith('/')) return null;
    if (/^\/[a-zA-Z]:/.test(p)) p = p.slice(1);
  }
  else if (/^[a-z][a-z0-9+.-]+:/i.test(p) && !/^[a-zA-Z]:[\\/]/.test(p)) return null; // http:, data: …
  if (p === '~' || /^~[\\/]/.test(p)) p = path.join(os.homedir(), p.slice(1));
  if (process.platform === 'win32') { const g = /^\/([a-zA-Z])\/(.*)$/.exec(p); if (g) p = g[1] + ':\\' + g[2]; } // Git Bash yolu: /c/…
  if (/^[\\/]{2}/.test(p)) return null;
  const full = path.resolve(cwd || '.', p);
  if (/^[\\/]{2}/.test(full)) return null;
  return full;
}

function create(dataDir) {
  const root = path.join(dataDir, 'gorseller');
  const dirOf = (sid) => (SID.test(String(sid || '')) ? path.join(root, sid) : null);

  // Baytları oturumun klasörüne yazar; ad içeriğin özetidir (aynı görsel bir kez saklanır).
  function put(sid, buf, allowSvg) {
    const dir = dirOf(sid);
    if (!dir || !buf || !buf.length || buf.length > MAX_FILE) return null;
    const ext = sniff(buf);
    if (!ext || (ext === 'svg' && !allowSvg)) return null;
    const name = crypto.createHash('sha1').update(buf).digest('hex') + '.' + ext;
    try {
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, name);
      if (!fs.existsSync(file)) fs.writeFileSync(file, buf);
      return name;
    } catch { return null; }
  }

  // Yanıt iletisindeki yerel görsellerin kopyasını alır; iletiye yol -> { f: saklanan ad, p: tam yol } eşlemesi ekler.
  function attach(sid, cwd, m) {
    if (!m || m.type !== 'assistant' || !m.message || !Array.isArray(m.message.content)) return m;
    const map = {};
    let n = 0;
    for (const b of m.message.content) {
      if (b.type !== 'text' || !b.text || !b.text.includes('](')) continue;
      for (const src of imageSources(b.text)) {
        if (n >= MAX_PER_MESSAGE) break;
        const full = resolveLocal(cwd, src);
        if (!full) continue;
        let buf;
        try { const st = fs.statSync(full); if (!st.isFile() || st.size > MAX_FILE) continue; buf = fs.readFileSync(full); } catch { continue; }
        const name = put(sid, buf, true);
        if (name) { map[src] = { f: name, p: full }; n++; }
      }
    }
    return n ? { ...m, ikili_imgs: map } : m;
  }

  // Araç sonuçlarını arayüz ve geçmiş için kısaltır; sonuçtaki görseller saklanır ve adlarıyla anılır.
  function slim(m, sid) {
    if (m.type !== 'user' || !m.message || !Array.isArray(m.message.content)) return m;
    const cut = (s) => (s.length > MAX_RESULT_TEXT ? s.slice(0, MAX_RESULT_TEXT) + `\n… (${s.length - MAX_RESULT_TEXT} karakter daha)` : s);
    const content = m.message.content.map((b) => {
      if (b.type !== 'tool_result') return b.type === 'image' ? { type: 'text', text: '[görsel]' } : b;
      let c = b.content;
      const images = [];
      if (typeof c === 'string') c = cut(c);
      else if (Array.isArray(c)) {
        const parts = [];
        for (const x of c) {
          if (x.type === 'text') { parts.push(x.text); continue; }
          let name = null;
          if (x.type === 'image' && x.source && x.source.type === 'base64' && typeof x.source.data === 'string' && images.length < MAX_PER_MESSAGE && x.source.data.length <= MAX_FILE * 1.4) {
            try { name = put(sid, Buffer.from(x.source.data, 'base64'), false); } catch { /* gösterilmez */ }
          }
          if (name) images.push(name); else parts.push(`[${x.type}]`);
        }
        c = cut(parts.join('\n'));
      } else c = '';
      const out = { type: 'tool_result', tool_use_id: b.tool_use_id, is_error: !!b.is_error, content: c };
      if (images.length) out.images = images;
      return out;
    });
    return { type: 'user', parent_tool_use_id: m.parent_tool_use_id || null, message: { role: 'user', content } };
  }

  function clear(sid) {
    const dir = dirOf(sid);
    if (dir) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* geç */ } }
  }
  // Dallandırılan oturum geçmişle birlikte görsellerini de alır.
  function copy(from, to) {
    const a = dirOf(from); const b = dirOf(to);
    if (a && b) { try { fs.cpSync(a, b, { recursive: true }); } catch { /* görsel yok */ } }
  }
  // Geçmiş kayıtlarında anılmayan görselleri siler (başka bir sohbete geçilince eskiler kalmasın).
  function prune(sid, entries) {
    const dir = dirOf(sid);
    if (!dir) return;
    const used = new Set();
    for (const e of entries || []) {
      for (const v of Object.values((e && e.ikili_imgs) || {})) used.add(v.f);
      for (const b of (e && e.message && Array.isArray(e.message.content) ? e.message.content : [])) for (const n of b.images || []) used.add(n);
    }
    try { for (const f of fs.readdirSync(dir)) if (!used.has(f)) { try { fs.unlinkSync(path.join(dir, f)); } catch { /* geç */ } } } catch { /* klasör yok */ }
  }
  // Artık var olmayan oturumların klasörlerini siler (açılışta).
  function sweep(sids) {
    const keep = new Set(sids);
    try { for (const d of fs.readdirSync(root)) if (!keep.has(d)) clear(d); } catch { /* klasör yok */ }
  }

  // GET /api/pic?sid=…&f=… : yalnız saklanan kopyalar, yalnız bilinen türler.
  function serve(sid, name, res) {
    const dir = dirOf(sid);
    const m = NAME.exec(String(name || ''));
    if (!dir || !m) { res.writeHead(404); res.end(); return; }
    fs.readFile(path.join(dir, m[0]), (err, data) => {
      if (err) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, {
        'Content-Type': TYPES[m[1]], 'Cache-Control': 'private, max-age=86400, immutable', 'X-Content-Type-Options': 'nosniff',
        // SVG doğrudan açılsa bile içindeki betik çalışmaz.
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      });
      res.end(data);
    });
  }

  return { put, attach, slim, clear, copy, prune, sweep, serve };
}

module.exports = { create, sniff, imageSources, resolveLocal, cleanSrc };
