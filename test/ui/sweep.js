'use strict';
// Arayüz taraması: uygulamayı gerçek penceresiyle açar, sahte `claude` ile her özelliği sırayla çalıştırır ve
// sayfadaki hataları (yakalanmamış istisnalar, konsol hataları) toplar. Çalıştırma: npm run test:ui
// Pencere ekranda görünür; tarama bitince kendiliğinden kapanır. Windows ve WebView2 gerektirir.
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const WebSocket = require('ws');
const { tmpDir, writeRecord, uuid, ROOT } = require('../helpers');
const CASES = require('./cases');
const MORE = require('./cases2');
const THIRD = require('./cases3');
// Yatay renk geçişli bir PNG üretir (dış paket olmadan).
function png(w, h) {
  const zlib = require('zlib');
  const table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let r = 0xffffffff; for (const b of buf) r = table[(r ^ b) & 255] ^ (r >>> 8); return (r ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const td = Buffer.concat([Buffer.from(type), data]); const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  const raw = Buffer.alloc(h * (1 + w * 3));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * (1 + w * 3) + 1 + x * 3; raw[i] = Math.round(255 * x / w); raw[i + 1] = 120; raw[i + 2] = Math.round(255 * y / h); }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const ALL = [...CASES.list, ...MORE.edge, ...THIRD.more, ...THIRD.pics, ...MORE.lang, ...MORE.last];

const PORT = 9555;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const only = process.argv.slice(2).filter((a) => !a.startsWith('-'));

function setup() {
  const dir = tmpDir('tandem-ui-');
  const data = path.join(dir, 'veri'); const state = path.join(dir, 'durum');
  const repo = path.join(dir, 'proje'); const notes = path.join(dir, 'notlar');
  const temp = path.join(dir, 'gecici');
  for (const d of [data, state, repo, notes, temp]) fs.mkdirSync(d, { recursive: true });
  const git = (...a) => execFileSync('git', ['-C', repo, ...a], { stdio: 'pipe' });
  git('init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(repo, 'a.txt'), 'bir\niki\nüç\n');
  fs.mkdirSync(path.join(repo, 'src')); fs.writeFileSync(path.join(repo, 'src', 'app.ts'), 'const a = 1;\n');
  git('add', '-A'); git('-c', 'user.name=test', '-c', 'user.email=test@ornek.test', 'commit', '-q', '-m', 'ilk');
  git('remote', 'add', 'origin', 'https://github.com/ornek/proje.git'); git('switch', '-q', '-c', 'ozellik');
  fs.writeFileSync(path.join(repo, 'a.txt'), 'bir\nİKİ\nüç\ndört\n');
  const cfg1 = path.join(dir, 'cfg1'); const cfg2 = path.join(dir, 'cfg2');
  fs.mkdirSync(cfg1, { recursive: true });
  fs.writeFileSync(path.join(cfg1, '.claude.json'), JSON.stringify({ oauthAccount: { accountUuid: 'aaaa1111-0000-4000-8000-000000000001' } }));
  writeRecord(cfg1, repo, uuid(1), { entry: 'sdk-cli', title: 'Eski sohbet bir', first: 'eski ilk ileti', last: 'eski son ileti kırmızı elma' });
  writeRecord(cfg1, repo, uuid(2), { entry: 'sdk-cli', title: 'Eski sohbet iki', last: 'başka konu' });
  writeRecord(cfg1, notes, uuid(3), { owner: 'bbbb2222-0000-4000-8000-000000000002', title: 'Başkasının sohbeti' });
  for (const id of ['a1', 'a2']) fs.writeFileSync(path.join(state, 'fake-login-' + id), '1');
  const now = Date.now();
  fs.writeFileSync(path.join(data, 'ayarlar.json'), JSON.stringify({
    accounts: [{ id: 'a1', label: 'Hesap 1', configDir: cfg1 }, { id: 'a2', label: 'Hesap 2', configDir: cfg2 }],
    sessions: [
      { sid: 'aaaaaaaaaa', account: 'a1', cwd: repo, lastUsed: now - 1000, title: 'Ana oturum' },
      { sid: 'bbbbbbbbbb', account: 'a1', cwd: notes, lastUsed: now - 5000, title: 'Notlar' },
      { sid: 'cccccccccc', account: 'a2', cwd: repo, lastUsed: now - 9000, title: 'İkinci hesap' },
    ],
    active: 'aaaaaaaaaa', recents: [repo], settings: { lang: 'tr', checkUpdates: false, idleMinutes: 15 },
  }));
  fs.writeFileSync(path.join(data, 'pencere.txt'), '40,30,1380,880,0');
  // Claude'un göndereceği görseller (sahte CLI "resim göster <yol>" iletisine bu yolu Markdown görseli olarak yazar).
  fs.writeFileSync(path.join(notes, 'grafik.png'), png(320, 160));
  fs.writeFileSync(path.join(notes, 'buyuk-yatay.png'), png(3200, 1800));
  fs.writeFileSync(path.join(notes, 'buyuk-dikey.png'), png(1440, 3200));
  fs.writeFileSync(path.join(notes, 'cizim.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="80"><script>parent.__svgRan = 1; window.__svgRan = 1;</script><rect width="200" height="80" fill="#2a7"/></svg>');
  return { dir, data, state, repo, notes, temp };
}

async function main() {
  const env0 = setup();
  const env = { ...process.env, CLAUDE_IKILI_SHARE: '0', CLAUDE_IKILI_DATA: env0.data, FAKE_CLAUDE_STATE: env0.state, CLAUDE_IKILI_CMD: JSON.stringify([process.execPath, path.join(__dirname, '..', 'fake-claude.js')]) };
  const proc = spawn(process.execPath, [path.join(ROOT, 'src', 'server.js'), '--debug-port=' + PORT], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  child = proc;
  let serverErr = '';
  proc.stderr.on('data', (d) => { serverErr += d; });
  let target = null;
  for (let i = 0; i < 80 && !target; i++) {
    await sleep(500);
    try { target = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((t) => t.type === 'page' && /^http:\/\/127\.0\.0\.1/.test(t.url)); } catch { /* henüz açılmadı */ }
  }
  if (!target) { proc.kill(); throw new Error('Pencere açılmadı. ' + serverErr); }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.on('open', r); ws.on('error', j); });
  let seq = 0; const waiting = new Map(); const errors = [];
  ws.on('message', (raw) => {
    const m = JSON.parse(raw.toString());
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); return; }
    if (m.method === 'Runtime.exceptionThrown') errors.push('istisna: ' + ((m.params.exceptionDetails.exception && m.params.exceptionDetails.exception.description) || m.params.exceptionDetails.text).split('\n').slice(0, 2).join(' '));
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push('konsol: ' + m.params.args.map((a) => a.value || a.description || '').join(' ').slice(0, 200));
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push('günlük: ' + m.params.entry.text.slice(0, 200) + ' ' + (m.params.entry.url || '').slice(-40));
  });
  const send = (method, params) => new Promise((resolve) => { const id = ++seq; waiting.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
  await send('Runtime.enable'); await send('Log.enable');
  const evaluate = async (expression, ms = 90000) => {
    const r = await Promise.race([send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }), sleep(ms).then(() => ({ timeout: true }))]);
    if (r.timeout) throw new Error('zaman aşımı');
    if (r.result.exceptionDetails) throw new Error(((r.result.exceptionDetails.exception && r.result.exceptionDetails.exception.description) || r.result.exceptionDetails.text).split('\n').slice(0, 3).join(' '));
    return r.result.result.value;
  };
  // Sayfa hazır olana dek bekle, sonra yardımcıları yükle (dil değişince sayfa yenilenir; o zaman yeniden çağrılır).
  const inject = async () => {
    for (let i = 0; ; i++) {
      await sleep(500);
      let ready = false;
      try { ready = await evaluate("typeof A !== 'undefined' && !!A.sess && A.sess.size > 0 && document.readyState === 'complete'", 4000); } catch { /* sayfa yükleniyor */ }
      if (ready) break;
      if (i > 60) throw new Error('Sayfa hazır olmadı');
    }
    await sleep(1500);
    await evaluate(`window.__ENV = ${JSON.stringify({ repo: env0.repo, notes: env0.notes, temp: env0.temp })}; ${CASES.PRELUDE}`, 10000);
    await evaluate(MORE.OVERFLOW, 10000);
    await evaluate(THIRD.CONTRAST, 10000);
  };
  try { await inject(); } catch (e) { proc.kill(); throw e; }
  const results = [];
  for (const [name, body] of ALL) {
    if (only.length && !only.some((o) => name.includes(o))) continue;
    const before = errors.length;
    let fail = '';
    let value;
    try { value = await evaluate(`(${body.toString()})(window.__X)`); } catch (e) { fail = e.message; }
    if (fail === 'zaman aşımı') { try { fail += ' (son beklenen: ' + await evaluate('window.__last', 4000) + ')'; } catch { fail += ' (sayfa yanıt vermiyor)'; } }
    await sleep(150);
    const fresh = errors.slice(before);
    if (!fail && fresh.length) fail = fresh.join(' | ');
    // '@reload' dönen durum sayfayı yeniler: yardımcılar yeniden yüklenir.
    // TANDEM_UI_SHOTS=klasör verilirse her durumun sonundaki görüntü oraya kaydedilir (hata ayıklamak için).
    if (process.env.TANDEM_UI_SHOTS) {
      try {
        const shot = await Promise.race([send('Page.captureScreenshot', { format: 'png' }), sleep(8000).then(() => null)]);
        if (shot && shot.result) { fs.mkdirSync(process.env.TANDEM_UI_SHOTS, { recursive: true }); fs.writeFileSync(path.join(process.env.TANDEM_UI_SHOTS, String(results.length + 1).padStart(2, '0') + '-' + name.replace(/[^a-z0-9çğıöşü]+/gi, '-').slice(0, 40) + '.png'), Buffer.from(shot.result.data, 'base64')); }
      } catch { /* görüntü alınamadı */ }
    }
    // '@size G Y' pencere içini o ölçüye daraltır (sonraki durum dar pencerede çalışır); '@size 0 0' geri alır.
    if (typeof value === 'string' && value.startsWith('@size')) {
      const [, wd, hg] = value.split(' ').map(Number);
      if (wd) await send('Emulation.setDeviceMetricsOverride', { width: wd, height: hg, deviceScaleFactor: 1, mobile: false }); else await send('Emulation.clearDeviceMetricsOverride');
      await sleep(500);
    }
    // '@rmdir' geçici klasörü siler (klasörü silinmiş oturum durumu için).
    if (value === '@rmdir') { try { fs.rmSync(env0.temp, { recursive: true, force: true }); } catch (e) { fail = fail || 'klasör silinemedi: ' + e.code; } }
    if (value === '@reload') { await sleep(1200); try { await inject(); } catch (e) { fail = fail || e.message; } }
    // Sonraki durum temiz başlasın: açık kalan pencereleri kapat.
    try { await evaluate('window.__X.reset()', 30000); } catch { /* geç */ }
    results.push({ name, fail, value });
    console.log((fail ? '✖ ' : '✔ ') + name + (fail ? '\n    ' + fail : (value != null && value !== 'ok' ? '  ' + JSON.stringify(value).slice(0, 160) : '')));
  }
  try { await evaluate("localStorage.clear(); window.chrome && window.chrome.webview ? window.chrome.webview.postMessage('quit') : window.close(); 'ok'", 5000); } catch { /* kapanıyor */ }
  await Promise.race([new Promise((r) => proc.on('exit', r)), sleep(12000)]);
  if (proc.exitCode === null) proc.kill();
  // Pencere kapanırken tarayıcı dosyaları bir süre kilitli kalır: geçici klasör birkaç kez denenerek silinir.
  for (let i = 0; i < 10; i++) { try { fs.rmSync(env0.dir, { recursive: true, force: true }); break; } catch { await sleep(700); } }
  const failed = results.filter((r) => r.fail);
  console.log(`\n${results.length} durum, ${results.length - failed.length} geçti, ${failed.length} kaldı`);
  process.exit(failed.length ? 1 : 0);
}

let child = null;
main().catch((e) => { console.error(e); if (child) { try { child.kill(); } catch { /* geç */ } } process.exit(2); });
