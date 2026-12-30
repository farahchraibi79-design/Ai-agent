/**
 * Snowpark jumps: fine meshes laid exactly on map.height(), a cut wall under the lip, dyed lines on the lip and along the edges of
 * the take-off. Geometry carries its own normals and a `paint` colour (rgb, coverage); the snow shader does the rest.
 */
import { featureOffset } from '../features.js';
import { noise2, smoothstep } from '../../core/math.js';

const BLUE = [0.02, 0.10, 0.52], RED = [0.55, 0.02, 0.03];

/** The little of THREE.Vector3 that map.normal() needs. */
class Normal { constructor() { this.x = this.y = this.z = 0; } set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } normalize() { const l = Math.hypot(this.x, this.y, this.z) || 1; this.x /= l; this.y /= l; this.z /= l; return this; } }

/**
 * Pure function (runs in a worker): null without jumps, or { pos, nor, pai, idx } for all of them and `parts`, one per jump: centre x y z, radius r, and the
 * ranges [first index, count] of its two levels of detail, `fine` and `coarse` (every fourth row and third column of the same vertices).
 */
export function kickerArrays(map) {
  const list = map.features.filter((f) => f.type === 'kicker'); if (!list.length) return null;
  const pos = [], nor = [], pai = [], idx = [], thin = [], parts = [], n = new Normal();
  const vertex = (x, y, z, a, p, c) => { pos.push(x, y, z); nor.push(a.x, a.y, a.z); pai.push(c[0], c[1], c[2], p); return pos.length / 3 - 1; };
  const some = (l, step) => l.filter((_, i) => i % step === 0 || i === l.length - 1), coarse = (rows, r, c) => some(rows, r).map((l) => some(l, c)), grid = (rows, to) => { for (let j = 0; j + 1 < rows.length; j++) for (let i = 0; i + 1 < rows[j].length; i++) { const a = rows[j][i], b = rows[j][i + 1], c = rows[j + 1][i], d = rows[j + 1][i + 1]; to.push(a, b, c, b, d, c); } };
  list.forEach((f, q) => {
    const first = idx.length, low = []; const at0 = pos.length / 3;
    const col = q % 2 ? RED : BLUE, hw = f.width / 2, at = (u, v) => [f.x + f.sx * u - f.sz * v, f.z + f.sz * u + f.sx * v];
    const U = []; for (let u = -f.length; u < -0.7; u += 0.25) U.push(u); U.push(-0.6, -0.4, -0.22, -0.205, -0.075, -0.06, -0.001);
    const V = []; for (let k = 0; k <= 9; k++) V.push(-hw - 0.62 + k * 0.137); const m = Math.max(2, Math.round((f.width - 1.4) / 0.35)); for (let k = 1; k < m; k++) V.push(-hw + 0.62 + (k / m) * (f.width - 1.24)); for (let k = 9; k >= 0; k--) V.push(hw + 0.62 - k * 0.137);
    // Take-off: the surface that is skied, tucked under the ground where it dies out.
    const top = U.map((u) => V.map((v) => {
      const [x, z] = at(u, v), o = featureOffset(f, x, z), y = map.height(x, z) - 0.05 * (1 - smoothstep(0, 0.05, o)); map.normal(x - f.sx * 0.12, z - f.sz * 0.12, n, 0.1);
      const lip = u > -0.21 && u < -0.07 && Math.abs(v) < hw + 0.05, edge = Math.abs(Math.abs(v) - (hw - 0.62)) < 0.09 && u > -f.length * 0.45; return vertex(x, y, z, n, lip ? 1 : edge ? 0.0 : 0, col);
    })); grid(top, idx); grid(coarse(top, 6, 4), low);
    // Dyed edge lines: thin ribbons a hair above the snow.
    for (const s of [-1, 1]) grid(U.filter((u) => u > -f.length * 0.45 && u < -0.05).map((u) => [-0.055, 0.055].map((w) => { const [x, z] = at(u, s * (hw - 0.7) + w); map.normal(x - f.sx * 0.12, z - f.sz * 0.12, n, 0.1); return vertex(x, map.height(x, z) + 0.012, z, n, 0.92, col); })), idx);
    // Wall under the lip, cut with a saw: near vertical, slightly uneven courses, crumbs heaped at its foot. Red of the paint (coverage 0) = how far down the wall.
    const wall = []; for (let r = 0; r <= 8; r++) wall.push(V.map((v) => {
      const [x0, z0] = at(-0.001, v), t = r / 8, foot = Math.max(0, (t - 0.72) / 0.28) ** 1.6, hi = map.height(x0, z0), [gx, gz] = at(0.3, v), lo = map.ground(gx, gz) - 0.08, o = Math.max(0, hi - lo), out = r === 0 ? 0 : -0.03 + t * 0.16 + foot * (0.28 + 0.22 * noise2(v * 1.7, q + 4)) + 0.05 * (noise2(v * 2.1 + q * 9, r * 1.7) - 0.5) + (r % 2 ? 0.012 : -0.012);
      const [x, z] = at(out, v); n.set(f.sx, 0.10 + 0.25 * (noise2(v * 3.3, r * 2.9 + q) - 0.5) + 0.9 * foot, f.sz).normalize(); return vertex(x, hi - o * t - 0.004 + 0.05 * foot * noise2(v * 5.1, q), z, n, 0, [t, 0, 0]);
    })); grid(wall, idx); grid(coarse(wall, 4, 4), low);
    const [cx, cz] = at(-f.length / 2, 0), cy = map.height(cx, cz); let r = 0; for (let i = at0; i < pos.length / 3; i++) r = Math.max(r, Math.hypot(pos[i * 3] - cx, pos[i * 3 + 1] - cy, pos[i * 3 + 2] - cz)); parts.push({ x: cx, y: cy, z: cz, r, fine: [first, idx.length - first], coarse: [thin.length, low.length] }); thin.push(...low);
  });
  for (const p of parts) p.coarse[0] += idx.length; idx.push(...thin);
  return { pos: Float32Array.from(pos), nor: Float32Array.from(nor), pai: Float32Array.from(pai), idx: pos.length / 3 > 65535 ? Uint32Array.from(idx) : Uint16Array.from(idx), parts };
}
