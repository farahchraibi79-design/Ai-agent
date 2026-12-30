// Terrain: relief added to the maps, piste frame, far mesh error, LOD continuity, kicker meshes against the physics surface.
import test from 'node:test';
import assert from 'node:assert/strict';
import { game, listMaps, loadHeadlessMap } from '../tools/headless-map.mjs';

const THREE = await import('three'), { applyRelief } = await game('world/relief.js'), { pisteFrame, smooth } = await game('world/terrain/pisteframe.js'), { rtin } = await game('world/terrain/rtin.js');
const { Lod, CELLS } = await game('world/terrain/lod.js'), { buildKickers } = await game('world/terrain/kickers.js');

const flat = (n, rgb) => ({ width: n, height: n, data: Uint8ClampedArray.from({ length: n * n * 4 }, (_, i) => (i % 4 === 3 ? 255 : rgb[i % 4])) });
const span = (a) => { let lo = 1e9, hi = -1e9; for (const v of a) { lo = Math.min(lo, v); hi = Math.max(hi, v); } return hi - lo; };

test('groomed runs stay smooth, moguls are bumpy, powder has drifts', () => {
  const n = 256, g = { w: n, h: n, res: 1, x0: -128, z0: -128 }, run = [{ id: 'a', points: [[0, -200, 60], [0, 0, 60], [0, 200, 60]] }], make = (rgb) => { const d = new Float32Array(n * n); applyRelief(d, g, flat(128, rgb), run); return d; };
  const slope = (d) => { let m = 0; for (let j = 4; j < n - 4; j++) for (let i = 4; i < n - 4; i++) m = Math.max(m, Math.abs(d[j * n + i + 1] - d[j * n + i])); return m; };
  const piste = make([255, 0, 0]), bumps = make([255, 255, 0]), off = make([0, 0, 0]);
  assert.ok(span(piste) < 0.45 && slope(piste) < 0.03, `piste ${span(piste)} ${slope(piste)}`);
  assert.ok(span(bumps) > 0.7 && span(bumps) < 1.9 && slope(bumps) < 1.1, `moguls ${span(bumps)} ${slope(bumps)}`);
  assert.ok(span(off) > 0.6 && span(off) < 4.5 && slope(off) < 0.75, `off piste ${span(off)} ${slope(off)}`);
});

test('mogul rows follow the run', () => { // bumps repeat about every 5 m down the run, whatever its heading
  const n = 200, g = { w: n, h: n, res: 1, x0: 0, z0: 0 }, a = 0.7, dx = Math.sin(a), dz = Math.cos(a), pts = [-300, -100, 100, 300].map((t) => [100 + dx * t, 100 + dz * t, 200]), d = new Float32Array(n * n); applyRelief(d, g, flat(100, [255, 255, 0]), [{ id: 'a', points: pts }]);
  const at = (x, z) => { const i = x | 0, j = z | 0, u = x - i, v = z - j; return (d[j * n + i] * (1 - u) + d[j * n + i + 1] * u) * (1 - v) + (d[(j + 1) * n + i] * (1 - u) + d[(j + 1) * n + i + 1] * u) * v; };
  const corr = (lag) => { let s = 0, m = 0; for (let o = -30; o <= 30; o += 1.5) for (let t = -40; t < 40; t += 0.5) { const x = 100 + dx * t - dz * o, z = 100 + dz * t + dx * o; s += at(x, z) * at(x + dx * lag, z + dz * lag); m++; } return s / m; };
  assert.ok(corr(5) > corr(2.5) + 0.005, `${corr(5)} ${corr(2.5)}`);
});

test('piste frame: distance across is signed to the right and s grows with the descent', () => {
  const f = pisteFrame([{ id: 'a', points: [[0, 0, 40], [0, 100, 40], [0, 200, 40], [40, 300, 40]] }]), o = {};
  assert.ok(f.nearest(-5, 50, o)); assert.ok(Math.abs(o.v - 5) < 0.5 && Math.abs(o.s - 50) < 1);       // skiing south, west is on the right
  assert.equal(f.nearest(5000, 0, o), false); assert.ok(smooth([[0, 0, 1], [0, 40, 1]]).length >= 10);
});

test('far mesh respects its tolerance and has no cracks', () => {
  const size = 65, H = new Float32Array(size * size); for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) H[j * size + i] = 40 * Math.sin(i * 0.21) * Math.cos(j * 0.17) + 10 * Math.sin(i * j * 0.01);
  const { verts, tris } = rtin(size, H, () => 2, () => true); assert.ok(tris.length / 3 < 2 * 64 * 64);
  const edges = new Map(); let area = 0; for (let t = 0; t < tris.length; t += 3) { const p = [0, 1, 2].map((q) => tris[t + q]), [a, b, c] = p.map((v) => [verts[v * 2], verts[v * 2 + 1]]); area += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2; for (let q = 0; q < 3; q++) { const k = [p[q], p[(q + 1) % 3]].sort((x, y) => x - y).join(); edges.set(k, (edges.get(k) ?? 0) + 1); }
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2; if (Number.isInteger(mx) && Number.isInteger(my)) assert.ok(Math.abs((H[a[1] * size + a[0]] + H[b[1] * size + b[0]]) / 2 - H[my * size + mx]) <= 2.001); }
  assert.equal(area, 64 * 64); for (const [k, n] of edges) if (n === 1) { const [a, b] = k.split(',').map(Number), on = (v) => [verts[v * 2], verts[v * 2 + 1]]; const [p, q] = [on(a), on(b)]; assert.ok((p[0] === q[0] && (p[0] === 0 || p[0] === 64)) || (p[1] === q[1] && (p[1] === 0 || p[1] === 64)), 'an inner edge is used once: crack'); }
});

test('LOD blocks tile the ground once and neighbours differ by one level at most', () => {
  const lod = new Lod({ rect: [-1000, -1000, 1000, 1000], origin: [-1024, -1024], bounds: null, finest: 0.125, coarsest: 32, range: 76 }), attr = new THREE.InstancedBufferAttribute(new Float32Array(9000), 3);
  for (const [x, z] of [[3.3, -7.1], [900, 900], [-512, 0]]) {
    const n = lod.select(x, z, attr, { cull: false }), a = attr.array, B = []; let area = 0; for (let i = 0; i < n; i++) { const [bx, bz, s] = a.subarray(i * 3, i * 3 + 3), S = s * CELLS; area += Math.max(0, Math.min(1000, bx + S) - Math.max(-1000, bx)) * Math.max(0, Math.min(1000, bz + S) - Math.max(-1000, bz)); B.push([bx, bz, s, S]); }
    assert.ok(Math.abs(area - 4e6) < 1, `covered ${area}`); assert.ok(n < 2600);
    for (const p of B) for (const q of B) if (p[2] < q[2] && p[0] <= q[0] + q[3] && q[0] <= p[0] + p[3] && p[1] <= q[1] + q[3] && q[1] <= p[1] + p[3]) {
      assert.equal(q[2], 2 * p[2]); const d = (u, v) => Math.max(Math.abs(u - x), Math.abs(v - z)), ex = [Math.max(p[0], q[0]), Math.min(p[0] + p[3], q[0] + q[3])], ez = [Math.max(p[1], q[1]), Math.min(p[1] + p[3], q[1] + q[3])];
      for (const u of ex) for (const v of ez) { assert.ok(d(u, v) >= 76 * p[2] - 1e-6, 'fine side not fully morphed'); assert.ok(d(u, v) <= (76 / 2 + CELLS) * q[2] + 1e-6, 'coarse side already morphing'); }
    }
  }
});

for (const id of listMaps().slice(0, 1)) test(`kickers of ${id} lie on the physics surface`, async () => {
  const map = await loadHeadlessMap(id), group = buildKickers(map, (o) => new THREE.MeshBasicMaterial(o)); if (!group) return; assert.equal(group.children.length, map.features.length); const mesh = group.children[0], p = mesh.geometry.attributes.position, n = mesh.geometry.attributes.normal; let worst = 0, k = 0;
  // The last hand of the take-off is rounded: there the mesh may lie up to 5 cm under the edge that the physics knows.
  let round = 0; const f = map.features[0]; for (let i = 0; i < p.count; i++) if (n.getY(i) > 0.75) { const x = p.getX(i), z = p.getZ(i), h = map.height(x, z), above = h - map.ground(x, z), d = Math.abs(p.getY(i) - h); if (above <= 0.1) continue; const lip = map.features.some((q) => { const u = (x - q.x) * q.sx + (z - q.z) * q.sz; return u > -0.0599 && u < 0.1 && Math.hypot(x - q.x, z - q.z) < q.width; }); if (lip) round = Math.max(round, d); else { worst = Math.max(worst, d); k++; } }
  assert.ok(round < 0.05, `lip ${round}`); assert.ok(f.height > 0.5);
  const c = mesh.geometry.attributes.cut; assert.equal(c.count, p.count); let walls = 0; for (let i = 0; i < c.count; i++) { assert.ok(c.getZ(i) > -0.01 && c.getZ(i) < 1.01 && c.getY(i) >= 0); if (n.getY(i) < 0.4) walls++; } assert.ok(walls > 500, `${walls}`);
  assert.ok(k > 100 && worst < 0.02, `${k} ${worst}`);
});

test('light of the shade: nine numbers give back a smooth sky', async () => {
  const { fitShade, shadeTerms } = await game('world/terrain.js'), dirs = []; for (let k = 0; k < 27; k++) if (k !== 13) dirs.push(new THREE.Vector3((k % 3) - 1, (((k / 3) | 0) % 3) - 1, ((k / 9) | 0) - 1).normalize());
  const sky = (d) => 0.3 + 0.12 * d.y + 0.05 * d.x + 0.08 * Math.exp(3 * (d.x * 0.6 + d.y * 0.4 - d.z * 0.69 - 1)), c = fitShade(dirs, dirs.map(sky)), v = new THREE.Vector3(); let worst = 0;
  for (let i = 0; i < 400; i++) { const y = 0.1 + 0.9 * (i / 400), a = i * 2.4, r = Math.sqrt(1 - y * y); v.set(r * Math.cos(a), y, r * Math.sin(a)); worst = Math.max(worst, Math.abs(shadeTerms(v).reduce((s, t, k) => s + t * c[k], 0) / sky(v) - 1)); } assert.ok(worst < 0.04, `${worst}`);
});
