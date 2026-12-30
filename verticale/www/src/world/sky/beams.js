/** Shafts of the floodlights in falling snow and fog: one soft ribbon per mast, turned to the camera around the axis of the light, in one additive draw. */
import * as THREE from 'three';
import { AERIAL_PARS } from '../atmosphere.glsl.js';

const HEAD = 10.8, ROWS = 4;
export class Beams {
  /** masts: [x, z, dx, dz, r] from flood.js; colour: radiance of the shaft where it is brightest. */
  constructor(ctx, masts, colour) {
    const { map, u } = ctx, A = [], X = [], Q = [], I = [];
    for (const [x, z, dx, dz, r] of masts) {
      const y = map.ground(x, z) + HEAD, ex = x + dx * r * 0.85, ez = z + dz * r * 0.85, ey = map.ground(ex, ez), base = A.length / 3;
      for (let i = 0; i <= ROWS; i++) for (const s of [-1, 1]) { A.push(x + dx * 0.5, y, z + dz * 0.5); X.push(ex - x, ey - y, ez - z); Q.push(s, i / ROWS, r * 0.5 + 3); }
      for (let i = 0; i < ROWS; i++) { const q = base + i * 2; I.push(q, q + 1, q + 2, q + 2, q + 1, q + 3); }
    }
    const g = this.geometry = new THREE.BufferGeometry(), set = (k, a) => g.setAttribute(k, new THREE.Float32BufferAttribute(a, 3)); set('position', A); set('axis', X); set('quad', Q); g.setIndex(I);
    this.material = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { ...u, uBeam: { value: new THREE.Vector3(...colour) } },
      vertexShader: /* glsl */`attribute vec3 axis, quad; varying vec4 vQ; varying vec3 vRel;
void main() { float t = quad.y, w = 0.45 + quad.z * t; vec3 p = position + axis * t - cameraPosition, a = normalize( axis ), s = cross( a, normalize( p ) ); float l = length( s ); // seen along its axis it has no width: it fades out before
  vRel = p + s / max( l, 1e-3 ) * quad.x * w; vQ = vec4( quad.x * w, w, t, smoothstep( 0.12, 0.5, l ) ); gl_Position = projectionMatrix * viewMatrix * vec4( cameraPosition + vRel, 1.0 ); }`,
      fragmentShader: /* glsl */`varying vec4 vQ; varying vec3 vRel; uniform vec3 uBeam;
${AERIAL_PARS}
void main() {
  float d = length( vRel ), q = vQ.x / vQ.y, t = vQ.z, k = pow( max( 1.0 - q * q, 0.0 ), 1.7 ) * vQ.w * ( 1.0 - smoothstep( 0.25, 1.0, t ) ) / ( 1.0 + 9.0 * t );
  k *= exp( - uVeil.x * d ) * smoothstep( 420.0, 200.0, d ) * smoothstep( 1.0, 10.0, d ) * ( 0.75 + 0.35 * veilBank( cameraPosition + vRel ) ); if ( k < 0.001 ) discard;
  gl_FragColor = vec4( uBeam * k, 1.0 );
}` });
    this.mesh = new THREE.Mesh(g, this.material); this.mesh.renderOrder = 1100; this.mesh.frustumCulled = false;
  }
  dispose() { this.geometry.dispose(); this.material.dispose(); }
}
