/**
 * Snow, ice, rock and forest shading of the terrain, injected in a MeshLambertMaterial so that every light, shadow and fog
 * feature of three.js (and of the sky owner) keeps working. World space, surface-gradient bump mapping, everything sampled
 * with explicit gradients because the work is skipped by distance and by mask.
 *
 * Light: snow reflects like the asymptotic radiative transfer solution for a deep scattering layer (Kokhanovsky & Zege 2004):
 * brighter toward the sun at grazing angles, slightly dim straight down. Light bleeds between millimetre facets, blue the most.
 */
import * as THREE from 'three';
export const LAYERS = ['grain', 'wind', 'chop', 'scrape', 'rock', 'cliff', 'forest', 'macro'];

export const SURFACE_PARS = (meta, trackPars = '') => (/* glsl */`
varying highp vec3 vWorld;
#ifdef KICKER
varying vec3 vKNormal; varying vec4 vPaint;
#endif
uniform vec4 uNearBox, uFarBox; uniform vec4 uNearUv, uFarUv;          // xy offset, zw scale: world -> texture coordinates
uniform sampler2D tNormal, tMask; uniform highp sampler2D tLateral; uniform vec4 uLateral;
uniform highp sampler2DArray tDetail; uniform sampler2DArray tFarLayers;
uniform vec4 uCondition;                                               // corduroy 0..1, fresh snow 0..1, wear 0..1, night 0..1
uniform float uZoom;                                                   // below 1 with a long lens: details are kept as if the camera stood closer

struct Surface { vec3 n; vec3 macro; vec3 view; vec3 albedo; float snow; float gloss; float glint; float ao; float dist; vec2 px; vec2 py; } srf;

/** Slopes (metres per metre) and height (metres) of a detail layer on the plane p, turned by the unit vector r. */
vec4 detail( int layer, vec3 k, highp vec2 p, vec2 r, float scale, vec2 dx, vec2 dy ) {
  mat2 m = mat2( r.x, - r.y, r.y, r.x ) * ( k.x * scale );
  vec4 t = textureGrad( tDetail, vec3( m * p, float( layer ) ), m * dx, m * dy );
  vec2 s = ( t.xy * 2.0 - 1.0 ) * k.y; return vec4( r.x * s.x - r.y * s.y, r.y * s.x + r.x * s.y, t.z, t.w );
}
#define DET( l, k, p, r, s ) detail( l, k, p, r, s, dx, dy )
${LAYERS.slice(0, 7).map((n, i) => `const int L_${n} = ${i}; const vec3 K_${n} = vec3( ${(1 / meta[n].tile).toFixed(7)}, ${meta[n].slope.toFixed(4)}, ${meta[n].height.toFixed(5)} );`).join('\n')}
${trackPars}
vec4 macro( highp vec2 p, float size ) { return texture( tDetail, vec3( p / size, 7.0 ) ); }

/** Groomed corduroy and the seams between the passes of the machine. Returns slope across, tint, distance across; dir = travel. */
vec3 corduroy( highp vec2 p, vec2 dx, vec2 dy, float amount, out vec2 across, out float alive ) {
  highp vec2 u = ( p - uLateral.xy ) * uLateral.z; ivec2 i = ivec2( floor( u ) ); vec2 f = fract( u ); ivec2 sz = textureSize( tLateral, 0 ) - 2; i = clamp( i, ivec2( 0 ), sz );
  highp vec2 a = texelFetch( tLateral, i, 0 ).rg, b = texelFetch( tLateral, i + ivec2( 1, 0 ), 0 ).rg, c = texelFetch( tLateral, i + ivec2( 0, 1 ), 0 ).rg, d = texelFetch( tLateral, i + ivec2( 1, 1 ), 0 ).rg;
  highp vec2 vs = mix( mix( a, b, f.x ), mix( c, d, f.x ), f.y ); vec2 g = vec2( mix( b.x - a.x, d.x - c.x, f.y ), mix( c.x - a.x, d.x - b.x, f.x ) );
  float gl = length( g ); alive = step( abs( vs.x ), 500.0 ) * smoothstep( 6.0, 4.6, gl ) * smoothstep( 1.5, 3.2, gl ); across = g / max( gl, 1e-3 ); if ( alive <= 0.0 ) return vec3( 0.0 );
  const float PASS = 5.2; float id = floor( vs.x / PASS + 0.5 ), l = vs.x - id * PASS, w = abs( dot( dx, across ) ) + abs( dot( dy, across ) );
  float h1 = fract( sin( id * 12.9898 ) * 43758.5453 );
  // Ridges 4 cm apart, faded by the footprint of the pixel before they can alias.
  highp float ph = ( vs.x + 0.012 * sin( vs.y * 0.9 + h1 * 40.0 ) ) * 157.08 + h1 * 6.28; float cut = w * 157.08, fade = exp( - cut * cut * 0.11 );
  float ridge = ( sin( ph ) + 0.28 * sin( 2.0 * ph + 0.6 ) * fade ) * fade * 0.42;
  // Seam: a low windrow left by the edge of the tiller, and the joint in the middle of the comb.
  float e = PASS * 0.5 - abs( l ), sw = max( 0.055, w ), seam = - sign( l ) * ( exp( - pow( ( e - 0.02 ) / sw, 2.0 ) ) - 0.6 * exp( - pow( ( e - 0.17 ) / sw, 2.0 ) ) ) * 0.34 * ( 0.055 / sw );
  float joint = l / max( 0.05, w ) * exp( - l * l / pow( max( 0.05, w ), 2.0 ) ) * 0.16 * ( 0.05 / max( 0.05, w ) );
  return vec3( ridge * amount + seam + joint, ( h1 - 0.5 ) + ( mod( id, 2.0 ) - 0.5 ) * 0.7, vs.x );
}

/** One plane of the rock projection: buttresses, blocks, fractures, grain. xy slope, z tone, w snow-holding. Octaves follow the pixel. */
vec4 rockPlane( highp vec2 q, vec2 dx, vec2 dy, float dist, float foot, float up ) {
  vec2 I = vec2( 1.0, 0.0 ); float l = clamp( log2( foot * 1.4 ) * 0.5, 0.0, 2.0 ), l0 = floor( l ), t = l - l0, sc = exp2( - 2.0 * l0 );
  vec4 a = DETAIL( cliff, q, I, sc ), b = DETAIL( cliff, q + 31.0, vec2( 0.98, 0.199 ), sc * 4.7 ); vec4 o = vec4( a.xy * 0.55 + b.xy * 0.45 * ( 1.0 - t ), mix( a.z, b.z, 0.5 - 0.5 * t ), mix( a.w, b.w, 0.45 - 0.45 * t ) );
  if ( t > 0.01 ) { vec4 c = DETAIL( cliff, q + 71.0, I, sc * 0.25 ); o.xy += c.xy * 0.38 * t; o.zw = mix( o.zw, c.zw, 0.5 * t ); }
  o.xy *= mix( 1.0, 0.62, smoothstep( 250.0, 1500.0, dist ) );      // from afar the air and the snow dust soften the joints
  if ( dist < 220.0 ) { vec4 r = DETAIL( rock, q, I, 1.0 ); float f = smoothstep( 220.0, 90.0, dist ); o.xy += r.xy * 0.62 * f; o.z = mix( o.z, r.w, 0.6 * f ) * mix( 1.0, 0.6 + 0.5 * smoothstep( 0.05, 0.45, r.z ), f ); o.w += ( ( r.z - 0.5 ) * 0.25 + r.y * up * 0.05 ) * f; }
#ifndef LOWQ
  if ( dist < 36.0 ) { vec4 r = DETAIL( rock, q + 3.7, vec2( 0.6, 0.8 ), 6.1 ); float f = smoothstep( 36.0, 14.0, dist ); o.xy += r.xy * 0.55 * f; o.z = ( o.z + ( r.w - 0.5 ) * 0.4 * f ) * mix( 1.0, 0.65 + 0.45 * smoothstep( 0.05, 0.45, r.z ), f ); }
#endif
  return o;
}
/** Rock relief, projected on the planes it faces. Returns the 3D height gradient; hold = where snow stays. */
vec3 rockGradient( highp vec3 p, vec3 n, vec3 dpx, vec3 dpy, float dist, float foot, out float hold, out float tone ) {
  vec3 w = pow( abs( n ), vec3( 5.0 ) ); w /= w.x + w.y + w.z; w = max( w - 0.08, 0.0 ); w /= w.x + w.y + w.z; vec3 g = vec3( 0.0 ); hold = 0.0; tone = 0.0; vec4 r;
  if ( w.x > 0.0 ) { r = rockPlane( p.zy, dpx.zy, dpy.zy, dist, foot, 1.0 ); g.zy += r.xy * w.x; tone += r.z * w.x; hold += r.w * w.x; }
  if ( w.z > 0.0 ) { r = rockPlane( p.xy + vec2( 97.0, 0.0 ), dpx.xy, dpy.xy, dist, foot, 1.0 ); g.xy += r.xy * w.z; tone += r.z * w.z; hold += r.w * w.z; }
  if ( w.y > 0.0 ) { r = rockPlane( p.xz + vec2( 41.0, 7.0 ), dpx.xz, dpy.xz, dist, foot, 0.0 ); g.xz += r.xy * w.y; tone += r.z * w.y; hold += r.w * w.y; }
  return g;
}

/** Slope x, z, rock, forest of the far map. ASTC keeps unrelated channels in pairs, one layer each. */
#ifdef FAR_SPLIT
#define FAR_KIND 2.0
vec4 farGround( vec2 uv, vec2 gx, vec2 gy ) { return vec4( textureGrad( tFarLayers, vec3( uv, 1.0 ), gx, gy ).ra, textureGrad( tFarLayers, vec3( uv, 2.0 ), gx, gy ).ra ); }
#else
#define FAR_KIND 1.0
vec4 farGround( vec2 uv, vec2 gx, vec2 gy ) { return textureGrad( tFarLayers, vec3( uv, 1.0 ), gx, gy ); }
#endif

vec3 bump( vec3 n, vec3 g ) { return normalize( n - ( g - n * dot( n, g ) ) ); }

void terrainSurface() {
  highp vec2 P = vWorld.xz; vec3 toCam = cameraPosition - vWorld; float dist = length( toCam ); vec3 V = toCam / dist; dist *= uZoom;
  vec3 dpx = dFdx( vWorld ), dpy = dFdy( vWorld ); vec2 dx = dpx.xz, dy = dpy.xz; float foot = max( length( dpx ), length( dpy ) );
  vec2 e = min( P - uNearBox.xy, uNearBox.zw - P ); float near = smoothstep( 0.0, 48.0, min( e.x, e.y ) );
  vec4 m = vec4( 0.0, 0.0, 0.0, 1.0 ); vec2 nxz = vec2( 0.0 ); float snowMask = 0.0, forest = 0.0, rockMask = 0.0, other = 0.0; vec3 far = vec3( 0.0 );
  if ( near > 0.0 ) {
    vec2 uv = ( P - uNearUv.xy ) * uNearUv.zw; m = textureGrad( tMask, uv, dx * uNearUv.zw, dy * uNearUv.zw );
    vec2 tx = 1.0 / vec2( textureSize( tNormal, 0 ) ), q = uv + 0.5 * tx, gx = dx * uNearUv.zw, gy = dy * uNearUv.zw;
#ifndef LOWQ
    if ( dist < 60.0 ) {                                                    // smooth (B-spline) magnification: no diamond pattern on bumps
      vec2 st = q / tx - 0.5, i = floor( st ), f = st - i, f2 = f * f, f3 = f2 * f, w0 = ( 1.0 - 3.0 * f + 3.0 * f2 - f3 ) / 6.0, w1 = ( 4.0 - 6.0 * f2 + 3.0 * f3 ) / 6.0, w3 = f3 / 6.0, w2 = 1.0 - w0 - w1 - w3;
      vec2 a0 = w0 + w1, a1 = w2 + w3, p0 = ( i - 0.5 + w1 / a0 ) * tx, p1 = ( i + 1.5 + w3 / a1 ) * tx;
      nxz = ( textureGrad( tNormal, p0, gx, gy ).rg * a0.x + textureGrad( tNormal, vec2( p1.x, p0.y ), gx, gy ).rg * a1.x ) * a0.y + ( textureGrad( tNormal, vec2( p0.x, p1.y ), gx, gy ).rg * a0.x + textureGrad( tNormal, p1, gx, gy ).rg * a1.x ) * a1.y;
    } else
#endif
    nxz = textureGrad( tNormal, q, gx, gy ).rg;
    nxz = nxz * 2.0 - 1.0; snowMask = 1.0 - m.b; rockMask = m.b;
  }
  if ( near < 1.0 ) {
    vec2 uv = ( P - uFarUv.xy ) * uFarUv.zw, gx = dx * uFarUv.zw, gy = dy * uFarUv.zw; vec4 a = textureGrad( tFarLayers, vec3( uv, 0.0 ), gx, gy ), b = farGround( uv, gx, gy );
    vec2 fe = min( P - uFarBox.xy, uFarBox.zw - P ); float inside = smoothstep( 0.0, 2500.0, min( fe.x, fe.y ) ); vec2 fn = b.rg * 2.0 - 1.0;
    if ( inside < 1.0 ) { vec3 gn = normalize( cross( dpx, dpy ) ); gn *= sign( gn.y ); fn = mix( gn.xz, fn, inside ); float alt = smoothstep( 1300.0, 2100.0, vWorld.y ); a = mix( vec4( mix( vec3( 0.42, 0.42, 0.38 ), vec3( 0.9 ), alt ), alt ), a, inside ); b.ba = mix( vec2( 1.0 - alt, 0.0 ), b.ba, inside ); }
    nxz = mix( fn, nxz, near ); snowMask = mix( a.a, snowMask, near ); rockMask = mix( b.b, rockMask, near ); forest = b.a * ( 1.0 - near ); far = a.rgb * a.rgb; other = clamp( 1.15 - a.a - b.b * 1.5 - b.a, 0.0, 1.0 ) * ( 1.0 - near );
  }
  if ( near > 0.0 && dist > 500.0 ) { // past the first hundreds of metres the forest of the far map fills in between the trees that are drawn
    vec2 uv = ( P - uFarUv.xy ) * uFarUv.zw; forest += textureGrad( tFarLayers, vec3( uv, FAR_KIND ), dx * uFarUv.zw, dy * uFarUv.zw ).a * smoothstep( 500.0, 1700.0, dist ) * near * ( 1.0 - m.r );
  }
  vec3 N = vec3( nxz.x, sqrt( max( 0.02, 1.0 - dot( nxz, nxz ) ) ), nxz.y ); N = normalize( N );
#ifdef KICKER
  N = normalize( vKNormal ); rockMask = 0.0; snowMask = 1.0; forest = 0.0;
#endif
  vec3 Nm = N, grad = vec3( 0.0 ); float steep = 1.0 - N.y; vec2 I = vec2( 1.0, 0.0 );
  vec4 big = macro( P, 420.0 ), mid = macro( P + 77.0, 61.0 ); float patchy = big.a * 0.55 + mid.b * 0.45;

  // ---- What the ground is made of
  float hold = 0.5, tone = 0.5, snow = 1.0; vec3 rg = vec3( 0.0 );
  float rocky = max( max( rockMask, other ), mix( smoothstep( 0.30, 0.48, steep ), smoothstep( 0.46, 0.62, steep ) * ( 1.0 - m.r ) * ( 1.0 - m.g ), near ) );
#ifdef KICKER
  rocky = 0.0; float cut = smoothstep( 0.72, 0.4, N.y );
  if ( cut > 0.0 ) { // sawn wall: read the scrape layer on the plane of the wall
    vec3 t = normalize( vec3( N.z, 0.0, - N.x ) ); vec2 q = vec2( dot( vWorld, t ), vWorld.y ), wx = vec2( dot( dpx, t ), dpx.y ), wy = vec2( dot( dpy, t ), dpy.y );
    vec4 w = detail( L_scrape, K_scrape, q * 1.3, vec2( 0.95, 0.31 ), 1.0, wx * 1.3, wy * 1.3 ), v = detail( L_grain, K_grain, q, I, 1.0, wx, wy ), c = detail( L_chop, K_chop, q, vec2( 0.0, 1.0 ), 0.8, wx, wy );
    grad += ( t * ( w.x * 0.35 + v.x * 0.5 + c.x * 0.35 ) + vec3( 0.0, w.y * 0.35 + v.y * 0.5 + c.y * 0.35, 0.0 ) ) * cut;
  }
#endif
  if ( rocky > 0.02 ) {
    rg = rockGradient( vWorld, N, dpx, dpy, dist, sqrt( length( dpx ) * length( dpy ) ), hold, tone ); hold = mix( hold, mid.a, other ); rg *= mix( 1.0, smoothstep( 0.03, 0.2, steep ), other );      // fields and villages of the valley floor
    vec3 rn = bump( N, rg * 0.5 );
    float keep = snowMask * 1.05 - 0.05 + ( hold - 0.47 ) * mix( 1.5, 1.9, near ) + ( rn.y - N.y ) * 0.9 + ( patchy - 0.5 ) * 0.35 - smoothstep( 0.28, 0.62, steep ) * 0.42 + 0.9 * ( 1.0 - smoothstep( 0.03, 0.30, rocky ) ) + uCondition.y * 0.16;
    snow = smoothstep( 0.42, 0.42 + 0.07 + min( 0.25, foot * 0.012 ), keep );
  }

  // ---- Snow surface
  float ice = 0.0, gl = 1.0, cav = 0.0, tint = 0.0; float piste = m.r, off = 1.0 - piste, worn = 0.0, detailFade = smoothstep( 260.0, 60.0, dist ); vec2 run = vec2( 0.0, 1.0 );
#ifdef KICKER
  detailFade *= 1.0 - cut;
#endif
  if ( snow > 0.01 && dist < 1200.0 ) {
    vec2 s = vec2( 0.0 );
    worn = piste * uCondition.z * smoothstep( 0.06, 0.28, steep * 1.6 + ( patchy - 0.5 ) * 0.5 );
    if ( piste > 0.02 ) {
      vec2 across; float alive; float keep = uCondition.x * ( 1.0 - 0.75 * worn ) * smoothstep( 0.62, 0.42, mid.a * 0.7 + big.b * 0.3 - 0.12 * uCondition.x );
      vec3 c = corduroy( P, dx, dy, ( 0.25 + 0.75 * keep ) * ( 1.0 - m.g ) * uCondition.x, across, alive ); vec2 along = vec2( - across.y, across.x ); if ( alive > 0.0 ) run = along;
      float k = alive * piste * ( 1.0 - m.g ); s += across * c.x * k; tint += c.y * 0.085 * k;
      // Long streaks left by the tiller and by hundreds of skis, in the frame of the run.
      highp vec2 q = vec2( c.z, dot( P, along ) ); vec4 st = textureGrad( tDetail, vec3( q * vec2( 0.11, 0.006 ), 7.0 ), vec2( dot( dx, across ), 0.0 ) * 0.11, vec2( dot( dy, across ), 0.0 ) * 0.11 );
      s += across * ( st.r - 0.5 ) * 0.11 * k; tint += ( st.b - 0.5 ) * 0.10 * k;
      if ( dist < 160.0 ) {
        vec4 ch = DETAIL( chop, P, along.yx * vec2( 1.0, -1.0 ), 1.0 ); float cw = piste * ( 0.24 + 0.55 * worn + 0.4 * m.g + 0.3 * ( 1.0 - keep ) ); s += ch.xy * cw * 0.6; cav += ( ch.z - 0.5 ) * cw; tint += ( ch.w - 0.45 ) * cw * 0.10;
        float hard = max( worn, m.g * 0.7 ) * smoothstep( 0.40, 0.62, mid.b * 0.6 + big.a * 0.5 );
        if ( hard > 0.01 ) { vec4 sc = DETAIL( scrape, P, along.yx * vec2( 1.0, -1.0 ), 1.0 ); ice = hard * ( 0.35 + 0.65 * sc.w ); s = mix( s, sc.xy * 0.45, hard * 0.8 ); }
      }
    }
    if ( off > 0.02 ) {                                                       // wind at work: crust, ripples, smooth powder in between
      vec2 r = vec2( 0.819, 0.574 ); float blow = smoothstep( 0.42, 0.64, patchy ) * ( 1.0 - 0.6 * uCondition.y );
#ifdef LOWQ
      vec4 a = DETAIL( wind, P, r, 1.0 ), b = a * 0.7;
#else
      vec4 a = DETAIL( wind, P, r, 1.0 ), b = DETAIL( wind, P + 13.0, vec2( 0.707, 0.707 ), 0.31 );
#endif
      s += ( a.xy * ( 0.08 + 0.66 * blow ) + b.xy * ( 0.16 + 0.20 * blow ) ) * off * ( 1.0 - m.g ); cav += ( a.z - 0.5 ) * blow * off * 0.4; tint += ( a.w - 0.5 ) * 0.05 * off;
    }
    if ( dist < 24.0 ) { vec4 g1 = DETAIL( grain, P, vec2( 0.936, 0.352 ), 1.0 ); float gw = smoothstep( 24.0, 8.0, dist ) * ( 1.0 - 0.75 * ice ); s += g1.xy * gw * mix( 0.42, 0.55, piste ); cav += ( g1.z - 0.5 ) * gw * 0.35; }
    grad += vec3( s.x, 0.0, s.y ) * detailFade * snow;
#ifdef TRACKS
    if ( dist < 420.0 ) { vec4 t = trackSurface( P, dx, dy, dist ); grad = mix( grad, vec3( 0.0 ), min( 1.0, t.w * 1.25 ) ) + vec3( t.x, 0.0, t.y ); cav += clamp( t.z * 5.0, -0.8, 0.5 ); ice *= 1.0 - 0.7 * t.w; gl = 1.0 + t.w;
      if ( trackPolish > 0.03 ) { // planed by a skid: fine scratches along the run, a little glaze
        if ( dist < 50.0 ) { vec4 sc = DETAIL( scrape, P * 1.6, run.yx * vec2( 1.0, -1.0 ), 1.0 ); grad += vec3( sc.x, 0.0, sc.y ) * trackPolish * 0.55; ice = max( ice, trackPolish * ( 0.25 + 0.5 * sc.w ) ); } else ice = max( ice, trackPolish * 0.5 );
      } }
#endif
  }
  if ( dist > 120.0 && snow > 0.01 ) {                                        // metre to ten-metre structure of distant snowfields
    float far1 = smoothstep( 120.0, 500.0, dist ) * ( 1.0 - 0.8 * piste ); vec2 r = vec2( 0.819, 0.574 ); 
#ifdef LOWQ
    vec4 a = DETAIL( wind, P, r, 0.03 ), b = a;
#else
    vec4 a = DETAIL( wind, P, r, 0.055 ), b = DETAIL( wind, P + 40.0, vec2( 0.96, 0.28 ), 0.013 );
#endif
    grad += vec3( a.x * 0.30 + b.x * 0.42, 0.0, a.y * 0.30 + b.y * 0.42 ) * far1 * snow;
  }
  grad += rg * ( 1.0 - snow ) + rg * 0.22 * snow * smoothstep( 0.02, 0.2, rocky );
  vec3 albedo = mix( vec3( 0.905, 0.925, 0.945 ), vec3( 0.955, 0.965, 0.975 ), uCondition.y * 0.6 + 0.4 * off ) * ( 1.0 + tint * 0.7 + ( big.b - 0.5 ) * 0.05 + ( mid.b - 0.5 ) * 0.035 );
  albedo = mix( albedo, vec3( 0.70, 0.79, 0.86 ), ice * 0.6 );
  float ao = 1.0;
  if ( snow < 0.99 ) {
    vec3 stone = mix( vec3( 0.165, 0.155, 0.145 ), vec3( 0.37, 0.345, 0.32 ), clamp( tone * 1.1 + ( big.a - 0.5 ) * 0.6, 0.0, 1.0 ) ); stone = mix( stone, stone * vec3( 1.12, 0.96, 0.80 ), smoothstep( 0.5, 0.75, mid.a ) * 0.7 );
    float fl = dot( far, vec3( 0.3333 ) ); if ( near < 1.0 ) stone *= mix( vec3( 1.0 ), clamp( far / max( fl, 0.02 ), 0.6, 1.5 ) * clamp( 0.55 + fl * 1.6, 0.6, 1.3 ), 0.7 * ( 1.0 - near ) );
    stone = mix( stone, far * ( 0.8 + 0.4 * tone ), other );
    albedo = mix( stone, albedo, snow ); ao = mix( clamp( 0.55 + hold * 0.75, 0.3, 1.0 ), 1.0, snow );
  }
  if ( forest > 0.02 ) {                                                       // conifers seen from afar: crowns, gaps, snow between them
    // The crown pattern is read at the two scales that make a crown, or a clump of them, a few pixels wide: it keeps its grain at any distance.
    float l = max( 0.0, log2( sqrt( length( dpx ) * length( dpy ) ) * 0.9 ) ), l0 = floor( l ), sc = exp2( - l0 ); vec4 f = mix( DETAIL( forest, P, vec2( 0.94, 0.34 ), sc ), DETAIL( forest, P + 60.0, vec2( 0.94, 0.34 ), sc * 0.5 ), l - l0 );
    float dens = forest * 1.15 + ( mid.b - 0.5 ) * 0.45 + ( big.a - 0.5 ) * 0.35, cover = smoothstep( 0.34, 0.60, dens ) * smoothstep( 0.10, 0.45, f.w * ( 0.45 + dens ) + 0.15 );
    vec3 tree = mix( vec3( 0.014, 0.019, 0.012 ), vec3( 0.058, 0.066, 0.036 ), f.z ) * ( 0.75 + 0.6 * mid.a ); tree = mix( tree, vec3( 0.50, 0.56, 0.62 ), smoothstep( 0.45, 1.0, f.z ) * ( 0.07 + 0.30 * uCondition.y ) );
    albedo = mix( albedo * mix( 1.0, 0.62, smoothstep( 0.2, 0.5, dens ) ), tree, cover ); snow *= 1.0 - cover; grad = mix( grad, vec3( f.x, 0.0, f.y ) * 0.14, cover ); ao *= mix( 1.0, 0.4 + 0.75 * f.z, cover );
  }
#ifdef KICKER
  albedo = mix( albedo, vPaint.rgb, vPaint.a * ( 0.62 + 0.3 * smoothstep( 0.3, 0.7, mid.a ) ) );
#endif
  srf.n = bump( N, grad ); srf.macro = normalize( mix( Nm, srf.n, 0.25 ) ); srf.view = V; srf.albedo = albedo; srf.snow = snow; srf.gloss = ice * snow; srf.dist = dist; srf.px = dx; srf.py = dy;
  srf.ao = clamp( mix( 1.0, m.a, near ) * ao * ( 1.0 + cav * 0.55 * snow ), 0.15, 1.12 ); srf.glint = snow * gl * ( 0.6 + 0.8 * off ) * ( 1.0 - 0.8 * ice );
}
`).replace(/DETAIL\( (\w+), /g, 'DET( L_$1, K_$1, ');        // GLSL ES has no token pasting

/** Lighting, replaces RE_Direct of the Lambert model. */
export const LIGHT_PARS = /* glsl */`
uvec2 pcg2( uvec2 v ) { v = v * 1664525u + 1013904223u; v.x += v.y * 1664525u; v.y += v.x * 1664525u; v = v ^ ( v >> 16u ); v.x += v.y * 1664525u; v.y += v.x * 1664525u; return v ^ ( v >> 16u ); }
/** Mirror-like crystals: hashed facets on a world grid whose cell follows the pixel footprint, drawn as one-pixel dots that flash when they line up with the sun. */
float glints( highp vec2 p, vec3 n, vec3 h ) {
  vec2 a = srf.px, b = srf.py; float det = a.x * b.y - a.y * b.x, size = sqrt( abs( det ) ); if ( size > 0.05 || size < 1e-6 ) return 0.0; mat2 inv = mat2( b.y, - a.y, - b.x, a.x ) / det;
  float l = log2( max( size * 2.6, 0.003 ) / 0.003 ), l0 = floor( l ), t = l - l0, sum = 0.0;
  for ( int k = 0; k < 2; k ++ ) {
    float c = 0.003 * exp2( l0 + float( k ) ); highp vec2 q = p / c, i = floor( q ); uvec2 r = pcg2( uvec2( ivec2( i ) ) + uint( l0 + float( k ) ) * 7919u );
    vec4 u = vec4( r & 65535u, r >> 16u ) / 65535.0; vec2 d = inv * ( ( q - i - 0.2 - 0.6 * u.xy ) * c ); float dot2 = dot( d, d ); if ( dot2 > 1.6 ) continue;
    vec2 tilt = ( u.zw - 0.5 ) * 1.5; vec3 f = normalize( n + vec3( tilt.x, 0.0, tilt.y ) ); float s = smoothstep( 0.9972, 0.9999, dot( f, h ) ) * ( 0.25 + 1.5 * u.x * u.x );
    sum += s * exp( - dot2 * 1.7 ) * ( k == 0 ? 1.0 - t : t );
  }
  return sum * smoothstep( 0.05, 0.02, size );
}
/** Ground that faces away from the light gets none (see RE_Direct_Terrain): its shadows need not be looked up. */
float terrainKey( vec3 l, vec3 rel, vec3 n ) { vec3 L = normalize( ( vec4( l, 0.0 ) * viewMatrix ).xyz ); if ( dot( srf.macro, L ) <= -0.04 && dot( srf.n, L ) <= 0.0 ) return 0.0; return keyVisibility( rel, n ); }
void RE_Direct_Terrain( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
  vec3 L = normalize( ( vec4( directLight.direction, 0.0 ) * viewMatrix ).xyz ), V = srf.view; float fine = dot( srf.n, L ), broad = dot( srf.macro, L );
  vec3 bleed = vec3( 0.14, 0.20, 0.30 ) * srf.snow; vec3 mu = max( mix( vec3( fine ), vec3( broad ), bleed ) + 0.02 * srf.snow, 0.0 ) * smoothstep( -0.04, 0.10, broad );
  float shape = 1.0;
  if ( srf.snow > 0.01 ) {
    float m0 = clamp( broad, 0.06, 1.0 ), m1 = clamp( dot( srf.macro, V ), 0.10, 1.0 ), ang = acos( clamp( - dot( L, V ), -1.0, 1.0 ) ) * 57.2958;
    float r = ( 1.247 + 1.186 * ( m0 + m1 ) + 5.157 * m0 * m1 + 11.1 * exp( -0.087 * ang ) + 1.1 * exp( -0.014 * ang ) ) / ( 4.0 * ( m0 + m1 ) ); shape = mix( 1.0, min( r, 2.3 ), srf.snow * 0.85 );
  }
  #ifdef TRACKS
  mu *= mix( vec3( 0.10, 0.12, 0.16 ), vec3( 1.0 ), trackShade );
#endif
  reflectedLight.directDiffuse += directLight.color * mu * shape * srf.albedo * RECIPROCAL_PI;
  vec3 H = normalize( L + V ); float lit = max( fine, 0.0 );
  if ( srf.gloss > 0.01 ) { float nh = max( dot( srf.n, H ), 0.0 ), a2 = 0.022, k = nh * nh * ( a2 - 1.0 ) + 1.0, fr = 0.02 + 0.98 * pow( 1.0 - max( dot( H, V ), 0.0 ), 5.0 ); reflectedLight.directDiffuse += directLight.color * min( a2 / ( PI * k * k ) * fr * 0.25 / max( 0.12, dot( srf.n, V ) ), 6.0 ) * lit * srf.gloss; }
#ifdef GLINTS
  if ( srf.glint > 0.05 && srf.dist < 70.0 && broad > 0.02 ) reflectedLight.directDiffuse += directLight.color * ( glints( vWorld.xz, normalize( srf.macro + srf.n ), H ) * srf.glint * 2.6 );
#endif
}
#undef RE_Direct
#define RE_Direct RE_Direct_Terrain
`;

/** Rewrites the Lambert fragment shader. */
export function patchFragment(src) {
  return src
    .replace('#include <lights_lambert_pars_fragment>', `#include <lights_lambert_pars_fragment>\n${LIGHT_PARS}`)
    .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('keyVisibility( vAerial', 'terrainKey( directLight.direction, vAerial'))
    .replace('#include <normal_fragment_begin>', 'terrainSurface(); vec3 normal = normalize( ( viewMatrix * vec4( srf.n, 0.0 ) ).xyz ); vec3 nonPerturbedNormal = normal; diffuseColor.rgb = srf.albedo;')
    .replace('#include <normal_fragment_maps>', '')
    .replace('#include <aomap_fragment>', `float occ = srf.ao;      // the sky is brighter on the side of the sun and the lit slopes answer: that is what draws relief in the shade
      reflectedLight.indirectDiffuse *= 0.84 + 0.46 * dot( srf.n, normalize( vec3( uSunDir.x, 0.3, uSunDir.z ) ) ); reflectedLight.indirectDiffuse *= mix( vec3( occ ), occ / ( 1.0 - ( 1.0 - occ ) * srf.albedo * 0.85 ), srf.snow );
      reflectedLight.indirectDiffuse += uFogColor * srf.gloss * 0.30 * pow( 1.0 - max( dot( srf.n, srf.view ), 0.0 ), 4.0 ) * occ;`);
}
