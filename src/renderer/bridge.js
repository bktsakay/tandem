'use strict';
// Arayüz ile yerel sunucu arasındaki köprü (fetch + tek WebSocket).
(() => {
  // Sunucu hata iletilerini Türkçe döndürür; arayüz İngilizceyse burada çevrilir.
  const tr = (r) => { if (r && typeof r.error === 'string') r.error = TE(r.error); return r; };
  const get = (url) => fetch(url, { cache: 'no-store' }).then((r) => r.json()).then(tr);
  // Sohbet listelerinde adsız sohbetin yer tutucu başlığı da sunucudan Türkçe gelir.
  const titles = (r) => { for (const c of (Array.isArray(r) ? r : (r && r.items) || [])) if (c && typeof c.title === 'string') c.title = TE(c.title); return r; };
  const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) })
    .then((r) => r.json())
    .catch((e) => ({ ok: false, error: 'Sunucuya ulaşılamadı: ' + e.message }))
    .then(tr);
  const handlers = {};
  const emit = (k, v) => (handlers[k] || []).forEach((fn) => fn(v));
  let ws = null;

  function connect() {
    ws = new WebSocket(`ws://${location.host}/ws`);
    ws.onmessage = (ev) => { const m = JSON.parse(ev.data); emit(m.t, m); };
    ws.onclose = (ev) => emit('lost', { replaced: ev.code === 4000 });
  }
  const sendWs = (obj) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); };

  window.ikili = {
    init: () => get('/api/init'),
    connect,
    // t: hello | ev | state | perm | permdone | exit | reset-account | auth-out | auth-exit | lost
    on: (t, fn) => { (handlers[t] = handlers[t] || []).push(fn); },

    newSession: (account, cwd) => post('/api/new', { account, cwd }),
    openSession: (sid) => post('/api/open-session', { sid }),
    close: (sid) => post('/api/close', { sid }),
    setActive: (sid) => post('/api/active', { sid }),
    reset: (sid, cwd) => post('/api/reset', { sid, cwd }),
    history: (sid) => get('/api/history?sid=' + encodeURIComponent(sid)),

    send: (sid, text, files) => post('/api/send', { sid, text, files }),
    answer: (sid, requestId, answer) => post('/api/perm', { sid, request_id: requestId, answer }),
    interrupt: (sid) => post('/api/interrupt', { sid }),
    setMode: (sid, mode) => post('/api/mode', { sid, mode }),
    setModel: (sid, model) => post('/api/model', { sid, model }),
    remoteControl: (sid, enabled) => post('/api/rc', { sid, enabled }),
    addAccount: (label) => post('/api/account/add', { label }),
    renameAccount: (id, label) => post('/api/account/rename', { id, label }),
    removeAccount: (id) => post('/api/account/remove', { id }),
    saveSettings: (settings) => post('/api/settings', settings),
    updateSession: (sid, patch) => post('/api/session/update', { sid, ...patch }),
    mcp: (sid) => get('/api/mcp?sid=' + encodeURIComponent(sid)),
    project: (sid) => get('/api/project?sid=' + encodeURIComponent(sid)),
    openFile: (sid, file) => post('/api/open', { sid, file }),
    branches: (sid) => get('/api/branches?sid=' + encodeURIComponent(sid)),
    switchBranch: (sid, branch) => post('/api/branch', { sid, branch }),
    termStart: (sid, cols, rows) => post('/api/term/start', { sid, cols, rows }),
    termStop: (sid) => post('/api/term/stop', { sid }),
    termWrite: (id, d) => sendWs({ t: 'term-in', id, d }),
    termResize: (id, c, r) => sendWs({ t: 'term-rs', id, c, r }),
    changes: (sid) => get('/api/changes?sid=' + encodeURIComponent(sid)),
    rewind: (sid, uuid, dry) => post('/api/rewind', { sid, uuid, dry }),
    ccSettings: (account) => get('/api/cc/settings?account=' + encodeURIComponent(account)),
    ccSet: (account, key, value) => post('/api/cc/settings', { account, key, value }),
    ccRules: (sid, account) => get('/api/cc/rules?sid=' + encodeURIComponent(sid || '') + '&account=' + encodeURIComponent(account || '')),
    ccRule: (sid, account, scope, list, rule, op) => post('/api/cc/rule', { sid, account, scope, list, rule, op }),
    ccOpen: (sid, account, scope) => post('/api/cc/open', { sid, account, scope }),
    mcpAdd: (sid, data) => post('/api/mcp/add', { sid, ...data }),
    mcpRemove: (sid, name) => post('/api/mcp/remove', { sid, name }),
    sessionUsage: (sid) => get('/api/session-usage?sid=' + encodeURIComponent(sid)),
    fork: (sid) => post('/api/fork', { sid }),
    openWith: (sid, app) => post('/api/open-with', { sid, app }),
    conversations: (sid) => get('/api/conversations?sid=' + encodeURIComponent(sid)).then(titles),
    convSearch: (account, q) => get('/api/conv/search?account=' + encodeURIComponent(account) + '&q=' + encodeURIComponent(q)).then(titles),
    usageHistory: (account) => get('/api/usage/history?account=' + encodeURIComponent(account)),
    pr: (sid) => get('/api/pr?sid=' + encodeURIComponent(sid)),
    chatBrowser: (id, own) => post('/api/account/chat-browser', { id, own }),
    savePrompts: (prompts) => post('/api/prompts', { prompts }),
    projectDefaults: (sid, clear) => post('/api/project/defaults', { sid, clear: !!clear }),
    accountWeb: (account, page) => post('/api/account/web', { account, page }),
    updateCheck: () => get('/api/update/check'),
    updateApply: () => post('/api/update/apply', {}),
    newWorktree: (account, cwd, label) => post('/api/worktree/new', { account, cwd, label }),
    removeWorktree: (root, dir) => post('/api/worktree/remove', { root, dir }),
    revertFile: (sid, file) => post('/api/git/revert', { sid, file }),
    convBusy: (sid) => get('/api/conv/busy?sid=' + encodeURIComponent(sid)),
    allConversations: (account) => get('/api/conv/all?account=' + encodeURIComponent(account)).then(titles),
    resume: (sid, id) => post('/api/resume', { sid, id }),
    files: (sid, q) => get('/api/files?sid=' + encodeURIComponent(sid) + '&q=' + encodeURIComponent(q || '')),
    diff: (sid, file) => get('/api/diff?sid=' + encodeURIComponent(sid) + '&file=' + encodeURIComponent(file)),
    commands: (sid) => get('/api/commands?sid=' + encodeURIComponent(sid)),
    setEffort: (sid, effort) => post('/api/effort', { sid, effort }),
    context: (sid) => get('/api/context?sid=' + encodeURIComponent(sid)),
    usage: (account) => get('/api/usage?account=' + encodeURIComponent(account)),

    authStatus: (account) => get('/api/auth/status?account=' + encodeURIComponent(account)),
    login: (account, cols, rows) => post('/api/auth/login', { account, cols, rows }),
    loginCancel: () => post('/api/auth/cancel', {}),
    logout: (account) => post('/api/auth/logout', { account }),
    authWrite: (d) => sendWs({ t: 'auth-in', d }),
    authResize: (c, r) => sendWs({ t: 'auth-rs', c, r }),

    pick: (title, current) => post('/api/pick', { title, current }),
    ls: (dir) => get('/api/ls?dir=' + encodeURIComponent(dir || '')),
    recents: () => get('/api/recents'),
    openFolder: (dir) => post('/api/open', { dir }),
    openExternal: (url) => post('/api/open', { url }),
    reveal: (file) => post('/api/open', { reveal: file }),
    git: (sid) => get('/api/git?sid=' + encodeURIComponent(sid)),

    saveImage: (bytes) => fetch('/api/image', { method: 'POST', body: bytes }).then((r) => r.json()),
    saveFile: (name, bytes) => fetch('/api/file?name=' + encodeURIComponent(name), { method: 'POST', body: bytes }).then((r) => r.json()),
    removeFile: (file) => post('/api/remove', { file }),
    tmpUrl: (file) => '/api/tmp?f=' + encodeURIComponent(file),
    // Claude'un gönderdiği görselin oturumda saklanan kopyası.
    picUrl: (sid, name) => '/api/pic?sid=' + encodeURIComponent(sid) + '&f=' + encodeURIComponent(name),
  };
})();
