/**
 * Everything terrain.js derives once per mountain: far mesh, far texture layers, piste frame field, sun and forest shadow map.
 * Pure functions, run in a worker (core/jobs/map.js) and by tools/textures (far layers).
 */
import { rtin } from './rtin.js';
import { centreline } from './pisteframe.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sst = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function sampler(g) {
  const { data: d, w, h, res, x0, z0 } = g;
  return (x, z) => { const u = clamp((x - x0) / res, 0, w - 1.001), v = clamp((z - z0) / res, 0, h - 1.001), i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * w + i;
    return (d[k] * (1 - a) + d[k + 1] * a) * (1 - b) + (d[k + w] * (1 - a) + d[k + w + 1] * a) * b; };
}
/** Heights of the far grid nodes, already blended into the outer grid along its border (same rule as map.farHeight). */
export function farNodes(far, outer) {
  const O = sampler(outer), out = far.data.slice(), rim = Math.ceil(1200 / far.res);
  for (let j = 0, k = 0; j < far.h; j++) for (let i = 0; i < far.w; i++, k++) {
    if (i === rim && j >= rim && j <= far.h - rim) { const n = far.w - 2 * rim; i += n; k += n; }
    const e = Math.min(i, far.w - i, j, far.h - j) * far.res, t = sst(0, 1200, e); out[k] = t >= 1 ? far.data[k] : O(far.x0 + i * far.res, far.z0 + j * far.res) * (1 - t) + far.data[k] * t;
  }
  return out;
}

const RINGS = [900, 5000];
/** fast: core/jobs/ground.js.
 * Far and outer meshes split in sectors around the middle of the near map, in three rings (metres from its border), so that few of them are in the picture; vertices are world positions. */
export function meshes(far, outer, nodes, rect, sectors, detail, eyeTop, fast = null) {
  const out = Array.from({ length: sectors * 3 }, () => ({ pos: [], idx: [], lo: 1e9, hi: -1e9 })), mx = (rect[0] + rect[2]) / 2, mz = (rect[1] + rect[3]) / 2;
  const out1 = (v, a, b) => (v < a ? a - v : v > b ? v - b : 0), dist = (x, z) => { const a = out1(x, rect[0], rect[2]), b = out1(z, rect[1], rect[3]); return Math.sqrt(a * a + b * b); };
  const build = (g, data, tol, keep, sink, box) => {
    let size = 2; while (size < Math.max(g.w, g.h)) size *= 2; size++;
    const H = new Float32Array(size * size); for (let j = 0, k = 0; j < size; j++) for (let i = 0; i < size; i++, k++) H[k] = data[Math.min(j, g.h - 1) * g.w + Math.min(i, g.w - 1)];
    const quick = fast?.rtin(size, H, g === far ? 0 : 1, g, detail, rect, box), { verts, tris } = quick ?? rtin(size, H, tol, keep), nv = quick ? verts.length : verts.length / 2, X = new Float32Array(nv), Y = new Float32Array(nv), Z = new Float32Array(nv), sector = new Uint8Array(tris.length / 3); let kept = 0;
    for (let v = 0; v < nv; v++) { const i = quick ? verts[v] % size : verts[v * 2], j = quick ? (verts[v] / size) | 0 : verts[v * 2 + 1]; X[v] = g.x0 + g.res * Math.min(i, g.w - 1); Z[v] = g.z0 + g.res * Math.min(j, g.h - 1); Y[v] = H[j * size + i]; }
    for (let t = 0; t < sector.length; t++) {
      const a = tris[t * 3], b = tris[t * 3 + 1], c = tris[t * 3 + 2], ux = X[b] - X[a], uy = Y[b] - Y[a], uz = Z[b] - Z[a], vx = X[c] - X[a], vy = Y[c] - Y[a], vz = Z[c] - Z[a]; let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
      // The player never leaves the near map: faces turned away from every point he can reach are dropped.
      const top = ny * (eyeTop - Y[a]) + Math.max(nx * (rect[0] - X[a]), nx * (rect[2] - X[a])) + Math.max(nz * (rect[1] - Z[a]), nz * (rect[3] - Z[a])); if (top <= 0) { sector[t] = 255; continue; }
      const px = (X[a] + X[b] + X[c]) / 3, pz = (Z[a] + Z[b] + Z[c]) / 3, d = dist(px, pz), ring = d < RINGS[0] ? 0 : d < RINGS[1] ? 1 : 2; kept++; sector[t] = ring * sectors + (Math.floor((Math.atan2(pz - mz, px - mx) / (2 * Math.PI) + 1) * sectors) % sectors);
    }
    const lists = out.map(() => []); for (let t = 0; t < sector.length; t++) if (sector[t] !== 255) lists[sector[t]].push(t);
    const id = new Int32Array(nv), stamp = new Uint8Array(nv);
    lists.forEach((l, s) => { const S = out[s]; for (const t of l) for (let q = 0; q < 3; q++) { const v = tris[t * 3 + q]; if (stamp[v] !== s + 1) { stamp[v] = s + 1; id[v] = S.pos.length / 3; S.pos.push(X[v], Y[v] - sink(X[v], Z[v]), Z[v]); if (Y[v] < S.lo) S.lo = Y[v]; if (Y[v] > S.hi) S.hi = Y[v]; } S.idx.push(id[v]); } });
    return kept;
  };
  const f = far, in1 = (x, z, m) => x > rect[0] + m && x < rect[2] - m && z > rect[1] + m && z < rect[3] - m;
  const n1 = build(f, nodes, (i, j) => { const x = f.x0 + i * f.res, z = f.z0 + j * f.res; if (in1(x, z, 2 * f.res)) return 1e9; const d = dist(x, z); return d < 2.5 * f.res ? 1e-6 : Math.max(1, d * detail); },
    (i, j) => !in1(f.x0 + i * f.res, f.z0 + j * f.res, f.res), () => 0, rect);
  const o = outer, X0 = f.x0, X1 = f.x0 + f.w * f.res, Z0 = f.z0, Z1 = f.z0 + f.h * f.res, inFar = (x, z, m) => x > X0 + m && x < X1 - m && z > Z0 + m && z < Z1 - m;
  const n2 = build(o, o.data, (i, j) => { const x = o.x0 + i * o.res, z = o.z0 + j * o.res; return inFar(x, z, 1200) ? 1e9 : Math.max(4, dist(x, z) * detail); },
    (i, j) => !inFar(o.x0 + i * o.res, o.z0 + j * o.res, 700), (x, z) => (inFar(x, z, 1) ? 60 : 0), [X0, Z0, X1, Z1]);
  // One pair of buffers for all; the sectors of a ring follow each other, so that what is in the picture is drawn in a few ranges.
  const pos = new Float32Array(out.reduce((n, S) => n + S.pos.length, 0)), idx = new Uint32Array(out.reduce((n, S) => n + S.idx.length, 0)); let p = 0, q = 0;
  return { tris: [n1, n2], pos, idx, sectors: out.map((S) => {
    const start = q, first = p / 3, hull = [], { lo, hi } = S, P = S.pos; pos.set(P, p); p += P.length; for (const i of S.idx) idx[q++] = first + i;
    for (let a = 0; a < 16; a++) { const c = Math.cos(a * Math.PI / 8), s = Math.sin(a * Math.PI / 8); let b = -1e9, x = 0, z = 0; for (let k = 0; k < P.length; k += 3) { const d = P[k] * c + P[k + 2] * s; if (d > b) { b = d; x = P[k]; z = P[k + 2]; } } hull.push(x, lo - 400, z, x, hi + 20, z); }
    return { start, count: S.idx.length, hull: new Float32Array(hull) };
  }) };
}

/** Slopes of the far mountains (x and z of the normal, two bytes per texel), dithered. */
export function farSlope({ far }, nodes, size) {
  const out = new Uint8Array(size * size * 2), st = far.w / size, w = far.w, lim = w - 1, fine = st < 1.5, r2 = 1 / (2 * far.res);
  for (let j = 0, k = 0; j < size; j++) { const b = Math.round(j * st), r0 = Math.min(lim, b) * w, r1 = Math.min(lim, b + 1) * w, rb = Math.min(lim, b + 2) * w;
    for (let i = 0; i < size; i++, k += 2) {
      const a = Math.round(i * st), c = a < lim ? a + 1 : lim, d = a + 2 < lim ? a + 2 : lim; let nx, nz; if (fine) { const p = nodes[r0 + a], q = nodes[r1 + a], s = nodes[r0 + c], t = nodes[r1 + c]; nx = (p + q - s - t) * r2; nz = (p + s - q - t) * r2; } else { nx = (nodes[r1 + a] - nodes[r1 + d]) * r2; nz = (nodes[r0 + c] - nodes[rb + c]) * r2; }
      const s = 127.5 / Math.sqrt(1 + nx * nx + nz * nz), q = i * 0.7549 + j * 0.5698, t = q - Math.floor(q); out[k] = 127.5 + nx * s + t; out[k + 1] = 127.5 + nz * s + 1 - t;
    } }
  return out;
}

/**
 * The pattern of the groomers: for a grid of `cell` metres, distance across (v, + = right of travel) and along (s) the line of a run, the direction across, and how much of
 * a pattern there is. Where two runs meet, the passes of the first of the list go through and those of the other end before them; there, and wherever neighbouring points do
 * not belong together, the weight is zero, so nobody ever interpolates between two patterns.
 * RG32UI: x = v in half millimetres + 2^17 (18 bits), s in quarter metres (14 bits); y = direction x, z (12 bits each), weight (8 bits). Read by groomed() in snow.glsl.js.
 */
export function lateral(near, pistes, cell) {
  const w = Math.ceil(near.w * near.res / cell) + 1, h = Math.ceil(near.h * near.res / cell) + 1, n = w * h, own = new Int8Array(n).fill(-1), V = new Float32Array(n), S = new Float32Array(n), X = new Float32Array(n), Z = new Float32Array(n), M = new Float32Array(n), inner = new Float32Array(n), diag = cell * 1.4143, best = new Float32Array(n), slot = new Int32Array(n);
  const ramp = (x) => clamp(x, 0, 1), claimed = []; let P;
  pistes.forEach((p, q) => {
    P = centreline(p.points, 2, 15, 40); const at = [], v = [], s = [], x = [], z = [], e = [], T = P.map((_, i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; });
    for (let i = 0, along = 0; i < P.length - 1; i++) {
      const [ax, az, wd] = P[i], ux = P[i + 1][0] - ax, uz = P[i + 1][1] - az, l = Math.hypot(ux, uz); if (l < 0.01) continue; const dx = ux / l, dz = uz / l, R = wd / 2 + 22, first = i === 0, last = i === P.length - 2;
      const i0 = Math.max(0, Math.ceil((ax - R - near.x0) / cell)), i1 = Math.min(w - 1, Math.floor((ax + R - near.x0) / cell)), j0 = Math.max(0, Math.ceil((az - R - near.z0) / cell)), j1 = Math.min(h - 1, Math.floor((az + R - near.z0) / cell));
      for (let j = j0; j <= j1; j++) {
        // Only the strip across the line at this place (3 m to spare on both sides) can have it as the nearest.
        const pz = near.z0 + j * cell - az, e0 = (-3 - pz * dz) / dx, e1 = (l + 3 - pz * dz) / dx, wide = Math.abs(dx) < 1e-3, c0 = wide ? i0 : Math.max(i0, Math.ceil((ax + Math.min(e0, e1) - near.x0) / cell)), c1 = wide ? i1 : Math.min(i1, Math.floor((ax + Math.max(e0, e1) - near.x0) / cell));
        for (let c = c0; c <= c1; c++) {
          const px = near.x0 + c * cell - ax, r = px * dx + pz * dz, t = clamp(r, 0, l); if ((first && r < 0) || (last && r > l)) continue; const ex = px - dx * t, ez = pz - dz * t, d = Math.sqrt(ex * ex + ez * ez), k = j * w + c; if (d > R) continue;
          let o = slot[k] - 1; if (o >= 0 && best[k] <= d) continue; if (o < 0) { o = at.length; at.push(k); slot[k] = o + 1; } best[k] = d;
          const f = t / l, tx = T[i][0] * (1 - f) + T[i + 1][0] * f, tz = T[i][1] * (1 - f) + T[i + 1][1] * f, tl = Math.hypot(tx, tz) || 1; v[o] = ez * dx - ex * dz < 0 ? -d : d; s[o] = along + t; x[o] = -tz / tl; z[o] = tx / tl; e[o] = wd / 2 + 3 - d;
        }
      }
      along += l;
    }
    for (let o = 0; o < at.length; o++) {
      const k = at[o]; slot[k] = 0; let m = 1;
      if (own[k] >= 0) { if (inner[k] > -diag || e[o] < inner[k]) { M[k] = Math.min(M[k], Math.max(ramp(inner[k] / 2), 1 - ramp(e[o] / 4 + 1))); continue; } m = ramp((-inner[k] - 1.1 * diag) / 3); }
      if (own[k] < 0) claimed.push(k); own[k] = q; V[k] = v[o]; S[k] = s[o]; X[k] = x[o]; Z[k] = z[o]; M[k] = m; inner[k] = e[o];
    }
  });
  // Two corners of a cell belong together when each finds itself where the other says it is.
  const bad = new Uint8Array(n), pair = (a, b, dx, dz) => own[a] !== own[b] || own[a] < 0 || X[a] * X[b] + Z[a] * Z[b] < 0.95 || Math.abs(V[b] - V[a] - ((X[a] + X[b]) * dx + (Z[a] + Z[b]) * dz) * cell / 2) > 0.15 || Math.abs(S[a] - S[b]) > cell * 3;
  const seen = new Uint8Array(n); for (const k of claimed) for (const a of [k, k - 1, k - w, k - w - 1]) {
    if (a < 0 || seen[a] || a % w === w - 1 || a >= n - w) continue; seen[a] = 1; const b = a + 1, c = a + w, d = c + 1; if (pair(a, b, 1, 0) || pair(a, c, 0, 1) || pair(b, d, 0, 1) || pair(c, d, 1, 0)) bad[a] = bad[b] = bad[c] = bad[d] = 1;
  }
  const out = new Uint32Array(n * 2); for (let k = 0; k < out.length; k += 2) { out[k] = 131072; out[k + 1] = 2048 | 4095 << 12; }
  for (const k of claimed) { out[k * 2] = (Math.round(clamp(V[k], -65, 65) * 2000) + 131072 | Math.round(clamp(S[k], 0, 4095) * 4) << 18) >>> 0; out[k * 2 + 1] = (Math.round((X[k] + 1) * 2047.5) | Math.round((Z[k] + 1) * 2047.5) << 12 | (bad[k] ? 0 : Math.round(M[k] * 255)) << 24) >>> 0; }
  return { data: out, w, h, cell };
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

export function sunMap(job, nodes) {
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
