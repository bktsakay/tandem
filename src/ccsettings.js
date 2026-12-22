'use strict';
// Claude Code'un kendi ayar dosyalarını okuma ve düzenleme (hesap ve proje kapsamı).
// Yalnız bilinen anahtarlar değiştirilir; dosyanın geri kalanına dokunulmaz ve ilk
// yazmadan önce bir yedek alınır. Kimlik bilgisi içeren dosyalara dokunulmaz.

const fs = require('fs');
const os = require('os');
const path = require('path');

const HOME = os.homedir();
const MODES = ['default', 'acceptEdits', 'plan', 'auto'];
const EFFORTS = ['low', 'medium', 'high', 'xhigh'];
const CHANNELS = ['latest', 'stable'];
const LISTS = ['allow', 'deny', 'ask'];

const userFile = (configDir) => path.join(configDir || path.join(HOME, '.claude'), 'settings.json');
const scopeFile = (scope, configDir, cwd) => {
  if (scope === 'user') return userFile(configDir);
  if (!cwd) return null;
  if (scope === 'local') return path.join(cwd, '.claude', 'settings.local.json');
  if (scope === 'project') return path.join(cwd, '.claude', 'settings.json');
  return null;
};

function read(file) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch { return { ok: true, exists: false, data: {} }; }
  try {
    const data = JSON.parse(raw.replace(/^\uFEFF/, ''));
    if (!data || typeof data !== 'object' || Array.isArray(data)) return { ok: false, error: 'Ayar dosyası beklenen biçimde değil.' };
    return { ok: true, exists: true, data };
  } catch { return { ok: false, error: 'Ayar dosyası bozuk (JSON okunamadı); elle düzeltmen gerekiyor.' }; }
}

// Dosyayı okur, değiştirir, geri yazar. Dosya bozuksa hiçbir şey yazılmaz.
function update(file, mutate) {
  const cur = read(file);
  if (!cur.ok) return cur;
  const data = cur.data;
  mutate(data);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const backup = file + '.tandem-yedek';
    if (cur.exists && !fs.existsSync(backup)) fs.copyFileSync(file, backup); // ilk değişiklikten önceki hal
    fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
  } catch (e) { return { ok: false, error: 'Ayar dosyası yazılamadı: ' + e.message }; }
  return { ok: true };
}

// Hesabın genel ayarları (Ayarlar › Claude Code).
function getSettings(configDir) {
  const file = userFile(configDir);
  const r = read(file);
  if (!r.ok) return { ...r, file };
  const d = r.data;
  const perms = d.permissions && typeof d.permissions === 'object' ? d.permissions : {};
  return {
    ok: true, file, exists: r.exists,
    values: {
      model: typeof d.model === 'string' ? d.model : '',
      effortLevel: EFFORTS.includes(d.effortLevel) ? d.effortLevel : '',
      defaultMode: MODES.includes(perms.defaultMode) ? perms.defaultMode : '',
      autoUpdatesChannel: CHANNELS.includes(d.autoUpdatesChannel) ? d.autoUpdatesChannel : '',
      cleanupPeriodDays: Number.isFinite(d.cleanupPeriodDays) ? d.cleanupPeriodDays : '',
    },
    info: {
      hooks: d.hooks && typeof d.hooks === 'object' ? Object.values(d.hooks).reduce((n, v) => n + (Array.isArray(v) ? v.length : 0), 0) : 0,
      plugins: d.enabledPlugins && typeof d.enabledPlugins === 'object' ? Object.values(d.enabledPlugins).filter(Boolean).length : 0,
      env: d.env && typeof d.env === 'object' ? Object.keys(d.env).length : 0,
    },
  };
}

// Tek bir ayarı değiştirir; boş değer anahtarı siler (Claude Code'un varsayılanına döner).
function setSetting(configDir, key, value) {
  const file = userFile(configDir);
  const v = value == null ? '' : value;
  if (key === 'model') {
    if (v !== '' && !/^[\w.\-\[\]:]{1,80}$/.test(String(v))) return { ok: false, error: 'Geçersiz model adı.' };
    return update(file, (d) => { if (v === '') delete d.model; else d.model = String(v); });
  }
  if (key === 'effortLevel') {
    if (v !== '' && !EFFORTS.includes(v)) return { ok: false, error: 'Geçersiz efor.' };
    return update(file, (d) => { if (v === '') delete d.effortLevel; else d.effortLevel = v; });
  }
  if (key === 'autoUpdatesChannel') {
    if (v !== '' && !CHANNELS.includes(v)) return { ok: false, error: 'Geçersiz kanal.' };
    return update(file, (d) => { if (v === '') delete d.autoUpdatesChannel; else d.autoUpdatesChannel = v; });
  }
  if (key === 'cleanupPeriodDays') {
    const n = Number(v);
    if (v !== '' && (!Number.isInteger(n) || n < 1 || n > 3650)) return { ok: false, error: '1 ile 3650 arasında bir gün sayısı gir.' };
    return update(file, (d) => { if (v === '') delete d.cleanupPeriodDays; else d.cleanupPeriodDays = n; });
  }
  if (key === 'defaultMode') {
    if (v !== '' && !MODES.includes(v)) return { ok: false, error: 'Geçersiz izin kipi.' };
    return update(file, (d) => {
      if (!d.permissions || typeof d.permissions !== 'object') d.permissions = {};
      if (v === '') delete d.permissions.defaultMode; else d.permissions.defaultMode = v;
      if (!Object.keys(d.permissions).length) delete d.permissions;
    });
  }
  return { ok: false, error: 'Bilinmeyen ayar.' };
}

// İzin kuralları: hesap, proje (yerel) ve proje (paylaşılan) kapsamları.
function getRules(configDir, cwd) {
  const scopes = [];
  for (const id of ['user', 'local', 'project']) {
    const file = scopeFile(id, configDir, cwd);
    if (!file) continue;
    const r = read(file);
    const perms = r.ok && r.data.permissions && typeof r.data.permissions === 'object' ? r.data.permissions : {};
    const list = (k) => (Array.isArray(perms[k]) ? perms[k].filter((x) => typeof x === 'string') : []);
    scopes.push({ id, file, error: r.ok ? null : r.error, allow: list('allow'), deny: list('deny'), ask: list('ask') });
  }
  return scopes;
}

function changeRule(configDir, cwd, scope, list, rule, op) {
  const file = scopeFile(scope, configDir, cwd);
  if (!file) return { ok: false, error: 'Bu kapsam için açık bir oturum gerekiyor.' };
  if (!LISTS.includes(list)) return { ok: false, error: 'Geçersiz liste.' };
  const text = String(rule || '').trim();
  if (!text || text.length > 400 || /[\r\n]/.test(text)) return { ok: false, error: 'Kural boş ya da çok uzun.' };
  return update(file, (d) => {
    if (!d.permissions || typeof d.permissions !== 'object') d.permissions = {};
    const cur = Array.isArray(d.permissions[list]) ? d.permissions[list] : [];
    if (op === 'add') { if (!cur.includes(text)) cur.push(text); d.permissions[list] = cur; }
    else { d.permissions[list] = cur.filter((x) => x !== text); if (!d.permissions[list].length) delete d.permissions[list]; }
    if (!Object.keys(d.permissions).length) delete d.permissions;
  });
}

// Ayar dosyasını düzenleyicide açmak için: yoksa boş bir dosya oluşturur.
function ensureFile(scope, configDir, cwd) {
  const file = scopeFile(scope, configDir, cwd);
  if (!file) return null;
  if (!fs.existsSync(file)) { try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, '{}\n'); } catch { return null; } }
  return file;
}

// "komut arg1 "tırnaklı arg"" metnini argüman dizisine çevirir (kabuk kullanılmaz).
function splitArgs(text) {
  const out = [];
  const re = /"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(String(text || '')))) out.push(m[1] != null ? m[1].replace(/\\(.)/g, '$1') : (m[2] != null ? m[2] : m[3]));
  return out;
}

module.exports = { getSettings, setSetting, getRules, changeRule, ensureFile, splitArgs };
