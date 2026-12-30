/** Pure functions that turn the baked files into height grids. No DOM, no fetch, no three.js: shared by the workers and by Node (tools/headless-map.mjs). */
import { applyRelief } from '../world/relief.js';
import { decodeRows, isPacked } from './heightcodec.js';

/** near_masks.bin (three planes of 32 levels, one above the other) -> picture of piste, mogul, rock as RGBA bytes. */
export function decodeMasks(raw, [w, h]) {
  const data = new Uint8ClampedArray(w * h * 4).fill(255); decodeRows(raw, (j, row, o) => { const c = (j / h) | 0; for (let i = 0, k = (j - c * h) * w * 4 + c; i < w; i++, k += 4) data[k] = (row[o + i] * 255) / 31; }); return { width: w, height: h, data };
}

/** `*_h.bin` -> Float32Array(w*h) of metres. Packed (heightcodec.js), or plane-predicted zigzag varints as a bake writes them first. */
export function decodeHeights(raw, { w, h, min, q }) {
  const out = new Float32Array(w * h); let p = 0; if (isPacked(raw)) { decodeRows(raw, (j, row, o) => { for (let i = 0, k = j * w; i < w; i++) out[k++] = min + row[o + i] * q; }); return out; }
  let prev = new Int32Array(w), cur = new Int32Array(w);
  for (let j = 0, k = 0; j < h; j++) {
    for (let i = 0; i < w; i++, k++) {
      let b = raw[p++], z = b & 127, s = 7;
      while (b > 127) { b = raw[p++]; z |= (b & 127) << s; s += 7; }
      const d = (z >>> 1) ^ -(z & 1);
      cur[i] = d + (i ? cur[i - 1] + (j ? prev[i] - prev[i - 1] : 0) : j ? prev[0] : 0);
      out[k] = min + cur[i] * q;
    }
    [prev, cur] = [cur, prev];
  }
  return out;
}

/** Cubic B-spline subdivision to twice the resolution: (2w-1) x (2h-1), padded to 2w x 2h. */
function double(a, w, h) {
  const W = 2 * w, H = 2 * h, t = new Float32Array(W * h), out = new Float32Array(W * H);
  const c = (i, n) => (i < 0 ? 0 : i >= n ? n - 1 : i);
  for (let j = 0; j < h; j++) for (let i = 0, r = j * w; i < w; i++) {
    const m = a[r + i], n = a[r + c(i + 1, w)];
    t[j * W + 2 * i] = (a[r + c(i - 1, w)] + 6 * m + n) / 8; t[j * W + 2 * i + 1] = (m + n) / 2;
  }
  for (let j = 0; j < h; j++) { const u = c(j - 1, h) * W, m = j * W, d = c(j + 1, h) * W;
    for (let i = 0; i < W; i++) { out[2 * j * W + i] = (t[u + i] + 6 * t[m + i] + t[d + i]) / 8; out[(2 * j + 1) * W + i] = (t[m + i] + t[d + i]) / 2; } }
  return out;
}

/** `pistes` (map.json) orients the moguls. 2 m heights + mask picture {width, height, data: RGBA} -> the 1 m near grid with relief. */
export function buildGround(base, job, m, pistes = job.pistes) {
  const w = job.w * 2, h = job.h * 2, res = job.res / 2, data = double(base, job.w, job.h); applyRelief(data, { w, h, res, x0: job.x0, z0: job.z0 }, m, pistes); return { data, w, h, res };
}
/** x and z of the unit normal of a grid, 0..255. */
export function normalMap({ data, w, h, res }) {
  const normals = new Uint8Array(w * h * 2), inv = 1 / (2 * res);
  for (let j = 0, k = 0; j < h; j++) { const u = Math.max(0, j - 1) * w, d = Math.min(h - 1, j + 1) * w, o = j * w, tj = j * 0.5698402910;
    for (let i = 0; i < w; i++, k += 2) {
      const nx = (data[i ? o + i - 1 : o] - data[i < w - 1 ? o + i + 1 : o + i]) * inv, nz = (data[u + i] - data[d + i]) * inv, s = 127.5 / Math.sqrt(nx * nx + 1 + nz * nz), q = i * 0.7548776662 + tj, t = q - Math.floor(q);      // dithered: 8-bit steps would band under a low sun
      normals[k] = 127.5 + nx * s + t; normals[k + 1] = 127.5 + nz * s + 1 - t; } }
  return normals;
}
/** Everything at once, for Node (tools/headless-map.mjs, tests). */
export function buildNear(base, job, m, pistes = job.pistes) { const g = buildGround(base, job, m, pistes); return { ...g, normals: normalMap(g), masks: m }; }
