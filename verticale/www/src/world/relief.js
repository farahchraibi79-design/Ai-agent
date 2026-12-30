/**
 * Metre-scale relief added to the baked terrain while a mountain loads (worker or Node). Pure functions, no DOM, no three.js.
 * Whatever is added here is both skied on and rendered.
 *   off piste  rolls, wind drifts with a soft windward side and a steep lee lip, blocky ledges where the rock mask says so
 *   piste      long gentle waves, a small bank pushed up along the edges
 *   moguls     staggered rows of rounded bumps in the piste frame (every 5 m, 0.6 to 1 m deep), troughs zigzag between them
 */
import { pisteFrame } from './terrain/pisteframe.js';

const N = 512, M = N - 1;
const smooth = (a, b, x) => { const t = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a); return t * t * (3 - 2 * t); };
const hash = (i, j, k) => { let n = Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(k, 1274126177) | 0; n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
/** Gradient noise in about [-1, 1], periodic with period p cells. */
function gnoise(x, y, p, seed) {
  const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, u = a * a * a * (a * (a * 6 - 15) + 10), v = b * b * b * (b * (b * 6 - 15) + 10);
  const g = (di, dj) => { const t = 6.2831853 * hash((((i + di) % p) + p) % p, (((j + dj) % p) + p) % p, seed); return Math.cos(t) * (a - di) + Math.sin(t) * (b - dj); };
  const n0 = g(0, 0) + (g(1, 0) - g(0, 0)) * u, n1 = g(0, 1) + (g(1, 1) - g(0, 1)) * u; return 1.55 * (n0 + (n1 - n0) * v);
}

/** The same noise with its gradients in a table, for small periods that are read many times: field(p, seed)(x, y). */
function field(p, seed) {
  const G = new Float64Array(p * p * 2); for (let j = 0, k = 0; j < p; j++) for (let i = 0; i < p; i++) { const t = 6.2831853 * hash(i, j, seed); G[k++] = Math.cos(t); G[k++] = Math.sin(t); }
  return (x, y) => {
    const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, u = a * a * a * (a * (a * 6 - 15) + 10), v = b * b * b * (b * (b * 6 - 15) + 10), i0 = i % p, j0 = (j % p) * p, i1 = (i + 1) % p, j1 = ((j + 1) % p) * p;
    const p0 = (j0 + i0) * 2, p1 = (j0 + i1) * 2, p2 = (j1 + i0) * 2, p3 = (j1 + i1) * 2, g0 = G[p0] * a + G[p0 + 1] * b, g1 = G[p1] * (a - 1) + G[p1 + 1] * b, g2 = G[p2] * a + G[p2 + 1] * (b - 1), g3 = G[p3] * (a - 1) + G[p3 + 1] * (b - 1);
    const n0 = g0 + (g1 - g0) * u, n1 = g2 + (g3 - g2) * u; return 1.55 * (n0 + (n1 - n0) * v);
  };
}

/** 512 m periodic tiles at 1 m, built once: soft (rolls + wind drifts) and hard (rock ledges and blocks). Metres. */
let tiles = null;
function buildTiles() {
  const soft = new Float32Array(N * N), hard = new Float32Array(N * N), f = 1 / N, f14 = field(14, 3), f37 = field(37, 4), f9 = field(9, 1), f21 = field(21, 2), f11 = field(11, 5), f83 = field(83, 6);
  for (let j = 0, k = 0; j < N; j++) for (let i = 0; i < N; i++, k++) {
    const x = i * f, y = j * f, w1 = f14(x * 14, y * 14), w2 = f37(x * 37, y * 37);
    const roll = 0.85 * f9(x * 9, y * 9) + 0.4 * f21(x * 21, y * 21);
    // Drifts: a saw-tooth whose phase is warped, so lips wander, fork and die out. Wind blows along +x of the tile.
    const ph = x * 26 + w1 * 1.5 + w2 * 0.3, fr = ph - Math.floor(ph), saw = fr < 0.78 ? smooth(0, 0.78, fr) : 1 - smooth(0.78, 1, fr);
    const where = smooth(-0.05, 0.6, f11(x * 11, y * 11) + 0.45 * w2);
    soft[k] = roll + 0.66 * where * (saw - 0.45) + 0.07 * f83(x * 83, y * 83);
    // Rock: tilted slabs of a cellular pattern at two sizes, dropped along one joint direction so that faces and steps appear.
    hard[k] = 1.5 * slab(x * 40 + 0.35 * w1, y * 40 + 0.35 * w2, 40, 31) + 0.75 * slab(x * 104, y * 104, 104, 37) + 0.7 * w2;
  }
  return { soft, hard };
}
/** Builds the tiles ahead of time. */
export function prepareRelief() { tiles ??= buildTiles(); }
/** One random tilted plane per cell, roughly -0.6..0.6. */
function slab(x, y, p, seed) {
  const i0 = Math.floor(x), j0 = Math.floor(y); let best = 9, v = 0;
  for (let j = j0 - 1; j <= j0 + 1; j++) for (let i = i0 - 1; i <= i0 + 1; i++) {
    const a = ((i % p) + p) % p, b = ((j % p) + p) % p, dx = i + hash(a, b, seed) - x, dy = j + hash(a, b, seed + 1) - y, d = Math.abs(dx) * 1.1 + Math.abs(dy) * 0.8 + 0.35 * Math.abs(dx + dy);
    if (d < best) { best = d; v = (hash(a, b, seed + 2) - 0.5) - dx * (hash(a, b, seed + 3) - 0.2) * 0.9 - dy * (hash(a, b, seed + 4) - 0.5) * 0.9; }
  }
  return v;
}

/** Bump field in piste coordinates, about -0.5..0.5 x depth. a = across (m), s = down the run (m). */
function moguls(a, s) {
  { const p = a * 0.085, q = s * 0.06; a += 2.2 * gnoise(p, q, 4096, 41); s += 1.8 * gnoise(p, q, 4096, 42); }
  const W = 5.0, L = 2.5, u = a / W, v = s / L, j0 = Math.round(v); let d1 = 9, d2 = 9, h1 = 1, up = 0;
  for (let j = j0 - 2; j <= j0 + 2; j++) { const o = (j & 1) * 0.5, i0 = Math.round(u - o);
    for (let i = i0 - 1; i <= i0 + 1; i++) {
      const cx = (i + o + 0.38 * (hash(i, j, 21) - 0.5) - u) * W, cy = (j + 0.66 * (hash(i, j, 22) - 0.5) - v) * L, big = 0.86 + 0.28 * hash(i, j, 24);
      // Bumps are longer up the hill than down it: the lower face is steep, the upper one a soft shoulder.
      const d = Math.sqrt(cx * cx * 1.12 + cy * cy * (cy > 0 ? 0.70 : 1.15)) / big;
      if (d < d1) { d2 = d1; d1 = d; h1 = 0.70 + 0.55 * hash(i, j, 23); up = cy; } else if (d < d2) d2 = d;
    } }
  // Round on top, cut down to a trough of its own width where the skis pass between two of them.
  const edge = smooth(0.05, 1.8, d2 - d1), dome = 1 - Math.min(1, d1 / 2.7) ** 2;
  return h1 * (0.50 * dome + 0.55 * edge + 0.04 * up * edge) - 0.46;
}

/** What the loop over the grid reads: the tiles, the column of the masks under each column of the grid, a slow modulation. */
export function reliefTables({ w, h, res, x0, z0 }, { width: mw }) {
  tiles ??= buildTiles(); const cols = new Int32Array(w), colf = new Float32Array(w), sx = mw / w; for (let i = 0; i < w; i++) { const u = Math.max(0, Math.min(mw - 1.001, (i + 0.5) * sx - 0.5)); cols[i] = u | 0; colf[i] = u - cols[i]; }
  // So that the 512 m tiles never read as repeating: two scales sampled on a 16 m lattice.
  const lw = Math.ceil(w * res / 16) + 2, lh = Math.ceil(h * res / 16) + 2, slow = new Float32Array(lw * lh);
  for (let j = 0, k = 0; j < lh; j++) for (let i = 0; i < lw; i++, k++) slow[k] = 0.85 + 0.55 * gnoise((x0 / 16 + i) * 0.083, (z0 / 16 + j) * 0.083, 4096, 11);
  return { ...tiles, cols, colf, slow, lw };
}

/**
 * Adds the relief in place. g = { w, h, res, x0, z0 } describes `data` (metres), masks = { width, height, data: RGBA } with
 * R piste, G mogul, B rock, pistes = map.json pistes (the frame moguls are aligned with).
 */
export function applyRelief(data, g, masks, pistes) {
  const { w, h, res, x0, z0 } = g, m = masks.data, mw = masks.width, mh = masks.height, { soft, hard, cols, colf, slow, lw } = reliefTables(g, masks), sy = mh / h; let any = false;
  for (let j = 0, k = 0; j < h; j++) {
    const v = Math.max(0, Math.min(mh - 1.001, (j + 0.5) * sy - 0.5)), r = v | 0, f = v - r, f1 = 1 - f, o0 = r * mw, o1 = o0 + mw, z = z0 + j * res;
    const lj = j * res / 16, j1 = lj | 0, fj = lj - j1, fj1 = 1 - fj, zi = Math.round(z), row = (zi & M) * N;
    for (let i = 0; i < w; i++, k++) {
      const a = (o0 + cols[i]) * 4, b = (o1 + cols[i]) * 4, e = colf[i], e1 = 1 - e;
      const piste = ((m[a] * e1 + m[a + 4] * e) * f1 + (m[b] * e1 + m[b + 4] * e) * f) / 255, mogul = ((m[a + 1] * e1 + m[a + 5] * e) * f1 + (m[b + 1] * e1 + m[b + 5] * e) * f) / 255, rock = ((m[a + 2] * e1 + m[a + 6] * e) * f1 + (m[b + 2] * e1 + m[b + 6] * e) * f) / 255, x = x0 + i * res, off = 1 - piste;
      const li = i * res / 16, i1 = li | 0, fi = li - i1, fi1 = 1 - fi, q = j1 * lw + i1, amp = (slow[q] * fi1 + slow[q + 1] * fi) * fj1 + (slow[q + lw] * fi1 + slow[q + lw + 1] * fi) * fj;
      const xi = Math.round(x); let d = 0;
      if (off > 0.003) {
        d = off * (1 - 0.6 * rock) * amp * soft[row + (xi & M)];
        if (rock > 0.01) d += off * rock * hard[row + (xi & M)];
        d += 0.9 * piste * off * (0.55 + 0.45 * amp);           // bank of pushed snow along the piste edge
      }
      if (piste > 0.01) d += piste * 0.16 * (amp - 0.85) + piste * 0.07 * Math.sin((x * 0.6 + z * 0.8) * 0.21 + 3 * amp);
      data[k] += d; if (mogul > 0.02) any = true;
    }
  }
  if (any) addMoguls(data, g, masks, pistes);
}

/** Second part of applyRelief(), when the masks have moguls. */
export function addMoguls(data, { w, h, res, x0, z0 }, masks, pistes) {
  const frame = pisteFrame(pistes, 120), m = masks.data, mw = masks.width, mh = masks.height, B = 8, c = [{}, {}, {}, {}], at = (x, y) => m[(Math.min(mh - 1, y) * mw + Math.min(mw - 1, x)) * 4 + 1];
  // s and v vary almost linearly, so they are evaluated on 8 m block corners and interpolated.
  for (let j = 0; j < h - 1; j += B) for (let i = 0; i < w - 1; i += B) {
    const mx = Math.floor((i + B / 2) / w * mw), my = Math.floor((j + B / 2) / h * mh), rx = Math.ceil(B * mw / w); let top = 0;
    for (let q = -rx; q <= rx; q += 2) for (let p = -rx; p <= rx; p += 2) top = Math.max(top, at(Math.max(0, mx + p), Math.max(0, my + q)));
    if (top < 5) continue;
    const X = x0 + i * res, Z = z0 + j * res, S = B * res; let ok = true;
    for (let n = 0; n < 4; n++) ok = frame.nearest(X + (n & 1) * S, Z + (n >> 1) * S, c[n]) && ok;
    if (!ok) for (let n = 0; n < 4; n++) { c[n].s = Z + (n >> 1) * S; c[n].v = X + (n & 1) * S; }      // no run nearby: plain axes
    const jump = Math.max(...c.map((q) => q.s)) - Math.min(...c.map((q) => q.s)) > S * 4;               // two different runs meet here
    for (let b = 0; b < B && j + b < h; b++) for (let a = 0; a < B && i + a < w; a++) {
      const u = (i + a + 0.5) * mw / w - 0.5, v = (j + b + 0.5) * mh / h - 0.5, iu = Math.max(0, u | 0), iv = Math.max(0, v | 0), e = u - iu, f = v - iv;
      const k = ((at(iu, iv) * (1 - e) + at(iu + 1, iv) * e) * (1 - f) + (at(iu, iv + 1) * (1 - e) + at(iu + 1, iv + 1) * e) * f) / 255; if (k < 0.01) continue;
      const p = a / B, q = b / B; let s, y;
      if (jump) { s = c[0].s + a * res * c[0].dx + b * res * c[0].dz; y = c[0].v - a * res * c[0].dz + b * res * c[0].dx; }
      else { s = (c[0].s * (1 - p) + c[1].s * p) * (1 - q) + (c[2].s * (1 - p) + c[3].s * p) * q; y = (c[0].v * (1 - p) + c[1].v * p) * (1 - q) + (c[2].v * (1 - p) + c[3].v * p) * q; }
      data[(j + b) * w + i + a] += k * 0.84 * moguls(y, s);
    }
  }
}
