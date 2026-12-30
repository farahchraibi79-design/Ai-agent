// Web edition: copies www/ to dist/web/ for hosts that only serve text, pictures and sound to every visitor (claude.ai pages do).
// Binary files (.bin .glb .wasm) become base64 JSON next to their old name, and core/bytes.js, the only reader of binaries, learns to open them.
// The 200 modules are joined into two files (page and worker) with esbuild, not minified, to spare phones the round trips; the source is www/src.
// npm install (once), node tools/pack-web.mjs [outdir]    then publish the folder, or: node tools/serve.mjs 8080 dist/web
import { cpSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url)), out = process.argv[2] ?? join(root, 'dist/web');
rmSync(out, { recursive: true, force: true }); cpSync(join(root, 'www'), out, { recursive: true });
const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));

let packed = 0;
for (const f of walk(out)) if (/\.(bin|glb|wasm)$/.test(f)) { writeFileSync(`${f}.json`, JSON.stringify([readFileSync(f).toString('base64')])); rmSync(f); packed++; }

const edit = (file, from, to) => { const p = join(out, file), s = readFileSync(p, 'utf8'); if (s.split(from).length !== 2) throw new Error(`pack-web: "${from.slice(0, 60)}" must occur once in ${file}`); writeFileSync(p, s.replace(from, () => to)); };
edit('src/core/bytes.js', 'export async function bytes(url, signal = null) {', `const PACKED = /\\.(bin|glb|wasm)$/;
function open64(buffer) {
  const s = JSON.parse(new TextDecoder().decode(buffer))[0]; if (Uint8Array.fromBase64) return Uint8Array.fromBase64(s).buffer;
  const t = atob(s), o = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) o[i] = t.charCodeAt(i); return o.buffer;
}
export async function bytes(url, signal = null) {
  if (PACKED.test(String(url))) return open64(await bytes(\`\${url}.json\`, signal));`);

// Joins the modules reachable from `code` into `file`. Each module keeps finding its assets from its own former address.
async function join1(file, code) {
  const at = dirname(file);
  await build({ stdin: { contents: code, resolveDir: join(out, at), sourcefile: 'entry.js' }, outfile: join(out, file), bundle: true, format: 'esm', target: 'safari17', charset: 'utf8', legalComments: 'inline', logLevel: 'warning', allowOverwrite: true, write: true,
    plugins: [{ name: 'verticale', setup(b) {
      b.onResolve({ filter: /^three$/ }, () => ({ path: join(out, 'vendor/three/three.module.js') }));
      b.onResolve({ filter: /^three\/addons\// }, (a) => ({ path: join(out, 'vendor/three', a.path.slice(6)) }));
      b.onLoad({ filter: /\.js$/ }, (a) => ({ contents: readFileSync(a.path, 'utf8').replaceAll('import.meta.url', `new URL(${JSON.stringify(relative(join(out, at), a.path))}, import.meta.url).href`), loader: 'js' }));
    } }] });
}
await join1('src/core/pool.worker.js', readFileSync(join(out, 'src/core/pool.worker.js'), 'utf8'));
await join1('src/app.js', "import './core/early.js';\nimport './main.js';\n");
for (const f of walk(join(out, 'src')).concat(walk(join(out, 'vendor')))) if (/\.js$/.test(f) && !/src\/app\.js$|pool\.worker\.js$/.test(f)) rmSync(f);
const page = join(out, 'index.html'); writeFileSync(page, readFileSync(page, 'utf8').replace(/<!-- modules:.*-->\n/, '').replace(/<link rel="modulepreload".*>\n/g, '').replace(/<script type="importmap">.*<\/script>\n/, '')
  .replace('<script type="module" src="./src/core/early.js"></script>\n', '').replace('<script type="module" src="./src/main.js"></script>', '<script type="module" src="./src/app.js"></script>').replace('</style>', '</style>\n<link rel="modulepreload" href="src/app.js">'));

edit('index.html', '<title>Verticale</title>', `<title>Verticale</title>
<meta name="claude:search" content="Verticale, a realistic 3D alpine ski game in French, played with one thumb on iPhone or with a keyboard. The player skis real mountains around Chamonix, Zermatt and Kitzbühel in slalom, giant slalom, downhill, snowpark, powder, avalanche escape, duels and ski school. Photographic snow, real peaks, weather and time of day. Racing game, sports simulation.">`);

const files = walk(out), size = files.reduce((n, f) => n + statSync(f).size, 0);
writeFileSync(join(out, '..', 'web-files.json'), JSON.stringify(files.map((f) => relative(out, f)).sort()));
console.log(`${files.length} files, ${(size / 1e6).toFixed(1)} MB, ${packed} binaries packed -> ${out}`);
