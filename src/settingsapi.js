'use strict';
// Ayarlar penceresinin sunucu uçları: Claude Code ayarları, izin kuralları,
// bağdaştırıcı (MCP) ekleme/kaldırma ve sohbet başına kullanım.

const cc = require('./ccsettings');
const project = require('./project');
const { readDesktopIndex } = require('./desktopindex');
const { searchConversations } = require('./convsearch');

module.exports = function createSettingsApi(ctx) {
  // ctx: { accounts(), findSession(sid), chats, dropChat(sid), openWithShell(target), runOnce(account, args, timeout, cwd) }
  const account = (id) => ctx.accounts()[id] || null;
  const forSession = (sid) => {
    const meta = ctx.findSession(String(sid || ''));
    return meta ? { meta, acc: account(meta.account) } : null;
  };

  async function get(p, q) {
    if (p === '/api/cc/settings') {
      const acc = account(q.get('account') || '');
      return acc ? cc.getSettings(acc.configDir) : { ok: false, error: 'Bilinmeyen hesap.' };
    }
    if (p === '/api/cc/rules') {
      const s = forSession(q.get('sid'));
      const acc = s ? s.acc : account(q.get('account') || '');
      if (!acc) return { ok: false, error: 'Bilinmeyen hesap.' };
      return { ok: true, cwd: s ? s.meta.cwd : null, scopes: cc.getRules(acc.configDir, s ? s.meta.cwd : null) };
    }
    if (p === '/api/conv/all' || p === '/api/conv/search') { // hesabın bu bilgisayardaki tüm Claude Code sohbetleri; içlerinde arama
      const id = q.get('account') || '';
      const acc = account(id);
      if (!acc) return { ok: false, error: 'Bilinmeyen hesap.' };
      // Tandem'de zaten açık olan sohbetler işaretlenir.
      const open = new Map(ctx.sessions().filter((m) => m.account === id && m.claudeId).map((m) => [m.claudeId, m.sid]));
      // Kayıtlar ortak klasörde durduğundan sohbet başka bir hesabın oturumunda da açık olabilir.
      const elsewhere = new Map(ctx.sessions().filter((m) => m.account !== id && m.claudeId).map((m) => [m.claudeId, m.sid]));
      const all = await project.listAllConversations(acc.configDir);
      // known: girişli hesabın kimliği okunabildi; o zaman başka hesapların sohbetleri ayrılabilir.
      // İsteğe bağlı: Claude masaüstü uygulamasının oturum dizini hesabı kesinleştirir, adı, sabitlemeyi ve arşivi verir.
      const desk = ctx.settings().useDesktopIndex ? await readDesktopIndex() : null;
      const items = all.items.map((c) => {
        const d = desk && desk.get(c.id);
        const item = { ...c, openSid: open.get(c.id) || null, openElsewhere: elsewhere.get(c.id) || null };
        if (d) {
          if (all.me) item.own = d.account === all.me ? 'yes' : 'no';
          if (d.title) item.title = d.title;
          item.starred = d.starred; item.archived = d.archived;
        }
        return item;
      });
      if (p === '/api/conv/search') {
        // Yalnız bu hesabın sohbetlerinde aranır (başka hesaba ait ve sahibi belirsiz olanlar dışarıda kalır).
        const mine = items.filter((c) => !all.known || c.own === 'yes' || c.own === 'cli');
        return searchConversations(acc.configDir, mine, q.get('q') || '');
      }
      return { ok: true, known: all.known, desktop: !!desk, items };
    }
    if (p === '/api/session-usage') {
      const c = ctx.chats.get(q.get('sid') || '');
      if (!c || !c.running) return { ok: false };
      const u = await c.usage();
      return u.ok ? { ok: true, session: u.session || null } : { ok: false };
    }
    return undefined;
  }

  async function post(p, body) {
    if (p === '/api/cc/settings') {
      const acc = account(body.account);
      return acc ? cc.setSetting(acc.configDir, String(body.key || ''), body.value) : { ok: false, error: 'Bilinmeyen hesap.' };
    }
    if (p === '/api/cc/rule') {
      const s = forSession(body.sid);
      const acc = s ? s.acc : account(body.account);
      if (!acc) return { ok: false, error: 'Bilinmeyen hesap.' };
      return cc.changeRule(acc.configDir, s ? s.meta.cwd : null, String(body.scope || ''), String(body.list || ''), body.rule, body.op === 'add' ? 'add' : 'remove');
    }
    if (p === '/api/cc/open') { // ayar dosyasını varsayılan düzenleyicide aç
      const s = forSession(body.sid);
      const acc = s ? s.acc : account(body.account);
      if (!acc) return { ok: false, error: 'Bilinmeyen hesap.' };
      const file = cc.ensureFile(String(body.scope || 'user'), acc.configDir, s ? s.meta.cwd : null);
      if (!file) return { ok: false, error: 'Dosya açılamadı.' };
      ctx.openWithShell(file);
      return { ok: true };
    }
    if (p === '/api/mcp/add' || p === '/api/mcp/remove') {
      const s = forSession(body.sid);
      if (!s) return { ok: false, error: 'Bağdaştırıcıları yönetmek için bir oturum açık olmalı.' };
      const name = String(body.name || '').trim();
      if (!/^[\w.-]{1,40}$/.test(name)) return { ok: false, error: 'Ad yalnız harf, rakam, nokta, tire ve alt çizgi içerebilir.' };
      let args;
      if (p === '/api/mcp/remove') args = ['mcp', 'remove', name];
      else {
        const scope = body.scope === 'local' ? 'local' : 'user';
        const transport = ['http', 'sse', 'stdio'].includes(body.transport) ? body.transport : 'http';
        const target = String(body.target || '').trim();
        if (transport === 'stdio') {
          const argv = cc.splitArgs(target);
          if (!argv.length) return { ok: false, error: 'Çalıştırılacak komutu yaz.' };
          args = ['mcp', 'add', '--scope', scope, '--transport', 'stdio', name, '--', ...argv];
        } else {
          if (!/^https?:\/\/[^\s]+$/i.test(target)) return { ok: false, error: 'http:// ya da https:// ile başlayan bir adres gir.' };
          args = ['mcp', 'add', '--scope', scope, '--transport', transport, name, target];
        }
      }
      const r = await ctx.runOnce(s.acc, args, 30000, s.meta.cwd);
      if (r.code !== 0) return { ok: false, error: (r.out || r.error || 'Komut başarısız oldu').trim().split('\n').slice(-3).join(' ').slice(0, 400) };
      ctx.dropChat(s.meta.sid); // değişiklik Claude yeniden açılınca geçerli olur
      return { ok: true, restart: true };
    }
    return undefined;
  }

  return { get, post };
};
