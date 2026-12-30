// Web edition: copies www/ to dist/web/ for hosts that only serve text, pictures and sound to every visitor (claude.ai pages do).
// Binary files (.bin .glb .wasm) become base64 JSON next to their old name, and core/bytes.js, the only reader of binaries, learns to open them.
// node tools/pack-web.mjs [outdir]    then publish the folder, or: node tools/serve.mjs 8080 dist/web
import { cpSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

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
edit('index.html', '<title>Verticale</title>', `<title>Verticale</title>
<meta name="claude:search" content="Verticale, a realistic 3D alpine ski game in French, played with one thumb on iPhone or with a keyboard. The player skis real mountains around Chamonix, Zermatt and Kitzbühel in slalom, giant slalom, downhill, snowpark, powder, avalanche escape, duels and ski school. Photographic snow, real peaks, weather and time of day. Racing game, sports simulation.">`);

const files = walk(out), size = files.reduce((n, f) => n + statSync(f).size, 0);
writeFileSync(join(out, '..', 'web-files.json'), JSON.stringify(files.map((f) => relative(out, f)).sort()));
console.log(`${files.length} files, ${(size / 1e6).toFixed(1)} MB, ${packed} binaries packed -> ${out}`);
