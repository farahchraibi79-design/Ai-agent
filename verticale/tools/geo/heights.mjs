// Height grids of the maps -> the format of www/src/core/heightcodec.js.   node tools/geo/heights.mjs <map id ...>   (also called by tools/geo/pack.py)
// Reads both the gzip files written by common.py: write_heights and files already packed. The far grid is stored in steps of 0.5 m: it is only seen from afar.
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { CONTEXTS, DIRECT, SCALE, SYMBOLS, contextOf, decodeRows, isPacked } from '../../www/src/core/heightcodec.js';

/** Int32Array of a file in either format. */
export function readInts(file, w, h) {
  const b = readFileSync(file), Q = new Int32Array(w * h); if (isPacked(b)) { decodeRows(b, (j, row, o) => Q.set(row.subarray(o, o + w), j * w)); return Q; }
  const raw = gunzipSync(b); for (let j = 0, k = 0, p = 0; j < h; j++) for (let i = 0; i < w; i++, k++) { let c = raw[p++], z = c & 127, s = 7; while (c > 127) { c = raw[p++]; z |= (c & 127) << s; s += 7; } Q[k] = ((z >>> 1) ^ -(z & 1)) + (i ? Q[k - 1] + (j ? Q[k - w] - Q[k - w - 1] : 0) : j ? Q[k - w] : 0); } return Q;
}
/** Best integer weights (sixteenths, sum 16) of W N NW NE WW NN by least squares. */
function predictor(Q, w, h) {
  const A = Array.from({ length: 5 }, () => new Float64Array(6)); for (let j = 3; j < h - 1; j += 3) for (let i = 3 + (j % 7); i < w - 2; i += 7) { const k = j * w + i, W = Q[k - 1], X = [Q[k - w] - W, Q[k - w - 1] - W, Q[k - w + 1] - W, Q[k - 2] - W, Q[k - 2 * w] - W], y = Q[k] - W; if (Math.abs(y) > 400) continue; for (let a = 0; a < 5; a++) { for (let b = 0; b < 5; b++) A[a][b] += X[a] * X[b]; A[a][5] += X[a] * y; } }
  for (let a = 0; a < 5; a++) { const d = A[a][a] || 1; for (let b = a; b < 6; b++) A[a][b] /= d; for (let c = 0; c < 5; c++) if (c !== a) { const f = A[c][a]; for (let b = a; b < 6; b++) A[c][b] -= f * A[a][b]; } } const c = A.map((r) => Math.round(r[5] * 16)); return [16 - c.reduce((p, q) => p + q, 0), ...c];
}
export function encode(Q, w, h) {
  const K = predictor(Q, w, h), first = Q[0], sym = new Uint8Array(w * h), ctx = new Uint8Array(w * h), raw = [], count = Array.from({ length: CONTEXTS }, () => new Float64Array(SYMBOLS)); let r1 = new Int32Array(w + 5).fill(first), r2 = new Int32Array(w + 5).fill(first), cur = new Int32Array(w + 5), e1 = new Int32Array(w + 3), e = new Int32Array(w + 3);
  for (let j = 0, k = 0; j < h; j++) {
    let W = r1[2], WW = W, eW = 0; for (let i = 2; i < w + 2; i++, k++) {
      const g = W * K[0] + r1[i] * K[1] + r1[i - 1] * K[2] + r1[i + 1] * K[3] + WW * K[4] + r2[i] * K[5], v = Q[k], r = v - ((g + 8) >> 4), z = r < 0 ? -2 * r - 1 : 2 * r, m = eW + e1[i - 1] + e1[i], c = contextOf[Math.min(255, m)]; let s = z; if (z >= DIRECT) { const n = 31 - Math.clz32(z - DIRECT + 1); s = DIRECT + n; raw.push([n, (z - DIRECT + 1) & ((1 << n) - 1)]); }
      sym[k] = s; ctx[k] = c; count[c][s]++; WW = W; W = v; cur[i] = v; e[i - 1] = eW = Math.abs(r);
    }
    cur[0] = cur[1] = r1[2]; cur[w + 2] = W; e[w] = eW; const t = r2; r2 = r1; r1 = cur; cur = t; const y = e1; e1 = e; e = y;
  }
  const F = count.map((c) => { const n = c.reduce((a, b) => a + b, 0) || 1, f = Array.from(c, (v) => (v ? Math.max(1, Math.round((v / n) * 4096)) : 0)); let d = 4096 - f.reduce((a, b) => a + b, 0); while (d) { const i = f.indexOf(Math.max(...f)); const s = Math.sign(d) * Math.min(Math.abs(d), Math.max(1, f[i] >> 3)); f[i] += s; d -= s; } return f; }), C = F.map((f) => { let a = 0; return f.map((v) => { const c = a; a += v; return c; }); });
  const words = []; let x = 32768; for (let k = w * h - 1; k >= 0; k--) { const f = F[ctx[k]][sym[k]], c = C[ctx[k]][sym[k]]; while (x >= f * 524288) { words.push(x & 65535); x = Math.floor(x / 65536); } x = Math.floor(x / f) * 4096 + (x % f) + c; } words.reverse();
  const bits = new Uint32Array(Math.ceil(raw.reduce((a, r) => a + r[0], 0) / 32) + 2); let b = 0; for (const [n, v] of raw) { const q = b >> 5, a = b & 31; bits[q] |= v << a; if (a + n > 32) bits[q + 1] |= v >>> (32 - a); b += n; }
  const head = 24 + CONTEXTS * SYMBOLS * 2 + 12, out = new Uint8Array(head + words.length * 2 + bits.length * 4), v = new DataView(out.buffer); out.set([86, 71, 72, 50]); v.setUint32(4, w, true); v.setUint32(8, h, true); v.setInt32(12, first, true); K.forEach((c, i) => v.setInt8(16 + i, c)); let o = 24; for (const f of F) for (const q of f) { v.setUint16(o, q, true); o += 2; }
  v.setUint32(o, words.length, true); v.setUint32(o + 4, bits.length, true); v.setUint32(o + 8, x, true); o += 12; for (const q of words) { v.setUint16(o, q, true); o += 2; } for (const q of bits) { v.setUint32(o, q, true); o += 4; } return out;
}
const isMain = process.argv[1] === fileURLToPath(import.meta.url), args = process.argv.slice(2);
if (isMain && args[0] === '--raw') { // <file> <w> <h>: 32-bit integers on standard output, for the Python tools
  const Q = readInts(args[1], +args[2], +args[3]); process.stdout.write(Buffer.from(Q.buffer));
} else if (isMain && args[0] === '--encode') { // <raw int32 file> <w> <h> <out>
  const [, file, w, h, out] = args, b = readFileSync(file); writeFileSync(out, encode(new Int32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), +w, +h));
} else if (isMain) for (const id of args) {
  const dir = fileURLToPath(new URL(`../../www/assets/maps/${id}/`, import.meta.url)), json = JSON.parse(readFileSync(`${dir}map.json`, 'utf8'));
  for (const g of ['near', 'far', 'outer']) {
    const G = json[g], old = readFileSync(dir + G.file).length; let Q = readInts(dir + G.file, G.w, G.h); if (g === 'far' && G.q < 0.5) { const k = 0.5 / G.q; Q = Q.map((v) => Math.round(v / k)); G.q = 0.5; }
    const out = encode(Q, G.w, G.h), t = performance.now(); let bad = 0; decodeRows(out, (j, row, o) => { for (let i = 0; i < G.w; i++) if (row[o + i] !== Q[j * G.w + i]) bad++; }); if (bad) throw new Error(`${id} ${g}: ${bad} errors`);
    writeFileSync(dir + G.file, out); console.log(`${id} ${g}: ${(old / 1024).toFixed(0)} -> ${(out.length / 1024).toFixed(0)} kB, decoded in ${(performance.now() - t).toFixed(0)} ms`);
  }
  writeFileSync(`${dir}map.json`, JSON.stringify(json));
}
