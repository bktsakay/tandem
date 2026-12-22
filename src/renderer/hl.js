'use strict';
// Küçük, bağımlılıksız sözdizimi renklendirici. Satır satır çalışır: yorum, dize, sayı, anahtar sözcük,
// işlev adı ve tür adlarını boyar. Çok satırlı yorum ve dizeleri izlemez; amaç okunurluk, tam ayrıştırma değil.

const HL_KW = new Set(('const let var function return if else for while do switch case break continue new class extends import export from '
  + 'default async await try catch finally throw typeof instanceof in of this super null undefined true false void delete yield static '
  + 'public private protected readonly interface type enum implements def elif lambda pass None True False and or not is with as raise '
  + 'except global nonlocal self fn pub impl struct trait use mod mut match where func package defer range select then fi done esac '
  + 'foreach end begin namespace using override final abstract val fun when object').split(' '));
const HL_HASH = /^(py|python|sh|bash|shell|zsh|ps1|psm1|powershell|yaml|yml|toml|rb|ruby|dockerfile|ini|conf|cfg|r|pl|makefile|gitignore|env)$/;
const HL_CODE = /^(js|jsx|mjs|cjs|ts|tsx|javascript|typescript|json|jsonc|css|scss|less|html|htm|xml|svg|vue|svelte|java|kt|kts|swift|go|rs|rust|c|h|cpp|cc|hpp|cs|php|dart|sql|lua|gradle|groovy|scala)$/;
const HL_RE = /(\/\/.*$|\/\*.*?\*\/|<!--.*?-->)|(#.*$)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|(\b(?:0x[\da-fA-F]+|\d+(?:\.\d+)?)\b)|([A-Za-z_$][\w$]*)/g;

function langOf(file) {
  const base = String(file || '').split(/[\\/]/).pop().toLowerCase();
  if (base === 'dockerfile' || base === 'makefile') return base;
  const m = /\.([a-z0-9]+)$/.exec(base);
  return m ? m[1] : '';
}

// Tek satırı renklendirip parent'a ekler. Tanınmayan dilde düz metin olarak ekler.
function highlightLine(parent, text, lang) {
  const l = String(lang || '').toLowerCase();
  const hash = HL_HASH.test(l);
  if (!hash && !HL_CODE.test(l)) { parent.append(text); return; }
  const span = (cls, t) => { const s = document.createElement('span'); s.className = cls; s.textContent = t; parent.append(s); };
  HL_RE.lastIndex = 0;
  let last = 0; let m;
  while ((m = HL_RE.exec(text))) {
    let cls = '';
    if (m[1]) { if (hash && m[1].startsWith('//')) continue; cls = 'hc'; }
    else if (m[2]) {
      if (!hash) continue; // "#" yalnız kabuk, Python, YAML gibi dillerde yorumdur
      cls = 'hc';
    } else if (m[3]) cls = 'hs';
    else if (m[4]) cls = 'hn';
    else if (HL_KW.has(m[5])) cls = 'hk';
    else if (text[HL_RE.lastIndex] === '(') cls = 'hf';
    else if (/^[A-Z][a-z]/.test(m[5])) cls = 'ht';
    if (!cls) continue;
    if (m.index > last) parent.append(text.slice(last, m.index));
    span(cls, m[0]);
    last = HL_RE.lastIndex;
  }
  if (last < text.length) parent.append(text.slice(last));
}

// Çok satırlı kodu (sohbetteki kod blokları) renklendirir.
function highlightCode(parent, code, lang) {
  if (code.length > 40000) { parent.append(code); return; }
  const lines = code.split('\n');
  lines.forEach((line, i) => { highlightLine(parent, line, lang); if (i < lines.length - 1) parent.append('\n'); });
}
