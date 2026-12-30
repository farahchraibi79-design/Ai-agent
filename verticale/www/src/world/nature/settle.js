/**
 * The snow around whatever stands in it: the well under a tree with the lumps its boughs have dropped, the collar pushed up by a post, the trampled
 * ground around people. A disc laid on the terrain that MULTIPLIES what is already drawn by (light of the shaped snow / light of the flat snow), so
 * that it always has the exact colour of the snow beside it: sun, shade, night, fog. Nothing is left of it at its rim.
 *   settleDisc()                                   geometry of one disc (unit radius)
 *   settleMaterial(ctx, uniforms, 'forest')        one disc per instance of a Scatter (SCATTER_PARS), sizes from uReach / uTrunk
 *   new Settled(ctx, [{x, z, r, core, heap, lumps, prints, shade, long, yaw}])   fixed list, see add()
 */
import * as THREE from 'three';
import { SCATTER_PARS } from './scatter.js';
import { HEIGHT_PARS } from '../terrain/height.glsl.js';

export function settleDisc(sectors = 14, rings = [0, 0.16, 0.34, 0.6, 1]) {
  const P = [], I = [], n = sectors; rings.forEach((r) => { for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2; P.push(Math.cos(a) * r, 0, Math.sin(a) * r); } });
  for (let j = 1; j < rings.length; j++) for (let k = 0; k < n; k++) { const a = (j - 1) * n + k, b = (j - 1) * n + ((k + 1) % n), c = a + n, d = b + n; if (j > 1) I.push(a, b, c); I.push(b, d, c); }
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6); return g;
}

const VERT = (kind) => /* glsl */`
${kind === 'list' ? 'attribute vec4 aA, aB, aC;' : `${SCATTER_PARS}\nuniform float uReach[ 8 ], uTrunk[ 8 ], uLong[ 8 ]; uniform float uLodScale, uRange;`}
${HEIGHT_PARS}
varying vec2 vQ; varying vec3 vG; flat varying vec4 vS, vT; // vS = radius, radius of the thing, heap (+) or well (-) m, lumps m; vT = occlusion at the foot, seed, footprints m, weight
void settlePoint( out vec3 p ) {
  vec2 c, d = position.xz, axis = vec2( 1.0, 0.0 ); float stretch = 1.0;
${kind === 'list' ? `
  c = aA.xy; vS = vec4( aA.zw, aB.xy ); vT = vec4( aB.z, fract( dot( c, vec2( 0.371, 0.713 ) ) ), aB.w, 1.0 - smoothstep( aC.w * 0.7, aC.w, distance( vec3( c.x, aC.z, c.y ), cameraPosition ) ) );
  stretch = aC.x; axis = vec2( cos( aC.y ), sin( aC.y ) );` : `
  fetchInstance(); int v = int( iB.y ); c = iA.xz; stretch = uLong[ v ]; axis = vec2( cos( iB.x ), - sin( iB.x ) ); float R = clamp( uReach[ v ] * iA.w, 0.6, 2.7 ); vS = vec4( R, uTrunk[ v ] * iA.w * 1.25, - 0.13 * R, 0.022 );
  vT = vec4( 0.8, fract( iB.y * 13.0 ), 0.0, 1.0 - smoothstep( 0.72, 1.0, distance( iA.xyz, cameraPosition ) * uLodScale / uRange ) );`}
  vQ = d * vS.x; d = vQ; d += axis * dot( d, axis ) * ( stretch - 1.0 ); c += d; float e = 0.35, h = terrainHeight( c );
  vG = vec3( h - terrainHeight( c + vec2( e, 0.0 ) ), e, h - terrainHeight( c + vec2( 0.0, e ) ) ); p = vec3( c.x, h, c.y ); if ( vT.w <= 0.0 ) p = cameraPosition - vec3( 0.0, 50.0, 0.0 );
}`;

const FRAG = /* glsl */`
varying vec2 vQ; varying vec3 vG; flat varying vec4 vS, vT;
float sh( vec2 p ) { p = fract( p * vec2( 0.1031, 0.1030 ) ); p += dot( p, p.yx + 33.33 ); return fract( ( p.x + p.y ) * p.x ); }
float sn( vec2 p ) { vec2 i = floor( p ), f = p - i; f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( sh( i ), sh( i + vec2( 1, 0 ) ), f.x ), mix( sh( i + vec2( 0, 1 ) ), sh( i + vec2( 1, 1 ) ), f.x ), f.y ); }
/** Height of the settled snow above the plain ground, metres. */
float relief( vec2 q, float fine ) {
  float r = length( q ), k = r / vS.x, rim = 1.0 - smoothstep( 0.55, 0.98, k ), d = max( r - vS.y, 0.0 ); vec2 o = q + vT.y * 61.0;
  float s = vS.z < 0.0 ? 0.30 * vS.x : 0.5 * ( vS.x - vS.y ) * 0.6, h = vS.z * exp( - d * d / ( s * s ) ) * ( 0.75 + 0.5 * sn( q * 1.6 / vS.x + vT.y * 9.0 ) );
  if ( vS.z < 0.0 ) h -= vS.z * 0.45 * exp( - pow( ( k - 0.62 ) / 0.17, 2.0 ) ) * ( 0.4 + sn( q * 2.3 + vT.y * 17.0 ) );            // what slid off the boughs lies in a ring
  if ( vS.w > 0.0 ) { float a = sn( o * 5.3 ), b = sn( o * 13.0 + 7.0 ); h += vS.w * rim * ( smoothstep( 0.45, 0.95, a ) * 1.5 + ( b - 0.5 ) * 0.7 * fine - smoothstep( 0.62, 0.9, sn( o * 8.1 + 31.0 ) ) * 0.9 ); } // clods, pits
#ifdef PRINTS
  if ( vT.z > 0.0 ) { vec2 g = o / 0.34, c0 = floor( g - 0.5 ); float w = 0.0;
    for ( int j = 0; j < 4; j ++ ) { vec2 c = c0 + vec2( j & 1, j >> 1 ); float t = sh( c ), u = sh( c + 57.0 ); if ( t < 0.12 ) continue; float an = ( u - 0.5 ) * 2.4 + vT.y * 6.28; vec2 m = g - c - 0.25 - 0.5 * vec2( u, t ), e = vec2( cos( an ) * m.x + sin( an ) * m.y, cos( an ) * m.y - sin( an ) * m.x ) / vec2( 0.17, 0.44 );
      w = max( w, ( 1.0 - smoothstep( 0.25, 1.10, length( e ) ) ) * ( 0.55 + 0.45 * t ) ); }
    h -= vT.z * 0.65 * w * rim * fine; }
#endif
  return h;
}`;
const COLOR = /* glsl */`
  float px = max( length( dFdx( vQ ) ), length( dFdy( vQ ) ) ), fine = 1.0 - smoothstep( 0.03, 0.12, px ), e = max( 0.012, px * 0.7 ), r = length( vQ ), k = r / vS.x; if ( k >= 1.0 ) discard;
  float h = relief( vQ, fine ); vec2 g = ( vec2( relief( vQ + vec2( e, 0.0 ), fine ), relief( vQ + vec2( 0.0, e ), fine ) ) - h ) / e; g *= 1.0 / ( 1.0 + 0.5 * length( g ) );
  vec3 G = vG / vG.y, N0 = normalize( G ), N = normalize( G - vec3( g.x, 0.0, g.y ) ), side = normalize( vec3( uSunDir.x, 0.3, uSunDir.z ) );
  float edge = ( 1.0 - smoothstep( 0.62, 1.0, k ) ) * vT.w, d = max( r - vS.y, 0.0 ), occ = 1.0 - vT.x * ( 0.60 * exp( - d / ( 0.10 + 0.18 * vS.x ) ) + 0.40 * exp( - d / 0.05 ) );
  occ *= 1.0 - clamp( - h * 1.4, 0.0, 0.35 ) - clamp( - h * 3.0, 0.0, 0.1 ); occ = occ / ( 1.0 - ( 1.0 - occ ) * 0.45 );                                                  // light goes round in white hollows
  float vis = keyVisibility( vAerial, N0 ), n0 = max( dot( N0, uSunDir ), 0.0 ), n1 = mix( max( dot( N, uSunDir ) + 0.02, 0.0 ), n0, 0.4 ); // light bleeds through small lumps
  vec3 amb = uSkyColor, sun = uSunColor * RECIPROCAL_PI * vis, air = uFogColor * ( exp( length( vAerial ) * ( uFogDensity + uVeil.x ) ) - 1.0 );
  vec3 a = amb * ( 0.84 + 0.46 * dot( N0, side ) ) + sun * n0 + air, b = amb * ( 0.84 + 0.46 * dot( N, side ) ) * occ + sun * n1 * mix( occ, 1.0, 0.55 ) + air;
  vec3 f = b / max( a, vec3( 1e-4 ) ); f = mix( vec3( dot( f, vec3( 0.25, 0.6, 0.15 ) ) ), f, 0.4 );                                       // the bounce of the snow around makes shade less blue than the sky
  diffuseColor = vec4( mix( vec3( 1.0 ), clamp( f, 0.0, 1.8 ), edge ), 1.0 );`;

/** kind: 'forest' (instances of a Scatter) or 'list' (instanced attributes, with footprints). */
export function settleMaterial(ctx, uniforms, kind) {
  const m = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
  if (kind === 'list') m.defines = { ...m.defines, PRINTS: 1 };
  return ctx.materials.patch(m, { key: `settle-${kind}`, uniforms: { ...ctx.terrain.heightUniforms, ...uniforms }, vertexPars: VERT(kind), fragmentPars: FRAG,
    vertex: (s) => s.replace('#include <begin_vertex>', 'vec3 transformed; settlePoint( transformed );').replace('#include <project_vertex>', `vec4 mvPosition = viewMatrix * vec4( transformed, 1.0 ); gl_Position = projectionMatrix * mvPosition;
      { float d = length( mvPosition.xyz ); vec4 q = projectionMatrix * vec4( mvPosition.xyz * ( 1.0 - 0.004 - 0.0004 * d - 0.015 / max( d, 1.0 ) ), 1.0 ); gl_Position.z = q.z / q.w * gl_Position.w; }   // in front of whatever level of detail the ground has`),
    fragment: (s) => s.replace('#include <map_fragment>', COLOR).replace('#include <fog_fragment>', '') });
}

/** Fixed list of discs. */
export class Settled {
  constructor(ctx) { this.ctx = ctx; this.list = []; }
  /**
   * r: radius of the disc, core: radius of the thing, heap: snow pushed up against it (+) or melted / blown away (-), lumps, prints: footprints, all in metres; shade: darkness at the foot;
   * long, yaw: stretched `long` times along the direction yaw (radians from +x towards +z); far: seen up to this distance.
   */
  add(x, y, z, { r = 0.5, core = 0.06, heap = 0.05, lumps = 0.008, prints = 0, shade = 0.75, long = 1, yaw = 0, far = 45 } = {}) { this.list.push([x, z, r, core, heap, lumps, shade, prints, long, yaw, y, far]); return this; }
  build(parent, material) {
    const n = this.list.length; if (!n) return this; const g = settleDisc(12, [0, 0.3, 0.62, 1]), A = [0, 1, 2].map(() => new Float32Array(n * 4)); this.list.forEach((d, i) => A.forEach((a, k) => a.set(d.slice(k * 4, k * 4 + 4), i * 4)));
    A.forEach((a, k) => g.setAttribute(`a${'ABC'[k]}`, new THREE.InstancedBufferAttribute(a, 4))); g.instanceCount = n; this.mesh = new THREE.Mesh(g, material); this.mesh.frustumCulled = false; this.mesh.renderOrder = 1; parent.add(this.mesh); return this;
  }
  dispose() { this.mesh?.removeFromParent(); this.mesh?.geometry.dispose(); }
}
