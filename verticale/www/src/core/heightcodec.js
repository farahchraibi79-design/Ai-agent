/**
 * Height grids on disk: integers (h = min + q * n) predicted from their six neighbours, the residuals coded by rANS with tables chosen by how rough the
 * neighbourhood is. About a fifth smaller than the same residuals in gzip. Encoder: tools/geo/heights.mjs. Pure, no DOM.
 *   'VGH2' | uint32 w, h | int32 first value | 6 x int8 predictor (sixteenths) + 2 | CONTEXTS x SYMBOLS uint16 frequencies | uint32 words, bits | uint32 state | words | raw bits
 */
export const CONTEXTS = 16, SYMBOLS = 60, DIRECT = 40, SCALE = 12;
/** Table for the sum of the three neighbouring residuals. */
export const contextOf = Uint8Array.from({ length: 256 }, (_, m) => Math.min(CONTEXTS - 1, Math.floor(Math.log2(1 + m) * 1.9)));
export const isPacked = (raw) => raw[0] === 86 && raw[1] === 71 && raw[2] === 72 && raw[3] === 50;

/** Uint8Array of the file -> fn(row index, Int32Array of the row, offset 2). */
export function decodeRows(raw, fn) {
  const v = new DataView(raw.buffer, raw.byteOffset, raw.byteLength), w = v.getUint32(4, true), h = v.getUint32(8, true), first = v.getInt32(12, true), [cW, cN, cNW, cNE, cWW, cNN] = [16, 17, 18, 19, 20, 21].map((o) => v.getInt8(o));
  const F = new Uint16Array(CONTEXTS * 64), C = new Uint16Array(CONTEXTS * 64), S = new Uint8Array(CONTEXTS << SCALE), mask = (1 << SCALE) - 1; let o = 24; for (let c = 0; c < CONTEXTS; c++) for (let s = 0, a = 0; s < SYMBOLS; s++, o += 2) { const f = v.getUint16(o, true); F[c * 64 + s] = f; C[c * 64 + s] = a; S.fill(s, (c << SCALE) + a, (c << SCALE) + a + f); a += f; }
  const nw = v.getUint32(o, true), nb = v.getUint32(o + 4, true); let x = v.getUint32(o + 8, true) | 0; o += 12; const at = raw.byteOffset + o, words = new Uint16Array(raw.buffer.slice(at, at + nw * 2)), bits = new Uint32Array(raw.buffer.slice(at + nw * 2, at + nw * 2 + nb * 4)); let p = 0, b = 0;
  let r1 = new Int32Array(w + 5).fill(first), r2 = new Int32Array(w + 5).fill(first), cur = new Int32Array(w + 5), e1 = new Int32Array(w + 3), e = new Int32Array(w + 3);
  for (let j = 0; j < h; j++) {
    let W = r1[2], WW = W, eW = 0; cur[0] = cur[1] = W;
    for (let i = 2; i < w + 2; i++) {
      const m = eW + e1[i - 1] + e1[i], c = contextOf[m > 255 ? 255 : m], t = x & mask, s = S[(c << SCALE) + t], k = c * 64 + s; x = Math.imul(F[k], x >> SCALE) + t - C[k]; if (x < 32768) x = (x << 16) | words[p++];
      let z = s; if (s >= DIRECT) { const n = s - DIRECT, q = b >> 5, a = b & 31; let u = bits[q] >>> a; if (a + n > 32) u |= bits[q + 1] << (32 - a); z = DIRECT - 1 + ((1 << n) | (n ? u & ((1 << n) - 1) : 0)); b += n; }
      const r = (z >>> 1) ^ -(z & 1), N = r1[i], g = W * cW + N * cN + r1[i - 1] * cNW + r1[i + 1] * cNE + WW * cWW + r2[i] * cNN; WW = W; W = ((g + 8) >> 4) + r; cur[i] = W; e[i - 1] = eW = r < 0 ? -r : r;
    }
    cur[w + 2] = W; e[w] = eW; fn(j, cur, 2); const t = r2; r2 = r1; r1 = cur; cur = t; const y = e1; e1 = e; e = y;
  }
}
