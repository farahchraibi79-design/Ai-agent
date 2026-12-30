// The skier: files complete and light, skeleton as documented, outfits usable by the menus, legs that reach the boots.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import { game as load } from '../tools/headless-map.mjs';
const dir = new URL('../www/assets/skier/', import.meta.url);
function glb(name) { const b = fs.readFileSync(new URL(name, dir)), n = b.readUInt32LE(12); return JSON.parse(b.subarray(20, 20 + n).toString()); }
const tris = (g, name) => { const n = g.nodes.find((o) => o.name === name); assert.ok(n?.mesh !== undefined, name); return g.meshes[n.mesh].primitives.reduce((s, p) => s + g.accessors[p.indices].count / 3, 0); };
const BONES = ['root', 'pelvis', 'spine1', 'spine2', 'chest', 'neck', 'head', ...['clavicle', 'upperarm', 'forearm', 'forearm_twist', 'hand', 'thigh', 'shin', 'foot'].flatMap((n) => [`${n}_L`, `${n}_R`])];

test('hero and light model share the documented skeleton', () => {
  for (const f of ['skier.glb', 'skier_lod.glb']) { const g = glb(f), names = g.skins[0].joints.map((i) => g.nodes[i].name); assert.deepEqual([...names].sort(), [...BONES].sort()); for (const i of g.skins[0].joints) assert.ok(!g.nodes[i].rotation, 'rest rotations are identity'); }
});
test('triangle budgets', () => {
  const g = glb('skier.glb'), worn = ['jacket', 'hood', 'pants', 'skin', 'helmet', 'goggles_frame', 'goggles_lens', 'gloves', 'boots', 'backpack'].reduce((s, n) => s + tris(g, n), 0); assert.ok(worn > 25000 && worn < 42500, String(worn)); assert.ok(tris(g, 'racesuit') < 10000);
  const l = glb('skier_lod.glb'), low = ['lod_cloth', 'lod_gear', 'lod_pack'].reduce((s, n) => s + tris(l, n), 0); assert.ok(low > 4000 && low < 8000, String(low));
});
test('equipment library', () => { const g = glb('gear.glb'); for (const n of ['ski_L', 'ski_R', 'pole_L', 'pole_R', 'polebent_L', 'polebent_R', 'set_allmountain', 'set_slalom', 'set_geant', 'set_descente', 'set_freeride', 'set_freestyle', 'set_lod', 'pole_lod']) assert.ok(g.nodes.some((o) => o.name === n), n); });
test('the whole model stays under 7 MB', () => { const s = fs.readdirSync(dir).reduce((a, f) => a + fs.statSync(new URL(f, dir)).size, 0); assert.ok(s < 7 * 1048576, String(s)); });
test('outfits', async () => {
  const { OUTFITS } = await load('player/skier/outfits.js'); assert.ok(OUTFITS.length >= 8); assert.equal(new Set(OUTFITS.map((o) => o.id)).size, OUTFITS.length); const hex = /^#[0-9a-f]{6}$/i;
  for (const o of OUTFITS) { assert.ok(o.name && o.text && o.swatch.length === 3, o.id); for (const c of [...o.swatch, ...o.cloth, ...o.pants, ...o.helmet, ...o.frame, ...o.lens, ...o.gloves, ...o.boots, ...o.ski.colors, ...o.pole, ...(o.pack ?? []), ...(o.bibColors ?? [])]) assert.match(c, hex, o.id); if (o.suit === 'race') assert.ok(o.bib > 0 && o.bibColors.length === 2); }
});
test('race day: every outfit has its suit, with a bib and dark ski tips', async () => {
  const { OUTFITS, raceKit } = await load('player/skier/outfits.js'), hex = /^#[0-9a-f]{6}$/i, bibs = new Set(); for (const o of OUTFITS) { const k = raceKit(o); assert.equal(k.suit, 'race', o.id); assert.equal(raceKit(o), k, 'the same object every time'); assert.ok(k.bib > 0 && k.pack == null, o.id); bibs.add(k.bib); for (const c of [...k.cloth, ...k.bibColors, ...k.helmet, ...k.gloves, ...k.boots, ...k.ski.colors]) assert.match(c, hex, o.id); if (o.suit !== 'race') assert.notEqual(k, o); } assert.equal(bibs.size, OUTFITS.length, 'nobody shares a number');
});
test('a leg closes on the boot whatever the edge angle', async () => {
  const THREE = await import('three'), { solveLeg, ANKLE } = await load('player/skier/ik.js'); const g = glb('skier.glb'), bones = {}; for (const i of g.skins[0].joints) { const b = new THREE.Bone(); b.name = g.nodes[i].name; b.position.fromArray(g.nodes[i].translation); bones[b.name] = b; } for (const n of g.nodes) for (const c of n.children ?? []) if (bones[n.name] && bones[g.nodes[c].name]) bones[n.name].add(bones[g.nodes[c].name]);
  for (const edge of [-1, -0.4, 0, 0.6, 1.05]) for (const h of [0.62, 0.8, 0.94]) {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -edge); bones.pelvis.position.set(Math.sin(edge) * h, Math.cos(edge) * h, 0.2); bones.root.updateMatrixWorld(true); const sole = new THREE.Vector3(0.15, 0, 0), r = solveLeg(bones, 'R', sole, q); if (Math.abs(r.gap) > 0.01) continue;
    bones.root.updateMatrixWorld(true); const ankle = new THREE.Vector3().setFromMatrixPosition(bones.foot_R.matrixWorld), want = ANKLE.clone().applyQuaternion(q).add(sole); assert.ok(ankle.distanceTo(want) < 0.015, `edge ${edge} h ${h}: ${ankle.distanceTo(want)}`); assert.ok(new THREE.Quaternion().setFromRotationMatrix(bones.foot_R.matrixWorld).angleTo(q) < 1e-3);
  }
});

test('closed fists: on both hands glove goes all the way round the pole', () => {
  const g = glb('skier.glb'), b = fs.readFileSync(new URL('skier.glb', dir)), bin = 28 + b.readUInt32LE(12), view = (i) => { const a = g.accessors[i], v = g.bufferViews[a.bufferView]; return { a, at: bin + (v.byteOffset ?? 0) + (a.byteOffset ?? 0), stride: v.byteStride }; };
  const node = g.nodes.find((o) => o.name === 'gloves'), p = view(g.meshes[node.mesh].primitives[0].attributes.POSITION), skin = g.skins[node.skin], inv = view(skin.inverseBindMatrices), T = 24 * Math.PI / 180; assert.equal(p.a.componentType, 5126); let left = 0;
  for (const S of ['L', 'R']) {
    const m = Array.from({ length: 16 }, (_, k) => b.readFloatLE(inv.at + 64 * skin.joints.findIndex((i) => g.nodes[i].name === `hand_${S}`) + 4 * k)), side = S === 'R' ? 1 : -1, seen = [-0.036, -0.012, 0.012, 0.036].map(() => new Uint8Array(24));
    for (let i = 0; i < p.a.count; i++) {
      const [x, y, z] = [0, 4, 8].map((o) => b.readFloatLE(p.at + i * (p.stride ?? 12) + o)), [X, Y, Z] = [0, 1, 2].map((r) => m[r] * x + m[r + 4] * y + m[r + 8] * z + m[r + 12]), u = X * side + 0.030, dy = Y + 0.078, dz = Z + 0.004, t = dy * Math.sin(T) + dz * Math.cos(T), v = -dy * Math.cos(T) + dz * Math.sin(T), r = Math.hypot(u, v); if (r < 0.013 && Math.abs(t) < 0.05) left++;
      if (r < 0.045) seen.forEach((a, k) => { if (Math.abs(t - (-0.036 + 0.024 * k)) < 0.013) a[Math.floor(((Math.atan2(v, u) + Math.PI) / (2 * Math.PI)) * 24) % 24] = 1; });
    }
    seen.forEach((a, k) => { let gap = 0, n = 0; for (let i = 0; i < 48; i++) { n = a[i % 24] ? 0 : n + 1; gap = Math.max(gap, Math.min(n, 24)); } assert.ok(gap <= 5, `hand ${S}, finger ${k + 1}: open over ${gap * 15} degrees`); });
  } assert.equal(left, 0, 'the grip runs through the fist, not through the fingers');
});
