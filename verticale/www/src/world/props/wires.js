/** Ropes and cables: camera-facing strips that sag between two points, never thinner than a pixel (they fade instead). */
import * as THREE from 'three';
import { PIXEL } from './prints.js';

export class Wires {
  constructor(ctx) { this.ctx = ctx; this.list = []; }
  /** Rope from a to b ([x, y, z]), sagging by `sag` metres in the middle. */
  add(a, b, sag = 0, radius = 0.025) { this.list.push([...a, ...b, sag, radius]); }
  build(parent, light) {
    const n = this.list.length; if (!n) return this; const S = 14, g = new THREE.InstancedBufferGeometry(), P = [], I = [];
    for (let i = 0; i <= S; i++) { P.push(i / S, -1, 0, i / S, 1, 0); if (i) { const k = i * 2; I.push(k - 2, k - 1, k, k, k - 1, k + 1); } }
    const A = new Float32Array(n * 4), B = new Float32Array(n * 4); this.list.forEach((w, i) => { A.set([w[0], w[1], w[2], w[6]], i * 4); B.set([w[3], w[4], w[5], w[7]], i * 4); });
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aA', new THREE.InstancedBufferAttribute(A, 4)); g.setAttribute('aB', new THREE.InstancedBufferAttribute(B, 4)); g.setIndex(I); g.instanceCount = n; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.035, 0.04, 0.048).multiplyScalar(light), transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
    this.ctx.materials.patch(m, { key: 'props-wire', uniforms: { uPixel: PIXEL }, vertexPars: 'attribute vec4 aA, aB; uniform float uPixel; varying float vCov;',
      vertex: (s) => s.replace('#include <begin_vertex>', 'float wt = position.x; vec3 transformed = mix( aA.xyz, aB.xyz, wt ); transformed.y -= aA.w * 4.0 * wt * ( 1.0 - wt );')
        .replace('#include <project_vertex>', `vec4 mvPosition = modelViewMatrix * vec4( transformed, 1.0 ); { vec3 d = aB.xyz - aA.xyz; d.y -= aA.w * 4.0 * ( 1.0 - 2.0 * wt ); vec3 t = ( modelViewMatrix * vec4( d, 0.0 ) ).xyz, side = cross( normalize( t ), normalize( mvPosition.xyz ) ); float l = length( side ), w = max( aB.w, 0.7 * uPixel * max( 0.1, - mvPosition.z ) ); vCov = clamp( aB.w / w, 0.0, 1.0 ); mvPosition.xyz += side / max( l, 1e-4 ) * w * position.y; } gl_Position = projectionMatrix * mvPosition;`),
      fragmentPars: 'varying float vCov;', fragment: (s) => s.replace('#include <map_fragment>', 'diffuseColor.a = min( 1.0, vCov * 1.25 );') });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 3; parent.add(this.mesh); return this;
  }
  dispose() { if (!this.mesh) return; this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
