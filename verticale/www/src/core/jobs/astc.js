/**
 * Fast ASTC 4x4 encoder (8 bits per texel instead of 32), run in the loading workers on pictures that arrive as WebP: small on the network, small on the GPU.
 * Pure functions. One partition; the block is laid out for one of three kinds of picture:
 *   'rgb'   colour along one line per block, 8-bit end points, 8 steps
 *   'rgba'  the same with an independent alpha (dual plane, 4 steps); opaque and empty blocks get the richer layouts
 *   'rgbx'  colour and an unrelated fourth channel: colours count as much where it is zero
 *   'la'    two unrelated channels, read as .ra (dual plane, 4 steps each)
 * Layouts and tables follow the Khronos data format specification, chapter 23.
 */

// ---- 48-level end points: a trit and four bits each
const TRIT_CODE = new Int16Array(243).fill(-1), Q48 = new Uint8Array(256), U48 = new Uint8Array(48);
for (let T = 255; T >= 0; T--) { // smallest code last, so that short groups have their high bits clear
  let C, t0, t1, t2, t3, t4; if (((T >> 2) & 7) === 7) { C = (((T >> 5) & 7) << 2) | (T & 3); t4 = t3 = 2; } else { C = T & 31; if (((T >> 5) & 3) === 3) { t4 = 2; t3 = T >> 7; } else { t4 = T >> 7; t3 = (T >> 5) & 3; } }
  if ((C & 3) === 3) { t2 = 2; t1 = C >> 4; t0 = (((C >> 3) & 1) << 1) | ((C >> 2) & 1 & ~((C >> 3) & 1)); } else if (((C >> 2) & 3) === 3) { t2 = 2; t1 = 2; t0 = C & 3; } else { t2 = C >> 4; t1 = (C >> 2) & 3; t0 = (((C >> 1) & 1) << 1) | (C & 1 & ~((C >> 1) & 1)); }
  if (t0 < 3 && t1 < 3 && t2 < 3 && t3 < 3 && t4 < 3) TRIT_CODE[t0 + 3 * (t1 + 3 * (t2 + 3 * (t3 + 3 * t4)))] = T;
}
for (let q = 0; q < 48; q++) { const D = q >> 4, a = q & 1, x = (q >> 1) & 7, A = a ? 511 : 0, B = (x << 6) | x; let t = D * 22 + B; t ^= A; U48[q] = (A & 0x80) | (t >> 2); }
for (let v = 0; v < 256; v++) { let b = 0; for (let q = 1; q < 48; q++) if (Math.abs(U48[q] - v) < Math.abs(U48[b] - v)) b = q; Q48[v] = b; }

const out = new Uint32Array(4), R = new Float32Array(16), G = new Float32Array(16), B = new Float32Array(16), W = new Float32Array(16), w1 = new Uint8Array(16), w2 = new Uint8Array(16), A = new Uint8Array(16), E = new Float64Array(6);
/** n bits of v at position p of the block. */
function put(p, n, v) { const i = p >> 5, s = p & 31; out[i] |= v << s; if (s + n > 32) out[i + 1] |= v >>> (32 - s); }
const REV2 = [0, 2, 1, 3], REV3 = [0, 4, 2, 6, 1, 5, 3, 7], byte = (v) => (v < 0 ? 0 : v > 255 ? 255 : (v + 0.5) | 0);

/** Line through 16 weighted colours: end points in E (r0 g0 b0 r1 g1 b1). */
function line(steps) {
  let s = 0, r = 0, g = 0, b = 0; for (let i = 0; i < 16; i++) { const w = W[i]; s += w; r += R[i] * w; g += G[i] * w; b += B[i] * w; } r /= s; g /= s; b /= s;
  let rr = 0, rg = 0, rb = 0, gg = 0, gb = 0, bb = 0; for (let i = 0; i < 16; i++) { const w = W[i], x = R[i] - r, y = G[i] - g, z = B[i] - b; rr += w * x * x; rg += w * x * y; rb += w * x * z; gg += w * y * y; gb += w * y * z; bb += w * z * z; }
  if (rr + gg + bb < 0.3 * s) { E[0] = E[3] = r; E[1] = E[4] = g; E[2] = E[5] = b; return; }
  let x = rr >= gg && rr >= bb ? rr : rr >= 0 && gg >= bb ? rg : rb, y = rr >= gg && rr >= bb ? rg : gg >= bb ? gg : gb, z = rr >= gg && rr >= bb ? rb : gg >= bb ? gb : bb;      // column of the largest variance, then power iterations
  for (let k = 0; k < 3; k++) { const m = 1 / Math.max(Math.abs(x), Math.abs(y), Math.abs(z), 1e-9), a = x * m, c = y * m, d = z * m; x = rr * a + rg * c + rb * d; y = rg * a + gg * c + gb * d; z = rb * a + gb * c + bb * d; }
  const l = 1 / (Math.sqrt(x * x + y * y + z * z) || 1); x *= l; y *= l; z *= l; let lo = 1e9, hi = -1e9; for (let i = 0; i < 16; i++) { if (W[i] < 1) continue; const t = (R[i] - r) * x + (G[i] - g) * y + (B[i] - b) * z; if (t < lo) lo = t; if (t > hi) hi = t; } if (hi < lo) lo = hi = 0;
  // Nearest steps along the line, then the end points that fit those steps best.
  const inv = steps / Math.max(hi - lo, 1e-6), k1 = 1 / steps; let aa = 0, ab = 0, cc = 0, r0 = 0, g0 = 0, b0 = 0, r1 = 0, g1 = 0, b1 = 0;
  for (let i = 0; i < 16; i++) { let q = Math.round(((R[i] - r) * x + (G[i] - g) * y + (B[i] - b) * z - lo) * inv); q = q < 0 ? 0 : q > steps ? steps : q; const t = q * k1, u = 1 - t, w = W[i], wu = w * u, wt = w * t; aa += wu * u; ab += wu * t; cc += wt * t; r0 += wu * R[i]; g0 += wu * G[i]; b0 += wu * B[i]; r1 += wt * R[i]; g1 += wt * G[i]; b1 += wt * B[i]; }
  const det = aa * cc - ab * ab; if (det > 1e-3) { const d = 1 / det; E[0] = (r0 * cc - r1 * ab) * d; E[1] = (g0 * cc - g1 * ab) * d; E[2] = (b0 * cc - b1 * ab) * d; E[3] = (r1 * aa - r0 * ab) * d; E[4] = (g1 * aa - g0 * ab) * d; E[5] = (b1 * aa - b0 * ab) * d; }
  else { E[0] = r + x * lo; E[1] = g + y * lo; E[2] = b + z * lo; E[3] = r + x * hi; E[4] = g + y * hi; E[5] = b + z * hi; }
}
/** Steps (0..steps) of the colours between two end points, into w1. */
function steps(r0, g0, b0, r1, g1, b1, n) {
  const x = r1 - r0, y = g1 - g0, z = b1 - b0, d = x * x + y * y + z * z, k = d ? n / d : 0; for (let i = 0; i < 16; i++) { const q = (((R[i] - r0) * x + (G[i] - g0) * y + (B[i] - b0) * z) * k + 0.5) | 0; w1[i] = q < 0 ? 0 : q > n ? n : q; }
}
function flat(r, g, b, a) { out[0] = 0xfffffdfc; out[1] = 0xffffffff; out[2] = (r * 257) | ((g * 257) << 16); out[3] = (b * 257) | ((a * 257) << 16); }
function blockRgb() {
  line(7); let r0 = byte(E[0]), g0 = byte(E[1]), b0 = byte(E[2]), r1 = byte(E[3]), g1 = byte(E[4]), b1 = byte(E[5]); if (r0 === r1 && g0 === g1 && b0 === b1) { flat(r0, g0, b0, 255); return; }
  if (r1 + g1 + b1 < r0 + g0 + b0) { let t = r0; r0 = r1; r1 = t; t = g0; g0 = g1; g1 = t; t = b0; b0 = b1; b1 = t; }      // the order carries a meaning in this format
  steps(r0, g0, b0, r1, g1, b1, 7); out[0] = 0x53 | (8 << 13); out[1] = out[2] = out[3] = 0; put(17, 8, r0); put(25, 8, r1); put(33, 8, g0); put(41, 8, g1); put(49, 8, b0); put(57, 8, b1); for (let i = 0; i < 16; i++) put(125 - 3 * i, 3, REV3[w1[i]]);
}
/** Four steps of one channel between its extremes, into `w`; returns lo | hi << 8. */
function channel(V, w) { let lo = 255, hi = 0; for (let i = 0; i < 16; i++) { const v = V[i]; if (v < lo) lo = v; if (v > hi) hi = v; } const k = hi > lo ? 3 / (hi - lo) : 0; for (let i = 0; i < 16; i++) w[i] = ((V[i] - lo) * k + 0.5) | 0; return lo | (hi << 8); }
function dual(ccs) { put(62, 2, ccs); for (let i = 0; i < 16; i++) { put(126 - 4 * i, 2, REV2[w1[i]]); put(124 - 4 * i, 2, REV2[w2[i]]); } }
let see = 1;       // 0: the fourth channel says nothing about how visible the colour is
function blockRgba() {
  let lo = 255, hi = 0; for (let i = 0; i < 16; i++) { const a = A[i]; if (a < lo) lo = a; if (a > hi) hi = a; } if (lo === 255) { for (let i = 0; i < 16; i++) W[i] = 1; blockRgb(); return; }
  if (hi < 2 && see) { let r = 0, g = 0, b = 0; for (let i = 0; i < 16; i++) { r += R[i]; g += G[i]; b += B[i]; } flat((r / 16) | 0, (g / 16) | 0, (b / 16) | 0, 0); return; }
  for (let i = 0; i < 16; i++) W[i] = see * A[i] + 8; line(3); let q0 = Q48[byte(E[0])], q2 = Q48[byte(E[1])], q4 = Q48[byte(E[2])], q1 = Q48[byte(E[3])], q3 = Q48[byte(E[4])], q5 = Q48[byte(E[5])];
  if (U48[q1] + U48[q3] + U48[q5] < U48[q0] + U48[q2] + U48[q4]) { let t = q0; q0 = q1; q1 = t; t = q2; q2 = q3; q3 = t; t = q4; q4 = q5; q5 = t; }
  steps(U48[q0], U48[q2], U48[q4], U48[q1], U48[q3], U48[q5], 3); const q6 = Q48[lo], q7 = Q48[hi], a0 = U48[q6], k = 3 / Math.max(1, U48[q7] - a0); for (let i = 0; i < 16; i++) { const q = ((A[i] - a0) * k + 0.5) | 0; w2[i] = q < 0 ? 0 : q > 3 ? 3 : q; }
  out[0] = 0x442 | (12 << 13); out[1] = out[2] = out[3] = 0; const T = TRIT_CODE[(q0 >> 4) + 3 * ((q1 >> 4) + 3 * ((q2 >> 4) + 3 * ((q3 >> 4) + 3 * (q4 >> 4))))], U = TRIT_CODE[(q5 >> 4) + 3 * ((q6 >> 4) + 3 * (q7 >> 4))];
  put(17, 4, q0 & 15); put(21, 2, T & 3); put(23, 4, q1 & 15); put(27, 2, (T >> 2) & 3); put(29, 4, q2 & 15); put(33, 1, (T >> 4) & 1); put(34, 4, q3 & 15); put(38, 2, (T >> 5) & 3); put(40, 4, q4 & 15); put(44, 1, T >> 7);
  put(45, 4, q5 & 15); put(49, 2, U & 3); put(51, 4, q6 & 15); put(55, 2, (U >> 2) & 3); put(57, 4, q7 & 15); put(61, 1, (U >> 4) & 1); dual(3);
}
function blockLa() { const l = channel(R, w1), a = channel(A, w2); out[0] = 0x442 | (4 << 13); out[1] = out[2] = out[3] = 0; put(17, 8, l & 255); put(25, 8, l >> 8); put(33, 8, a & 255); put(41, 8, a >> 8); dual(3); }

const BLOCK = { rgb: blockRgb, rgba: blockRgba, rgbx: blockRgba, la: blockLa };
/** RGBA bytes ('la': two bytes per texel) -> blocks. */
export function encode(px, w, h, kind, target = new Uint8Array(((w + 3) >> 2) * ((h + 3) >> 2) * 16)) {
  const words = new Uint32Array(target.buffer, target.byteOffset, target.byteLength >> 2), block = BLOCK[kind], la = kind === 'la', n = la ? 2 : 4; let o = 0; see = kind === 'rgba' ? 1 : 0;
  for (let y = 0; y < h; y += 4) for (let x = 0; x < w; x += 4) {
    for (let j = 0, i = 0; j < 4; j++) { const row = (y + j < h ? y + j : h - 1) * w; for (let k = 0; k < 4; k++, i++) { const p = (row + (x + k < w ? x + k : w - 1)) * n; R[i] = px[p]; if (la) A[i] = px[p + 1]; else { G[i] = px[p + 1]; B[i] = px[p + 2]; A[i] = px[p + 3]; } } }
    if (kind === 'rgb') W.fill(1); block(); words[o++] = out[0]; words[o++] = out[1]; words[o++] = out[2]; words[o++] = out[3];
  }
  return target;
}

const LIN = new Uint16Array(256), GAM = new Uint8Array(4097); for (let i = 0; i < 256; i++) { const c = i / 255; LIN[i] = Math.round((c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4) * 16384); } for (let i = 0; i <= 4096; i++) { const c = i / 4096; GAM[i] = Math.round((c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055) * 255); }
/** Next mip level by a box filter, like glGenerateMipmap: colours are averaged in linear light when they are sRGB. n = channels. */
export function halve(px, w, h, srgb, n = 4) {
  const W2 = Math.max(1, w >> 1), H2 = Math.max(1, h >> 1), q = new Uint8Array(W2 * H2 * n), dx = w > 1 ? n : 0, dy = h > 1 ? w * n : 0;
  for (let y = 0, o = 0; y < H2; y++) for (let x = 0, p = y * 2 * w * n; x < W2; x++, p += 2 * n, o += n) {
    if (srgb) { const a = p + dx, b = p + dy, c = b + dx; for (let k = 0; k < 3; k++) { const s = LIN[px[p + k]] + LIN[px[a + k]] + LIN[px[b + k]] + LIN[px[c + k]]; q[o + k] = s < 1024 ? SHADOW[s] : GAM[(s + 8) >> 4]; } q[o + 3] = (px[p + 3] + px[a + 3] + px[b + 3] + px[c + 3] + 2) >> 2; }
    else for (let k = 0; k < n; k++) q[o + k] = (px[p + k] + px[p + dx + k] + px[p + dy + k] + px[p + dy + dx + k] + 2) >> 2;
  }
  return q;
}
const SHADOW = new Uint8Array(1024); for (let i = 0; i < 1024; i++) { const c = i / 65536; SHADOW[i] = Math.round((c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055) * 255); }      // the dark end needs finer steps than GAM has
/** Whole pyramid. layers: pixels of each layer; returns [{ data, width, height }] with the layers one after the other in each level. */
export function pyramid(layers, w, h, kind, { srgb = false, mips = true } = {}) {
  const mipmaps = [], n = kind === 'la' ? 2 : 4; for (let x = w, y = h; ; x = Math.max(1, x >> 1), y = Math.max(1, y >> 1)) { mipmaps.push({ data: new Uint8Array(((x + 3) >> 2) * ((y + 3) >> 2) * 16 * layers.length), width: x, height: y }); if (!mips || (x === 1 && y === 1)) break; }
  const part = (m, l) => m.data.subarray((m.data.length / layers.length) * l, (m.data.length / layers.length) * (l + 1)); if (simd) return fast(layers, mipmaps, part, n, KIND.indexOf(kind), srgb);
  layers.forEach((px, l) => { let cur = px; mipmaps.forEach((m, i) => { encode(cur, m.width, m.height, kind, part(m, l)); if (i + 1 < mipmaps.length) cur = halve(cur, m.width, m.height, srgb, n); }); }); return mipmaps;
}

// ---- The same in WebAssembly (tools/wasm/astc.c), about six times faster; without it the functions above do the work.
const KIND = ['rgb', 'rgba', 'rgbx', 'la']; let simd = null, asked = null;
export const useSimd = (load) => (asked ??= load().then(async (b) => { const { instance } = await WebAssembly.instantiate(b, {}), x = instance.exports; x.init(); [LIN, GAM, SHADOW].forEach((t, i) => new t.constructor(x.memory.buffer, x.tables(i), t.length).set(t)); simd = x; }).catch((e) => console.warn('astc.wasm', e?.message ?? e)));
function fast(layers, mipmaps, part, n, kind, srgb) {
  const { width: w, height: h } = mipmaps[0], size = w * h * n, a = (simd.__heap_base.value + 15) & ~15, b = a + ((size + 15) & ~15), out = b + (((size >> 2) + 64 + 15) & ~15), need = out + mipmaps[0].data.length / layers.length + 64, have = simd.memory.buffer.byteLength; if (need > have) simd.memory.grow(Math.ceil((need - have) / 65536));
  const M = new Uint8Array(simd.memory.buffer); layers.forEach((px, l) => { M.set(px, a); let p = a, q = b; mipmaps.forEach((m, i) => { const o = part(m, l); simd.encode(p, m.width, m.height, kind, out); o.set(M.subarray(out, out + o.length)); if (i + 1 < mipmaps.length) { simd.halve(p, m.width, m.height, srgb ? 1 : 0, n, q); [p, q] = [q, p]; } }); }); return mipmaps;
}
