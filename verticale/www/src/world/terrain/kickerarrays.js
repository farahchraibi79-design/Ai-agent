/**
 * Snowpark jumps: fine meshes laid exactly on map.height(), a rounded lip that catches the light, a cut wall under it, dyed lines on the lip and along the edges of
 * the take-off. Geometry carries its own normals, a `paint` colour (rgb, coverage) and `cut`: metres along the wall, metres above its foot, share of the way down
 * (0 rim .. 1 foot), for the strokes of the shovels on the steep parts; the snow shader does the rest.
 */
import { featureOffset } from '../features.js';
import { noise2, smoothstep } from '../../core/math.js';

const BLUE = [0.02, 0.10, 0.52], RED = [0.55, 0.02, 0.03], NONE = [0, 0, 0];

/** The little of THREE.Vector3 that map.normal() needs. */
class Normal { constructor() { this.x = this.y = this.z = 0; } set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } normalize() { const l = Math.hypot(this.x, this.y, this.z) || 1; this.x /= l; this.y /= l; this.z /= l; return this; } }

/**
 * Pure function (runs in a worker): null without jumps, or { pos, nor, pai, cut, idx } for all of them and `parts`, one per jump: centre x y z, radius r, and the
 * ranges [first index, count] of its two levels of detail, `fine` and `coarse` (every fourth row and third column of the same vertices).
 */
export function kickerArrays(map) {
  const list = map.features.filter((f) => f.type === 'kicker'); if (!list.length) return null;
  const pos = [], nor = [], pai = [], cut = [], idx = [], thin = [], parts = [], n = new Normal();
  const vertex = (x, y, z, a, p, c, k = NONE) => { pos.push(x, y, z); nor.push(a.x, a.y, a.z); pai.push(c[0] * 255, c[1] * 255, c[2] * 255, p * 255); cut.push(...k); return pos.length / 3 - 1; };
  const some = (l, step) => l.filter((_, i) => i % step === 0 || i === l.length - 1), coarse = (rows, r, c) => some(rows, r).map((l) => some(l, c)), grid = (rows, to) => { for (let j = 0; j + 1 < rows.length; j++) for (let i = 0; i + 1 < rows[j].length; i++) { const a = rows[j][i], b = rows[j][i + 1], c = rows[j + 1][i], d = rows[j + 1][i + 1]; to.push(a, b, c, b, d, c); } };
  list.forEach((f, q) => {
    const first = idx.length, low = []; const at0 = pos.length / 3;
    const col = q % 2 ? RED : BLUE, hw = f.width / 2, at = (u, v) => [f.x + f.sx * u - f.sz * v, f.z + f.sz * u + f.sx * v];
    const U = []; for (let u = -f.length; u < -0.7; u += 0.25) U.push(u); U.push(-0.6, -0.4, -0.22, -0.205, -0.075, -0.06);
    const V = []; for (let k = 0; k <= 9; k++) V.push(-hw - 0.62 + k * 0.137); const m = Math.max(2, Math.round((f.width - 1.4) / 0.35)); for (let k = 1; k < m; k++) V.push(-hw + 0.62 + (k / m) * (f.width - 1.24)); for (let k = 9; k >= 0; k--) V.push(hw + 0.62 - k * 0.137);
    // Take-off: the surface that is skied, tucked under the ground where it dies out.
    const top = U.map((u) => V.map((v) => {
      const [x, z] = at(u, v), o = featureOffset(f, x, z), y = map.height(x, z) - 0.05 * (1 - smoothstep(0, 0.05, o)); map.normal(x - f.sx * 0.12, z - f.sz * 0.12, n, 0.1);
      const lip = u > -0.21 && u < -0.07 && Math.abs(v) < hw + 0.05, all = f.height * ((u + f.length) / f.length) ** 2; return vertex(x, y, z, n, lip ? 1 : 0, col, [u * Math.sign(v), o, 1 - o / Math.max(all, 0.05)]);
    })); grid(top, idx); grid(coarse(top, 6, 4), low);
    // Dyed edge lines: thin ribbons a hair above the snow.
    for (const s of [-1, 1]) grid(U.filter((u) => u > -f.length * 0.45 && u < -0.05).map((u) => [-0.055, 0.055].map((w) => { const [x, z] = at(u, s * (hw - 0.7) + w); map.normal(x - f.sx * 0.12, z - f.sz * 0.12, n, 0.1); return vertex(x, map.height(x, z) + 0.012, z, n, 0.92, col); })), idx);
    // The lip is rounded by hand and by the wind (a quarter of a turn, 11 cm), never quite straight; under it the wall, near vertical, cut in courses, with heaps of crumbs at its foot.
    const rows = []; for (let r = 0; r <= 12; r++) rows.push(V.map((v) => {
      const [xe, ze] = at(-0.06, v), [xl, zl] = at(-0.001, v), [gx, gz] = at(0.3, v), y0 = map.height(xe, ze), lo = map.ground(gx, gz) - 0.08, o = Math.max(0, y0 - lo), R = Math.min(0.11, o * 0.45), a = (Math.min(r, 4) / 4) * Math.PI / 2, wob = Math.min(1, o * 2) * (0.055 * (noise2(v * 0.9 + q * 7, 3.1) - 0.5) + 0.035 * (noise2(v * 4.3, q + 8.7) - 0.5));
      const w = Math.max(0, (r - 4) / 8), t = w, heap = Math.max(0, 0.08 + 0.50 * noise2(v * 0.6, q + 4) * noise2(v * 1.5 + 5, q + 11)) * Math.min(1, o), foot = Math.max(0, (t - 0.70) / 0.30) ** 1.5, course = r > 4 ? 0.07 * (noise2(v * 0.7 + q * 9, r * 0.8) - 0.5) * Math.min(1, w * 3) : 0;
      const u = -0.06 + wob * Math.sin(a) * Math.max(0, 1 - w * 3) ** 2 + (R + 0.02) * Math.sin(a) + t * 0.10 + course + foot * heap, y = y0 + (map.height(xl, zl) - y0) * Math.sin(a) * 0.5 - R * (1 - Math.cos(a)) + wob * 0.5 * Math.sin(a) - (o - R) * t + 0.35 * foot * heap * (1 - t * 0.9);
      const [x, z] = at(u, v); return [x, Math.max(y, lo), z, -v, Math.max(0, y - lo), 1 - Math.max(0, y - lo) / Math.max(o, 0.05)];
    }));
    // Their normals come from the shape itself; the first row lies on the take-off and shares its light.
    const wall = rows.map((row, r) => row.map((p, k) => {
      if (r === 0) { const [x, z] = at(-0.06, V[k]); map.normal(x - f.sx * 0.12, z - f.sz * 0.12, n, 0.1); return vertex(p[0], p[1], p[2], n, 0, NONE, p.slice(3)); }
      const l = row[Math.max(0, k - 1)], e = row[Math.min(row.length - 1, k + 1)], u = rows[r - 1][k], d = rows[Math.min(rows.length - 1, r + 1)][k], ax = e[0] - l[0], ay = e[1] - l[1], az = e[2] - l[2], bx = u[0] - d[0], by = u[1] - d[1], bz = u[2] - d[2];
      n.set(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx); if (n.x * n.x + n.y * n.y + n.z * n.z < 1e-10) n.set(f.sx, 0.3, f.sz); n.normalize(); if (n.x * f.sx + n.z * f.sz + n.y < 0) n.set(-n.x, -n.y, -n.z); return vertex(p[0], p[1], p[2], n, 0, NONE, p.slice(3));
    })); grid(wall, idx); grid(coarse(wall, 4, 4), low);
    const [cx, cz] = at(-f.length / 2, 0), cy = map.height(cx, cz); let r = 0; for (let i = at0; i < pos.length / 3; i++) r = Math.max(r, Math.hypot(pos[i * 3] - cx, pos[i * 3 + 1] - cy, pos[i * 3 + 2] - cz)); parts.push({ x: cx, y: cy, z: cz, r, fine: [first, idx.length - first], coarse: [thin.length, low.length] }); thin.push(...low);
  });
  for (const p of parts) p.coarse[0] += idx.length; idx.push(...thin);
  return { pos: Float32Array.from(pos), nor: Float32Array.from(nor), pai: Uint8Array.from(pai, Math.round), cut: Float32Array.from(cut), idx: pos.length / 3 > 65535 ? Uint32Array.from(idx) : Uint16Array.from(idx), parts };
}
