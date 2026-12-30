/**
 * The heavy loops of a mountain in WebAssembly (tools/wasm/ground.c), two to four times faster and at full speed from the first row on. Bit for bit what
 * core/mapdecode.js, world/relief.js and world/terrain/rtin.js give (tests/ground.test.mjs): those do the work in Node and wherever this one cannot start.
 */
import { bytes } from '../bytes.js';
import { contextOf, isPacked } from '../heightcodec.js';
import { addMoguls, reliefTables } from '../../world/relief.js';

let module = null;
const source = () => (module ??= bytes(new URL('./ground.wasm', import.meta.url)).then((b) => WebAssembly.compile(b)).catch((e) => { console.warn('ground.wasm', e?.message ?? e); return null; }));
/** Fresh instance (its memory goes away with it), or null. load: for tests. */
export async function open(load = source) {
  const m = await load(); if (!m) return null; const x = (await WebAssembly.instantiate(m, { m: { sin: Math.sin } })).exports; new Uint16Array(x.memory.buffer, x.contexts(), 256).set(contextOf); let top = (x.__heap_base.value + 15) & ~15;
  const room = (size) => { const at = top; top = (top + size + 15) & ~15; const have = x.memory.buffer.byteLength; if (top > have) x.memory.grow(Math.ceil((top - have) / 65536)); return at; }, put = (a) => { const at = room(a.byteLength); new Uint8Array(x.memory.buffer, at, a.byteLength).set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength)); return at; };
  const floats = (at, n) => new Float32Array(x.memory.buffer, at, n).slice(), width = (raw) => new DataView(raw.buffer, raw.byteOffset, raw.byteLength).getUint32(4, true), rows = (raw, out, rgba, min, q) => { x.rows(put(raw), out, rgba, min, q, room((width(raw) + 5) * 20)); };
  return {
    /** decodeHeights() */
    heights(raw, { w, h, min, q }) { if (!isPacked(raw)) return null; const from = top, out = room(w * h * 4); rows(raw, out, 0, min, q); const r = floats(out, w * h); top = from; return r; },
    /** decodeHeights(), decodeMasks() and buildGround() together: { data, w, h, res, masks } */
    near(rawHeights, rawMasks, job, pistes) {
      if (!isPacked(rawHeights) || !isPacked(rawMasks)) return null; const { w: bw, h: bh } = job, [mw, mh] = job.maskSize, w = bw * 2, h = bh * 2, g = { w, h, res: job.res / 2, x0: job.x0, z0: job.z0 }, T = reliefTables(g, { width: mw, height: mh });
      const base = room(bw * bh * 4), rgba = room(mw * mh * 4), out = room(w * h * 4); new Uint8Array(x.memory.buffer, rgba, mw * mh * 4).fill(255); rows(rawHeights, base, 0, job.min, job.q); rows(rawMasks, 0, rgba, 0, 0);
      const any = x.ground(base, bw, bh, out, room(w * 12), rgba, mw, mh, put(T.cols), put(T.colf), put(T.soft), put(T.hard), put(T.slow), T.lw, g.x0, g.z0, g.res), masks = { width: mw, height: mh, data: new Uint8ClampedArray(x.memory.buffer, rgba, mw * mh * 4).slice() }, data = floats(out, w * h);
      if (any) addMoguls(data, g, masks, pistes); return { data, w, h, res: g.res, masks };
    },
    /** rtin() with the tolerance and the hole of one of the two meshes of world/terrain/build.js. g: grid, box: what the other mesh covers -> { verts: node numbers, tris } */
    rtin(size, H, kind, g, detail, rect, box) {
      const from = top; x.frame(kind, g.x0, g.z0, g.res, detail, ...rect, ...box); const h = put(H), err = room(size * size * 4); new Uint8Array(x.memory.buffer, err, size * size * 4).fill(0); const tris = room(1 << 20), n = x.rtin(size, h, err, tris);
      top = (tris + n * 4 + 15) & ~15; const verts = room(n * 4); new Uint8Array(x.memory.buffer, err, size * size * 4).fill(0); const nv = x.index(err, tris, n, verts), r = { verts: new Uint32Array(x.memory.buffer, verts, nv).slice(), tris: new Uint32Array(x.memory.buffer, tris, n).slice() }; top = from; return r;
    },
  };
}
