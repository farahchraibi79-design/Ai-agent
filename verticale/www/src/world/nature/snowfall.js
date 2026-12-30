/** Snow dropping from a shaken tree: clumps that fall and a veil of powder that drifts away. Stateless, animated in the vertex shader. */
import * as THREE from 'three';
import { rng } from '../../core/math.js';
import { SUNMAP_PARS } from '../sunmap.glsl.js';
import { SHADOW_PARS } from '../sky/shadow.glsl.js';

const N = 260, BURSTS = 4;
export class SnowFall {
  constructor(ctx) {
    const g = new THREE.InstancedBufferGeometry(), r = rng(9), seed = new Float32Array(N * BURSTS * 4), id = new Float32Array(N * BURSTS * 2);
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    for (let i = 0; i < N * BURSTS; i++) { for (let k = 0; k < 4; k++) seed[i * 4 + k] = r(); id[i * 2] = Math.floor(i / N); id[i * 2 + 1] = i % N < N * 0.42 ? 1 : 0; }
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4)); g.setAttribute('aId', new THREE.InstancedBufferAttribute(id, 2)); g.instanceCount = N * BURSTS;
    this.a = { value: Array.from({ length: BURSTS }, () => new THREE.Vector4(0, 0, 0, -1e3)) }; this.b = { value: Array.from({ length: BURSTS }, () => new THREE.Vector4()) }; this.k = 0; this.until = -1; this.time = ctx.u.uTime;
        this.mesh = new THREE.Mesh(g, ctx.materials.patch(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { ...ctx.u, uA: this.a, uB: this.b },
      vertexShader: `${SUNMAP_PARS}\n${SHADOW_PARS}\nuniform float uTime; uniform vec3 uWind; uniform vec4 uA[ ${BURSTS} ], uB[ ${BURSTS} ]; attribute vec4 aSeed; attribute vec2 aId; varying vec3 vP; varying vec2 vShape; varying float vLump; varying vec3 vLight; uniform vec3 uSunColor, uSkyColor;
        void main() { vec4 a = uA[ int( aId.x ) ], b = uB[ int( aId.x ) ]; float h = aSeed.x * b.x, age = uTime - a.w - aSeed.y * 0.7, lump = aId.y; vLump = lump; vShape = vec2( aSeed.z * 40.0, aSeed.w );
          float ang = aSeed.z * 6.2832, rad = b.y * ( 1.0 - 0.75 * aSeed.x ) * ( 0.35 + 0.65 * aSeed.w ); vec3 p = a.xyz + vec3( cos( ang ) * rad, h, sin( ang ) * rad );
          float fall = lump > 0.5 ? min( 4.9 * age * age, 7.0 * age ) : 1.1 * age; p.y -= fall; p += uWind * age * ( lump > 0.5 ? 0.05 : 0.45 ); p.xz += ( aSeed.wz - 0.5 ) * age * ( lump > 0.5 ? 0.3 : 0.9 );
          float life = lump > 0.5 ? 2.2 : 3.4, on = step( 0.0, age ) * step( age, life ) * step( a.y - 0.6, p.y ), size = lump > 0.5 ? 0.012 + 0.040 * aSeed.w * aSeed.w * aSeed.w : 0.10 + 0.42 * age * ( 0.4 + aSeed.w );
          vP = vec3( position.xy, ( lump > 0.5 ? 0.9 : 0.16 * ( 1.0 - age / life ) * min( 1.0, age * 5.0 ) ) * b.z );
          vLight = 0.88 * ( uSkyColor * 0.36 + uSunColor * 0.30 * ( on > 0.0 ? keyVisibility( p - cameraPosition, vec3( 0.0, 1.0, 0.0 ) ) : 0.0 ) ); vec4 mv = viewMatrix * vec4( p, 1.0 ); mv.xy += position.xy * size * on; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec3 vP, vLight; varying vec2 vShape; varying float vLump;
        void main() { float an = atan( vP.y, vP.x ), r = dot( vP.xy, vP.xy ) * ( 1.35 + 0.35 * sin( an * 3.0 + vShape.x ) + 0.25 * sin( an * 5.0 - vShape.x * 1.7 ) ); if ( vLump < 0.5 ) r = dot( vP.xy, vP.xy ); if ( r > 1.0 ) discard; float a = vP.z * ( vLump > 0.5 ? smoothstep( 1.0, 0.45, r ) : ( 1.0 - r ) * ( 1.0 - r ) * ( 0.75 + 0.45 * sin( vP.x * 4.3 + vShape.x ) * sin( vP.y * 5.1 + vShape.x * 1.7 ) ) ); gl_FragColor = vec4( vLight * ( 0.88 + 0.24 * vP.y ), a ); }`,
    }), { key: 'snowfall' }));
    this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 5; ctx.scene.add(this.mesh); this.scene = ctx.scene;
  }
  burst(x, y, z, height, radius, strength) { const i = this.k++ % BURSTS; this.a.value[i].set(x, y, z, this.time.value); this.b.value[i].set(height, radius, Math.min(1, 0.35 + strength), 0); this.until = this.time.value + 4.5; }
  update() { this.mesh.visible = this.time.value < this.until; }
  dispose() { this.scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
