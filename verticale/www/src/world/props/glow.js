/** Soft camera-facing sprites in two draws: additive halos of lamps, and drifting puffs (chimney smoke, snow guns). */
import * as THREE from 'three';
import { PIXEL } from './prints.js';

/** Halos: [x, y, z, size m, r, g, b]. Bright core, wide soft skirt; stays at least a few pixels wide so that distant lamps twinkle on. */
export class Halos {
  constructor(ctx) { this.ctx = ctx; this.list = []; }
  add(x, y, z, size, color, gain = 1) { const c = new THREE.Color(color); this.list.push([x, y, z, size, c.r * gain, c.g * gain, c.b * gain]); return this.list.length - 1; }
  build(parent) {
    const n = this.list.length; if (!n) return this; const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = n;
    this.pos = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); const C = new Float32Array(n * 3); this.list.forEach((h, i) => { this.pos.array.set(h.slice(0, 4), i * 4); C.set(h.slice(4), i * 3); }); g.setAttribute('aP', this.pos); g.setAttribute('aC', new THREE.InstancedBufferAttribute(C, 3));
    const m = this.ctx.materials.patch(new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }), { key: 'props-halo', uniforms: { uPixel: PIXEL }, vertexPars: 'attribute vec4 aP; attribute vec3 aC; uniform float uPixel; varying vec2 vQ; varying vec3 vC;',
      vertex: (s) => s.replace('#include <project_vertex>', `vec4 mvPosition = modelViewMatrix * vec4( aP.xyz, 1.0 ); { float d = max( 0.1, - mvPosition.z ), w = max( aP.w, 5.0 * uPixel * d ); vQ = position.xy; vC = aC * min( 1.0, aP.w / w * 1.6 ) * smoothstep( 0.6, 4.0, d ); mvPosition.xy += position.xy * w; mvPosition.xyz *= 1.0 - min( 0.4, 0.9 / d ); } gl_Position = projectionMatrix * mvPosition;`),
      fragmentPars: 'varying vec2 vQ; varying vec3 vC;', fragment: (s) => s.replace('#include <map_fragment>', '{ float r = length( vQ ); if ( r > 1.0 ) discard; float q = 1.0 - r; diffuseColor.rgb = vC * ( q * q * 0.09 + q * q * q * q * 0.30 + exp( - r * r * 160.0 ) * 1.6 ); }').replace('#include <fog_fragment>', '#ifdef USE_FOG\n gl_FragColor.rgb *= exp( - length( vAerial ) * uFogDensity * 1.4 );\n#endif') });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 8; parent.add(this.mesh); return this;
  }
  move(i, x, y, z) { if (!this.mesh) return; this.pos.setXYZ(i, x, y, z); this.pos.needsUpdate = true; }
  dispose() { if (!this.mesh) return; this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}

/** Puffs: sources emit forever; every particle is a pure function of time in the vertex shader. */
export class Puffs {
  constructor(ctx) { this.ctx = ctx; this.list = []; }
  /** kind 0 smoke (rises, bends with the wind), 1 snow gun (jet dir dx,dy,dz then falls). */
  add(x, y, z, kind, dir = [0, 1, 0], n = kind ? 14 : 9) { for (let i = 0; i < n; i++) this.list.push([x, y, z, i / n + (this.list.length * 0.0137) % 0.05, ...dir, kind]); }
  build(parent, shade) {
    const n = this.list.length; if (!n) return this; const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = n;
    const A = new Float32Array(n * 4), B = new Float32Array(n * 4); this.list.forEach((p, i) => { A.set(p.slice(0, 4), i * 4); B.set(p.slice(4), i * 4); }); g.setAttribute('aA', new THREE.InstancedBufferAttribute(A, 4)); g.setAttribute('aB', new THREE.InstancedBufferAttribute(B, 4));
    const m = this.ctx.materials.patch(new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }), { key: 'props-puff', uniforms: { uShade: { value: shade } }, vertexPars: 'attribute vec4 aA, aB; uniform float uTime; uniform vec3 uWind; varying vec2 vQ; varying vec2 vL;',
      vertex: (s) => s.replace('#include <project_vertex>', `float gun = aB.w, life = mix( 9.0, 4.2, gun ), t = fract( aA.w + uTime / life ), a = t * life, sd = fract( aA.w * 91.7 + floor( aA.w + uTime / life ) * 0.37 );
        vec3 w = vec3( uWind.x, 0.0, uWind.z ), p = aA.xyz + ( gun > 0.5 ? aB.xyz * ( 9.0 * ( 1.0 - exp( - a * 1.3 ) ) ) + w * a * a * 0.22 - vec3( 0.0, 0.42 * a * a, 0.0 ) : vec3( 0.0, 1.5 * a * exp( - a * 0.08 ), 0.0 ) + w * a * a * 0.075 );
        p += ( vec3( sin( sd * 40.0 + a ), sin( sd * 71.0 + a * 0.7 ) * 0.5, cos( sd * 57.0 + a * 0.8 ) ) ) * a * mix( 0.12, 0.22, gun ); float r = mix( 0.22 + 0.34 * a, 0.3 + 1.05 * a, gun );
        vec4 mvPosition = modelViewMatrix * vec4( p, 1.0 ); float ca = cos( sd * 6.3 + a * 0.2 ), sa = sin( sd * 6.3 + a * 0.2 ); vQ = mat2( ca, - sa, sa, ca ) * position.xy; vL = vec2( smoothstep( 0.0, 0.08, t ) * pow( 1.0 - t, 1.5 ) * mix( 0.30, 0.42, gun ), sd ) * vec2( smoothstep( 0.5, 6.0, - mvPosition.z ), 1.0 ); mvPosition.xy += position.xy * r; gl_Position = projectionMatrix * mvPosition;`),
      fragmentPars: 'varying vec2 vQ; varying vec2 vL; uniform vec3 uShade; float pn( vec2 p ) { return 0.5 + 0.25 * sin( p.x * 3.1 + sin( p.y * 2.3 + 1.7 ) * 1.6 ) + 0.25 * sin( p.y * 4.3 + sin( p.x * 3.7 ) * 1.3 ); }',
      fragment: (s) => s.replace('#include <map_fragment>', '{ float r = length( vQ ); if ( r > 1.0 ) discard; float d = ( 1.0 - r * r ); d *= d * ( 0.45 + 0.9 * pn( vQ * 1.7 + vL.y * 20.0 ) ); diffuseColor = vec4( uShade, vL.x * d ); }') });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 7; parent.add(this.mesh); return this;
  }
  dispose() { if (!this.mesh) return; this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
