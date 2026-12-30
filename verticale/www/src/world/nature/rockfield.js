/** Where the rocks lie: by rock mask, slope and noise, never on or beside a run. Deterministic, runs in a worker while the mountain loads. */
import { clamp01, fbm2, rng, smoothstep } from '../../core/math.js';
import { Clearance } from './clearance.js';
import { Store } from './store.js';

/** Room for the small stones that lie along the edges of the outcrops. */
const STONES = 3000;
export const ROCKS = ['boulder', 'block', 'slab', 'outcrop', 'fin', 'ledges', 'stones'];
/** Places every rock of a mountain (deterministic) and registers what sticks out of the snow. info = extras of the LOD 0 nodes of rocks.glb. */
export function scatterRocks(map, info, obstacles) {
  const b = map.bounds, clear = new Clearance(map), r = rng(20260), S = {}, T = new Store(3000 + STONES, 96), I = info, step = 11, seams = []; let budget = 3000;
  const cand = []; for (let z = b.z0 + 60; z < b.z1 - 60; z += step) for (let x = b.x0 + 60; x < b.x1 - 60; x += step) {
    const px = x + r() * step, pz = z + r() * step, a = r(), c = r(), d = r(), e = r(), rock = map.surface(px, pz, S).rock; if (rock > 0.04 && rock < 0.85) seams.push(x, z); if (S.piste > 0.02) continue;
    const g = 2.5, sx = (map.ground(px + g, pz) - map.ground(px - g, pz)) / (2 * g), sz = (map.ground(px, pz + g) - map.ground(px, pz - g)) / (2 * g), slope = Math.hypot(sx, sz); if (slope > 1.7) continue;
    // blocks broken off a cliff gather below it; ledges pierce the snow where rock and snow meet; loners elsewhere
    const field = fbm2(px * 0.013 + 9, pz * 0.013 - 31, 3), up = slope > 0.2 ? [14, 30, 50].reduce((m, d) => Math.max(m, map.surface(px + (sx / slope) * d, pz + (sz / slope) * d, S).rock), 0) : 0;
    const talus = smoothstep(0.45, 0.85, up) * (1 - smoothstep(0.3, 0.6, rock)) * (1 - smoothstep(0.75, 1.0, slope)), seam = smoothstep(0.12, 0.35, rock) * (1 - smoothstep(0.55, 0.85, rock)) * (1 - smoothstep(0.8, 1.1, slope));
    const p = 0.30 * talus * smoothstep(0.35, 0.6, field) + 0.40 * seam + smoothstep(0.60, 0.76, field) * (0.05 + 0.16 * smoothstep(0.35, 0.8, slope)) * (slope < 1 ? 1 : 0) + 0.0025 + (slope < 0.9 && clear.piste(px, pz, 14) > 0.3 ? 0.035 : 0);
    if (a < p) cand.push([px, pz, c, d, e, rock, slope, sx, sz, a / p, talus]);
  }
  if (cand.length > budget) { cand.sort((p, q) => p[9] - q[9]); cand.length = budget; }
  for (const [x, z, c, d, e, rock, slope, sx, sz, , talus] of cand) {
    const big = talus < 0.3 && (rock > 0.3 || (field(x, z) > 0.74 && slope > 0.45)), v = big ? (c < 0.24 ? 3 : c < 0.42 ? 4 : c < 0.64 ? 5 : c < 0.80 ? 1 : c < 0.92 ? 2 : 0) : (c < 0.34 ? 0 : c < 0.58 ? 6 : c < 0.80 ? 1 : c < 0.95 ? 2 : 3), s = (0.5 + 0.7 * d * d + (big ? 0.2 : 0)) * (v === 0 ? 0.8 + e : 1), R = I[v].R * s; if (!clear.free(x, z, R + 1.5)) continue;
    const sink = Math.min(I[v].H * s * 0.5, R * slope * 0.55) + 0.05, y = map.ground(x, z) - sink, yaw = Math.atan2(sx, sz) + (e - 0.5) * 1.5 + (v === 4 ? 1.57 : 0), tint = clamp01(0.5 + (e - 0.5) * 0.9); if (T.add(x, y, z, s, yaw, v, tint, sx, sz, I[v].H * s, R) < 0) break;
    const co = Math.cos(yaw), si = Math.sin(yaw); for (let q = 0; I[v][`c${q * 4}`] !== undefined; q++) { const cx = I[v][`c${q * 4}`] * s, cz = I[v][`c${q * 4 + 1}`] * s, rr = I[v][`c${q * 4 + 2}`] * s, ox = x + cx * co + cz * si, oz = z + cz * co - cx * si, top = y + I[v][`c${q * 4 + 3}`] * s - map.ground(ox, oz); if (rr > 0.16 && top > 0.22) obstacles.add({ x: ox, z: oz, r: rr, top, kind: 'rock' }); }
  }
  small(); return T.finish();
  /** What the frost breaks off an outcrop stays at its edge: groups of stones the size of a fist to a chair, half buried. Too low to stop a ski, so they are no obstacles. */
  function small() {
    const q = rng(4177), list = []; for (let k = 0; k < seams.length; k += 2) for (let i = 0; i < 9; i++) {
      const x = seams[k] + ((i % 3) + q()) * step / 3, z = seams[k + 1] + (((i / 3) | 0) + q()) * step / 3, a = q(), c = q(), d = q(), e = q(), rock = map.surface(x, z, S).rock; if (S.piste > 0.02 || rock < 0.06 || rock > 0.62) continue;
      const p = smoothstep(0.06, 0.2, rock) * (1 - smoothstep(0.35, 0.62, rock)) * smoothstep(0.38, 0.62, fbm2(x * 0.09 + 3, z * 0.09 + 8, 2)); if (a < p * 0.8) list.push([x, z, c, d, e, a / p]);
    }
    if (list.length > STONES) { list.sort((a, b) => a[5] - b[5]); list.length = STONES; }
    for (const [x, z, c, d, e] of list) {
      const g = 1, sx = (map.ground(x + g, z) - map.ground(x - g, z)) / (2 * g), sz = (map.ground(x, z + g) - map.ground(x, z - g)) / (2 * g), slope = Math.hypot(sx, sz); if (slope > 1.3) continue;
      const v = c < 0.42 ? 6 : c < 0.72 ? 0 : c < 0.9 ? 1 : 2, R = 0.14 + 0.34 * d * d * d + (v === 6 ? 0.12 : 0), k = R / I[v].R, H = I[v].H * k; if (!clear.free(x, z, R + 1)) continue; if (T.add(x, map.ground(x, z) - H * (0.18 + 0.2 * e) - R * slope * 0.3, z, k, e * 6.283, v, clamp01(0.5 + (c - 0.5) * 0.9), sx, sz, H, R) < 0) break;
    }
  }
  function field(x, z) { return fbm2(x * 0.013 + 9, z * 0.013 - 31, 3); }
}
