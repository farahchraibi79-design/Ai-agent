/** What the renderer derives from the near grid. Pure functions, run in the worker that has just decoded it. */

/** Occlusion into the alpha of the mask picture: baked sky visibility times the hollows of the metre-scale relief (mogul troughs). near: 1 m grid, aux: picture near_sky.webp. */
export function occlusion(near, masks, aux) {
  const { width: w, height: h, data } = masks, d = near.data, W = near.w, r = Math.max(1, Math.round(W / w)), R = 2 * W, fx = aux.width / w, fy = aux.height / h, A = aux.data;
  for (let j = 0; j < h; j++) { const b = Math.min(near.h - 4, Math.max(3, j * r)) * W, y = ((j * fy) | 0) * aux.width;
    for (let i = 0; i < w; i++) {
      const k = b + Math.min(W - 4, Math.max(3, i * r)), hollow = (d[k - 2] + d[k + 2] + d[k - R] + d[k + R]) / 4 - d[k], sky = A[(y + ((i * fx) | 0)) * 4 + 2] / 255;
      data[(j * w + i) * 4 + 3] = 255 * Math.min(1, sky * (1 - Math.min(0.5, Math.max(-0.08, hollow * 1.15))) * 0.93);
    } }
}
/** Lowest and highest ground per 8 m cell and coarser, for culling. */
export function cullingLevels(g) {
  const C = 8, n = Math.ceil((Math.max(g.w, g.h) * g.res) / C), w = 1 << Math.ceil(Math.log2(n)), lo = new Float32Array(w * w).fill(1e9), hi = new Float32Array(w * w).fill(-1e9), levels = [{ w, lo, hi }], f = g.res / C, d = g.data;
  for (let j = 0, k = 0; j < g.h; j++) { const r = Math.floor(j * f) * w; for (let i = 0; i < g.w;) { const c = r + Math.floor(i * f); let a = lo[c], b = hi[c]; for (const e = Math.min(g.w, Math.ceil((Math.floor(i * f) + 1) / f)); i < e; i++, k++) { const v = d[k]; if (v < a) a = v; if (v > b) b = v; } lo[c] = a; hi[c] = b; } }
  for (let s = w; s > 1; s >>= 1) { const p = levels.at(-1), q = s >> 1, L = new Float32Array(q * q), H = new Float32Array(q * q); for (let j = 0; j < q; j++) for (let i = 0; i < q; i++) { const a = 2 * j * s + 2 * i; L[j * q + i] = Math.min(p.lo[a], p.lo[a + 1], p.lo[a + s], p.lo[a + s + 1]); H[j * q + i] = Math.max(p.hi[a], p.hi[a + 1], p.hi[a + s], p.hi[a + s + 1]); } levels.push({ w: q, lo: L, hi: H }); }
  return levels;
}
/** Heights resampled to n x n over a square of `span` metres, for the shadow sweep. NaN outside of the grid. */
export function lowHeights(g, n, span) {
  const d = g.data, cell = span / n / g.res, out = new Float32Array(n * n), s = Math.max(1, Math.floor(cell / 2));
  for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++, k++) { const u = (i + 0.5) * cell, v = (j + 0.5) * cell, a = u | 0, b = v | 0, q = b * g.w + a; out[k] = a >= g.w - 1 - s || b >= g.h - 1 - s ? NaN : (d[q] + d[q + s] + d[q + s * g.w] + d[q + s * g.w + s]) / 4; }
  return out;
}
/** Heights in 16 bits for the GPU: each tile of TILE x TILE samples has its own base and step (well under a millimetre on a normal slope). */
export const TILE = 32;
export function quantise(g) {
  const { w, h, data: d } = g, tw = Math.ceil(w / TILE), th = Math.ceil(h / TILE), out = new Uint16Array(w * h), base = new Float32Array(tw * th * 2);
  for (let J = 0; J < th; J++) for (let I = 0; I < tw; I++) {
    const x0 = I * TILE, x1 = Math.min(w, x0 + TILE), y0 = J * TILE, y1 = Math.min(h, y0 + TILE); let lo = 1e9, hi = -1e9; for (let y = y0; y < y1; y++) for (let k = y * w + x0, e = y * w + x1; k < e; k++) { const v = d[k]; if (v < lo) lo = v; if (v > hi) hi = v; }
    const step = Math.max(1e-6, (hi - lo) / 65535), inv = 1 / step, o = (J * tw + I) * 2; base[o] = lo; base[o + 1] = step; for (let y = y0; y < y1; y++) for (let k = y * w + x0, e = y * w + x1; k < e; k++) out[k] = (d[k] - lo) * inv + 0.5;
  }
  return { data: out, base, tw, th };
}
