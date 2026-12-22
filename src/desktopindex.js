'use strict';
// Claude masaüstü uygulamasının oturum dizini — isteğe bağlı ve SALT OKUNUR (Ayarlar › Genel'den açılır).
// Uygulama, Code sekmesindeki her oturum için hesap bazında küçük bir kayıt tutar:
//   <veri klasörü>/claude-code-sessions/<hesap kimliği>/<kurum kimliği>/local_<kimlik>.json
// Buradan yalnız şunlar okunur: oturumun Claude Code sohbet kimliği, adı, sabitli ve arşivli olup olmadığı.
// Bu düzen belgelenmemiştir; uygulama güncellenince değişebilir. Okunamazsa sessizce boş döner.
const fs = require('fs');
const path = require('path');
const os = require('os');

const fsp = fs.promises;
let cache = { at: 0, map: null };

// Dizinin bulunabileceği yerler (kurulum türüne göre değişir).
async function roots() {
  if (process.env.CLAUDE_IKILI_DESKTOP_DIR) return [process.env.CLAUDE_IKILI_DESKTOP_DIR]; // sınama için
  const out = [];
  const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const roaming = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  const add = async (dir) => { try { if ((await fsp.stat(dir)).isDirectory()) out.push(dir); } catch { /* yok */ } };
  await add(path.join(roaming, 'Claude', 'claude-code-sessions'));
  for (const base of [path.join(local, 'Claude-Data'), path.join(local, 'Packages')]) {
    let names = [];
    try { names = await fsp.readdir(base); } catch { continue; }
    for (const n of names) {
      if (base.endsWith('Packages')) { if (/^claude/i.test(n)) await add(path.join(base, n, 'LocalCache', 'Roaming', 'Claude', 'claude-code-sessions')); }
      else await add(path.join(base, n, 'claude-code-sessions'));
    }
  }
  return out;
}

// Sohbet kimliği -> { account, title, starred, archived }
async function readDesktopIndex() {
  if (cache.map && Date.now() - cache.at < 30000) return cache.map;
  const map = new Map();
  try {
    for (const root of await roots()) {
      for (const account of await fsp.readdir(root).catch(() => [])) {
        if (!/^[0-9a-f-]{36}$/i.test(account)) continue;
        for (const org of await fsp.readdir(path.join(root, account)).catch(() => [])) {
          const dir = path.join(root, account, org);
          for (const name of await fsp.readdir(dir).catch(() => [])) {
            if (!/^local_[0-9a-f-]{36}\.json$/i.test(name)) continue;
            let j;
            try {
              const st = await fsp.stat(path.join(dir, name));
              if (st.size > 4 * 1024 * 1024) continue;
              j = JSON.parse(await fsp.readFile(path.join(dir, name), 'utf8'));
            } catch { continue; }
            const info = { account, title: typeof j.title === 'string' ? j.title.slice(0, 120) : '', starred: !!j.isStarred, archived: !!j.isArchived };
            for (const id of [j.cliSessionId, j.lastAssistantCliSessionId]) if (typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id)) map.set(id, info);
          }
        }
      }
    }
  } catch { /* dizin okunamadı: boş */ }
  cache = { at: Date.now(), map };
  return map;
}

module.exports = { readDesktopIndex };
