// Loads a real baked mountain in plain Node, with the same decoding and relief code as the browser worker (core/mapdecode.js).
//   import { loadHeadlessMap, listMaps, treeObstacles, game } from '../tools/headless-map.mjs';
//   const map = await loadHeadlessMap('chamonix'), { SkierPhysics } = await game('player/physics.js');
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { gunzipSync, inflateSync } from 'node:zlib';
import * as nodeModule from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../www/');
export const MAPS = path.join(ROOT, 'assets/maps/');
// Bare 'three' resolves through the import map in the browser; do the same here (registerHooks: Node 22.15+, register: older).
const VENDOR = pathToFileURL(path.join(ROOT, 'vendor/')).href, three = (spec) => (spec === 'three' ? `${VENDOR}three/three.module.js` : spec.startsWith('three/addons/') ? VENDOR + spec : spec);
if (nodeModule.registerHooks) nodeModule.registerHooks({ resolve: (spec, ctx, next) => next(three(spec), ctx) });
else nodeModule.register(`data:text/javascript,const VENDOR=${JSON.stringify(VENDOR)};export const resolve=(spec,ctx,next)=>next(${encodeURIComponent("spec==='three'?VENDOR+'three/three.module.js':spec.startsWith('three/addons/')?VENDOR+spec:spec")},ctx)`);
/** Imports a game module by its path under www/src/. */
export const game = (file) => import(pathToFileURL(path.join(ROOT, 'src', file)).href);

/** 8-bit non-interlaced PNG -> {width, height, data: RGBA}. */
export function readPng(file) {
  const b = readFileSync(file), idat = []; let w = 0, h = 0, type = 0, plte = null, p = 8;
  while (p < b.length) {
    const n = b.readUInt32BE(p), t = b.toString('latin1', p + 4, p + 8), d = b.subarray(p + 8, p + 8 + n); p += n + 12;
    if (t === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); type = d[9]; if (d[8] !== 8 || d[12]) throw new Error(`${file}: only 8-bit non-interlaced PNG`); }
    else if (t === 'PLTE') plte = d; else if (t === 'IDAT') idat.push(d);
  }
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type], raw = inflateSync(Buffer.concat(idat)), row = w * ch, out = new Uint8ClampedArray(w * h * 4);
  let prev = new Uint8Array(row), cur = new Uint8Array(row);
  for (let y = 0, q = 0, o = 0; y < h; y++) {
    const f = raw[q++];
    for (let i = 0; i < row; i++) {
      const a = i >= ch ? cur[i - ch] : 0, u = prev[i], c = i >= ch ? prev[i - ch] : 0; let v = raw[q++];
      if (f === 1) v += a; else if (f === 2) v += u; else if (f === 3) v += (a + u) >> 1;
      else if (f === 4) { const e = a + u - c, pa = Math.abs(e - a), pb = Math.abs(e - u), pc = Math.abs(e - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? u : c; }
      cur[i] = v;
    }
    for (let i = 0; i < row; i += ch, o += 4) {
      if (type === 3) { const k = cur[i] * 3; out[o] = plte[k]; out[o + 1] = plte[k + 1]; out[o + 2] = plte[k + 2]; out[o + 3] = 255; }
      else { out[o] = cur[i]; out[o + 1] = ch > 2 ? cur[i + 1] : cur[i]; out[o + 2] = ch > 2 ? cur[i + 2] : cur[i]; out[o + 3] = ch === 4 ? cur[i + 3] : ch === 2 ? cur[i + 1] : 255; }
    }
    [prev, cur] = [cur, prev];
  }
  return { width: w, height: h, data: out };
}

/** Ids of the mountains whose files are all present. */
export function listMaps() {
  return readdirSync(MAPS).filter((id) => {
    try { const j = JSON.parse(readFileSync(MAPS + id + '/map.json')); return [j.near.file, j.near.masks, j.far.file, j.outer.file, j.trees.file].every((f) => existsSync(MAPS + id + '/' + f)); } catch { return false; }
  }).sort();
}

export async function loadHeadlessMap(id) {
  const { decodeHeights, decodeMasks, buildNear } = await game('core/mapdecode.js'), { GameMap } = await game('core/map.js');
  const dir = MAPS + id + '/', json = JSON.parse(readFileSync(dir + 'map.json', 'utf8')), file = (f) => { const b = readFileSync(dir + f); return b[0] === 0x1f && b[1] === 0x8b ? gunzipSync(b) : b; }, grid = (g) => decodeHeights(file(g.file), g);
  const near = buildNear(grid(json.near), json.near, decodeMasks(file(json.near.masks), json.near.maskSize), json.pistes), trees = readFileSync(dir + json.trees.file);
  return new GameMap(pathToFileURL(dir).href, json, { ...json.near, ...near }, { ...json.far, data: grid(json.far) }, { ...json.outer, data: grid(json.outer) },
    trees.buffer.slice(trees.byteOffset, trees.byteOffset + trees.length));
}

/** Tree trunks as collision capsules, like world/vegetation.js registers them. */
export async function treeObstacles(map) {
  const { Obstacles } = await game('core/map.js'), obstacles = new Obstacles(), t = {};
  for (let i = 0; i < map.trees.count; i++) { map.tree(i, t); obstacles.add({ x: t.x, z: t.z, r: 0.12 + t.height * 0.012, kind: 'tree' }); }
  return obstacles;
}
