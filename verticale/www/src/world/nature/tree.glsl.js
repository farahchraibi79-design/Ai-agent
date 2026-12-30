/**
 * Shading of the forest, injected in MeshLambertMaterial through materials.patch(): wind, snow shaken off, slope-following foot,
 * needle / snow light response with back-lighting, coverage-preserving alpha, dithered LOD crossfades, octagonal impostors.
 */
import * as THREE from 'three';
import { SCATTER_PARS } from './scatter.js';

/** kind of a vertex, aData.w * 255 / 32: 0 spray seen from above, 1 hanging card, 2 snow lump, 3 trunk */
const COMMON_VERT = /* glsl */`
${SCATTER_PARS}
uniform vec4 uShakes[ 4 ]; uniform vec4 uBand; uniform float uLodScale; uniform vec2 uSized; uniform float uCells[ 8 ];
#ifndef TREE_DEPTH
uniform float uTime; uniform vec3 uWind;
#endif
/** Crossfade weight at this distance; uBand = start and slope of the fade-in, start and slope of the fade-out. uSized: tall trees keep their detail further out (fade-in, fade-out). */
float lodFade( float h ) { vec2 d = distance( iA.xyz, cameraPosition ) * uLodScale * mix( vec2( 1.0 ), vec2( 14.0 / clamp( h, 7.0, 28.0 ) ), uSized ); return clamp( ( d.x - uBand.x ) * uBand.y, 0.0, 1.0 ) * ( 1.0 - clamp( ( d.y - uBand.z ) * uBand.w, 0.0, 1.0 ) ); }
float shaken; // share of the snow that has fallen off
/** Displacement of point p (metres, tree frame already rotated) of an instance. */
vec3 treeSway( vec3 p, float phase, float flex ) {
  float w = length( uWind.xz ), t = uTime; vec2 d = w > 0.01 ? uWind.xz / w : vec2( 1.0, 0.0 ); w = min( w, 14.0 );
  float gust = 0.55 + 0.45 * sin( t * 0.42 - dot( iA.xz, d ) * 0.035 ) + 0.2 * sin( t * 1.1 + iA.x * 0.31 );
  float y = max( p.y, 0.0 ), top = y * y * 0.00016 * w * gust * ( 1.0 + 0.35 * sin( t * 1.25 + iA.x + iA.z ) ); vec3 o = vec3( d.x, 0.0, d.y ) * top;
  float a = phase * 6.2832; o += flex * w * gust * vec3( 0.004 * sin( t * 2.1 + a ) + 0.003 * d.x, 0.006 * sin( t * 1.6 + a * 3.0 ), 0.004 * cos( t * 2.4 + a ) + 0.003 * d.y );
  shaken = 0.0;
  for ( int i = 0; i < 4; i ++ ) {
    vec4 s = uShakes[ i ]; float age = t - s.z; if ( s.w <= 0.0 || age < 0.0 || age > 60.0 || distance( s.xy, iA.xz ) > 0.3 ) continue;
    float k = s.w * exp( - age * 2.1 ); o.xz += vec2( sin( age * 11.0 ), cos( age * 9.0 ) ) * k * y * 0.012; o += flex * k * vec3( 0.10 * sin( age * 23.0 + a ), 0.20 * sin( age * 19.0 + a * 2.0 ), 0.10 * cos( age * 21.0 + a ) );
    shaken = max( shaken, s.w * smoothstep( 0.05, 0.9, age - phase * 0.3 ) );
  }
  return o;
}
vec3 yaw( vec3 v ) { float c = cos( iB.x ), s = sin( iB.x ); return vec3( v.x * c + v.z * s, v.y, v.z * c - v.x * s ); }
float hash1( float n ) { return fract( sin( n ) * 43758.5453 ); }
`;

/** Mesh trees: position and normal in the world. */
const MESH_VERT = /* glsl */`
#ifndef TREE_DEPTH
attribute vec4 aData; varying vec4 vLeaf; varying vec3 vWorldN; varying float vFade; varying vec2 vSnowy;
#else
attribute vec4 aData;
#endif
vec3 treePoint( vec3 q, out vec3 n ) {
  fetchInstance(); float kind = floor( aData.w * 8.0 + 0.5 ), wide = 0.90 + 0.2 * fract( iB.y * 7.0 ); vec3 p = yaw( q * vec3( wide, 1.0, wide ) ) * iA.w; n = yaw( normal );
  p += treeSway( p, aData.y, kind > 2.5 ? 0.0 : aData.z ); if ( kind > 1.5 && kind < 2.5 ) p -= n * ( 0.30 * shaken * iA.w ); // shaken lumps sink through the boughs
#ifndef TREE_DEPTH
  vLeaf = vec4( aData.x, kind, fract( iB.y ), aData.z ); vWorldN = n; vSnowy = vec2( shaken, length( q.xz ) );
  
  vFade = lodFade( uCells[ int( iB.y ) ] * iA.w ); vFade = clamp( ( vFade - aData.y * 0.75 ) * 4.0, 0.0, 1.0 ); // bough after bough: few are half there at any time
#endif
  return iA.xyz + p;
}`;

/** Impostors: a trapezoid turned to the viewer (or to the light when casting). position.xy = corner, x -.5...5, y 0..1 */
const CARD_VERT = /* glsl */`
uniform vec3 uToView;
#ifndef TREE_DEPTH
varying vec3 vRight; varying vec3 vUpv; varying float vFade; varying float vTint;
#endif
varying vec2 vCell; varying vec4 vFrame; // vFrame = azimuth index, fraction, row, elevation blend
vec3 cardPoint( out vec3 n, out vec3 side ) {
  fetchInstance(); float row = floor( iB.y ), tint = fract( iB.y ), H = uCells[ int( row ) ] * iA.w, wide = 0.90 + 0.2 * fract( iB.y * 7.0 );
#ifdef TREE_DEPTH
  vec3 v = uToView;
#else
  vec3 v = normalize( cameraPosition - iA.xyz - vec3( 0.0, H * 0.5, 0.0 ) );
#endif
  float hl = max( length( v.xz ), 1e-3 ), el = atan( v.y, hl ); vec2 h = v.xz / hl; el = clamp( el, -0.2, 0.9 );
  vec3 right = vec3( h.y, 0.0, - h.x ), up = vec3( - h.x * sin( el ), cos( el ), - h.y * sin( el ) );
  float az = ( iB.x - atan( h.x, h.y ) ) / 0.78539816; az = mod( az, 8.0 );
  vCell = vec2( position.x + 0.5, 1.0 - position.y ); vFrame = vec4( floor( az ), smoothstep( 0.32, 0.68, fract( az ) ), row, smoothstep( 0.30, 0.52, el ) );
  vec3 p = right * ( position.x * H * 0.5 * wide ) + up * ( ( position.y - 0.5 ) * H ) + vec3( 0.0, H * 0.5, 0.0 );
#ifndef TREE_DEPTH
  p += treeSway( vec3( 0.0, position.y * H, 0.0 ), 0.0, 0.0 ); vRight = right; vUpv = up; vTint = tint; vFade = lodFade( H );
#endif
  n = v; side = v * ( H * 0.12 ); return iA.xyz + p;
}`;

const ALPHA_PARS = /* glsl */`
/**
 * Alpha -> coverage. Up close: crisp one-pixel edges around 0.5. Far away the mip average already is the coverage, so it goes to the
 * samples untouched (alpha to coverage). Without MSAA a plain test at 0.5: it keeps the cover of these pictures within 5 % down to the fourth mip and is lifted
 * beyond. No dither: it left single black and white pixels around every crown. The levels of detail change bough by bough instead (see vFade).
 */
float ign( vec2 p ) { return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) ); }
float leafCoverage( float a, vec2 gx, vec2 gy, float fade ) {
  vec2 size = vec2( textureSize( map, 0 ) ), px = max( gx * gx, gy * gy ) * size * size; float mip = max( 0.0, 0.5 * log2( max( px.x, px.y ) + 1e-6 ) );
#ifdef ALPHA_TO_COVERAGE
  float c = mix( clamp( ( a - 0.5 ) / clamp( fwidth( a ), 1e-3, 1.0 ) + 0.5, 0.0, 1.0 ), min( a * 1.12, 1.0 ), clamp( mip * 0.7 - 0.35, 0.0, 1.0 ) ) * fade * smoothstep( 0.02, 0.10, a ); // nothing where the picture is empty
  return c + ( ign( gl_FragCoord.xy ) - 0.5 ) * 0.25 * step( 0.02, c ) * ( 1.0 - c ); // four samples cannot hold a thin twig: round at random
#else
  return step( 0.5, a * ( 1.0 + 0.07 * max( mip - 2.0, 0.0 ) ) ) * step( 0.5, fade );
#endif
}
`;

const LIGHT = /* glsl */`
struct Leaf { vec3 n; float snow; float thin; float ao; vec3 v; } leaf;
void RE_Direct_Tree( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
  vec3 L = normalize( ( vec4( directLight.direction, 0.0 ) * viewMatrix ).xyz ); float nl = dot( leaf.n, L ), toward = max( dot( leaf.v, L ), 0.0 );
  // snow: wrapped by scattering in the first centimetres; needles: rough, partly see-through
  vec3 wrap = mix( vec3( 0.10 ), vec3( 0.16, 0.20, 0.27 ), leaf.snow ); vec3 front = max( ( nl + wrap ) / ( 1.0 + wrap ), 0.0 ); front *= mix( 0.92, mix( 0.96, 1.06, smoothstep( 15.0, 60.0, length( vAerial ) ) ), leaf.snow ); // near boughs: no whiter than the snow on the ground
  float through = leaf.thin * ( max( - nl, 0.0 ) * 0.55 + toward * toward * toward * toward * 1.5 );
  vec3 glow = mix( vec3( 1.15, 1.2, 0.72 ) , vec3( 0.50, 0.55, 0.62 ), leaf.snow );
  reflectedLight.directDiffuse += directLight.color * RECIPROCAL_PI * material.diffuseColor * ( front * mix( leaf.ao, 1.0, 0.45 ) + glow * through );
}
#undef RE_Direct
#define RE_Direct RE_Direct_Tree
`;
const AMBIENT = /* glsl */`
  { float o = leaf.ao; reflectedLight.indirectDiffuse *= mix( vec3( o ), o / ( 1.0 - ( 1.0 - o ) * material.diffuseColor * 0.9 ), leaf.snow ); }`;

const MESH_FRAG = /* glsl */`
varying vec4 vLeaf; varying vec3 vWorldN; varying float vFade; varying vec2 vSnowy; uniform sampler2D uNrm;`;
const MESH_COLOR = /* glsl */`
  vec4 tx = texture2D( map, vMapUv ), nx = texture2D( uNrm, vMapUv ); vec2 gx = dFdx( vMapUv ), gy = dFdy( vMapUv ); float kind = floor( vLeaf.y + 0.5 ), occ = clamp( vLeaf.x, 0.0, 1.0 ); // samples outside the triangle extrapolate
  float away = length( vAerial ), seen = 1.0; // boughs brushing the lens dissolve; so do cards seen edge-on, whose picture would be smeared into streaks (others cross them)
  if ( kind < 2.5 ) { seen = smoothstep( 0.7, 1.4, away ); if ( kind < 1.5 ) { vec3 flat_ = cross( dFdx( vAerial ), dFdy( vAerial ) ); seen *= mix( smoothstep( 0.10, 0.34, abs( dot( flat_, vAerial ) ) / max( length( flat_ ) * away, 1e-12 ) ), 1.0, smoothstep( 12.0, 30.0, away ) ); } }
  float cover = leafCoverage( tx.a, gx, gy, vFade * seen ); if ( cover < 0.06 ) discard; diffuseColor.a = cover;
  float snow = nx.b, back = gl_FrontFacing ? 0.0 : 1.0; vec3 alb = tx.rgb;
  float gone = max( kind < 1.5 ? vSnowy.x * 0.85 : 0.0, kind < 0.5 ? back * 0.92 : 0.0 ); alb = mix( alb, vec3( 0.026, 0.034, 0.022 ), snow * gone ); snow *= 1.0 - gone;
  alb *= mix( mix( vec3( 0.80, 0.86, 0.90 ), vec3( 1.16, 1.12, 1.0 ), clamp( vLeaf.z, 0.0, 1.0 ) ), vec3( 1.0 ), snow );
  diffuseColor.rgb = alb;`;
/** World normal bent by the atlas: tangent frame from screen derivatives of the position. */
const MESH_NORMAL = /* glsl */`
  vec3 N = normalize( vWorldN ); if ( kind < 0.5 && ! gl_FrontFacing ) N = - N; vec3 nonPerturbedNormal = normalize( ( viewMatrix * vec4( N, 0.0 ) ).xyz );
  { vec3 q0 = dFdx( vAerial ), q1 = dFdy( vAerial ); vec3 T = q0 * gy.y - q1 * gx.y, B = q1 * gx.x - q0 * gy.x; float det = gx.x * gy.y - gx.y * gy.x, m = max( dot( T, T ), dot( B, B ) );
    vec2 b = nx.xy * 2.0 - 1.0; b.y = - b.y; if ( m > 1e-18 ) N = normalize( N + ( T * b.x + B * b.y ) * ( inversesqrt( m ) * sign( det ) * ( kind > 2.5 ? 1.1 : 0.75 ) ) ); }
  vec3 normal = normalize( ( viewMatrix * vec4( N, 0.0 ) ).xyz );
  leaf = Leaf( N, snow, kind > 2.5 ? 0.0 : kind > 1.5 ? 0.18 : 0.36, occ, normalize( vAerial ) );`;

const CARD_FRAG = /* glsl */`
varying vec3 vRight; varying vec3 vUpv; varying float vFade; varying float vTint; varying vec2 vCell; varying vec4 vFrame; uniform sampler2D uNrm;`;
/** One view of the atlas, premultiplied, weighted by the crossfade. */
const CARD_FETCH = /* glsl */`
void card( float q, float e, float w, vec2 gx, vec2 gy, inout vec4 c, inout vec4 n ) {
  if ( w < 0.02 ) return; vec2 uv = ( vec2( mod( q, 8.0 ) + e * 8.0, vFrame.z ) + clamp( vCell, 0.004, 0.996 ) ) * vec2( 0.0625, 0.125 ); vec4 t = textureGrad( map, uv, gx, gy ), k = textureGrad( uNrm, uv, gx, gy );
  c += vec4( t.rgb * t.a, t.a ) * w; n += k * t.a * w;
}`;
const CARD_COLOR = /* glsl */`
  vec2 gx = dFdx( vCell ) * vec2( 0.0625, 0.125 ), gy = dFdy( vCell ) * vec2( 0.0625, 0.125 ); vec4 tx = vec4( 0.0 ), nx = vec4( 0.0 );
  card( vFrame.x, 0.0, ( 1.0 - vFrame.y ) * ( 1.0 - vFrame.w ), gx, gy, tx, nx ); card( vFrame.x + 1.0, 0.0, vFrame.y * ( 1.0 - vFrame.w ), gx, gy, tx, nx ); card( vFrame.x, 1.0, ( 1.0 - vFrame.y ) * vFrame.w, gx, gy, tx, nx ); card( vFrame.x + 1.0, 1.0, vFrame.y * vFrame.w, gx, gy, tx, nx );
  float cover = leafCoverage( tx.a, gx, gy, vFade ); if ( cover < 0.06 || tx.a < 0.02 ) discard; diffuseColor.a = cover; tx.rgb /= tx.a; nx /= tx.a; float snow = nx.b;
  diffuseColor.rgb = tx.rgb * mix( mix( vec3( 0.80, 0.86, 0.90 ), vec3( 1.16, 1.12, 1.0 ), vTint ), vec3( 1.0 ), snow ) * mix( 0.84, 1.0, snow * snow );`;
const CARD_NORMAL = /* glsl */`
  vec3 b = vec3( nx.xy * 2.0 - 1.0, 0.0 ); b.z = sqrt( max( 0.0, 1.0 - dot( b.xy, b.xy ) ) ); vec3 F = normalize( cross( vRight, vUpv ) ), N = normalize( vRight * b.x + vUpv * b.y + F * b.z );
  vec3 normal = normalize( ( viewMatrix * vec4( N, 0.0 ) ).xyz ), nonPerturbedNormal = normalize( ( viewMatrix * vec4( F, 0.0 ) ).xyz ); leaf = Leaf( N, snow, 0.34, 0.72, normalize( vAerial ) );`;

const fragment = (color, normal, bias, extra = '') => (s) => s
  .replace('#include <map_pars_fragment>', `#include <map_pars_fragment>\n${ALPHA_PARS}${extra}`)
  .replace('#include <lights_lambert_pars_fragment>', `#include <lights_lambert_pars_fragment>\n${LIGHT}`)
  .replace('#include <map_fragment>', color).replace('#include <alphatest_fragment>', '')
  .replace('#include <normal_fragment_begin>', normal).replace('#include <normal_fragment_maps>', '')
  .replace('#include <aomap_fragment>', AMBIENT)
  .replace('#include <lights_fragment_begin>', bias ? THREE.ShaderChunk.lights_fragment_begin.replace('keyVisibility( vAerial,', `keyVisibility( vAerial + ${bias},`) : '#include <lights_fragment_begin>');

/** Options for materials.patch(). One program serves every mesh level. */
export const meshPatch = (uniforms) => ({
  key: 'tree-mesh', uniforms, vertexPars: `${COMMON_VERT}\n${MESH_VERT}`, fragmentPars: MESH_FRAG,
  vertex: (s) => s.replace('#include <beginnormal_vertex>', 'vec3 objectNormal; vec3 treeWorld = treePoint( position, objectNormal );').replace('#include <begin_vertex>', 'vec3 transformed = treeWorld;'),
  fragment: fragment(MESH_COLOR, MESH_NORMAL, null),
});
export const cardPatch = (uniforms) => ({
  key: 'tree-card', uniforms, vertexPars: `${COMMON_VERT}\n${CARD_VERT}`, fragmentPars: CARD_FRAG,
  vertex: (s) => s.replace('#include <beginnormal_vertex>', 'vec3 objectNormal, treeSide; vec3 treeWorld = cardPoint( objectNormal, treeSide );').replace('#include <begin_vertex>', 'vec3 transformed = treeWorld;')
    .replace('#include <project_vertex>', '#include <project_vertex>\n{ vec4 c = projectionMatrix * ( modelViewMatrix * vec4( transformed + treeSide, 1.0 ) ); gl_Position.z = c.z / c.w * gl_Position.w; }'), // drawn as if in front of the crown: slopes do not cut the lower boughs
  fragment: fragment(CARD_COLOR, CARD_NORMAL, 'uSunDir * 1.6', CARD_FETCH),
});

/** Depth materials for the shadow cascades. */
export function depthMaterial(ctx, card, uniforms) {
  const m = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uTime: ctx.u.uTime, uWind: ctx.u.uWind }, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n#define TREE_DEPTH\nuniform float uTime; uniform vec3 uWind;\n${COMMON_VERT}\n${card ? CARD_VERT : MESH_VERT}`)
      .replace('#include <begin_vertex>', card ? 'vec3 nn, ss; vec3 transformed = cardPoint( nn, ss );' : 'vec3 nn; vec3 transformed = treePoint( position, nn );').replace('#include <beginnormal_vertex>', '');
    if (!card) s.vertexShader = s.vertexShader.replace('attribute vec4 aData;\n#endif', 'attribute vec4 aData;\n#define normal vec3( 0.0, 1.0, 0.0 )\n#endif');
    s.fragmentShader = card ? `uniform sampler2D map; varying vec2 vCell; varying vec4 vFrame;
      void main() { vec2 k = vec2( 0.0625, 0.125 ), uv = ( vec2( mod( vFrame.x + step( 0.5, vFrame.y ), 8.0 ) + step( 0.5, vFrame.w ) * 8.0, vFrame.z ) + clamp( vCell, 0.004, 0.996 ) ) * k; if ( textureGrad( map, uv, dFdx( vCell ) * k, dFdy( vCell ) * k ).a < 0.45 ) discard; gl_FragColor = vec4( 1.0 ); }`
      : `uniform sampler2D map; varying vec2 vMapUv; void main() { if ( texture2D( map, vMapUv ).a < 0.45 ) discard; gl_FragColor = vec4( 1.0 ); }`;
  };
  m.customProgramCacheKey = () => `tree-depth-${card}`; return m;
}
