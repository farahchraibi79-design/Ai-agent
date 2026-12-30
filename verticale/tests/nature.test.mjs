// Forest and rocks: baked assets are complete and small, rocks keep clear of the runs, the draw lists see what the camera sees.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { game, listMaps, loadHeadlessMap } from '../tools/headless-map.mjs';

const DIR = fileURLToPath(new URL('../www/assets/nature/', import.meta.url));
function nodes(file) { const b = gunzipSync(readFileSync(DIR + file)), n = b.readUInt32LE(12), j = JSON.parse(b.toString('utf8', 20, 20 + n)); return Object.fromEntries(j.nodes.map((o) => [o.name, { ...o.extras, tris: j.accessors[j.meshes[o.mesh].primitives[0].indices].count / 3 }])); }

test('nature assets: every species and rock, triangle budgets, at most 6 MB', async () => {
  const { KINDS } = await game('world/vegetation.js'), trees = nodes('trees.glb'), rocks = nodes('rocks.glb');
  for (const k of KINDS) { assert.ok(trees[`${k}_0`].tris > 2500 && trees[`${k}_0`].tris < 7600, `${k} near ${trees[`${k}_0`].tris}`); assert.ok(trees[`${k}_1`].tris < 1100, `${k} mid`); if (k !== 'larch') assert.ok(trees[`${k}_2`].tris > trees[`${k}_0`].tris && trees[`${k}_2`].tris < 16000, `${k} close ${trees[`${k}_2`].tris}`); assert.ok(trees[`${k}_0`].cell >= trees[`${k}_0`].H); }
  for (const k of ['boulder', 'block', 'slab', 'outcrop', 'fin', 'ledges', 'stones']) assert.ok(rocks[`${k}_0`].tris <= 1500 && rocks[`${k}_2`].tris < 100);
  const size = readdirSync(DIR).reduce((s, f) => s + statSync(DIR + f).size, 0); assert.ok(size < 6e6, `${size} bytes`);
});

test('attributes stored as planes come out again', async () => {
  const { unplane } = await game('world/nature/planes.js'), rows = 5, cols = 3, a = Int16Array.from([0, -5, 32767, 7, 9, -32768, -1, 300, 4, 0, 0, 1, 12, -12, 32000]), src = new Uint8Array(rows * cols * 2);
  for (let c = 0; c < cols; c++) for (let i = 0; i < rows; i++) { const d = ((a[i * cols + c] - (i ? a[(i - 1) * cols + c] : 0)) << 16) >> 16, z = ((d << 1) ^ (d >> 31)) & 0xffff; src[c * 2 * rows + i] = z & 255; src[(c * 2 + 1) * rows + i] = z >> 8; }
  assert.deepEqual(unplane(src, new Int16Array(rows * cols), rows, cols), a);
});

test('snow lies on the boughs, it does not hang from them', async () => {
  const { unplane } = await game('world/nature/planes.js'), b = gunzipSync(readFileSync(DIR + 'trees.glb')), n = b.readUInt32LE(12), j = JSON.parse(b.toString('utf8', 20, 20 + n)), A = { 5122: Int16Array, 5123: Uint16Array, 5121: Uint8Array };
  const get = (i, c) => { const a = j.accessors[i], v = j.bufferViews[a.bufferView], T = A[a.componentType], m = v.byteLength / T.BYTES_PER_ELEMENT, o = 28 + n + v.byteOffset; return unplane(b.subarray(o, o + v.byteLength), new T(m), m / c, c); };
  for (const o of j.nodes.filter((q) => /_2$/.test(q.name))) { // close meshes: share of the snow lumps (kind 2) that is steeper than 60 degrees
    const { attributes: t, indices } = j.meshes[o.mesh].primitives[0], P = get(t.POSITION, 4), D = get(t.COLOR_0, 4), I = get(indices, 1); let all = 0, steep = 0;
    for (let k = 0; k < I.length; k += 3) { if (Math.round(D[I[k] * 4 + 3] / 255 * 8) !== 2) continue; const e = (m, c) => P[I[k + m] * 4 + c] - P[I[k] * 4 + c], x = e(1, 1) * e(2, 2) - e(1, 2) * e(2, 1), y = e(1, 2) * e(2, 0) - e(1, 0) * e(2, 2), z = e(1, 0) * e(2, 1) - e(1, 1) * e(2, 0), l = Math.hypot(x, y, z); all += l; if (Math.abs(y) < l / 2) steep += l; }
    assert.ok(all > 0 && steep / all < 0.21, `${o.name}: ${(100 * steep / all).toFixed(0)} % of its snow hangs`);
  }
});

test('rocks: deterministic, off the runs, away from gates and jumps', async () => {
  const { scatterRocks } = await game('world/rocks.js'), { Obstacles } = await game('core/map.js'), info = ['boulder', 'block', 'slab', 'outcrop', 'fin', 'ledges', 'stones'].map((k) => nodes('rocks.glb')[`${k}_0`]), S = {};
  for (const id of listMaps()) {
    const map = await loadHeadlessMap(id), list = [], obstacles = new Obstacles(), add = obstacles.add.bind(obstacles); obstacles.add = (o) => { list.push(o); return add(o); };
    const a = scatterRocks(map, info, obstacles); assert.ok(a.n > 200 && a.n <= 6000, `${id}: ${a.n} rocks`);
    let small = 0; for (let i = 0; i < a.n; i++) if (a.r[i] < 0.5) { small++; assert.ok(a.f[i * 8 + 1] < map.ground(a.f[i * 8], a.f[i * 8 + 2]), `${id}: stone ${i} floats`); } assert.ok(small > 600 && small <= 3200, `${id}: ${small} small stones along the outcrops`);
    for (let i = 0; i < a.n; i++) assert.ok(map.surface(a.f[i * 8], a.f[i * 8 + 2], S).piste < 0.05, `${id}: rock ${i} on a run`);
    for (const o of list) { assert.equal(o.kind, 'rock'); assert.ok(o.r > 0 && o.top > 0); }
    for (const c of map.json.courses) for (const g of c.gates ?? []) for (const o of list) assert.ok(Math.hypot(o.x - g.x, o.z - g.z) - o.r > 6, `${id}: rock near a gate of ${c.id}`);
    for (const f of map.json.features ?? []) for (const o of list) assert.ok(Math.hypot(o.x - f.x, o.z - f.z) - o.r > 6, `${id}: rock near a jump`);
    if (id === listMaps()[0]) { const b = scatterRocks(map, info, new Obstacles()); assert.deepEqual(b.f, a.f); }
  }
});

test('scatter: cells, frustum and nearest agree with brute force', async () => {
  const { Scatter } = await game('world/nature/scatter.js'), THREE = await import('three'), s = new Scatter(4000), pts = []; let q = 1; const rnd = () => (q = (q * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 4000; i++) { const p = [rnd() * 1000 - 500, rnd() * 40, rnd() * 1000 - 500]; pts.push(p); s.add(...p, 1, 0, i % 8, 0.5, 0, 0, 12, 2); } s.finish();
  const cam = new THREE.PerspectiveCamera(60, 2, 0.1, 5000); cam.position.set(20, 30, 40); cam.lookAt(300, 0, -100); cam.updateMatrixWorld(); const F = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)), seen = new Set(), v = new THREE.Vector3();
  for (let j = 0; j < s.cells; j++) if (s.cellVisible(j, F.planes)) for (let i = s.first[j]; i < s.first[j + 1]; i++) seen.add(`${s.f[i * 8]},${s.f[i * 8 + 2]}`);
  for (const p of pts) if (F.containsPoint(v.set(p[0], p[1] + 6, p[2]))) assert.ok(seen.has(`${Math.fround(p[0])},${Math.fround(p[2])}`));
  const i = s.nearest(100, 100, 60), best = Math.min(...pts.map((p) => Math.hypot(p[0] - 100, p[2] - 100))); assert.ok(Math.abs(Math.hypot(s.f[i * 8] - 100, s.f[i * 8 + 2] - 100) - best) < 1e-3);
});
