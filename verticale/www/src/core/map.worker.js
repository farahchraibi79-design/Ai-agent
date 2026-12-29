/** Decodes a height grid; for the near grid also doubles its resolution, adds relief and computes the normal map. */
import { relief } from '../world/relief.js';

async function decode({ url, w, h, min, q }) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  const raw = new Uint8Array(await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  const out = new Float32Array(w * h); let p = 0;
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

async function pixels(url) {
  const bmp = await createImageBitmap(await (await fetch(url)).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const g = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d', { willReadFrequently: true });
  g.drawImage(bmp, 0, 0); return g.getImageData(0, 0, bmp.width, bmp.height);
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

onmessage = async ({ data: job }) => {
  try {
    if (job.kind !== 'near') { const data = await decode(job); postMessage({ id: job.id, data }, [data.buffer]); return; }
    const [base, m] = await Promise.all([decode(job), pixels(job.masks)]);
    const w = job.w * 2, h = job.h * 2, res = job.res / 2, data = double(base, job.w, job.h);
    for (let j = 0, k = 0; j < h; j++) for (let i = 0; i < w; i++, k++) {
      const p = (Math.min(m.height - 1, (j * m.height / h) | 0) * m.width + Math.min(m.width - 1, (i * m.width / w) | 0)) * 4;
      data[k] += relief(job.x0 + i * res, job.z0 + j * res, m.data[p] / 255, m.data[p + 1] / 255, m.data[p + 2] / 255);
    }
    const normals = new Uint8Array(w * h * 2);          // xz of the unit normal, 0..255
    for (let j = 0, k = 0; j < h; j++) { const u = Math.max(0, j - 1) * w, d = Math.min(h - 1, j + 1) * w;
      for (let i = 0; i < w; i++, k += 2) { const l = Math.max(0, i - 1), r = Math.min(w - 1, i + 1), o = j * w;
        const nx = (data[o + l] - data[o + r]) / (2 * res), nz = (data[u + i] - data[d + i]) / (2 * res), s = 127.5 / Math.sqrt(nx * nx + 1 + nz * nz);
        normals[k] = 127.5 + nx * s + 0.5; normals[k + 1] = 127.5 + nz * s + 0.5; } }
    postMessage({ id: job.id, data, normals, w, h, res, masks: m }, [data.buffer, normals.buffer, m.data.buffer]);
  } catch (e) { postMessage({ id: job.id, error: String(e?.stack ?? e) }); }
};
