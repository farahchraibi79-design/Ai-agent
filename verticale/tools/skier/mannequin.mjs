/** The skier without picture or browser: the real skeleton read from skier.glb, enough for the animator. Used by the tests and by scan.mjs. */
import { readFileSync } from 'node:fs';
import { game as load } from '../headless-map.mjs';
const THREE = await import('three'), { Animator } = await load('player/skier/animator.js');

export function skeleton() {
  const b = readFileSync(new URL('../../www/assets/skier/skier.glb', import.meta.url)), n = b.readUInt32LE(12), g = JSON.parse(b.subarray(20, 20 + n).toString()), bones = {};
  for (const i of g.skins[0].joints) { const o = new THREE.Bone(); o.name = g.nodes[i].name; o.position.fromArray(g.nodes[i].translation ?? [0, 0, 0]); bones[o.name] = o; }
  for (const q of g.nodes) for (const c of q.children ?? []) if (bones[q.name] && bones[g.nodes[c].name]) bones[q.name].add(bones[g.nodes[c].name]); return bones;
}
/** Same public shape as player/skier.js. */
export function mannequin(ctx, lod = 0) {
  const TILT = 24 * Math.PI / 180, bones = skeleton(), k = { ctx, lod, bones, skis: [new THREE.Group(), new THREE.Group()], poles: [new THREE.Group(), new THREE.Group()], grip: [0, 1].map(() => new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, Math.sin(TILT), Math.cos(TILT)))) };
  k.poles.forEach((p, i) => { p.position.set(i ? -0.030 : 0.030, -0.078, -0.004); bones[i ? 'hand_R' : 'hand_L'].add(p); }); k.pose = new Animator(k); return k;
}
