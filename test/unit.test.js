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
