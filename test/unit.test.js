'use strict';
// Sunucu modüllerinin birim testleri: sohbet kayıtları, hesap ayrımı, Claude Code ayar dosyası.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { tmpDir, writeRecord, uuid } = require('./helpers');
const project = require('../src/project');
const cc = require('../src/ccsettings');

const ME = 'aaaa1111-0000-4000-8000-000000000001';
const OTHER = 'bbbb2222-0000-4000-8000-000000000002';

test('sohbetler girişli hesaba göre ayrılır ve adını oturum adından alır', async () => {
  const dir = tmpDir(); const cfg = path.join(dir, 'cfg'); const cwd = path.join(dir, 'proje');
  fs.mkdirSync(cwd, { recursive: true }); fs.mkdirSync(cfg, { recursive: true });
  fs.writeFileSync(path.join(cfg, '.claude.json'), JSON.stringify({ oauthAccount: { accountUuid: ME } }));
  writeRecord(cfg, cwd, uuid(1), { owner: ME, title: 'Benim sohbetim' });
  writeRecord(cfg, cwd, uuid(2), { owner: OTHER, title: 'Başkasının sohbeti' });
  writeRecord(cfg, cwd, uuid(3), { entry: 'sdk-cli', last: 'komut satırından son ileti' });
  writeRecord(cfg, cwd, uuid(4), {});
  const r = await project.listAllConversations(cfg);
  assert.equal(r.known, true);
  const by = Object.fromEntries(r.items.map((c) => [c.id, c]));
  assert.equal(by[uuid(1)].own, 'yes');
  assert.equal(by[uuid(1)].title, 'Benim sohbetim');
  assert.equal(by[uuid(2)].own, 'no');
  assert.equal(by[uuid(3)].own, 'cli');
  assert.equal(by[uuid(4)].own, 'unknown');
  assert.equal(by[uuid(1)].exists, true);
});

test('klasör ve sahip kaydın başında değilse de bulunur: uzun ilk satırlar, taşınmış klasör, ortadaki sahip', async () => {
  const dir = tmpDir(); const cfg = path.join(dir, 'cfg'); const cwd = path.join(dir, 'proje'); const eski = path.join(dir, 'eski-yer');
  fs.mkdirSync(path.join(cwd, 'alt'), { recursive: true }); fs.mkdirSync(cfg, { recursive: true });
  fs.writeFileSync(path.join(cfg, '.claude.json'), JSON.stringify({ oauthAccount: { accountUuid: ME } }));
  const pdir = path.join(cfg, 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-')); fs.mkdirSync(pdir, { recursive: true });
  const line = (id, c, text) => JSON.stringify({ type: 'user', uuid: 'u-' + id + Math.random(), sessionId: id, cwd: c, entrypoint: 'claude-desktop', isSidechain: false, message: { role: 'user', content: text } });
  const pad = (kb) => JSON.stringify({ type: 'attachment', rendered: 'x'.repeat(kb * 1024) });
  const owner = (id, who) => JSON.stringify({ type: 'bridge-session', sessionId: id, ownerAccountUuid: who });
  // 1: klasör alanı ilk 64 KB'tan sonra gelir; sahip "session-owner" satırında yazar.
  fs.writeFileSync(path.join(pdir, uuid(1) + '.jsonl'), [JSON.stringify({ type: 'session-owner', accountUuid: ME, sessionId: uuid(1) }), pad(200), line(uuid(1), cwd, 'geç gelen klasör')].join('\n') + '\n');
  // 2: sohbet başka klasörde başlamış, klasör sonradan taşınmış; son satırlar alt klasörde. Sahip dosyanın ortasında.
  fs.writeFileSync(path.join(pdir, uuid(2) + '.jsonl'), [line(uuid(2), eski, 'eski yerde'), pad(900), pad(900), pad(900), owner(uuid(2), OTHER), owner(uuid(2), ME), pad(900), pad(900), line(uuid(2), cwd, 'yeni yerde'), pad(300), line(uuid(2), path.join(cwd, 'alt'), 'alt klasörde')].join('\n') + '\n');
  // 3: hiçbir yolu bu dizine uymayan kayıt listelenmez.
  fs.writeFileSync(path.join(pdir, uuid(3) + '.jsonl'), line(uuid(3), eski, 'yabancı') + '\n');
  const r = await project.listAllConversations(cfg);
  const by = Object.fromEntries(r.items.map((c) => [c.id, c]));
  assert.deepEqual(Object.keys(by).sort(), [uuid(1), uuid(2)]);
  assert.equal(by[uuid(1)].cwd, cwd); assert.equal(by[uuid(1)].own, 'yes');
  assert.equal(by[uuid(2)].cwd, cwd); assert.equal(by[uuid(2)].own, 'yes'); // en son yazan hesap
});

test('giriş bilgisi okunamazsa hiçbir sohbet "başka hesap" sayılmaz', async () => {
  const dir = tmpDir(); const cfg = path.join(dir, 'cfg'); const cwd = path.join(dir, 'proje');
  fs.mkdirSync(cwd, { recursive: true });
  writeRecord(cfg, cwd, uuid(1), { owner: OTHER });
  const r = await project.listAllConversations(cfg);
  assert.equal(r.known, false);
  assert.equal(r.items[0].own, 'unknown');
});

test('çok büyük sohbet kaydının son bölümü yüklenir', () => {
  const dir = tmpDir(); const cfg = path.join(dir, 'cfg'); const cwd = path.join(dir, 'proje');
  fs.mkdirSync(cwd, { recursive: true });
  writeRecord(cfg, cwd, uuid(1), { padMB: 45, first: 'en baştaki', last: 'en sondaki' });
  const entries = project.loadConversation(cfg, cwd, uuid(1), (m) => m);
  assert.equal(entries[0].type, 'ikili_note');
  const texts = entries.filter((e) => e.type === 'ikili_user').map((e) => e.text);
  assert.deepEqual(texts, ['en sondaki']);
});

test('küçük sohbet kaydı baştan sona yüklenir', () => {
  const dir = tmpDir(); const cfg = path.join(dir, 'cfg'); const cwd = path.join(dir, 'proje');
  fs.mkdirSync(cwd, { recursive: true });
  writeRecord(cfg, cwd, uuid(1), { first: 'bir', last: 'iki' });
  const entries = project.loadConversation(cfg, cwd, uuid(1), (m) => m);
  assert.deepEqual(entries.filter((e) => e.type === 'ikili_user').map((e) => e.text), ['bir', 'iki']);
  assert.equal(entries.some((e) => e.type === 'ikili_note'), false);
});

test('Claude Code ayarı değişirken dosyanın geri kalanı korunur ve yedek alınır', () => {
  const dir = tmpDir();
  const file = path.join(dir, 'settings.json');
  fs.writeFileSync(file, JSON.stringify({ hooks: { PreToolUse: [{ matcher: 'x' }] }, theme: 'dark' }));
  const r = cc.setSetting(dir, 'effortLevel', 'high');
  assert.equal(r.ok, true);
  const after = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(after.effortLevel, 'high');
  assert.deepEqual(after.hooks, { PreToolUse: [{ matcher: 'x' }] });
  assert.equal(after.theme, 'dark');
  assert.equal(fs.existsSync(file + '.tandem-yedek'), true);
});

test('izin verilmeyen ayar anahtarı reddedilir', () => {
  const dir = tmpDir();
  const r = cc.setSetting(dir, 'apiKeyHelper', 'x');
  assert.equal(r.ok, false);
});

test('hesabın sohbet klasörü ortak klasöre bağlanır; var olan kayıtlar taşınır, adaşların üzerine yazılmaz', async () => {
  const dir = tmpDir(); const shared = path.join(dir, 'varsayilan', 'projects'); const cfg = path.join(dir, 'cfg2');
  const cwdA = path.join(dir, 'a'); const cwdB = path.join(dir, 'b');
  fs.mkdirSync(cwdA, { recursive: true }); fs.mkdirSync(cwdB, { recursive: true });
  // Ortak klasörde: a projesinin bir sohbeti ve hafızası. Hesabın klasöründe: a'da başka bir sohbet ve adaş hafıza, b'de bir sohbet.
  writeRecord(path.join(dir, 'varsayilan'), cwdA, uuid(1), { owner: ME });
  const keyA = cwdA.replace(/[^a-zA-Z0-9]/g, '-');
  fs.mkdirSync(path.join(shared, keyA, 'memory'), { recursive: true }); fs.writeFileSync(path.join(shared, keyA, 'memory', 'MEMORY.md'), 'ortak');
  writeRecord(cfg, cwdA, uuid(2), { owner: OTHER }); writeRecord(cfg, cwdB, uuid(3), { owner: OTHER });
  fs.mkdirSync(path.join(cfg, 'projects', keyA, 'memory'), { recursive: true }); fs.writeFileSync(path.join(cfg, 'projects', keyA, 'memory', 'MEMORY.md'), 'hesap');
  fs.writeFileSync(path.join(cfg, '.claude.json'), JSON.stringify({ oauthAccount: { accountUuid: OTHER } }));

  assert.equal(project.shareProjects(cfg, shared), 'merged');
  assert.equal(fs.lstatSync(path.join(cfg, 'projects')).isSymbolicLink(), true);
  assert.equal(fs.readFileSync(path.join(shared, keyA, 'memory', 'MEMORY.md'), 'utf8'), 'ortak');
  assert.equal(fs.readFileSync(path.join(cfg, 'projects.eski', keyA, 'memory', 'MEMORY.md'), 'utf8'), 'hesap');
  assert.deepEqual(fs.readdirSync(path.join(cfg, 'projects.eski')), [keyA]); // yalnız adaşı olan dosya kaldı
  // Hesap artık ortak klasördeki üç sohbeti de görür; kendi ikisi "yes", ötekinin sohbeti "no".
  const r = await project.listAllConversations(cfg);
  const by = Object.fromEntries(r.items.map((c) => [c.id, c.own]));
  assert.deepEqual(by, { [uuid(1)]: 'no', [uuid(2)]: 'yes', [uuid(3)]: 'yes' });
  assert.equal(project.shareProjects(cfg, shared), 'linked'); // ikinci kez: dokunmaz
});

test('ortak klasör bağlantısı: yeni hesapta kurulur, varsayılan hesapta kurulmaz', () => {
  const dir = tmpDir(); const shared = path.join(dir, 'varsayilan', 'projects');
  assert.equal(project.shareProjects(null, shared), 'default');
  assert.equal(project.shareProjects(path.join(dir, 'varsayilan'), shared), 'default');
  const cfg = path.join(dir, 'yeni');
  assert.equal(project.shareProjects(cfg, shared), 'created');
  fs.mkdirSync(path.join(cfg, 'projects', 'x'));
  assert.equal(fs.existsSync(path.join(shared, 'x')), true);
});
