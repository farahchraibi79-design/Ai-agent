/** Rock shading: object-space normals, tiled grain, snow lying on ledges and drifted around the foot. */
import * as THREE from 'three';
import { SCATTER_PARS } from './scatter.js';

const VERT = /* glsl */`
${SCATTER_PARS}
attribute vec4 aData; uniform vec4 uBand; uniform float uLodScale; uniform float uKindR[ 7 ];
#ifndef ROCK_DEPTH
varying vec3 vYaw; varying vec3 vBase; varying float vFade;
#endif
vec3 rockPoint( out vec3 n ) {
  fetchInstance(); float c = cos( iB.x ), s = sin( iB.x ); vec3 p = position * iA.w; p = vec3( p.x * c + p.z * s, p.y, p.z * c - p.x * s ); n = vec3( normal.x * c + normal.z * s, normal.y, normal.z * c - normal.x * s );
  float sit = smoothstep( 0.45, 0.85, n.y ); p.y += sit * 0.07 * min( iA.w, 1.2 ); // thickness of the snow cap
#ifndef ROCK_DEPTH
  vYaw = vec3( c, s, iB.y ); vBase = vec3( p.y - dot( p.xz, iB.zw ), p.xz );
  float size = max( 0.6, uKindR[ int( iB.y ) ] * iA.w ), d = distance( iA.xyz, cameraPosition ) * uLodScale * 2.2 / size;
  vFade = clamp( ( d - uBand.x ) * uBand.y, 0.0, 1.0 ) * ( 1.0 - clamp( ( d - uBand.z ) * uBand.w, 0.0, 1.0 ) );
#endif
  return iA.xyz + p;
}`;

const FRAG = /* glsl */`
varying vec3 vYaw; varying vec3 vBase; varying float vFade; uniform sampler2D uNrm, uGrain; float rkSnow; vec3 rkN;
float ign( vec2 p ) { return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) ); }`;
const COLOR = /* glsl */`
  if ( ign( gl_FragCoord.xy ) >= vFade ) discard;
  vec4 tx = texture2D( map, vMapUv ); vec3 on = texture2D( uNrm, vMapUv ).xyz * 2.0 - 1.0; vec3 gr = texture2D( uGrain, vMapUv * vec2( 26.0, 13.0 ) ).xyz; vec2 gb = gr.xy * 2.0 - 1.0;
  vec3 ax = abs( on ); on = normalize( on + ( ax.y > max( ax.x, ax.z ) ? vec3( gb.x, 0.0, gb.y ) : ax.x > ax.z ? vec3( 0.0, gb.x, gb.y ) : vec3( gb.x, gb.y, 0.0 ) ) * 0.55 );
  rkN = normalize( vec3( on.x * vYaw.x + on.z * vYaw.y, on.y, on.z * vYaw.x - on.x * vYaw.y ) );
  float ao = clamp( tx.g * 5.5, 0.0, 1.0 ), rough = gr.z - 0.5; vec2 q = vBase.yz * 1.9; float lump = sin( q.x + 1.7 * sin( q.y * 0.8 ) ) * sin( q.y * 1.13 + 1.3 * sin( q.x * 0.7 ) );
  float lying = smoothstep( 0.52, 0.74, rkN.y + rough * 0.30 + lump * 0.06 ), drift = smoothstep( 0.50, 0.12, vBase.x + lump * 0.20 + rough * 0.12 - max( rkN.y, 0.0 ) * 0.30 );
  rkSnow = max( lying, drift ); vec3 stone = tx.rgb * vec3( 1.20, 1.16, 1.11 ) * ( 0.70 + 0.60 * gr.z ) * mix( vec3( 0.86, 0.92, 0.98 ), vec3( 1.14, 1.06, 0.98 ), fract( vYaw.z ) );
  stone *= 1.0 - 0.35 * smoothstep( 0.0, 0.5, rkSnow ) * ( 1.0 - rkSnow );                          // wet dark edge under melting snow
  diffuseColor.rgb = mix( stone, vec3( 0.915, 0.93, 0.95 ), rkSnow );`;
const NORMAL = /* glsl */`
  vec3 rkS = normalize( mix( rkN, normalize( vec3( lump * 0.12, 1.0, rough * 0.2 ) + rkN * 0.8 ), rkSnow * 0.75 ) ); vec3 normal = normalize( ( viewMatrix * vec4( rkS, 0.0 ) ).xyz ), nonPerturbedNormal = normalize( vNormal );`;
const LIGHT = /* glsl */`
void RE_Direct_Rock( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
  float nl = dot( geometryNormal, directLight.direction ); vec3 w = vec3( 0.10, 0.14, 0.20 ) * rkSnow; reflectedLight.directDiffuse += directLight.color * RECIPROCAL_PI * material.diffuseColor * max( ( nl + w ) / ( 1.0 + w ), 0.0 );
  vec3 h = normalize( directLight.direction + geometryViewDir ); reflectedLight.directDiffuse += directLight.color * max( nl, 0.0 ) * pow( max( dot( geometryNormal, h ), 0.0 ), 18.0 ) * 0.035 * ( 1.0 - rkSnow );
}
#undef RE_Direct
#define RE_Direct RE_Direct_Rock
`;

export const rockPatch = (uniforms) => ({
  key: 'rock', uniforms, vertexPars: VERT, fragmentPars: FRAG,
  vertex: (s) => s.replace('#include <beginnormal_vertex>', 'vec3 objectNormal; vec3 rockWorld = rockPoint( objectNormal );').replace('#include <begin_vertex>', 'vec3 transformed = rockWorld;'),
  fragment: (s) => s.replace('#include <lights_lambert_pars_fragment>', `#include <lights_lambert_pars_fragment>\n${LIGHT}`).replace('#include <map_fragment>', COLOR).replace('#include <normal_fragment_begin>', NORMAL).replace('#include <normal_fragment_maps>', '')
    .replace('#include <aomap_fragment>', '{ float o = mix( 0.35 + 0.65 * ao, 1.0, rkSnow * 0.7 ) * smoothstep( -0.9, 0.7, vBase.x + 0.4 ); reflectedLight.indirectDiffuse *= o; }'),
});
export function rockDepthMaterial(uniforms) {
  const m = new THREE.MeshDepthMaterial(); m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms); s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n#define ROCK_DEPTH\n${VERT}`).replace('#include <begin_vertex>', 'vec3 nn; vec3 transformed = rockPoint( nn );').replace('#include <beginnormal_vertex>', ''); s.fragmentShader = 'void main() { gl_FragColor = vec4( 1.0 ); }';
  }; m.customProgramCacheKey = () => 'rock-depth'; return m;
}
