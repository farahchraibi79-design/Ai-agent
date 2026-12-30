/** Meshes of the snowpark jumps; their arrays come from kickerarrays.js, computed in the loading worker. */
import * as THREE from 'three';
import { kickerArrays } from './kickerarrays.js';

/** material(options) -> THREE.Material. One small mesh per jump, all on the same buffers, so that each is culled on its own. */
export function buildKickers(map, material, arrays = kickerArrays(map)) {
  if (!arrays) return null; const { pos, nor, pai, cut, idx, parts } = arrays, g = new THREE.Group(), m = material({ side: THREE.DoubleSide }), P = new THREE.BufferAttribute(pos, 3), N = new THREE.BufferAttribute(nor, 3), A = new THREE.BufferAttribute(pai, 4, true), C = new THREE.BufferAttribute(cut, 3), I = new THREE.BufferAttribute(idx, 1);
  for (const p of parts) { const b = new THREE.BufferGeometry(); b.setAttribute('position', P); b.setAttribute('normal', N); b.setAttribute('paint', A); b.setAttribute('cut', C); b.setIndex(I); b.boundingSphere = new THREE.Sphere(new THREE.Vector3(p.x, p.y, p.z), p.r); const mesh = new THREE.Mesh(b, m); mesh.castShadow = mesh.receiveShadow = true; mesh.userData.part = p; g.add(mesh); }
  /** Level of detail for a camera; zoom: 1 for a normal lens, less for a long one. */
  g.userData.lod = (eye, zoom) => { for (const o of g.children) { const p = o.userData.part, d = (Math.hypot(p.x - eye.x, p.y - eye.y, p.z - eye.z) - p.r) * zoom, [a, n] = d < 70 ? p.fine : p.coarse; o.visible = d < 1600; o.geometry.setDrawRange(a, n); } }; g.userData.lod({ x: 0, y: 0, z: 0 }, 0); return g;
}
