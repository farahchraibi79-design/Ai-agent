// Lists every module of the page in index.html (<link rel="modulepreload">), so that they are all requested at once instead of level by level.
// Run it after adding, removing or renaming a file of www/src: node tools/preload.mjs        (tests/boot.test.mjs fails when it is stale)
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const WWW = fileURLToPath(new URL('../www/', import.meta.url)), HTML = path.join(WWW, 'index.html');

/** Modules reached by static imports, nearest first. */
export function modules(entries = ['src/core/early.js', 'src/main.js']) {
  const seen = new Set(entries), todo = [...entries];
  while (todo.length) {
    const f = todo.shift(), text = readFileSync(path.join(WWW, f), 'utf8').replace(/\/\*[^]*?\*\//g, ''); for (const m of text.matchAll(/(?:^|[;\n}])\s*(?:import|export)\s*(?:[\w$*{}\s,]*?\sfrom\s*|\*\s*from\s*|\{[^}]*\}\s*from\s*)?["']([^"'\n]+)["']/g)) {
      const s = m[1], to = s === 'three' ? 'vendor/three/three.module.js' : s.startsWith('three/addons/') ? `vendor/${s}` : s.startsWith('.') ? path.posix.join(path.posix.dirname(f), s) : null; if (to && !seen.has(to)) { seen.add(to); todo.push(to); } } }
  return [...seen];
}
export function block() { return `<!-- modules: node tools/preload.mjs -->\n${modules().sort().map((f) => `<link rel="modulepreload" href="${f}">`).join('\n')}\n<!-- /modules -->`; }
export const current = () => readFileSync(HTML, 'utf8').match(/<!-- modules[^]*?<!-- \/modules -->/)?.[0] ?? '';
if (process.argv[1] === fileURLToPath(import.meta.url)) { const h = readFileSync(HTML, 'utf8'), b = block(); writeFileSync(HTML, current() ? h.replace(current(), b) : h.replace(/<link rel="modulepreload"[^>]*>\n/g, '').replace('</head>', `${b}\n</head>`)); console.log(`${modules().length} modules`); }
