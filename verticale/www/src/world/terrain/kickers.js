/**
 * Snowpark jumps: fine meshes laid exactly on map.height(), a cut wall under the lip, dyed lines on the lip and along the edges of
 * the take-off. Geometry carries its own normals and a `paint` colour (rgb, coverage); the snow shader does the rest.
 */
import * as THREE from 'three';
import { featureOffset } from '../features.js';
import { noise2, smoothstep } from '../../core/math.js';

const BLUE = [0.02, 0.10, 0.52], RED = [0.55, 0.02, 0.03];

export function buildKickers(map, material) {
  const list = map.features.filter((f) => f.type === 'kicker'); if (!list.length) return null;
  const pos = [], nor = [], pai = [], idx = [], n = new THREE.Vector3();
  const vertex = (x, y, z, a, p, c) => { pos.push(x, y, z); nor.push(a.x, a.y, a.z); pai.push(c[0], c[1], c[2], p); return pos.length / 3 - 1; };
  const strip = (rows, flip) => { for (let j = 0; j + 1 < rows.length; j++) for (let i = 0; i + 1 < rows[j].length; i++) { const a = rows[j][i], b = rows[j][i + 1], c = rows[j + 1][i], d = rows[j + 1][i + 1]; flip ? idx.push(a, c, b, b, c, d) : idx.push(a, b, c, b, d, c); } };
  list.forEach((f, q) => {
    const col = q % 2 ? RED : BLUE, hw = f.width / 2, at = (u, v) => [f.x + f.sx * u - f.sz * v, f.z + f.sz * u + f.sx * v];
    const U = []; for (let u = -f.length; u < -0.7; u += 0.25) U.push(u); U.push(-0.6, -0.4, -0.22, -0.205, -0.075, -0.06, -0.001);
    const V = []; for (let k = 0; k <= 9; k++) V.push(-hw - 0.62 + k * 0.137); const m = Math.max(2, Math.round((f.width - 1.4) / 0.35)); for (let k = 1; k < m; k++) V.push(-hw + 0.62 + (k / m) * (f.width - 1.24)); for (let k = 9; k >= 0; k--) V.push(hw + 0.62 - k * 0.137);
    // Take-off: the surface that is skied, tucked under the ground where it dies out.
    const top = U.map((u) => V.map((v) => {
      const [x, z] = at(u, v), o = featureOffset(f, x, z), y = map.height(x, z) - 0.05 * (1 - smoothstep(0, 0.05, o)); map.normal(x - f.sx * 0.12, z - f.sz * 0.12, n, 0.1);
      const lip = u > -0.21 && u < -0.07 && Math.abs(v) < hw + 0.05, edge = Math.abs(Math.abs(v) - (hw - 0.62)) < 0.09 && u > -f.length * 0.45; return vertex(x, y, z, n, lip ? 1 : edge ? 0.0 : 0, col);
    })); strip(top, false);
    // Dyed edge lines: thin ribbons a hair above the snow.
    for (const s of [-1, 1]) strip(U.filter((u) => u > -f.length * 0.45 && u < -0.05).map((u) => [-0.055, 0.055].map((w) => { const [x, z] = at(u, s * (hw - 0.7) + w); map.normal(x - f.sx * 0.12, z - f.sz * 0.12, n, 0.1); return vertex(x, map.height(x, z) + 0.012, z, n, 0.92, col); })), false);
    // Wall under the lip, cut with a saw: near vertical, slightly uneven courses.
    const wall = []; for (let r = 0; r <= 8; r++) wall.push(V.map((v) => {
      const [x0, z0] = at(-0.001, v), t = r / 8, hi = map.height(x0, z0), [gx, gz] = at(0.3, v), lo = map.ground(gx, gz) - 0.08, o = Math.max(0, hi - lo), out = r === 0 ? 0 : -0.03 + t * 0.16 + 0.05 * (noise2(v * 2.1 + q * 9, r * 1.7) - 0.5) + (r % 2 ? 0.012 : -0.012);
      const [x, z] = at(out, v); n.set(f.sx, 0.10 + 0.25 * (noise2(v * 3.3, r * 2.9 + q) - 0.5), f.sz).normalize(); return vertex(x, hi - o * t - 0.004, z, n, 0, col);
    })); strip(wall, false);
  });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('paint', new THREE.Float32BufferAttribute(pai, 4)); g.setIndex(idx);
  const mesh = new THREE.Mesh(g, material({ side: THREE.DoubleSide })); mesh.castShadow = mesh.receiveShadow = true; mesh.matrixAutoUpdate = true; return mesh;
}
