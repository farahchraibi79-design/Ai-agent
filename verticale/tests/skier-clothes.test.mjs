// The clothes of the hero in motion: exported meshes, real poses, bones and the morph target `fold` applied here as the graphics card does.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import { game as load } from '../tools/headless-map.mjs'; import { mannequin } from '../tools/skier/mannequin.mjs'; import { slope } from './support/slope.mjs';
const THREE = await import('three'), { SkierPhysics } = await load('player/physics.js'), { folded } = await load('player/skier/ik.js'), { GRABS } = await load('player/skier/anim/air.js');

/** Meshes of a GLB as plain arrays: position, joints, weights, and the displacement of the fold. */
function meshes(name) {
  const b = fs.readFileSync(new URL(`../www/assets/skier/${name}`, import.meta.url)), n = b.readUInt32LE(12), g = JSON.parse(b.subarray(20, 20 + n).toString()), bin = 28 + n, W = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }, T = { 5126: ['readFloatLE', 4, 1], 5122: ['readInt16LE', 2, 32767], 5121: ['readUInt8', 1, 255], 5120: ['readInt8', 1, 127], 5123: ['readUInt16LE', 2, 65535] };
  const read = (i) => { const a = g.accessors[i], w = W[a.type], [f, s, max] = T[a.componentType], out = new Float32Array(a.count * w); if (a.bufferView === undefined) return out; const v = g.bufferViews[a.bufferView], at = bin + (v.byteOffset ?? 0) + (a.byteOffset ?? 0), step = v.byteStride ?? w * s; for (let k = 0; k < a.count; k++) for (let c = 0; c < w; c++) out[k * w + c] = b[f](at + k * step + c * s) / (a.normalized ? max : 1); return out; };
  const skin = g.skins[0], ibm = read(skin.inverseBindMatrices), joints = skin.joints.map((i) => g.nodes[i].name), inverse = joints.map((_, i) => new THREE.Matrix4().fromArray(ibm, i * 16)), out = {};
  for (const o of g.nodes) if (o.mesh !== undefined) { const m = g.meshes[o.mesh], p = m.primitives[0], q = p.attributes; out[o.name] = { p: read(q.POSITION), j: read(q.JOINTS_0), w: read(q.WEIGHTS_0), t: read(p.indices), fold: p.targets ? read(p.targets[0].POSITION) : null, target: m.extras?.targetNames?.[0] }; }
  return { joints, inverse, out };
}
const HERO = meshes('skier.glb'), P = new THREE.Vector3(), M = new THREE.Matrix4();
/** World positions of the vertices `pick(x, y, z of the stance)` of a mesh, folded by w. */
function skin(name, bones, w, pick) {
  const m = HERO.out[name], mats = HERO.joints.map((n, i) => new THREE.Matrix4().multiplyMatrices(bones[n].matrixWorld, HERO.inverse[i])), out = [];
  for (let i = 0; i < m.p.length / 3; i++) { if (!pick(m.p[i * 3], m.p[i * 3 + 1], m.p[i * 3 + 2])) continue; const v = new THREE.Vector3(); for (let k = 0; k < 4; k++) { const a = m.w[i * 4 + k]; if (!a) continue; P.fromArray(m.p, i * 3); if (m.fold && w) P.add(new THREE.Vector3().fromArray(m.fold, i * 3).multiplyScalar(w)); v.addScaledVector(P.applyMatrix4(mats[m.j[i * 4 + k]]), a); } out.push(v); }
  return out;
}
const POSES = { tuck: { tuck: 1, flex: 0.75, speed: 22 }, ...Object.fromEntries(['safety', 'mute', 'japan', 'nose', null].map((g) => [g ?? 'compact flight', { airborne: true, landIn: 1, flex: 0.73, grab: g }])) };
function posed(o) {
  const map = slope(0, {}), p = new SkierPhysics(map, null, null, { ski: 'freestyle' }); p.reset(0, 0, 180, 12); const k = mannequin({ map }), s = Object.assign(p.state, o);
  for (let i = 0; i < 90; i++) { if (o.airborne) { s.airTime = 0.2 + i / 60; s.pos.y = 5004; } s.com.copy(s.pos); s.com.y += 0.64; s.skis.forEach((q, j) => { q.pos.copy(s.pos); q.pos.x += j ? 0.16 : -0.16; q.quat.copy(s.quat); }); k.pose.update(1 / 60, s); } k.bones.root.updateMatrixWorld(true); return k.bones;
}
/** Distance to the nearest vertex of the tight suit, less what half a mesh of it is worth. */
const gap = (v, body) => { let d = 9; for (const b of body) d = Math.min(d, v.distanceToSquared(b)); return Math.sqrt(d); };

test('folded up, the jacket lies on his back instead of standing off like a shell', () => {
  for (const [name, o] of Object.entries(POSES)) {
    const b = posed(o), w = folded(b), small = (x, y, z) => Math.abs(x) < 0.10 && z > 0.08 && y > 0.86 && y < 1.36, body = skin('racesuit', b, 0, (x, y, z) => Math.abs(x) < 0.16 && z > 0 && y > 0.7), far = (k) => { const d = skin('jacket', b, k, small).map((v) => gap(v, body)).sort((p, q) => p - q); return d[Math.floor(d.length * 0.97)]; };
    assert.ok(w > 0.85, `${name}: fold ${w.toFixed(2)}`); const now = far(w), stiff = far(0); assert.ok(now < 0.06, `${name}: ${(now * 100).toFixed(1)} cm between back and jacket`); assert.ok(stiff > 0.09, `${name}: without the fold it was ${(stiff * 100).toFixed(1)} cm`);
  }
});

test('upright he wears the jacket as it was cut, and nothing jumps on the way down', () => {
  const b = posed({ flex: 0.2, speed: 8 }); assert.ok(folded(b) < 0.35, `cruising: fold ${folded(b).toFixed(2)}`); let last = null; for (let a = 0; a <= 130; a += 2) { for (const S of 'LR') b[`thigh_${S}`].rotation.set((a * Math.PI) / 180, 0, 0); const w = folded(b); if (last !== null) assert.ok(w >= last && w - last < 0.09, `hips at ${a} degrees`); last = w; } assert.ok(last > 0.95);
  for (const [f, names] of [['skier.glb', ['jacket', 'hood', 'pants', 'backpack']], ['skier_lod.glb', ['lod_cloth', 'lod_gear', 'lod_pack']]]) { const { out } = meshes(f); for (const n of names) { const m = out[n]; assert.equal(m.target, 'fold', n); let max = 0; for (let i = 0; i < m.fold.length; i += 3) max = Math.max(max, Math.hypot(m.fold[i], m.fold[i + 1], m.fold[i + 2])); assert.ok(max < 0.27, `${n} moves ${max.toFixed(2)} m`); } }
});

test('the boots stay inside the trousers, deep in the tuck as well', () => {
  const b = posed(POSES.tuck), w = folded(b), all = () => true, ray = new THREE.Ray(), hit = new THREE.Vector3(), t = HERO.out.pants.t; let out = 0, seen = 0; for (const S of 'LR') {
    const inv = b[`shin_${S}`].matrixWorld.clone().invert(), local = (n) => skin(n, b, w, all).map((v) => v.applyMatrix4(inv)), leg = local('pants'), boot = local('boots').filter((v) => Math.hypot(v.x, v.z) < 0.12), top = Math.max(...boot.filter((v) => v.y < 0).map((v) => v.y));
    for (const v of boot) { if (v.y < top - 0.05 || v.y > top) continue; seen++; ray.origin.copy(v); ray.direction.set(v.x, 0, v.z).normalize(); let covered = false; for (let i = 0; i < t.length && !covered; i += 3) covered = ray.intersectTriangle(leg[t[i]], leg[t[i + 1]], leg[t[i + 2]], false, hit) !== null; if (!covered) out++; }
  } assert.ok(seen > 100, `${seen} points of the cuffs`); assert.ok(out / seen < 0.01, `${out} of ${seen} points of the cuffs look out of the cloth`);
});
