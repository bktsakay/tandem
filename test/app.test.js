'use strict';
// Uçtan uca testler: sunucu penceresiz açılır, sahte `claude` ile bir tur konuşulur.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startApp, tmpDir, writeRecord, uuid } = require('./helpers');

const accountsFor = (dir) => [
  { id: 'a1', label: 'Hesap 1', configDir: path.join(dir, 'cfg1') },
  { id: 'a2', label: 'Hesap 2', configDir: path.join(dir, 'cfg2') },
];

test('ileti gönderilir, izin sorulur, yanıt gelir ve geçmişe yazılır', async (t) => {
  const dir = tmpDir(); const cwd = path.join(dir, 'proje'); fs.mkdirSync(cwd, { recursive: true });
  const app = await startApp({ dir, store: { accounts: accountsFor(dir), sessions: [], active: null, recents: [] } });
  t.after(() => app.stop());
  const init = await app.get('/api/init');
  assert.deepEqual(Object.keys(init.accounts), ['a1', 'a2']);
  const made = await app.post('/api/new', { account: 'a1', cwd });
  assert.equal(made.ok, true);
  const sid = made.session.sid;
  const sent = await app.post('/api/send', { sid, text: 'değeri güncelle' });
  assert.equal(sent.ok, true);
  const perm = await app.waitFor((m) => m.t === 'perm' && m.id === sid);
  assert.equal(perm.p.tool, 'Bash');
  const answered = await app.post('/api/perm', { sid, request_id: perm.p.request_id, answer: { behavior: 'allow' } });
  assert.equal(answered.ok, true);
  await app.waitFor((m) => m.t === 'ev' && m.id === sid && m.m.type === 'result');
  const hist = await app.get('/api/history?sid=' + sid);
  assert.equal(hist[0].type, 'ikili_user');
  assert.equal(hist[0].text, 'değeri güncelle');
  assert.ok(hist.some((e) => e.type === 'assistant'));
  assert.ok(hist.some((e) => e.type === 'result' && typeof e.ts === 'number'));
});

test('hesaplar ayrı ayar klasörleriyle çalışır', async (t) => {
  const dir = tmpDir(); const cwd = path.join(dir, 'proje'); fs.mkdirSync(cwd, { recursive: true });
  const app = await startApp({ dir, store: { accounts: accountsFor(dir), sessions: [], active: null, recents: [] } });
  t.after(() => app.stop());
  const seen = {};
  for (const account of ['a1', 'a2']) {
    const { session } = await app.post('/api/new', { account, cwd });
    await app.post('/api/send', { sid: session.sid, text: 'merhaba' });
    const ev = await app.waitFor((m) => m.t === 'ev' && m.id === session.sid && m.m.type === 'assistant' && JSON.stringify(m.m).includes('Ayar klasörü'));
    seen[account] = /Ayar klasörü: `([^`]+)`/.exec(JSON.stringify(ev.m).replace(/\\\\/g, '\\'))[1];
  }
  assert.ok(seen.a1.endsWith('cfg1'));
  assert.ok(seen.a2.endsWith('cfg2'));
});

test('ayarlar yeniden açılışta korunur', async () => {
  const dir = tmpDir();
  const store = { accounts: accountsFor(dir), sessions: [], active: null, recents: [] };
  let app = await startApp({ dir, store });
  const saved = await app.post('/api/settings', { theme: 'light', chatWidth: 'wide', groupByProject: false, showCodeConvs: false, useDesktopIndex: true, sendKey: 'ctrlEnter', zoom: 110 });
  assert.equal(saved.ok, true);
  await app.stop();
  app = await startApp({ dir });
  const init = await app.get('/api/init');
  await app.stop();
  assert.equal(init.settings.theme, 'light');
  assert.equal(init.settings.chatWidth, 'wide');
  assert.equal(init.settings.groupByProject, false);
  assert.equal(init.settings.showCodeConvs, false);
  assert.equal(init.settings.useDesktopIndex, true);
  assert.equal(init.settings.sendKey, 'ctrlEnter');
  assert.equal(init.settings.zoom, 110);
});

test('kullanım okunur ve önbelleğe yazılır', async (t) => {
  const dir = tmpDir();
  const app = await startApp({ dir, store: { accounts: accountsFor(dir), sessions: [], active: null, recents: [] } });
  t.after(() => app.stop());
  const u = await app.get('/api/usage?account=a2');
  assert.equal(u.ok, true);
  assert.equal(typeof u.five_hour.utilization, 'number');
  const cached = JSON.parse(fs.readFileSync(path.join(app.data, 'kullanim.json'), 'utf8'));
  assert.equal(typeof cached.a2.at, 'number');
  const init = await app.get('/api/init');
  assert.ok(init.usage.a2);
});

test('eski sohbetler listelenir, açılan oturum kaydı sürdürür ve silinince kimliği döner', async (t) => {
  const dir = tmpDir(); const cwd = path.join(dir, 'proje'); fs.mkdirSync(cwd, { recursive: true });
  const cfg1 = path.join(dir, 'cfg1');
  writeRecord(cfg1, cwd, uuid(7), { entry: 'sdk-cli', title: 'Eski sohbet', first: 'eski ilk', last: 'eski son' });
  const app = await startApp({ dir, store: { accounts: accountsFor(dir), sessions: [], active: null, recents: [] } });
  t.after(() => app.stop());
  const all = await app.get('/api/conv/all?account=a1');
  assert.equal(all.ok, true);
  assert.equal(all.items.length, 1);
  assert.equal(all.items[0].title, 'Eski sohbet');
  const { session } = await app.post('/api/new', { account: 'a1', cwd });
  const resumed = await app.post('/api/resume', { sid: session.sid, id: uuid(7) });
  assert.equal(resumed.ok, true);
  const hist = await app.get('/api/history?sid=' + session.sid);
  assert.deepEqual(hist.filter((e) => e.type === 'ikili_user').map((e) => e.text), ['eski ilk', 'eski son']);
  const again = await app.get('/api/conv/all?account=a1');
  assert.equal(again.items[0].openSid, session.sid);
  await app.post('/api/send', { sid: session.sid, text: 'devam' });
  const ev = await app.waitFor((m) => m.t === 'ev' && m.id === session.sid && m.m.type === 'assistant' && JSON.stringify(m.m).includes('Devam edilen sohbet'));
  assert.ok(JSON.stringify(ev.m).includes(uuid(7)));
  const closed = await app.post('/api/close', { sid: session.sid });
  assert.equal(closed.claudeId, uuid(7));
});

test('kimliksiz istekler reddedilir', async (t) => {
  const dir = tmpDir();
  const app = await startApp({ dir, store: { accounts: accountsFor(dir), sessions: [], active: null, recents: [] } });
  t.after(() => app.stop());
  const r = await fetch(app.base + '/api/init');
  assert.equal(r.status, 403);
});

const { execFileSync } = require('child_process');
function gitRepo(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], { stdio: 'pipe' });
  git('init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'bir\n');
  git('add', '-A');
  git('-c', 'user.name=test', '-c', 'user.email=test@ornek.test', 'commit', '-q', '-m', 'ilk');
  return git;
}

test('oturum kendi çalışma ağacında açılır ve kaldırılır', async (t) => {
  const dir = tmpDir(); const repo = path.join(dir, 'depo'); gitRepo(repo);
  const app = await startApp({ dir, store: { accounts: accountsFor(dir), sessions: [], active: null, recents: [] } });
  t.after(() => app.stop());
  const made = await app.post('/api/worktree/new', { account: 'a1', cwd: repo, label: 'Yeni Özellik' });
  assert.equal(made.ok, true);
  const w = made.session;
  assert.ok(fs.existsSync(path.join(w.cwd, 'a.txt')));
  assert.match(w.worktree.branch, /^tandem\/yeni-zellik-[0-9a-f]{4}$/);
  assert.equal(path.dirname(w.cwd), path.join(dir, 'depo.worktrees'));
  const closed = await app.post('/api/close', { sid: w.sid });
  assert.equal(closed.worktree.dir, w.cwd);
  const removed = await app.post('/api/worktree/remove', { root: closed.worktree.root, dir: closed.worktree.dir });
  assert.equal(removed.ok, true);
  assert.equal(fs.existsSync(w.cwd), false);
  // Tandem'in açmadığı bir klasör kaldırılamaz.
  const refused = await app.post('/api/worktree/remove', { root: repo, dir: repo });
  assert.equal(refused.ok, false);
});

test('git deposu olmayan klasörde çalışma ağacı açılmaz', async (t) => {
  const dir = tmpDir(); const plain = path.join(dir, 'duz'); fs.mkdirSync(plain);
  const app = await startApp({ dir, store: { accounts: accountsFor(dir), sessions: [], active: null, recents: [] } });
  t.after(() => app.stop());
  const made = await app.post('/api/worktree/new', { account: 'a1', cwd: plain, label: 'x' });
  assert.equal(made.ok, false);
});

test('tek dosya son kayda döndürülür; klasör dışındaki dosya reddedilir', async (t) => {
  const dir = tmpDir(); const repo = path.join(dir, 'depo'); gitRepo(repo);
  const app = await startApp({ dir, store: { accounts: accountsFor(dir), sessions: [], active: null, recents: [] } });
  t.after(() => app.stop());
  const { session } = await app.post('/api/new', { account: 'a1', cwd: repo });
  fs.writeFileSync(path.join(repo, 'a.txt'), 'değişti\n');
  const r = await app.post('/api/git/revert', { sid: session.sid, file: path.join(repo, 'a.txt') });
  assert.equal(r.ok, true);
  assert.equal(fs.readFileSync(path.join(repo, 'a.txt'), 'utf8').replace(/\r/g, ''), 'bir\n');
  const out = await app.post('/api/git/revert', { sid: session.sid, file: path.join(dir, 'baska.txt') });
  assert.equal(out.ok, false);
});

test('sohbet kaydına başkası yazdıysa "başka yerde açık" bildirilir', async (t) => {
  const dir = tmpDir(); const cwd = path.join(dir, 'proje'); fs.mkdirSync(cwd, { recursive: true });
  const cfg1 = path.join(dir, 'cfg1');
  writeRecord(cfg1, cwd, uuid(9), { entry: 'sdk-cli' });
  const record = path.join(cfg1, 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'), uuid(9) + '.jsonl');
  const old = new Date(Date.now() - 10 * 60 * 1000); fs.utimesSync(record, old, old);
  const app = await startApp({ dir, store: { accounts: accountsFor(dir), sessions: [], active: null, recents: [] } });
  t.after(() => app.stop());
  const { session } = await app.post('/api/new', { account: 'a1', cwd });
  await app.post('/api/resume', { sid: session.sid, id: uuid(9) });
  const quiet = await app.get('/api/conv/busy?sid=' + session.sid);
  assert.equal(quiet.foreign, false); // kayıt uzun süredir değişmemiş
  fs.appendFileSync(record, JSON.stringify({ type: 'last-prompt', lastPrompt: 'başkası yazdı', sessionId: uuid(9) }) + '\n');
  const busy = await app.get('/api/conv/busy?sid=' + session.sid);
  assert.equal(busy.foreign, true);
});

test('sohbet penceresi hesaba özel profilde, uygulama kipinde açılır', async (t) => {
  const dir = tmpDir(); const log = path.join(dir, 'tarayici.json');
  const app = await startApp({ dir, store: { accounts: accountsFor(dir), sessions: [], active: null, recents: [] },
    env: { CLAUDE_IKILI_BROWSER_CMD: JSON.stringify([process.execPath, path.join(__dirname, 'fake-browser.js'), log]) } });
  t.after(() => app.stop());
  const waitLog = async () => { for (let i = 0; i < 50 && !fs.existsSync(log); i++) await new Promise((r) => setTimeout(r, 100)); const a = JSON.parse(fs.readFileSync(log, 'utf8')); fs.unlinkSync(log); return a; };
  assert.equal((await app.post('/api/account/web', { account: 'a2', page: 'chat' })).ok, true);
  const chat = await waitLog();
  assert.ok(chat.includes('--app=https://claude.ai/new'));
  assert.ok(chat.includes('--user-data-dir=' + path.join(app.data, 'tarayici', 'a2')));
  // Öbür hesap kendi profilini kullanır; ayar sayfaları olağan pencerede açılır.
  assert.equal((await app.post('/api/account/web', { account: 'a1', page: 'usage' })).ok, true);
  const usage = await waitLog();
  assert.ok(usage.includes('--user-data-dir=' + path.join(app.data, 'tarayici', 'a1')));
  assert.ok(usage.includes('https://claude.ai/settings/usage'));
  assert.equal(usage.some((x) => x.startsWith('--app=')), false);
  assert.equal((await app.post('/api/account/web', { account: 'yok', page: 'chat' })).ok, false);
});
