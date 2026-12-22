'use strict';
// Hesap kullanımı (5 saatlik ve haftalık sınırlar). Okuma Claude Code'un kendi "get_usage" isteğiyle yapılır.
// Hız için: son sonuç diske yazılır (açılışta hemen gösterilir), aynı anda gelen istekler tek okumada birleşir,
// oturumu açık olmayan hesap için açılan yardımcı süreç hafif kipte başlar ve kısa süre hazır tutulur.
const fs = require('fs');
const path = require('path');
const { Chat } = require('./claude');

const WARM_MS = 2 * 60 * 1000; // yardımcı süreç son okumadan sonra bu kadar açık kalır

function createUsage({ accounts, liveChat, dataDir, home }) {
  const file = path.join(dataDir, 'kullanim.json');
  let cache = {};
  try { cache = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch { cache = {}; }
  const inflight = new Map(); // hesap -> süren okuma
  const helpers = new Map();  // hesap -> { chat, timer, light }
  let lightOk = true;         // hafif kip bu Claude Code sürümünde çalışmazsa bir daha denenmez

  const save = () => { try { fs.writeFileSync(file, JSON.stringify(cache)); } catch { /* yazılamazsa önbellek yalnız bellekte kalır */ } };
  function dropHelper(id) {
    const h = helpers.get(id);
    if (!h) return;
    clearTimeout(h.timer);
    try { h.chat.stop(); } catch { /* zaten kapanmış */ }
    helpers.delete(id);
  }
  function helper(id) {
    let h = helpers.get(id);
    if (h && h.light !== lightOk) { dropHelper(id); h = null; }
    if (!h) {
      h = { chat: new Chat({ sid: 'kullanim-' + id, account: accounts()[id], cwd: home, light: lightOk, on: () => {} }), timer: null, light: lightOk };
      helpers.set(id, h);
    }
    clearTimeout(h.timer);
    h.timer = setTimeout(() => dropHelper(id), WARM_MS);
    if (h.timer.unref) h.timer.unref();
    return h.chat;
  }

  async function fetchOnce(id) {
    const live = liveChat(id);
    if (live) return live.usage();
    let r = await helper(id).usage();
    if (!r.ok && lightOk) { // hafif kip kabul edilmediyse olağan açılışla bir kez daha dene
      dropHelper(id);
      lightOk = false;
      r = await helper(id).usage();
      if (!r.ok) lightOk = true; // sorun hafif kipte değilmiş
    }
    if (!r.ok) dropHelper(id);
    return r;
  }

  function read(id) {
    if (!accounts()[id]) return Promise.resolve({ ok: false, error: 'Bilinmeyen hesap.' });
    if (inflight.has(id)) return inflight.get(id);
    const p = fetchOnce(id).then((r) => {
      if (!r.ok) return r;
      const { session, ...limits } = r; // oturuma özgü kısım önbelleğe girmez
      cache[id] = { ...limits, at: Date.now() };
      save();
      return { ...r, at: cache[id].at };
    }).finally(() => inflight.delete(id));
    inflight.set(id, p);
    return p;
  }

  return {
    read,
    cached: () => cache,
    // Hesap değişince (giriş, çıkış, kaldırma) eski hesabın bilgisi gösterilmesin.
    forget(id) { dropHelper(id); if (cache[id]) { delete cache[id]; save(); } },
    stop() { for (const id of [...helpers.keys()]) dropHelper(id); },
  };
}

module.exports = { createUsage };
