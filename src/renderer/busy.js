'use strict';
/* global el, T */
// Çalışma göstergesi: nabız gibi atan kıvılcım, Claude'un o an ne yaptığını söyleyen parlayan yazı ve geçen süre.

const ACTIVITY = {
  Bash: 'Komut çalıştırılıyor', PowerShell: 'Komut çalıştırılıyor', Read: 'Dosya okunuyor', Write: 'Dosya yazılıyor',
  Edit: 'Dosya düzenleniyor', MultiEdit: 'Dosya düzenleniyor', NotebookEdit: 'Defter düzenleniyor',
  Grep: 'İçerik aranıyor', Glob: 'Dosyalar aranıyor', Task: 'Alt ajan çalışıyor', Agent: 'Alt ajan çalışıyor',
  WebSearch: 'Web\'de aranıyor', WebFetch: 'Sayfa okunuyor', TodoWrite: 'Yapılacaklar güncelleniyor',
  Skill: 'Beceri yükleniyor', ToolSearch: 'Araç aranıyor',
};

// Aracın adından ve girdisinden kısa bir etkinlik yazısı üretir ("Dosya düzenleniyor · app.ts").
function activityLabel(name, input, shown) {
  if (!ACTIVITY[name]) return T('{0} çalışıyor', shown || name);
  const inp = input || {};
  const file = inp.file_path || inp.notebook_path;
  let what = file ? String(file).split(/[\\/]/).pop() : '';
  if (!what && (name === 'Task' || name === 'Agent')) what = inp.description || '';
  if (!what && (name === 'Grep' || name === 'Glob')) what = inp.pattern || '';
  if (!what && name === 'WebSearch') what = inp.query || '';
  if (what.length > 60) what = what.slice(0, 59) + '…';
  return T(ACTIVITY[name]) + (what ? ' · ' + what : '');
}

// Sekiz ışınlı kıvılcım; ışınlar sırayla uzayıp kısalır (sabit, güvenli SVG metni).
function sparkSvg() {
  let rays = '';
  for (let i = 0; i < 8; i++) rays += `<line x1="8" y1="8" x2="8" y2="${i % 2 ? 2.6 : 1.3}" style="--a:${i * 45}deg;--d:${(-i * 0.16).toFixed(2)}s"/>`;
  return `<svg viewBox="0 0 16 16" aria-hidden="true">${rays}</svg>`;
}

function createBusy() {
  const node = el('div', 'typing');
  node.hidden = true;
  node.setAttribute('role', 'status');
  const spark = el('span', 'spark');
  spark.innerHTML = sparkSvg();
  const label = el('span', 'tlabel');
  const shim = el('span', 'shim', T('Düşünüyor'));
  label.append(shim);
  const time = el('span', 'ttime');
  node.append(spark, label, time);

  let start = 0; let timer = 0;
  const tick = () => {
    const s = Math.floor((Date.now() - start) / 1000);
    time.textContent = s < 3 ? '' : (s < 60 ? T('{0} sn', s) : T('{0} dk {1} sn', Math.floor(s / 60), s % 60));
  };
  function setLabel(text) {
    if (shim.textContent === text) return;
    shim.textContent = text;
    label.classList.remove('swap'); void label.offsetWidth; label.classList.add('swap');
  }
  // keep: gösterge gizlenir ama tur sürdüğü için süre sayılmaya devam eder (ör. izin beklenirken).
  function set(on, text, keep) {
    if (on) {
      if (!start) start = Date.now();
      if (text) setLabel(text);
      if (!timer) timer = setInterval(tick, 1000);
      tick();
    } else {
      clearInterval(timer); timer = 0;
      if (!keep) { start = 0; shim.textContent = T('Düşünüyor'); time.textContent = ''; }
    }
    node.hidden = !on;
  }
  return { node, set };
}
