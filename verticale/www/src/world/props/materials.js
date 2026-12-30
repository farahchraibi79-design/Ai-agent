/** Materials of the props. All of them go through ctx.materials.patch (shared light, fog and shadow cascades). */
import * as THREE from 'three';

/** Rotating beacons, driven by props.js. */
export const BLINK = { value: 1 };
/** Emission of each id in tools/props/mesh.py EMIT, as a function of the time of day. */
const VPARS = /* glsl */`
attribute vec4 aTint; attribute vec4 aMat; varying vec4 vTint; varying vec2 vTuv; flat varying vec4 vSurf;`;
const FPARS = /* glsl */`
uniform highp sampler2DArray uAlbedo; uniform highp sampler2DArray uSurface; uniform vec4 uGlow; uniform float uBlink;
varying vec4 vTint; varying vec2 vTuv; flat varying vec4 vSurf;
mat3 propTBN( vec3 eye, vec3 n, vec2 st ) {
  vec3 q0 = dFdx( eye ), q1 = dFdy( eye ); vec2 s0 = dFdx( st ), s1 = dFdy( st ); vec3 q1p = cross( q1, n ), q0p = cross( n, q0 );
  vec3 T = q1p * s0.x + q0p * s1.x, B = q1p * s0.y + q0p * s1.y; float d = max( dot( T, T ), dot( B, B ) ), k = d == 0.0 ? 0.0 : inversesqrt( d ); return mat3( T * k, B * k, n );
}`;

/** The one opaque PBR material used by every solid prop: a texture array indexed per vertex, tint, AO and emission. */
export function solidMaterial(ctx, tex, glow, opt = {}) {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, side: opt.side ?? THREE.FrontSide });
  return ctx.materials.patch(m, {
    key: `props-solid${opt.key ?? ''}`, uniforms: { uAlbedo: { value: tex.albedo }, uSurface: { value: tex.surface }, uGlow: glow, uBlink: BLINK, ...opt.uniforms },
    vertexPars: VPARS + (opt.vertexPars ?? ''),
    vertex: (s) => (opt.vertex ?? ((x) => x))(s.replace('#include <uv_vertex>', `#include <uv_vertex>
      vTuv = vec2( uv.x, - uv.y ); vTint = vec4( aTint.rgb * aTint.rgb, aTint.a ); vSurf = vec4( mod( aMat.x, 64.0 ) + 0.5, aMat.y / 127.0, aMat.z / 255.0, floor( aMat.w / 8.0 + 0.5 ) ); if ( vSurf.w > 7.5 ) vSurf.w = 0.0;`)
      .replace('#include <color_vertex>', `#include <color_vertex>
      #if defined( USE_COLOR_ALPHA ) || defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR ) || defined( USE_BATCHING_COLOR )
        if ( aMat.x > 63.0 ) vTint.rgb *= vColor.rgb;
      #endif`).replace('#include <batching_vertex>', `#include <batching_vertex>
      #ifdef USE_BATCHING_COLOR
        if ( aMat.x > 63.0 ) vTint.rgb *= getBatchingColor( getIndirectIndex( gl_DrawID ) ).rgb;
      #endif`)),
    fragmentPars: FPARS + (opt.fragmentPars ?? ''),
    fragment: (s) => s.replace('#include <map_fragment>', `vec4 pTint = max( vTint, 0.0 );   // samples outside the triangle extrapolate
      vec3 pUv = vec3( vTuv, floor( vSurf.x ) ); vec3 pTex = texture( uAlbedo, pUv ).rgb; vec3 pSurf = texture( uSurface, pUv ).rgb; diffuseColor.rgb = pTex * pTint.rgb * ( vSurf.w > 0.5 && vSurf.w < 1.5 ? 0.3 : 1.0 );\n${opt.colour ?? ''}`)
      .replace('#include <color_fragment>', '')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp( vSurf.y * pSurf.b, 0.045, 1.0 );')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf.z;')
      .replace('#include <normal_fragment_maps>', `{ vec3 pn; pn.xy = pSurf.xy * 2.0 - 1.0; pn.z = sqrt( max( 0.05, 1.0 - dot( pn.xy, pn.xy ) ) ); normal = normalize( propTBN( - vViewPosition, normal, vec2( vTuv.x, - vTuv.y ) ) * pn ); }`)
      .replace('#include <emissivemap_fragment>', `{ float e = vSurf.w;
        if ( e > 0.5 ) { if ( e < 1.5 ) totalEmissiveRadiance += pTex * pTex * vec3( 1.0, 0.72, 0.42 ) * uGlow.x; else if ( e < 2.5 ) totalEmissiveRadiance += pTint.rgb * uGlow.y;
        else if ( e < 3.5 ) totalEmissiveRadiance += vec3( 1.0, 0.03, 0.01 ) * uGlow.z; else if ( e < 4.5 ) totalEmissiveRadiance += vec3( 1.0, 0.35, 0.02 ) * uGlow.z * uBlink;
        else if ( e < 5.5 ) totalEmissiveRadiance += pTint.rgb * 0.5; else totalEmissiveRadiance += pTint.rgb * uGlow.w; } }`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        reflectedLight.indirectDiffuse *= pTint.a; reflectedLight.indirectSpecular *= pTint.a * pTint.a; reflectedLight.directDiffuse *= 0.55 + 0.45 * pTint.a;`),
  });
}

/** x: windows, y: lamps, z: signal lights, w: displays */
export function glowLevels(time) { return new THREE.Vector4(...({ night: [2.4, 9, 6, 1.2], sunset: [1.3, 4, 4, 1.5], morning: [0.35, 1.6, 3, 2.2] }[time] ?? [0.12, 1.1, 2.5, 2.4])); }

/**
 * Crowd, staff and passengers: the solid material + a two-pose animation and clothes picked per person.
 * Batch colour: rgb >= 0 forces the jacket colour (uniforms of the staff), negative = random; w = animation speed (rad/s).
 */
export const CHEER = { value: 0.35 };
const lin = (h) => { const c = new THREE.Color(h); return `vec3(${c.r.toFixed(4)},${c.g.toFixed(4)},${c.b.toFixed(4)})`; };
const arr = (name, list) => `const vec3 ${name}[${list.length}] = vec3[${list.length}](${list.map(lin).join(',')});\n`;
const PEOPLE = arr('JACKET', ['#15171b', '#1b2a47', '#8f1d24', '#2b2f36', '#d2cfc8', '#234a6b', '#1d2024', '#b06f24', '#26352f', '#3a4048', '#5a2436', '#2f6d92', '#20242c', '#58603a', '#a63a22', '#1f4f4a']) + arr('PANTS', ['#15171b', '#1d2634', '#3a3d42', '#24303a', '#5b5348', '#101822'])
  + arr('HAT', ['#c1272d', '#e7e3da', '#1c2a44', '#2a2c30', '#d9a62e', '#5f7f8f', '#7a2f3a', '#f0efe9']) + arr('SKIN', ['#d39c7c', '#b97e5e', '#7d4e36', '#dcab8d']) + arr('FLAG', ['#12337a', '#f4f4f2', '#c8172c', '#117a45', '#f4f4f2', '#c8172c', '#cc1626', '#f4f4f2', '#cc1626']);
/** A jacket is cut from pieces: a yoke in another colour, or the seams of a down jacket, and a zip. vBody = place on the body (m), vCloth = 0 not a jacket, else a number per person + 1; vSecond = the other colour. */
const CUT = /* glsl */`
      float py = fwidth( vBody.y ), ps = fwidth( vBody.x );
      if ( vCloth > 0.5 ) { float style = fract( vCloth * 0.38196601 ), near = 1.0 - smoothstep( 0.012, 0.035, py );
        if ( style < 0.36 ) diffuseColor.rgb = mix( diffuseColor.rgb, pTex * vSecond, smoothstep( - py, py + 1e-4, vBody.y - 1.27 + 0.3 * abs( vBody.x ) ) );
        else if ( style < 0.80 ) { float q = abs( fract( vBody.y / 0.078 + 0.10 * sin( vBody.x * 16.0 ) ) - 0.5 ) * 2.0; diffuseColor.rgb *= 1.0 + near * ( 0.10 - 0.55 * smoothstep( 0.62, 1.0, q ) ); }
        if ( vBody.z < 0.0 ) diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.012 ), 0.8 * ( 1.0 - smoothstep( 0.007, 0.010 + ps, abs( vBody.x ) ) ) * min( 1.0, 0.014 / max( ps, 1e-4 ) ) * step( vBody.y, 1.50 ) ); }`;
export function peopleMaterial(ctx, tex, glow, home) {
  return solidMaterial(ctx, tex, glow, {
    key: '-people', uniforms: { uCheer: CHEER, uHome: { value: home } }, colour: CUT, fragmentPars: 'varying vec3 vBody; flat varying vec3 vSecond; flat varying float vCloth;',
    vertexPars: `attribute vec3 aPose; uniform float uCheer, uHome, uTime; float gReg, gPid, gK; varying vec3 vBody; flat varying vec3 vSecond; flat varying float vCloth;\n${PEOPLE}
      float hash1( float n ) { return fract( sin( n * 12.9898 + 4.1 ) * 43758.5453 ); }`,
    vertex: (s) => s.replace('#include <batching_vertex>', `
      gReg = floor( aMat.w / 8.0 + 0.5 ); vec4 pCol = vec4( -1.0, -1.0, -1.0, 2.0 );
      #ifdef USE_BATCHING
        gPid = getIndirectIndex( gl_DrawID );
        #ifdef USE_BATCHING_COLOR
          pCol = getBatchingColor( gPid );
        #endif
      #endif
      #include <batching_vertex>
      vBody = position; vCloth = 0.0; vSecond = vec3( 0.0 );
      if ( gReg > 7.5 ) { float a = fract( gPid * 0.61803399 + 0.31 ), b = fract( gPid * 0.75487767 + 0.17 ), c = fract( gPid * 0.56984029 + 0.71 ); vec3 k = vec3( 1.0 );      // steps of irrational length: neighbours never wear the same
        if ( gReg < 8.5 ) { k = pCol.r >= 0.0 ? pCol.rgb : JACKET[ int( a * 15.99 ) ]; vCloth = pCol.r >= 0.0 ? 2.0 : gPid + 1.0; vSecond = JACKET[ int( mod( a * 15.99 + 7.0, 15.99 ) ) ] * vTint.rgb; } else if ( gReg < 9.5 ) k = PANTS[ int( b * 5.99 ) ]; else if ( gReg < 10.5 ) k = HAT[ int( c * 7.99 ) ];
        else if ( gReg < 11.5 ) k = SKIN[ int( fract( a * 7.0 ) * 3.99 ) ]; else if ( gReg > 14.5 && gReg < 15.5 ) k = HAT[ int( fract( b * 13.0 ) * 7.99 ) ];
        else if ( gReg > 15.5 ) { float n = b < 0.62 ? uHome : floor( c * 2.99 ); k = FLAG[ int( n * 3.0 + gReg - 16.0 ) ]; }
        vTint.rgb *= k; }
      float w = pCol.w * ( 0.75 + 0.5 * hash1( gPid + 9.0 ) ), amp = mix( 0.35 + 0.35 * hash1( gPid + 5.0 ), 1.0, uCheer ), th = uTime * w * mix( 0.6, 1.25, uCheer ) + gPid * 2.39;
      gK = ( 0.5 - 0.5 * cos( th ) ) * amp;`)
      .replace('#include <begin_vertex>', `vec3 transformed = mix( position, aPose, gK ); transformed.x += 0.012 * position.y * sin( uTime * 0.7 + gPid );
      if ( gReg > 15.5 ) { float s0 = sign( normal.x + 0.31 * normal.y + 0.01 ); transformed += normal * s0 * uv.x * 0.07 * sin( uv.x * 7.0 - uTime * 11.0 + gPid ); }`),
  });
}
