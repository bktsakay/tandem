'use strict';
// Claude'un gönderdiği görseller: yanıttaki Markdown görseli ve araç sonucundaki görseller.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startApp, tmpDir, uuid } = require('./helpers');
const images = require('../src/images');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAPAAAACHCAIAAACnEEO8AAACBUlEQVR42u3cMQ0AIAxFQYQxIwx1iGBGBwoYm6bkkgp4+bm57awRdH3uoNOs+XXN0JqBNrRmoOHQDDQcmoHWDLShNQNtaM1Aw6EZaDg0A60ZaENrBtrQmoGGQzPQcGgGWjPQhtYMtKE1Aw2HZqA1awZaM9CG1gy0oTUDDYdmoDVrBloz0IbWXAe0OTT/1Ay0ZqANrRloODQDDYdmoDUDbWjNQBtaM9BwaAYaDs1Aawba0JqBNrRmoOHQDDQcmoHWDLShNQNtaM1Aw6EZaDg0A60ZaENrBtrQmoGGQzPQmjUDrRloQ2suBNocmj1rNLRmoOHQDDQcmoHWDLShNQNtaM1Aw6EZaDg0A60ZaENrBtrQmoGGQzPQcGgGWjPQhtYMtKE1Aw2HZqA1awZaM9CG1gy0oTUDDYdmoDVrBloz0IbWDLShNaeANodmzxoNrRloODQDDYdmoDUDbWjNQBtaM9BwaAYaDs1Aawba0JqBNrRmoOHQDDQcmoHWDLShNQNtaM1Aw6EZaM2agdYMtKE1A21ozUDDoRlozZqB1gy0oTUDbWjNKaDNodmzRkNrBhoOzUDDoRlozUAbWjPQhtYMNByagYZDM9CagTa0ZqANrRloODQDDYdmoDUDbWjNQBtaM9BwaAZas2agNQNtaM1AG1oz0HBoBlqzZqA1A21ozUAbWnNG8wUh4f8ReJ9pUQAAAABJRU5ErkJggg==', 'base64'); // sahte CLI'ın araç sonucunda döndürdüğü görselle aynı
const SVG = '<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><script>window.__x=1</script><rect width="4" height="4" fill="red"/></svg>';
const accountsFor = (dir) => [
  { id: 'a1', label: 'Hesap 1', configDir: path.join(dir, 'cfg1') },
  { id: 'a2', label: 'Hesap 2', configDir: path.join(dir, 'cfg2') },
];
const asst = (text) => ({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] } });

test('yanıttaki görsel yolları ayıklanır ve yalnız yerel dosyalar çözülür', () => {
  assert.deepEqual(
    images.imageSources('a ![x](C:\\a b\\c (1).png) b ![y](<D:/q w/e.jpg> "başlık") ![z](https://x/y.png) ![](rel/p.gif "t") ![x](C:\\a b\\c (1).png)'),
    ['C:\\a b\\c (1).png', 'D:/q w/e.jpg', 'https://x/y.png', 'rel/p.gif'],
  );
  const cwd = path.resolve('D:\\w');
  assert.equal(images.resolveLocal(cwd, 'rel/p.gif'), path.join(cwd, 'rel', 'p.gif'));
  assert.equal(images.resolveLocal(cwd, 'file:///C:/a%20b/c.png'), path.resolve('C:/a b/c.png'));
  if (process.platform === 'win32') assert.equal(images.resolveLocal(cwd, '/c/Users/a.png').toLowerCase(), 'c:\\users\\a.png');
  // Uzak adres, veri adresi ve ağ yolu açılmaz (ağ yoluna dokunmak bile bilgi sızdırır).
  for (const bad of ['https://x/y.png', 'http://x/y.png', 'data:image/png;base64,AAAA', '\\\\sunucu\\paylasim\\a.png', '//sunucu/paylasim/a.png', 'file://sunucu/paylasim/a.png', 'javascript:alert(1)', '', 'a\0b.png', 'x'.repeat(2000)]) {
    assert.equal(images.resolveLocal(cwd, bad), null, bad.slice(0, 40));
  }
  assert.equal(images.sniff(PNG), 'png');
  assert.equal(images.sniff(Buffer.from(SVG)), 'svg');
  assert.equal(images.sniff(Buffer.from('<html><body>merhaba</body></html>')), null);
  assert.equal(images.sniff(Buffer.from('düz metin')), null);
});

test('görselin kopyası oturuma alınır; görsel olmayan dosya alınmaz', () => {
  const dir = tmpDir(); const cwd = path.join(dir, 'proje'); fs.mkdirSync(cwd, { recursive: true });
  fs.writeFileSync(path.join(cwd, 'grafik.png'), PNG);
  fs.writeFileSync(path.join(cwd, 'çizim (1).svg'), SVG);
  fs.writeFileSync(path.join(cwd, 'sahte.png'), 'gizli=123');
  const pics = images.create(path.join(dir, 'veri'));
  const m = pics.attach('s1', cwd, asst('![a](grafik.png) ![b](' + path.join(cwd, 'çizim (1).svg') + ') ![c](sahte.png) ![d](yok.png) ![e](https://example.com/x.png)'));
  assert.deepEqual(Object.keys(m.ikili_imgs).sort(), ['grafik.png', path.join(cwd, 'çizim (1).svg')].sort());
  const hit = m.ikili_imgs['grafik.png'];
  assert.equal(hit.p, path.join(cwd, 'grafik.png'));
  assert.deepEqual(fs.readFileSync(path.join(dir, 'veri', 'gorseller', 's1', hit.f)), PNG);
  // Görsel içermeyen yanıt değişmez; geçersiz oturum kimliğiyle klasör dışına yazılmaz.
  const plain = asst('görsel yok');
  assert.equal(pics.attach('s1', cwd, plain), plain);
  assert.equal(pics.attach('..\\..\\x', cwd, asst('![a](grafik.png)')).ikili_imgs, undefined);
  assert.equal(pics.put('../x', PNG, false), null);

  // Araç sonucu: görsel saklanır, görsel olmayan veri yer tutucuya döner; SVG araç sonucunda kabul edilmez.
  const slim = pics.slim({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: [
    { type: 'text', text: 'okundu' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: PNG.toString('base64') } },
    { type: 'image', source: { type: 'base64', media_type: 'image/png', data: Buffer.from('<script>1</script>').toString('base64') } },
    { type: 'image', source: { type: 'base64', media_type: 'image/svg+xml', data: Buffer.from(SVG).toString('base64') } },
  ] }] } }, 's1');
  const r = slim.message.content[0];
  assert.equal(r.images.length, 1);
  assert.equal(r.images[0], hit.f, 'aynı görsel bir kez saklanır');
  assert.equal(r.content, 'okundu\n[image]\n[image]');

  // Anılmayanlar silinir; dallanan oturum görsellerini alır; oturum kapanınca klasör gider.
  pics.copy('s1', 's2');
  pics.prune('s1', [slim]);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'veri', 'gorseller', 's1')), [hit.f]);
  assert.equal(fs.readdirSync(path.join(dir, 'veri', 'gorseller', 's2')).length, 2);
  pics.sweep(['s1']);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'veri', 'gorseller')), ['s1']);
  pics.clear('s1');
  assert.equal(fs.existsSync(path.join(dir, 'veri', 'gorseller', 's1')), false);
});

test('Claude yanıtında gönderdiği görsel sohbete düşer ve asıl dosya silinse de kalır', async (t) => {
  const dir = tmpDir(); const cwd = path.join(dir, 'proje'); fs.mkdirSync(cwd, { recursive: true });
  const file = path.join(cwd, 'çıktı grafik (1).png');
  fs.writeFileSync(file, PNG);
  const app = await startApp({ dir, store: { accounts: accountsFor(dir), sessions: [], active: null, recents: [] } });
  t.after(() => app.stop());
  const sid = (await app.post('/api/new', { account: 'a1', cwd })).session.sid;
  await app.post('/api/send', { sid, text: 'resim göster ' + file });
  const ev = await app.waitFor((m) => m.t === 'ev' && m.id === sid && m.m.type === 'assistant');
  await app.waitFor((m) => m.t === 'ev' && m.id === sid && m.m.type === 'result');
  // Yalnız yerel dosya eşlenir: uzak adres, olmayan dosya ve ağ yolu eşlenmez.
  assert.deepEqual(Object.keys(ev.m.ikili_imgs), [file]);
  const name = ev.m.ikili_imgs[file].f;
  fs.unlinkSync(file);
  const pic = await fetch(`${app.base}/api/pic?sid=${sid}&f=${name}`, { headers: app.headers });
  assert.equal(pic.status, 200);
  assert.equal(pic.headers.get('content-type'), 'image/png');
  assert.match(pic.headers.get('content-security-policy'), /sandbox/);
  assert.deepEqual(Buffer.from(await pic.arrayBuffer()), PNG);
  const hist = await app.get('/api/history?sid=' + sid);
  assert.equal(hist.find((e) => e.type === 'assistant').ikili_imgs[file].f, name);
  // Yalnız saklanan kopyalar verilir.
  for (const q of [`sid=${sid}&f=..%2F..%2Fayarlar.json`, `sid=..&f=${name}`, `sid=${sid}&f=${name}.txt`, `sid=${sid}&f=`, `sid=yok&f=${name}`, 'sid=&f=']) {
    const r = await fetch(`${app.base}/api/pic?${q}`, { headers: app.headers });
    assert.equal(r.status, 404, q);
  }
  assert.equal((await fetch(`${app.base}/api/pic?sid=${sid}&f=${name}`)).status >= 400, true, 'çerezsiz istek görsel almamalı');
  // Dal görselleri alır; oturum kapanınca kopyalar silinir.
  const fork = await app.post('/api/fork', { sid });
  assert.equal(fork.ok, true);
  assert.equal((await fetch(`${app.base}/api/pic?sid=${fork.session.sid}&f=${name}`, { headers: app.headers })).status, 200);
  await app.post('/api/close', { sid });
  assert.equal((await fetch(`${app.base}/api/pic?sid=${sid}&f=${name}`, { headers: app.headers })).status, 404);
  assert.equal(fs.existsSync(path.join(app.data, 'gorseller', sid)), false);
});

test('araç sonucundaki görsel saklanır; Claude görsel notuyla başlatılır', async (t) => {
  const dir = tmpDir(); const cwd = path.join(dir, 'proje'); fs.mkdirSync(cwd, { recursive: true });
  const app = await startApp({ dir, store: { accounts: accountsFor(dir), sessions: [], active: null, recents: [] } });
  t.after(() => app.stop());
  const sid = (await app.post('/api/new', { account: 'a1', cwd })).session.sid;
  await app.post('/api/send', { sid, text: 'ekran görüntüsünü oku' });
  const ev = await app.waitFor((m) => m.t === 'ev' && m.id === sid && m.m.type === 'user');
  await app.waitFor((m) => m.t === 'ev' && m.id === sid && m.m.type === 'result');
  const r = ev.m.message.content[0];
  assert.equal(r.images.length, 1);
  assert.equal(r.content, 'ekran.png okundu\n[image]');
  assert.equal(JSON.stringify(ev.m).includes('iVBOR'), false, 'ham görsel verisi arayüze gitmemeli');
  const pic = await fetch(`${app.base}/api/pic?sid=${sid}&f=${r.images[0]}`, { headers: app.headers });
  assert.deepEqual(Buffer.from(await pic.arrayBuffer()), PNG);

  app.clearEvents();
  await app.post('/api/send', { sid, text: 'argümanlar' });
  const said = await app.waitFor((m) => m.t === 'ev' && m.id === sid && m.m.type === 'assistant' && JSON.stringify(m.m).includes('ARGS'));
  const args = JSON.parse(said.m.message.content[0].text.slice(5));
  const note = args[args.indexOf('--append-system-prompt-file') + 1];
  assert.ok(args.includes('--append-system-prompt-file') && fs.existsSync(note), 'görsel notu verilmedi');
  assert.match(fs.readFileSync(note, 'utf8'), /!\[[^\]]+\]\(/);
});

test('eski sohbete dönünce kayıttaki görseller de gelir', async (t) => {
  const dir = tmpDir(); const cwd = path.join(dir, 'proje'); fs.mkdirSync(cwd, { recursive: true });
  const cfg = path.join(dir, 'cfg1');
  fs.writeFileSync(path.join(cwd, 'grafik.png'), PNG);
  const id = uuid(7);
  const rec = path.join(cfg, 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'));
  fs.mkdirSync(rec, { recursive: true });
  const line = (type, content, extra) => JSON.stringify({ type, uuid: type + Math.random(), sessionId: id, cwd, isSidechain: false, message: { role: type, content }, ...extra });
  fs.writeFileSync(path.join(rec, id + '.jsonl'), [
    line('user', 'grafiği göster'),
    line('assistant', [{ type: 'tool_use', id: 'tu1', name: 'Read', input: { file_path: 'grafik.png' } }]),
    line('user', [{ type: 'tool_result', tool_use_id: 'tu1', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: PNG.toString('base64') } }] }]),
    line('assistant', [{ type: 'text', text: 'İşte: ![grafik](grafik.png)' }]),
  ].join('\n') + '\n');
  const app = await startApp({ dir, store: { accounts: accountsFor(dir), sessions: [], active: null, recents: [] } });
  t.after(() => app.stop());
  const sid = (await app.post('/api/new', { account: 'a1', cwd })).session.sid;
  const back = await app.post('/api/resume', { sid, id });
  assert.equal(back.ok, true);
  const hist = await app.get('/api/history?sid=' + sid);
  const result = hist.find((e) => e.type === 'user').message.content[0];
  const text = hist.filter((e) => e.type === 'assistant').pop();
  assert.equal(result.images.length, 1);
  assert.equal(text.ikili_imgs['grafik.png'].f, result.images[0]);
  assert.equal((await fetch(`${app.base}/api/pic?sid=${sid}&f=${result.images[0]}`, { headers: app.headers })).status, 200);
});
