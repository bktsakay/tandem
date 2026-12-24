'use strict';
// Test yardımcıları: uygulamayı geçici bir veri klasörüyle, penceresiz ve sahte `claude` ile başlatır.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const WebSocket = require('ws');

const ROOT = path.join(__dirname, '..');
const tmpDirs = [];
function tmpDir(prefix = 'tandem-test-') { const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix)); tmpDirs.push(d); return d; }
process.on('exit', () => { for (const d of tmpDirs) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* geç */ } } });

// opts: { store (ayarlar.json içeriği), loggedIn: ['a1','a2'], env }
async function startApp(opts = {}) {
  const dir = opts.dir || tmpDir();
  const data = path.join(dir, 'veri'); const state = path.join(dir, 'durum');
  fs.mkdirSync(data, { recursive: true }); fs.mkdirSync(state, { recursive: true });
  if (opts.store) fs.writeFileSync(path.join(data, 'ayarlar.json'), JSON.stringify(opts.store));
  for (const id of opts.loggedIn || ['a1', 'a2']) fs.writeFileSync(path.join(state, 'fake-login-' + id), '1');
  const env = {
    ...process.env, CLAUDE_IKILI_SHARE: '0', CLAUDE_IKILI_DATA: data, FAKE_CLAUDE_STATE: state,
    CLAUDE_IKILI_CMD: JSON.stringify([process.execPath, path.join(__dirname, 'fake-claude.js')]), ...(opts.env || {}),
  };
  const proc = spawn(process.execPath, [path.join(ROOT, 'src', 'server.js'), '--pencere-yok'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; let err = '';
  proc.stderr.on('data', (d) => { err += d; });
  const address = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('sunucu açılmadı: ' + err + out)), 20000);
    proc.stdout.on('data', (d) => { out += d; const m = /ADRES (http:\/\/127\.0\.0\.1:(\d+)\/\?t=([a-f0-9]+))/.exec(out); if (m) { clearTimeout(timer); resolve({ port: m[2], token: m[3] }); } });
    proc.on('exit', (code) => { clearTimeout(timer); reject(new Error('sunucu kapandı (' + code + '): ' + err)); });
  });
  const base = `http://127.0.0.1:${address.port}`;
  const headers = { Cookie: `ikili=${address.token}`, Origin: base };
  const get = (p) => fetch(base + p, { headers }).then((r) => r.json());
  const post = (p, body) => fetch(base + p, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }).then((r) => r.json());
  // Tek WebSocket: gelen iletiler biriktirilir; waitFor ile beklenir.
  const events = [];
  const waiters = [];
  const ws = new WebSocket(`ws://127.0.0.1:${address.port}/ws`, { headers });
  ws.on('message', (raw) => {
    const m = JSON.parse(raw.toString()); events.push(m);
    for (const w of [...waiters]) if (w.test(m)) { waiters.splice(waiters.indexOf(w), 1); clearTimeout(w.timer); w.resolve(m); }
  });
  await new Promise((resolve, reject) => { ws.on('open', resolve); ws.on('error', reject); });
  const waitFor = (test, ms = 15000) => {
    const hit = events.find(test);
    if (hit) return Promise.resolve(hit);
    return new Promise((resolve, reject) => {
      const w = { test, resolve, timer: setTimeout(() => { waiters.splice(waiters.indexOf(w), 1); reject(new Error('beklenen olay gelmedi')); }, ms) };
      waiters.push(w);
    });
  };
  const stop = async () => {
    try { ws.close(); } catch { /* geç */ }
    if (proc.exitCode === null && proc.signalCode === null) { proc.kill(); await new Promise((r) => proc.on('exit', r)); } // ikinci çağrıda beklemez
  };
  return { dir, data, state, base, headers, get, post, events, waitFor, stop, clearEvents: () => { events.length = 0; } };
}

// Sahte bir Claude Code sohbet kaydı yazar; kaydın kimliğini döndürür.
function writeRecord(configDir, cwd, id, opts = {}) {
  const dir = path.join(configDir, 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'));
  fs.mkdirSync(dir, { recursive: true });
  const lines = [];
  const user = (i, t) => JSON.stringify({ type: 'user', uuid: `u${i}-${id}`, parentUuid: null, sessionId: id, cwd, entrypoint: opts.entry || 'claude-desktop', isSidechain: false, message: { role: 'user', content: t } });
  const asst = (i, t) => JSON.stringify({ type: 'assistant', uuid: `a${i}-${id}`, parentUuid: `u${i}-${id}`, sessionId: id, cwd, message: { role: 'assistant', content: [{ type: 'text', text: t }] } });
  lines.push(user(0, opts.first || 'ilk ileti'), asst(0, 'ilk yanıt'));
  if (opts.padMB) { const pad = 'x'.repeat(1024 * 1024 - 200); for (let i = 0; i < opts.padMB; i++) lines.push(JSON.stringify({ type: 'attachment', sessionId: id, rendered: pad })); }
  lines.push(user(1, opts.last || 'son ileti'), asst(1, 'son yanıt'));
  if (opts.owner) lines.push(JSON.stringify({ type: 'bridge-session', sessionId: id, ownerAccountUuid: opts.owner }));
  if (opts.title) lines.push(JSON.stringify({ type: 'custom-title', customTitle: opts.title, sessionId: id }));
  fs.writeFileSync(path.join(dir, id + '.jsonl'), lines.join('\n') + '\n');
  return id;
}
const uuid = (n) => String(n).padStart(8, '0') + '-1111-4111-8111-111111111111';

module.exports = { startApp, tmpDir, writeRecord, uuid, ROOT };
