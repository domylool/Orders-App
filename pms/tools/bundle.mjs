// Genera un singolo file HTML autoconsistente con tutta l'applicazione dentro
// (CSS inline + moduli JS risolti da un mini-loader), utile per hosting statico
// minimale, condivisione via link o apertura diretta da file://.
//
//   node pms/tools/bundle.mjs            → pms/dist/aurora-pms.html
//
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const jsDir = join(root, 'js');

function listModules(dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...listModules(p));
    else if (e.name.endsWith('.js')) out.push(p);
  }
  return out;
}

/** 'js/views/dashboard.js' → 'views/dashboard' */
const keyOf = (file) => relative(jsDir, file).replace(/\\/g, '/').replace(/\.js$/, '');

/** Risolve uno specificatore relativo rispetto al modulo che lo importa. */
function resolve(fromKey, spec) {
  const base = fromKey.includes('/') ? fromKey.slice(0, fromKey.lastIndexOf('/')) : '';
  const parts = (base ? base.split('/') : []);
  for (const seg of spec.replace(/\.js$/, '').split('/')) {
    if (seg === '.') continue;
    else if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  return parts.join('/');
}

function transform(src, key) {
  const exported = new Set();
  let out = src;

  // import { a, b } from './x.js'
  out = out.replace(/^import\s*\{([\s\S]*?)\}\s*from\s*['"]([^'"]+)['"];?$/gm,
    (_, names, spec) => `const {${names.replace(/\s+/g, ' ').trim()}} = __req('${resolve(key, spec)}');`);

  // import * as X from './y.js'
  out = out.replace(/^import\s*\*\s*as\s+(\w+)\s+from\s*['"]([^'"]+)['"];?$/gm,
    (_, name, spec) => `const ${name} = __req('${resolve(key, spec)}');`);

  // import dinamici → promessa risolta sul registro
  out = out.replace(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g,
    (_, spec) => `Promise.resolve(__req('${resolve(key, spec)}'))`);

  // export function / const / let / class
  out = out.replace(/^export\s+(async\s+)?function\s+(\w+)/gm, (_, a, n) => { exported.add(n); return `${a || ''}function ${n}`; });
  out = out.replace(/^export\s+(const|let|var|class)\s+(\w+)/gm, (_, k, n) => { exported.add(n); return `${k} ${n}`; });

  if (/^export\s/m.test(out)) throw new Error(`Forma di export non gestita in ${key}`);

  // Nel file singolo non c'è un service worker da registrare.
  if (key === 'app') out = out.replace(/if \('serviceWorker' in navigator\)[\s\S]*$/m, '');

  const assigns = [...exported].map((n) => `__exports.${n} = ${n};`).join('\n');
  return `__define('${key}', function(__exports, __req){\n${out}\n${assigns}\n});`;
}

const files = listModules(jsDir);
const modules = files.map((f) => transform(readFileSync(f, 'utf8'), keyOf(f))).join('\n\n')
  // uno snippet di esempio contiene un tag </script>: va neutralizzato dentro lo script inline
  .replace(/<\/script>/gi, '<\\/script>');
const css = readFileSync(join(root, 'css/app.css'), 'utf8');

// `--fragment` emette la pagina senza doctype/head/body, per gli host che
// forniscono già lo scheletro del documento.
const fragment = process.argv.includes('--fragment');

const head = fragment ? `<title>Aurora PMS — Channel manager, PMS e AI CoHost</title>
<style>
${css}
</style>` : `<!doctype html>
<html lang="it">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Aurora PMS — Channel manager, PMS e AI CoHost</title>
<meta name="description" content="Piattaforma di property management per affitti brevi: channel manager, PMS, inbox unificata, revenue management, operations, analytics e AI CoHost.">
<meta name="theme-color" content="#070b14">
<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>◈</text></svg>">
<style>
${css}
</style>
</head>
<body>`;

const html = `${head}
<div id="app"><div style="display:grid;place-items:center;height:100vh;color:#a8b3cf;font-family:system-ui">Caricamento della piattaforma…</div></div>
<noscript>Questa applicazione richiede JavaScript abilitato.</noscript>
<script>
(function(){
"use strict";
var __mods = {};
function __define(name, factory){ __mods[name] = { factory: factory, exports: null }; }
function __req(name){
  var m = __mods[name];
  if (!m) throw new Error('Modulo non trovato: ' + name);
  if (!m.exports) { m.exports = {}; m.factory(m.exports, __req); }
  return m.exports;
}

${modules}

__req('app');
})();
</script>
${fragment ? '' : '</body>\n</html>'}
`;

mkdirSync(join(root, 'dist'), { recursive: true });
const outFile = join(root, fragment ? 'dist/aurora-pms.fragment.html' : 'dist/aurora-pms.html');
writeFileSync(outFile, html);
console.log(`${outFile} — ${(html.length / 1024).toFixed(0)} KB, ${files.length} moduli`);
