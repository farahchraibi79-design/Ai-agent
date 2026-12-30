/**
 * Worker side of core/textures.js: decodes the pictures of one texture and arranges their channels, then packs them in ASTC blocks when `encode` asks for it.
 *   { kind, files: bytes of the pictures, size, flip, encode, srgb, mips }
 * kind: 'rgba' (colour, optional grey alpha), 'stack' (four grey planes per file, one layer each), 'strip' (square tiles one above the other), 'halves'
 * (colour above, opacity below), 'bitmap' (an ImageBitmap instead of files). flip: first row at the bottom, for shaders written for THREE.TextureLoader. encode: see jobs/astc.js.
 */
import { bytes } from '../bytes.js';
import { pyramid, useSimd } from './astc.js';
import { bitmap as decode, pixels } from './fetch.js';

export const simd = () => useSimd(() => bytes(new URL('./astc.wasm', import.meta.url)));
export async function texture(job) {
  const [p] = await Promise.all([picture(job), job.encode && simd()]); if (!job.encode) return { value: p, transfer: [p.data.buffer] };
  const n = p.width * p.height * 4, layers = Array.from({ length: p.depth }, (_, l) => p.data.subarray(l * n, (l + 1) * n)), mipmaps = pyramid(layers, p.width, p.height, job.encode, job); return { value: { width: p.width, height: p.height, depth: p.depth, mipmaps }, transfer: mipmaps.map((m) => m.data.buffer) };
}

async function picture({ kind, files, bitmap, size = 0, flip = false }) {
  let out, w, h, depth = 1;
  if (kind === 'stack') { // four grey planes stacked in each file -> four channels
    const all = await Promise.all(files.map((u) => pixels(u, size, size * 4))), n = size * size; w = h = size; depth = files.length; out = new Uint8Array(n * 4 * depth);
    all.forEach(({ data }, l) => { for (let c = 0; c < 4; c++) for (let k = 0, s = c * n * 4, d = l * n * 4 + c; k < n; k++, s += 4, d += 4) out[d] = data[s]; });
  } else if (kind === 'strip') { const p = await strip(files[0], size); w = h = size; depth = p.depth; out = p.data; }
  else if (kind === 'bitmap') { w = bitmap.width; h = bitmap.height; const g = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true }); g.drawImage(bitmap, 0, 0); bitmap.close(); out = new Uint8Array(g.getImageData(0, 0, w, h).data.buffer); }
  else if (kind === 'halves') { const p = await pixels(files[0]); w = p.width; h = p.height >> 1; const o = w * h * 4; out = new Uint8Array(p.data.buffer.slice(0, o)); for (let i = 3; i < o; i += 4) out[i] = p.data[o + i - 2]; }
  else { const [c, a] = await Promise.all(files.map((u) => pixels(u, size))); w = c.width; h = c.height; out = new Uint8Array(c.data.buffer); if (a) for (let i = 3; i < out.length; i += 4) out[i] = a.data[i - 3]; }
  if (flip) { const row = w * 4, t = new Uint8Array(row); for (let j = 0; j < h >> 1; j++) { const a = j * row, b = (h - 1 - j) * row; t.set(out.subarray(a, a + row)); out.copyWithin(a, b, b + row); out.set(t, b); } }
  return { width: w, height: h, depth, data: out };
}
async function strip(file, size) {
  const bmp = await decode(file), S = bmp.width, depth = Math.round(bmp.height / S), g = new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true }), data = new Uint8Array(size * size * 4 * depth); g.imageSmoothingQuality = 'high';
  for (let k = 0; k < depth; k++) { g.drawImage(bmp, 0, k * S, S, S, 0, 0, size, size); data.set(g.getImageData(0, 0, size, size).data, k * size * size * 4); } bmp.close(); return { data, depth };
}
