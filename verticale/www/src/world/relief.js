/**
 * Metre-scale relief added to the baked terrain while a mountain loads (worker or Node). Pure functions, no DOM, no three.js.
 * Whatever is added here is both skied on and rendered.
 *   off piste  rolls, wind drifts with a soft windward side and a steep lee lip, blocky ledges where the rock mask says so
 *   piste      long gentle waves, a small bank pushed up along the edges
 *   moguls     staggered rows of rounded bumps in the piste frame (3.6 x 4.2 m, 0.5 to 0.8 m deep), troughs zigzag between them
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

/** 512 m periodic tiles at 1 m, built once: soft (rolls + wind drifts) and hard (rock ledges and blocks). Metres. */
let tiles = null;
function buildTiles() {
  const soft = new Float32Array(N * N), hard = new Float32Array(N * N), f = 1 / N;
  for (let j = 0, k = 0; j < N; j++) for (let i = 0; i < N; i++, k++) {
    const x = i * f, y = j * f, w1 = gnoise(x * 14, y * 14, 14, 3), w2 = gnoise(x * 37, y * 37, 37, 4);
    const roll = 0.85 * gnoise(x * 9, y * 9, 9, 1) + 0.4 * gnoise(x * 21, y * 21, 21, 2);
    // Drifts: a saw-tooth whose phase is warped, so lips wander, fork and die out. Wind blows along +x of the tile.
    const ph = x * 26 + w1 * 1.5 + w2 * 0.3, fr = ph - Math.floor(ph), saw = fr < 0.78 ? smooth(0, 0.78, fr) : 1 - smooth(0.78, 1, fr);
    const where = smooth(-0.05, 0.6, gnoise(x * 11, y * 11, 11, 5) + 0.45 * w2);
    soft[k] = roll + 0.66 * where * (saw - 0.45) + 0.07 * gnoise(x * 83, y * 83, 83, 6);
    // Rock: tilted slabs of a cellular pattern at two sizes, dropped along one joint direction so that faces and steps appear.
    hard[k] = 1.5 * slab(x * 40 + 0.35 * w1, y * 40 + 0.35 * w2, 40, 31) + 0.75 * slab(x * 104, y * 104, 104, 37) + 0.7 * w2;
  }
  return { soft, hard };
}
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
  { const p = a * 0.085, q = s * 0.06; a += 1.5 * gnoise(p, q, 4096, 41); s += 1.3 * gnoise(p, q, 4096, 42); }
  const W = 4.4, L = 2.15, u = a / W, v = s / L, j0 = Math.round(v); let d1 = 9, d2 = 9, h1 = 1;
  for (let j = j0 - 2; j <= j0 + 2; j++) { const o = (j & 1) * 0.5, i0 = Math.round(u - o);
    for (let i = i0 - 1; i <= i0 + 1; i++) {
      const cx = (i + o + 0.42 * (hash(i, j, 21) - 0.5) - u) * W, cy = (j + 0.75 * (hash(i, j, 22) - 0.5) - v) * L;
      // Bumps are longer up the hill than down it: the lower face is steep and scraped, the upper one a soft shoulder.
      const d = Math.sqrt(cx * cx + cy * cy * (cy > 0 ? 0.72 : 1.18));
      if (d < d1) { d2 = d1; d1 = d; h1 = 0.62 + 0.65 * hash(i, j, 23); } else if (d < d2) d2 = d;
    } }
  const edge = smooth(0, 1.5, d2 - d1), dome = 1 - Math.min(1, d1 / 2.25) ** 2;
  return h1 * (0.55 * dome + 0.45 * edge) - 0.42;
}

/**
 * Adds the relief in place. g = { w, h, res, x0, z0 } describes `data` (metres), masks = { width, height, data: RGBA } with
 * R piste, G mogul, B rock, pistes = map.json pistes (the frame moguls are aligned with).
 */
export function applyRelief(data, g, masks, pistes) {
  const { w, h, res, x0, z0 } = g, m = masks.data, mw = masks.width, mh = masks.height; tiles ??= buildTiles(); const { soft, hard } = tiles;
  const cols = new Int32Array(w), colf = new Float32Array(w), sx = mw / w, sy = mh / h, rowm = new Float32Array(w * 3); let any = false;
  for (let i = 0; i < w; i++) { const u = Math.max(0, Math.min(mw - 1.001, (i + 0.5) * sx - 0.5)); cols[i] = u | 0; colf[i] = u - cols[i]; }
  // Slow modulation so that the 512 m tiles never read as repeating: two scales sampled on a 16 m lattice.
  const lw = Math.ceil(w * res / 16) + 2, lh = Math.ceil(h * res / 16) + 2, slow = new Float32Array(lw * lh);
  for (let j = 0, k = 0; j < lh; j++) for (let i = 0; i < lw; i++, k++) slow[k] = 0.85 + 0.55 * gnoise((x0 / 16 + i) * 0.083, (z0 / 16 + j) * 0.083, 4096, 11);
  for (let j = 0, k = 0; j < h; j++) {
    const v = Math.max(0, Math.min(mh - 1.001, (j + 0.5) * sy - 0.5)), r = v | 0, f = v - r, o0 = r * mw, o1 = o0 + mw, z = z0 + j * res;
    const lj = j * res / 16, j1 = lj | 0, fj = lj - j1, zi = Math.round(z), row = (zi & M) * N;
    for (let i = 0; i < w; i++, k++) {
      const a = (o0 + cols[i]) * 4, b = (o1 + cols[i]) * 4, e = colf[i];
      const mix = (c) => (m[a + c] * (1 - e) + m[a + 4 + c] * e) * (1 - f) + (m[b + c] * (1 - e) + m[b + 4 + c] * e) * f;
      const piste = mix(0) / 255, mogul = mix(1) / 255, rock = mix(2) / 255, x = x0 + i * res, off = 1 - piste;
      const li = i * res / 16, i1 = li | 0, fi = li - i1, q = j1 * lw + i1, amp = (slow[q] * (1 - fi) + slow[q + 1] * fi) * (1 - fj) + (slow[q + lw] * (1 - fi) + slow[q + lw + 1] * fi) * fj;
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

function addMoguls(data, { w, h, res, x0, z0 }, masks, pistes) {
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
      data[(j + b) * w + i + a] += k * 0.82 * moguls(y, s);
    }
  }
}
