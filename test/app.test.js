'use strict';
// Uçtan uca testler: sunucu penceresiz açılır, sahte `claude` ile bir tur konuşulur.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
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
  // Kayıtlar hesaplar arasında ortak olabilir: başka hesabın oturumunda açık sohbet ikinci kez açılmaz, listede işaretlenir.
  const other = (await app.post('/api/new', { account: 'a2', cwd })).session;
  const refused = await app.post('/api/resume', { sid: other.sid, id: uuid(7) });
  assert.equal(refused.ok, false);
  assert.match(refused.error, /başka bir hesabın/);
  writeRecord(path.join(dir, 'cfg2'), cwd, uuid(7), { entry: 'sdk-cli' });
  const seen = await app.get('/api/conv/all?account=a2');
  assert.equal(seen.items[0].openSid, null);
  assert.equal(seen.items[0].openElsewhere, session.sid);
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

test('sohbetlerin içinde arama yalnız bu hesabın sohbetlerinde eşleşmeyi bulur', async (t) => {
  const dir = tmpDir(); const cwd = path.join(dir, 'proje'); fs.mkdirSync(cwd, { recursive: true });
  const cfg1 = path.join(dir, 'cfg1'); fs.mkdirSync(cfg1, { recursive: true });
  fs.writeFileSync(path.join(cfg1, '.claude.json'), JSON.stringify({ oauthAccount: { accountUuid: 'aaaa1111-0000-4000-8000-000000000001' } }));
  writeRecord(cfg1, cwd, uuid(1), { entry: 'sdk-cli', title: 'Birinci', last: 'ödeme sayfasındaki İPTAL düğmesi çalışmıyor' });
  writeRecord(cfg1, cwd, uuid(2), { entry: 'sdk-cli', title: 'İkinci', last: 'başka bir konu' });
  writeRecord(cfg1, cwd, uuid(3), { owner: 'bbbb2222-0000-4000-8000-000000000002', title: 'Başkasının', last: 'iptal düğmesi' });
  const app = await startApp({ dir, store: { accounts: accountsFor(dir), sessions: [], active: null, recents: [] } });
  t.after(() => app.stop());
  const r = await app.get('/api/conv/search?account=a1&q=' + encodeURIComponent('iptal düğmesi'));
  assert.equal(r.ok, true);
  assert.deepEqual(r.results.map((x) => x.title), ['Birinci']);
  assert.match(r.results[0].snippet, /İPTAL düğmesi/);
  assert.equal((await app.get('/api/conv/search?account=a1&q=x')).results.length, 0); // tek harf aranmaz
});

test('boşta kalan oturumun süreci kapatılır; etkin oturuma dokunulmaz', async (t) => {
  const dir = tmpDir(); const cwd = path.join(dir, 'proje'); fs.mkdirSync(cwd, { recursive: true });
  const app = await startApp({ dir, store: { accounts: accountsFor(dir), sessions: [], active: null, recents: [] } });
  t.after(() => app.stop());
  const a = (await app.post('/api/new', { account: 'a1', cwd })).session;
  const b = (await app.post('/api/new', { account: 'a1', cwd })).session; // son açılan etkin oturumdur
  await app.post('/api/open-session', { sid: a.sid });
  await app.post('/api/open-session', { sid: b.sid });
  await app.waitFor((m) => m.t === 'state' && m.id === a.sid && m.s.running);
  await app.waitFor((m) => m.t === 'state' && m.id === b.sid && m.s.running);
  const soon = await app.post('/api/idle/reap', { now: Date.now() + 60 * 1000 });
  assert.equal(soon.stopped, 0); // henüz boşta sayılmaz
  const later = await app.post('/api/idle/reap', { now: Date.now() + 16 * 60 * 1000 });
  assert.equal(later.stopped, 1);
  const ev = await app.waitFor((m) => m.t === 'idle-stop');
  assert.equal(ev.id, a.sid);
});

test('sohbetin izin kipi saklanır ve uygulama yeniden açılınca aynı kiple sürer', async () => {
  const dir = tmpDir(); const cwd = path.join(dir, 'proje'); fs.mkdirSync(cwd, { recursive: true });
  // Birinci oturum süren bir sohbet (devam ettirilir), ikincisi yeni.
  const store = { accounts: accountsFor(dir), sessions: [{ sid: 'aaaaaaaaaa', account: 'a1', cwd, claudeId: uuid(5), lastUsed: 2 }, { sid: 'bbbbbbbbbb', account: 'a1', cwd, lastUsed: 1 }], active: 'aaaaaaaaaa', recents: [] };
  let app = await startApp({ dir, store });
  try { assert.equal((await app.post('/api/mode', { sid: 'aaaaaaaaaa', mode: 'auto' })).ok, true); } finally { await app.stop(); }
  const saved = JSON.parse(fs.readFileSync(path.join(app.data, 'ayarlar.json'), 'utf8')).sessions;
  assert.equal(saved.find((x) => x.sid === 'aaaaaaaaaa').mode, 'auto');
  assert.equal(saved.find((x) => x.sid === 'bbbbbbbbbb').mode, undefined); // öbür sohbete bulaşmaz
  // Yeniden açılış: süreç başlamadan da kip bilinir; ilk tur kayıtlı kiple çalışır (devam eden sohbette de).
  app = await startApp({ dir });
  try {
    const boot = await app.get('/api/init');
    assert.equal(boot.sessions.find((x) => x.sid === 'aaaaaaaaaa').mode, 'auto');
    await app.post('/api/send', { sid: 'aaaaaaaaaa', text: 'yine merhaba' });
    const ev = await app.waitFor((m) => m.t === 'ev' && m.id === 'aaaaaaaaaa' && m.m.type === 'assistant' && JSON.stringify(m.m).includes('İzin kipi'));
    assert.ok(JSON.stringify(ev.m).includes('İzin kipi: auto'), JSON.stringify(ev.m).slice(0, 400));
    assert.ok(JSON.stringify(ev.m).includes('Devam edilen sohbet: ' + uuid(5)));
    await app.post('/api/send', { sid: 'bbbbbbbbbb', text: 'öbür sohbet' });
    const other = await app.waitFor((m) => m.t === 'ev' && m.id === 'bbbbbbbbbb' && m.m.type === 'assistant' && JSON.stringify(m.m).includes('İzin kipi'));
    assert.ok(JSON.stringify(other.m).includes('İzin kipi: default'));
  } finally { await app.stop(); }
});

test('klasör varsayılanları yeni oturuma uygulanır; istemler ve hesap tercihi saklanır', async (t) => {
  const dir = tmpDir(); const cwd = path.join(dir, 'proje'); fs.mkdirSync(cwd, { recursive: true });
  const app = await startApp({ dir, store: { accounts: accountsFor(dir), sessions: [{ sid: 'aaaaaaaaaa', account: 'a1', cwd, effort: 'high', model: 'sonnet', lastUsed: 1 }], active: 'aaaaaaaaaa', recents: [] } });
  t.after(() => app.stop());
  const saved = await app.post('/api/project/defaults', { sid: 'aaaaaaaaaa' });
  assert.equal(saved.projects[cwd.toLowerCase()].effort, 'high');
  const made = (await app.post('/api/new', { account: 'a2', cwd })).session;
  assert.equal(made.effort, 'high');
  assert.equal(made.model, 'sonnet');
  const cleared = await app.post('/api/project/defaults', { sid: 'aaaaaaaaaa', clear: true });
  assert.equal(cleared.projects[cwd.toLowerCase()], undefined);
  const p = await app.post('/api/prompts', { prompts: [{ name: ' Gözden geçir ', text: 'Bu değişikliği gözden geçir.' }, { name: '', text: 'adsız' }] });
  assert.deepEqual(p.prompts, [{ name: 'Gözden geçir', text: 'Bu değişikliği gözden geçir.' }]);
  const pref = await app.post('/api/account/chat-browser', { id: 'a2', own: true });
  assert.equal(pref.accounts.a2.chatInDefault, true);
  const init = await app.get('/api/init');
  assert.equal(init.prompts.length, 1);
  assert.equal(init.accounts.a2.chatInDefault, true);
});

test('dalın PR durumu GitHub CLI çıktısından okunur', async (t) => {
  const dir = tmpDir(); const repo = path.join(dir, 'depo'); const git = gitRepo(repo);
  git('remote', 'add', 'origin', 'https://github.com/ornek/depo.git');
  git('switch', '-q', '-c', 'ozellik');
  const app = await startApp({ dir, store: { accounts: accountsFor(dir), sessions: [], active: null, recents: [] },
    env: { CLAUDE_IKILI_GH_CMD: JSON.stringify([process.execPath, path.join(__dirname, 'fake-gh.js')]) } });
  t.after(() => app.stop());
  const { session } = await app.post('/api/new', { account: 'a1', cwd: repo });
  const r = await app.get('/api/pr?sid=' + session.sid);
  assert.equal(r.pr.number, 12);
  assert.equal(r.pr.pending, 1);
  assert.equal(r.pr.bad, 0);
  assert.equal(r.compare, 'https://github.com/ornek/depo/compare/ozellik?expand=1');
});

test('kullanım geçmişine nokta yazılır', async (t) => {
  const dir = tmpDir();
  const app = await startApp({ dir, store: { accounts: accountsFor(dir), sessions: [], active: null, recents: [] } });
  t.after(() => app.stop());
  await app.get('/api/usage?account=a1');
  const h = await app.get('/api/usage/history?account=a1');
  assert.equal(h.points.length, 1);
  assert.equal(typeof h.points[0].h5, 'number');
  assert.equal((await app.get('/api/usage/history?account=a2')).points.length, 0);
});

test('dış program başlatılamazsa sunucu ayakta kalır', async (t) => {
  const app = await startApp({ env: { CLAUDE_IKILI_BROWSER_CMD: JSON.stringify([path.join(os.tmpdir(), 'olmayan-klasor-tandem', 'yok.exe')]) } });
  t.after(app.stop);
  await app.post('/api/account/web', { account: 'a1', page: 'usage' });
  await new Promise((r) => setTimeout(r, 700));
  const ping = await app.get('/api/init');
  assert.ok(ping && ping.accounts, 'sunucu yanıt vermiyor');
});

test('klasörü silinmiş oturum anlaşılır hata verir, takılı kalmaz', async (t) => {
  const dir = tmpDir();
  const gone = path.join(dir, 'silinecek');
  fs.mkdirSync(gone);
  const app = await startApp({ dir, store: { sessions: [{ sid: 'aaaaaaaaaa', account: 'a1', cwd: gone, lastUsed: Date.now() }], active: 'aaaaaaaaaa' } });
  t.after(app.stop);
  fs.rmSync(gone, { recursive: true, force: true });
  const open = await app.post('/api/open-session', { sid: 'aaaaaaaaaa' });
  assert.equal(open.ok, false);
  assert.match(open.error, /Klasör bulunamadı/);
  const sent = await app.post('/api/send', { sid: 'aaaaaaaaaa', text: 'merhaba' });
  assert.equal(sent.ok, false);
  assert.match(sent.error, /Klasör bulunamadı/);
  const init = await app.get('/api/init');
  assert.ok(init.accounts, 'sunucu yanıt vermiyor');
});

test('bozuk ayar dosyası uygulamayı düşürmez; kopyası saklanır', async () => {
  for (const content of ['{"accounts": [', 'null', '[1,2]', '{"sessions": "x", "settings": 5, "recents": [1, null], "projects": [], "active": {}}']) {
    const dir = tmpDir();
    fs.mkdirSync(path.join(dir, 'veri'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'veri', 'ayarlar.json'), content);
    const app = await startApp({ dir });
    try {
      const init = await app.get('/api/init');
      assert.equal(Object.keys(init.accounts).length, 2, content);
      assert.deepEqual(init.sessions, [], content);
      if (content !== '{"sessions": "x", "settings": 5, "recents": [1, null], "projects": [], "active": {}}') {
        assert.equal(fs.readFileSync(path.join(dir, 'veri', 'ayarlar.bozuk.json'), 'utf8'), content);
      }
      const made = await app.post('/api/new', { account: 'a1', cwd: dir });
      assert.equal(made.ok, true);
      assert.doesNotThrow(() => JSON.parse(fs.readFileSync(path.join(dir, 'veri', 'ayarlar.json'), 'utf8')));
      assert.equal(fs.existsSync(path.join(dir, 'veri', 'ayarlar.json.tmp')), false);
    } finally { await app.stop(); }
  }
});

test('bozuk geçmiş satırı ve geçersiz istekler sunucuyu düşürmez', async (t) => {
  const dir = tmpDir();
  fs.mkdirSync(path.join(dir, 'veri', 'gecmis'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'veri', 'gecmis', 'aaaaaaaaaa.jsonl'), '{"type":"ikili_user","text":"ilk","ts":1}\nbozuk satır {{{\n\n{"type":"ikili_user","text":"ikinci","ts":2}\n');
  const app = await startApp({ dir, store: { sessions: [{ sid: 'aaaaaaaaaa', account: 'a1', cwd: dir, lastUsed: Date.now() }], active: 'aaaaaaaaaa' } });
  t.after(app.stop);
  const hist = await app.get('/api/history?sid=aaaaaaaaaa');
  assert.ok(Array.isArray(hist), 'geçmiş: ' + JSON.stringify(hist).slice(0, 200));
  assert.equal(hist.filter((e) => e.type === 'ikili_user').length, 2);
  // Beklenmedik gövdeler: hiçbiri sunucuyu düşürmemeli.
  for (const [p, body] of [
    ['/api/send', { sid: 'aaaaaaaaaa', text: { a: 1 }, files: 'x' }], ['/api/send', { sid: null }], ['/api/new', { account: 'a1', cwd: 5 }], ['/api/new', {}],
    ['/api/settings', { zoom: 'büyük', theme: 7, lang: [], idleMinutes: -3 }], ['/api/session/update', { sid: 'aaaaaaaaaa', title: { x: 1 }, pinned: 'evet' }],
    ['/api/perm', { sid: 'aaaaaaaaaa', id: 'yok', answer: null }], ['/api/model', { sid: 'aaaaaaaaaa', model: '../../x' }], ['/api/effort', { sid: 'aaaaaaaaaa', effort: 9 }],
    ['/api/mode', { sid: 'aaaaaaaaaa', mode: 'yok' }], ['/api/resume', { sid: 'aaaaaaaaaa', id: '../../etc' }], ['/api/rewind', { sid: 'aaaaaaaaaa' }], ['/api/open', { url: 'file:///C:/Windows/System32/calc.exe' }],
    ['/api/open', { reveal: 5 }], ['/api/git/revert', { sid: 'aaaaaaaaaa', file: '..\\..\\x' }], ['/api/worktree/remove', { root: 5, dir: null }], ['/api/account/rename', { account: 'a1', label: 9 }],
    ['/api/account/remove', { account: 'yok' }], ['/api/prompts', { prompts: 'x' }], ['/api/project/defaults', { cwd: 5 }], ['/api/mcp/add', { sid: 'aaaaaaaaaa', name: '../x', kind: 'http', target: 'ftp://x' }],
    ['/api/cc/rule', { sid: 'aaaaaaaaaa', account: 'a1', scope: 'yok', list: 'allow', rule: 'x', op: 'add' }], ['/api/term/start', { sid: 'yok' }], ['/api/close', { sid: 'yok' }], ['/api/fork', { sid: 'yok' }],
  ]) {
    const r = await fetch(app.base + p, { method: 'POST', headers: { ...app.headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    assert.ok(r.status < 500, `${p} ${JSON.stringify(body)} → ${r.status}`);
  }
  const bad = await fetch(app.base + '/api/send', { method: 'POST', headers: { ...app.headers, 'Content-Type': 'application/json' }, body: '{bozuk json' });
  assert.ok(bad.status < 500, 'bozuk JSON gövdesi → ' + bad.status);
  for (const p of ['/..%2f..%2fpackage.json', '/%2e%2e/%2e%2e/package.json', '/api/file?sid=aaaaaaaaaa&path=C:%5CWindows%5Cwin.ini', '/api/history?sid=../../x', '/api/diff?sid=aaaaaaaaaa&file=..%5C..%5Cx', '/api/ls?dir=%00']) {
    const r = await fetch(app.base + p, { headers: app.headers });
    assert.ok(r.status < 500, `${p} → ${r.status}`);
    const text = await r.text();
    assert.ok(!text.includes('"name": "tandem"') && !/\[fonts\]|for 16-bit app support/i.test(text), p + ' klasör dışındaki dosyayı verdi');
  }
  const init = await app.get('/api/init');
  assert.ok(init.accounts, 'sunucu yanıt vermiyor');
  // Geçersiz değerler kayda geçmemiş olmalı.
  assert.equal(init.settings.zoom, 100); assert.equal(init.settings.theme, 'dark'); assert.equal(init.settings.lang, null); assert.equal(init.settings.idleMinutes, 15);
  const kept = init.sessions.find((x) => x.sid === 'aaaaaaaaaa');
  assert.ok(kept && (kept.title == null || typeof kept.title === 'string') && (kept.pinned == null || typeof kept.pinned === 'boolean'), 'oturum kaydı kirlendi: ' + JSON.stringify(kept));
  assert.equal(init.accounts.a1.label, 'Hesap 1');
  assert.ok(Array.isArray(init.prompts) && init.sessions.length === 1, 'kayıtlı istemler ya da oturum listesi kirlendi');
  assert.equal(fs.existsSync(path.join(dir, 'veri', 'hata.log')), false, 'beklenmeyen hata günlüğe düştü: ' + (fs.existsSync(path.join(dir, 'veri', 'hata.log')) ? fs.readFileSync(path.join(dir, 'veri', 'hata.log'), 'utf8').slice(0, 600) : ''));
});

test('listede olmayan model kimliği seçilebilir; olmayan ve geçersiz ad reddedilir', async (t) => {
  const dir = tmpDir(); const cwd = path.join(dir, 'proje'); fs.mkdirSync(cwd, { recursive: true });
  let app = await startApp({ dir, store: { accounts: accountsFor(dir), sessions: [], active: null, recents: [] } });
  t.after(() => app.stop());
  const sid = (await app.post('/api/new', { account: 'a1', cwd })).session.sid;
  assert.equal((await app.post('/api/model', { sid, model: 'claude-opus-5-6' })).ok, true);
  assert.equal((await app.get('/api/init')).sessions[0].model, 'claude-opus-5-6', 'seçim saklanmadı');
  const missing = await app.post('/api/model', { sid, model: 'yok-model-1' });
  assert.equal(missing.ok, false);
  assert.match(missing.error, /not found/);
  for (const bad of ['', 'a b', '../x', 'x"y', 'a'.repeat(101)]) assert.equal((await app.post('/api/model', { sid, model: bad })).ok, false, bad.slice(0, 20));
  assert.equal((await app.get('/api/init')).sessions[0].model, 'claude-opus-5-6', 'reddedilen ad seçimi değiştirdi');
  // Uygulama yeniden açılınca süreç seçilen modelle başlar.
  await app.stop();
  app = await startApp({ dir });
  await app.post('/api/send', { sid, text: 'argümanlar' });
  const said = await app.waitFor((m) => m.t === 'ev' && m.id === sid && m.m.type === 'assistant' && JSON.stringify(m.m).includes('ARGS'));
  const args = JSON.parse(said.m.message.content[0].text.slice(5));
  assert.equal(args[args.indexOf('--model') + 1], 'claude-opus-5-6');
});
