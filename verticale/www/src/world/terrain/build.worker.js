/**
 * Everything terrain.js derives once per mountain, off the main thread: far mesh, far texture layers, piste frame field,
 * sun and forest shadow map. One message in, one message out.
 */
import { rtin } from './rtin.js';
import { smooth } from './pisteframe.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sst = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function sampler(g) {
  const { data: d, w, h, res, x0, z0 } = g;
  return (x, z) => { const u = clamp((x - x0) / res, 0, w - 1.001), v = clamp((z - z0) / res, 0, h - 1.001), i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * w + i;
    return (d[k] * (1 - a) + d[k + 1] * a) * (1 - b) + (d[k + w] * (1 - a) + d[k + w + 1] * a) * b; };
}
async function pixels(url, size) {
  const bmp = await createImageBitmap(await (await fetch(url)).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const w = size ?? bmp.width, h = size ?? bmp.height, g = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, w, h); return g.getImageData(0, 0, w, h);
}

/** Heights of the far grid nodes, already blended into the outer grid along its border (same rule as map.farHeight). */
function farNodes(far, outer) {
  const O = sampler(outer), out = far.data.slice(), rim = Math.ceil(1200 / far.res);
  for (let j = 0, k = 0; j < far.h; j++) for (let i = 0; i < far.w; i++, k++) {
    if (i === rim && j >= rim && j <= far.h - rim) { const n = far.w - 2 * rim; i += n; k += n; }
    const e = Math.min(i, far.w - i, j, far.h - j) * far.res, t = sst(0, 1200, e); out[k] = t >= 1 ? far.data[k] : O(far.x0 + i * far.res, far.z0 + j * far.res) * (1 - t) + far.data[k] * t;
  }
  return out;
}

/** Far and outer meshes split in sectors around the middle of the near map; vertices are world positions. */
function meshes(far, outer, nodes, rect, sectors, detail, eyeTop) {
  const out = Array.from({ length: sectors }, () => ({ pos: [], idx: [], lo: 1e9, hi: -1e9 })), mx = (rect[0] + rect[2]) / 2, mz = (rect[1] + rect[3]) / 2;
  const dist = (x, z) => Math.hypot(Math.max(rect[0] - x, 0, x - rect[2]), Math.max(rect[1] - z, 0, z - rect[3]));
  const build = (g, data, tol, keep, sink) => {
    let size = 2; while (size < Math.max(g.w, g.h)) size *= 2; size++;
    const H = new Float32Array(size * size); for (let j = 0, k = 0; j < size; j++) for (let i = 0; i < size; i++, k++) H[k] = data[Math.min(j, g.h - 1) * g.w + Math.min(i, g.w - 1)];
    const { verts, tris } = rtin(size, H, tol, keep), nv = verts.length / 2, X = new Float32Array(nv), Y = new Float32Array(nv), Z = new Float32Array(nv), sector = new Uint8Array(tris.length / 3); let kept = 0;
    for (let v = 0; v < nv; v++) { const i = verts[v * 2], j = verts[v * 2 + 1]; X[v] = g.x0 + g.res * Math.min(i, g.w - 1); Z[v] = g.z0 + g.res * Math.min(j, g.h - 1); Y[v] = H[j * size + i]; }
    for (let t = 0; t < sector.length; t++) {
      const a = tris[t * 3], b = tris[t * 3 + 1], c = tris[t * 3 + 2], ux = X[b] - X[a], uy = Y[b] - Y[a], uz = Z[b] - Z[a], vx = X[c] - X[a], vy = Y[c] - Y[a], vz = Z[c] - Z[a]; let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
      // The player never leaves the near map: faces turned away from every point he can reach are dropped.
      const top = ny * (eyeTop - Y[a]) + Math.max(nx * (rect[0] - X[a]), nx * (rect[2] - X[a])) + Math.max(nz * (rect[1] - Z[a]), nz * (rect[3] - Z[a])); if (top <= 0) { sector[t] = 255; continue; }
      kept++; sector[t] = Math.floor((Math.atan2((Z[a] + Z[b] + Z[c]) / 3 - mz, (X[a] + X[b] + X[c]) / 3 - mx) / (2 * Math.PI) + 1) * sectors) % sectors;
    }
    const lists = out.map(() => []); for (let t = 0; t < sector.length; t++) if (sector[t] !== 255) lists[sector[t]].push(t);
    const id = new Int32Array(nv), stamp = new Uint8Array(nv);
    lists.forEach((l, s) => { const S = out[s]; for (const t of l) for (let q = 0; q < 3; q++) { const v = tris[t * 3 + q]; if (stamp[v] !== s + 1) { stamp[v] = s + 1; id[v] = S.pos.length / 3; S.pos.push(X[v], Y[v] - sink(X[v], Z[v]), Z[v]); if (Y[v] < S.lo) S.lo = Y[v]; if (Y[v] > S.hi) S.hi = Y[v]; } S.idx.push(id[v]); } });
    return kept;
  };
  const f = far, in1 = (x, z, m) => x > rect[0] + m && x < rect[2] - m && z > rect[1] + m && z < rect[3] - m;
  const n1 = build(f, nodes, (i, j) => { const x = f.x0 + i * f.res, z = f.z0 + j * f.res; if (in1(x, z, 2 * f.res)) return 1e9; const d = dist(x, z); return d < 2.5 * f.res ? 1e-6 : Math.max(1, d * detail); },
    (i, j) => !in1(f.x0 + i * f.res, f.z0 + j * f.res, f.res), () => 0);
  const o = outer, X0 = f.x0, X1 = f.x0 + f.w * f.res, Z0 = f.z0, Z1 = f.z0 + f.h * f.res, inFar = (x, z, m) => x > X0 + m && x < X1 - m && z > Z0 + m && z < Z1 - m;
  const n2 = build(o, o.data, (i, j) => { const x = o.x0 + i * o.res, z = o.z0 + j * o.res; return inFar(x, z, 1200) ? 1e9 : Math.max(4, dist(x, z) * detail); },
    (i, j) => !inFar(o.x0 + i * o.res, o.z0 + j * o.res, 700), (x, z) => (inFar(x, z, 1) ? 60 : 0));
  return { tris: [n1, n2], sectors: out.map((S) => {
    const pos = new Float32Array(S.pos), idx = S.pos.length / 3 > 65535 ? new Uint32Array(S.idx) : new Uint16Array(S.idx), hull = [], { lo, hi } = S;
    for (let a = 0; a < 16; a++) { const c = Math.cos(a * Math.PI / 8), s = Math.sin(a * Math.PI / 8); let b = -1e9, x = 0, z = 0; for (let k = 0; k < pos.length; k += 3) { const d = pos[k] * c + pos[k + 2] * s; if (d > b) { b = d; x = pos[k]; z = pos[k + 2]; } } hull.push(x, lo - 400, z, x, hi + 20, z); }
    return { pos, idx, hull: new Float32Array(hull) };
  }) };
}

/** Two RGBA8 layers: (albedo sRGB, snow) and (normal x, normal z, rock, forest). */
function farLayers(job, nodes, size, col, msk) {
  const { far } = job, out = new Uint8Array(size * size * 8), o2 = size * size * 4;
  const st = far.w / size, w = far.w, lim = w - 1, at = (i, j) => nodes[Math.min(lim, j) * w + Math.min(lim, i)], fine = st < 1.5, r2 = 2 * far.res;
  for (let j = 0, k = 0; j < size; j++) for (let i = 0; i < size; i++, k += 4) {
    out[k] = col.data[k]; out[k + 1] = col.data[k + 1]; out[k + 2] = col.data[k + 2]; out[k + 3] = msk.data[k];
    const a = Math.round(i * st), b = Math.round(j * st), nx = fine ? (at(a, b) + at(a, b + 1) - at(a + 1, b) - at(a + 1, b + 1)) / r2 : (at(a, b + 1) - at(a + 2, b + 1)) / r2, nz = fine ? (at(a, b) + at(a + 1, b) - at(a, b + 1) - at(a + 1, b + 1)) / r2 : (at(a + 1, b) - at(a + 1, b + 2)) / r2, s = 127.5 / Math.sqrt(1 + nx * nx + nz * nz), t = (i * 0.7549 + j * 0.5698) % 1;
    out[o2 + k] = 127.5 + nx * s + t; out[o2 + k + 1] = 127.5 + nz * s + 1 - t; out[o2 + k + 2] = msk.data[k + 1]; out[o2 + k + 3] = msk.data[k + 2];
  }
  return out;
}

/** Distance across (v) and along (s) the nearest piste centreline, RG32F at `cell` metres; v = 1e4 away from any run. */
function lateral(near, pistes, cell) {
  const w = Math.ceil(near.w * near.res / cell), h = Math.ceil(near.h * near.res / cell), out = new Float32Array(w * h * 2).fill(1e4), best = new Float32Array(w * h).fill(1e9); let s0 = 0;
  for (const p of pistes) {
    const P = smooth(p.points, 6);
    for (let n = 0; n < P.length - 1; n++) {
      const [ax, az, wd] = P[n], dx0 = P[n + 1][0] - ax, dz0 = P[n + 1][1] - az, l = Math.hypot(dx0, dz0); if (l < 0.01) continue; const dx = dx0 / l, dz = dz0 / l, R = wd / 2 + 16;
      const i0 = Math.max(0, Math.floor((ax - R - near.x0) / cell)), i1 = Math.min(w - 1, Math.ceil((ax + R - near.x0) / cell)), j0 = Math.max(0, Math.floor((az - R - near.z0) / cell)), j1 = Math.min(h - 1, Math.ceil((az + R - near.z0) / cell));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const px = near.x0 + i * cell - ax, pz = near.z0 + j * cell - az, t = clamp(px * dx + pz * dz, 0, l), ex = px - dx * t, ez = pz - dz * t, d = ex * ex + ez * ez, k = j * w + i;
        if (d < best[k] && d < R * R) { best[k] = d; out[k * 2] = (pz * dx - px * dz < 0 ? -1 : 1) * Math.sqrt(d); out[k * 2 + 1] = s0 + t; }
      }
      s0 += l;
    }
    s0 += 500;
  }
  return { data: out, w, h };
}

/**
 * Sun visibility by sweeping the grid away from the sun while carrying the height of the shadow (upper and lower limb of a
 * slightly enlarged disc, which gives the penumbra). O(texels). `inherit(x, z)` returns the pair on entry (from a larger map).
 */
function sweep(H, w, h, cell, sun, inherit) {
  const hl = Math.hypot(sun[0], sun[2]), sx = sun[0] / hl, sz = sun[2] / hl, el = Math.atan2(sun[1], hl), D = 0.0075, tHi = Math.tan(Math.max(0.002, el - D)), tLo = Math.tan(el + D);
  const hi = new Float32Array(w * h), lo = new Float32Array(w * h), lit = new Float32Array(w * h), alongX = Math.abs(sx) >= Math.abs(sz);
  const n = alongX ? w : h, m = alongX ? h : w, main = alongX ? sx : sz, side = (alongX ? sz : sx) / Math.abs(main), dir = main > 0 ? 1 : -1, step = cell * Math.sqrt(1 + side * side);
  const at = alongX ? (a, b) => b * w + a : (a, b) => a * w + b;
  for (let q = 0; q < n; q++) { const a = dir > 0 ? n - 1 - q : q, p = a + dir;
    for (let b = 0; b < m; b++) {
      const k = at(a, b), g = H[k], y = b + side; let u, l; const j = Math.floor(y);
      if (p < 0 || p >= n || j < 0 || j >= m - 1) { const e = inherit ? inherit(alongX ? a : b, alongX ? b : a) : null; u = e ? e[0] : -1e9; l = e ? e[1] : -1e9; }
      else { const f = y - j, k0 = at(p, j), k1 = at(p, j + 1); u = Math.max(hi[k0], H[k0]) * (1 - f) + Math.max(hi[k1], H[k1]) * f - step * tHi; l = Math.max(lo[k0], H[k0]) * (1 - f) + Math.max(lo[k1], H[k1]) * f - step * tLo; }
      hi[k] = u; lo[k] = l; lit[k] = l > -1e8 ? clamp((g + 0.6 - l) / Math.max(0.5, u - l), 0, 1) : 1;
    } }
  return { hi, lo, lit };
}

/** Transmittance of the forest shadows on the ground: every tree draws the tapered shadow of its crown along the slope. */
function forest(H, w, h, cell, x0, z0, trees, count, sun) {
  const T = new Float32Array(w * h).fill(1), v = new DataView(trees), hl = Math.hypot(sun[0], sun[2]), sx = -sun[0] / hl, sz = -sun[2] / hl, tan = Math.max(0.03, sun[1] / hl);
  const get = (u, y) => { const i = clamp(u | 0, 0, w - 2), j = clamp(y | 0, 0, h - 2), a = u - i, b = y - j, k = j * w + i; return (H[k] * (1 - a) + H[k + 1] * a) * (1 - b) + (H[k + w] * (1 - a) + H[k + w + 1] * a) * b; };
  for (let n = 0; n < count; n++) {
    const o = n * 6, x = (v.getInt16(o, true) / 10 - x0) / cell, z = (v.getInt16(o + 2, true) / 10 - z0) / cell, top = v.getUint8(o + 4) / 10, R = top * 0.16; if (x < 1 || z < 1 || x > w - 2 || z > h - 2) continue;
    const base = get(x, z), step = cell * 0.75, max = Math.min(300, top / tan * 1.6);
    for (let t = 0; t < max; t += step) {
      const u = x + sx * t / cell, y = z + sz * t / cell; if (u < 1 || y < 1 || u > w - 2 || y > h - 2) break;
      const ray = base + t * tan * -1 + top - get(u, y); if (ray < 0) break;            // ray through the tree top, above the ground here
      const at = clamp(1 - ray / top, 0, 1), half = R * (1 - at) * (at < 0.12 ? at / 0.12 : 1), cover = Math.min(0.85, 2 * half * step / (cell * cell)) * 0.85; if (cover <= 0) continue;
      const i = u | 0, j = y | 0, a = u - i, b = y - j, k = j * w + i; T[k] *= 1 - cover * (1 - a) * (1 - b); T[k + 1] *= 1 - cover * a * (1 - b); T[k + w] *= 1 - cover * (1 - a) * b; T[k + w + 1] *= 1 - cover * a * b;
    }
  }
  return T;
}

function sunMap(job, nodes) {
  const { far, near, sun } = job, S = job.sunSize, F = far.w, out = new Uint8Array(S * S * 4), f = sweep(nodes, F, far.h, far.res, sun, null), L = S * S * 2;
  const fs = far.w * far.res / S, put = (a, w, h, u, v) => { const i = clamp(u | 0, 0, w - 2), j = clamp(v | 0, 0, h - 2), p = clamp(u - i, 0, 1), q = clamp(v - j, 0, 1), k = j * w + i; return (a[k] * (1 - p) + a[k + 1] * p) * (1 - q) + (a[k + w] * (1 - p) + a[k + w + 1] * p) * q; };
  const ns = near.span / S, H = near.low, back = [near.x0 - far.x0, near.z0 - far.z0], pair = [0, 0];
  const n = sweep(H, S, S, ns, sun, (i, j) => { const u = (back[0] + (i + 0.5) * ns) / far.res, v = (back[1] + (j + 0.5) * ns) / far.res; pair[0] = put(f.hi, F, far.h, u, v); pair[1] = put(f.lo, F, far.h, u, v); return pair; });
  const T = forest(H, S, S, ns, near.x0 + ns / 2, near.z0 + ns / 2, job.trees, job.treeCount, sun);
  for (let j = 0, k = 0; j < S; j++) for (let i = 0; i < S; i++, k++) {
    out[k * 2] = 255 * n.lit[k] + 0.5; out[k * 2 + 1] = 255 * T[k] + 0.5;
    out[L + k * 2] = 255 * put(f.lit, F, far.h, (i + 0.5) * fs / far.res, (j + 0.5) * fs / far.res) + 0.5; out[L + k * 2 + 1] = 255;
  }
  return out;
}

globalThis.onmessage = async ({ data: job }) => {
  try {
    const times = {}; let t0 = performance.now(); const lap = (k) => { const t = performance.now(); times[k] = Math.round(t - t0); t0 = t; };
    const nodes = farNodes(job.far, job.outer), loading = Promise.all([pixels(job.farColor, job.farSize), pixels(job.farMasks, job.farSize), pixels(job.aux)]); lap('nodes');
    const mesh = meshes(job.far, job.outer, nodes, job.rect, job.sectors, job.detail, job.eyeTop); lap('mesh');
    const sun = sunMap(job, nodes); lap('sun'); const lat = lateral(job.near, job.pistes, 4); lap('lateral'); const [col, msk, aux] = await loading; lap('images'); const far = farLayers(job, nodes, job.farSize, col, msk); lap('layers');
    postMessage({ mesh, sun, lat, aux, far, times }, [sun.buffer, lat.data.buffer, aux.data.buffer, far.buffer, ...mesh.sectors.flatMap((s) => [s.pos.buffer, s.idx.buffer])]);
  } catch (e) { postMessage({ error: String(e?.stack ?? e) }); }
};
