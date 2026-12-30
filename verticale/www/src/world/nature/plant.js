/**
 * Where everything grows. Deterministic: depends on the map only. Runs in a worker while the mountain loads (core/jobs/map.js).
 * info: extras of the models of assets/nature/trees.glb ({H, R, trunk, cell}), in the order of KINDS and SMALL.
 */
import { clamp01, fbm2, noise2, rng, smoothstep } from '../../core/math.js';

/** Order = rows of the impostor atlas (tools/nature/trees.py TREES). */
export const KINDS = ['young', 'classic', 'tall', 'bare', 'laden', 'dense', 'pine', 'larch'], YOUNG = 0, PINE = 6, LARCH = 7, SMALL = ['sapling', 'bush', 'stump', 'log'];

/** Species, size and pose of every tree of the map, plus young growth, into T (a Store). */
export function plantForest(map, info, T, clearance, obstacles) {
  const n = map.trees.count, t = {}, h = (a, b) => { const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return s - Math.floor(s); };
  let lo = 1e9, hi = -1e9; for (let i = 0; i < n; i += 7) { map.tree(i, t); const y = map.ground(t.x, t.z); lo = Math.min(lo, y); hi = Math.max(hi, y); }
  const plant = (x, z, height, seed, young) => {
    const y = map.ground(x, z), e = 1.6, sx = (map.ground(x + e, z) - map.ground(x - e, z)) / (2 * e), sz = (map.ground(x, z + e) - map.ground(x, z - e)) / (2 * e), a = h(x, z), b = h(z + 3.1, x - 7.7), up = clamp01((y - lo) / Math.max(60, hi - lo));
    let v; const grove = noise2(x * 0.011 + 40, z * 0.011 - 7), snowy = fbm2(x * 0.004, z * 0.004, 2) * 0.6 + up * 0.55;
    if (height < 9.6) v = young && a < 0.12 ? LARCH : YOUNG;
    else if (grove > 0.66 && a < 0.62) v = LARCH; else if (a < smoothstep(0.55, 1, up) * 0.42) v = PINE;
    else if (b < 0.08 + 0.26 * smoothstep(0.35, 0.8, snowy)) v = 4; else if (b < 0.36 + 0.3 * smoothstep(0.3, 0.8, snowy)) v = 5; else if (height > 15 && b > 0.80) v = 3; else v = height > 17.5 ? 2 : 1;
    if (height > info[v].H * 1.52) v = b > 0.45 && b < 0.62 ? 3 : 2; // a small model blown up would show its size
    const I = info[v], s = height / I.H, r = I.trunk * s; T.add(x, y - 0.04 * s, z, s, h(x + 1, z - 2) * 6.2832, v, 0.5 + (h(x * 3, z * 5) - 0.5) * 0.95, Math.max(-1.6, Math.min(1.6, sx)), Math.max(-1.6, Math.min(1.6, sz)), height, I.R * s);
    obstacles.add({ x, z, r: Math.max(0.05, r * 1.15), top: height, kind: 'tree' }); return { s, r };
  };
  for (let i = 0; i < n; i++) { map.tree(i, t); plant(t.x, t.z, t.height, t.seed, false); }
  // Young trees filling the gaps: a forest is never one age.
  const r = rng(4711); if (n < 24000) for (let i = 0; i < n && T.n < T.cap - 1; i++) { map.tree(i, t); if (r() > 0.42) continue; const a = r() * 6.2832, d = 2.4 + 5 * r(), x = t.x + Math.cos(a) * d, z = t.z + Math.sin(a) * d; if (map.nearWeight(x, z) < 0.5 || !clearance.free(x, z, 1.2)) continue; plant(x, z, 3.2 + 5.2 * r() * r() + 1.2 * r(), 0, true); }
  return T.finish();
}

/** Saplings, bushes, stumps and logs around the trees, into U (a Store of 32 m cells). */
export function plantUndergrowth(map, info, U, clearance, obstacles) {
  const n = map.trees.count, t = {}, r = rng(1789), I = info;
  for (let i = 0; i < n; i++) {
    map.tree(i, t);
    {
      const u = r(), v = u < 0.24 ? 0 : u < 0.44 ? 1 : u < 0.49 ? 2 : u < 0.515 ? 3 : -1, a = r() * 6.2832, d = 1.6 + 7 * r(), x = t.x + Math.cos(a) * d, z = t.z + Math.sin(a) * d, q = r(), w = r(), tint = r(); if (v < 0 || map.nearWeight(x, z) < 0.5 || !clearance.free(x, z, v === 3 ? 3 : 0.8)) continue;
      const e = 1.2, sx = (map.ground(x + e, z) - map.ground(x - e, z)) / (2 * e), sz = (map.ground(x, z + e) - map.ground(x, z - e)) / (2 * e); let yaw = w * 6.2832; if (v === 3) yaw = Math.atan2(sx, sz) + (w - 0.5) * 0.7 * Math.max(0.15, 1 - 1.6 * Math.hypot(sx, sz)); // logs come to rest across the slope
      const s = (v === 3 ? 0.7 : v === 2 ? 0.75 : 0.65) + q * (v === 2 ? 0.35 : 0.7); U.add(x, map.ground(x, z) - 0.03, z, s, yaw, v, tint, sx, sz, I[v].H * s, I[v].R * s);
      if (v === 2) obstacles.add({ x, z, r: 0.26 * s, top: 0.75 * s, kind: 'tree' }); if (v === 3) for (const o of [-1.8, -0.6, 0.6, 1.8]) obstacles.add({ x: x + Math.cos(yaw) * o * s, z: z - Math.sin(yaw) * o * s, r: 0.22 * s, top: 0.36 * s, kind: 'tree' });
    }
  }
  return U.finish();
}
/** Capacities used by the game. */
export const forestCapacity = (n) => Math.min(65000, Math.round(n * 1.5) + 10), undergrowthCapacity = (n) => Math.min(40000, n + 10);
