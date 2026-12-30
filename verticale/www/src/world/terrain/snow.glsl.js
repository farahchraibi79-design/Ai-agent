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
varying vec3 vKNormal, vCut;
#endif
uniform vec4 uNearBox, uFarBox; uniform vec4 uNearUv, uFarUv;          // xy offset, zw scale: world -> texture coordinates
uniform sampler2D tNormal, tMask; uniform highp usampler2D tLateral; uniform highp vec4 uLateral;      // groomer passes: corner x, z, 1 / cell, cell
uniform highp sampler2DArray tDetail; uniform sampler2DArray tFarLayers;
uniform vec4 uCondition;                                               // corduroy 0..1, fresh snow 0..1, wear 0..1, night 0..1
uniform float uZoom;                                                   // below 1 with a long lens: details are kept as if the camera stood closer

#ifdef BIG_VERTEX
varying vec4 vBig;
#endif
uniform vec3 uShade[ 9 ];                                              // light of the sky and of the snow around on a white card, as a polynomial of its normal (terrain.js)
vec3 shadeLight( vec3 n ) { return max( uShade[ 0 ] + uShade[ 1 ] * n.x + uShade[ 2 ] * n.y + uShade[ 3 ] * n.z + uShade[ 4 ] * ( n.x * n.y ) + uShade[ 5 ] * ( n.y * n.z ) + uShade[ 6 ] * ( n.z * n.x ) + uShade[ 7 ] * ( n.x * n.x - n.z * n.z ) + uShade[ 8 ] * ( 3.0 * n.y * n.y - 1.0 ), 0.0 ); }

struct Surface { vec3 n; vec3 macro; vec3 view; vec3 albedo; float snow; float gloss; float glint; float ao; float wood; float wall; float dist; vec2 px; vec2 py; } srf;

/** Slopes (metres per metre) and height (metres) of a detail layer on the plane p, turned by the unit vector r. */
vec4 detail( int layer, vec3 k, highp vec2 p, vec2 r, float scale, vec2 dx, vec2 dy ) {
  mat2 m = mat2( r.x, - r.y, r.y, r.x ) * ( k.x * scale );
  vec4 t = textureGrad( tDetail, vec3( m * p, float( layer ) ), m * dx, m * dy );
  vec2 s = ( t.xy * 2.0 - 1.0 ) * k.y; return vec4( r.x * s.x - r.y * s.y, r.y * s.x + r.x * s.y, t.z, t.w );
}
#ifdef LOWQ
#define NEAR_CHOP 110.0
#else
#define NEAR_CHOP 160.0
#endif
#define DET( l, k, p, r, s ) detail( l, k, p, r, s, dx, dy )
${LAYERS.slice(0, 7).map((n, i) => `const int L_${n} = ${i}; const vec3 K_${n} = vec3( ${(1 / meta[n].tile).toFixed(7)}, ${meta[n].slope.toFixed(4)}, ${meta[n].height.toFixed(5)} );`).join('\n')}
${trackPars}
uvec2 pcg2( uvec2 v ) { v = v * 1664525u + 1013904223u; v.x += v.y * 1664525u; v.y += v.x * 1664525u; v = v ^ ( v >> 16u ); v.x += v.y * 1664525u; v.y += v.x * 1664525u; return v ^ ( v >> 16u ); }
vec4 macro( highp vec2 p, float size ) { return texture( tDetail, vec3( p / size, 7.0 ) ); }

/** Detail layer on a plane that is bent with the run: q = place on it (m), r = its first axis in the world. */
vec4 bent( int layer, vec3 k, highp vec2 q, vec2 r, float scale, vec2 dx, vec2 dy ) {
  mat2 m = mat2( r.x, - r.y, r.y, r.x ) * ( k.x * scale ); vec4 t = textureGrad( tDetail, vec3( q * ( k.x * scale ), float( layer ) ), m * dx, m * dy );
  vec2 s = ( t.xy * 2.0 - 1.0 ) * k.y; return vec4( r.x * s.x - r.y * s.y, r.y * s.x + r.x * s.y, t.z, t.w );
}
/**
 * Frame of the groomer passes (lateral() in build.js): metres across and along the run, unit vector across, 0..1 how much of a pattern there is.
 * Each point of the grid knows its place and its direction; half of its tangent plane added to the mean of the three around makes the passes true arcs, without a facet per cell.
 */
highp vec2 groomed( highp vec2 p, out vec2 across, out float alive ) {
  highp vec2 u = ( p - uLateral.xy ) * uLateral.z; ivec2 i = clamp( ivec2( floor( u ) ), ivec2( 0 ), textureSize( tLateral, 0 ) - 2 ); highp vec2 f = u - vec2( i ); bool far1 = f.x + f.y > 1.0;
  highp uvec2 a = texelFetch( tLateral, i + ( far1 ? ivec2( 1 ) : ivec2( 0 ) ), 0 ).rg, b = texelFetch( tLateral, i + ivec2( 1, 0 ), 0 ).rg, c = texelFetch( tLateral, i + ivec2( 0, 1 ), 0 ).rg;
  highp uvec3 q = uvec3( a.x, b.x, c.x ), g = uvec3( a.y, b.y, c.y ); highp vec3 W = far1 ? vec3( f.x + f.y - 1.0, 1.0 - f.y, 1.0 - f.x ) : vec3( 1.0 - f.x - f.y, f.x, f.y ); float o = far1 ? 1.0 : 0.0;
  highp vec3 gx = vec3( g & 4095u ) / 2047.5 - 1.0, gz = vec3( ( g >> 12u ) & 4095u ) / 2047.5 - 1.0, v = ( vec3( q & 262143u ) - 131072.0 ) * 0.0005 + 0.5 * uLateral.w * ( gx * vec3( f.x - o, f.x - 1.0, f.x ) + gz * vec3( f.y - o, f.y, f.y - 1.0 ) );
  alive = dot( W, vec3( g >> 24u ) ) / 255.0; across = normalize( vec2( dot( W, gx ), dot( W, gz ) ) + vec2( 1e-4, 0.0 ) ); return vec2( dot( W, v ), dot( W, vec3( q >> 18u ) ) * 0.25 );
}
/** Groomed corduroy and the seams between the passes of the machine, at vs = metres across and along. Returns slope across, tint. */
vec2 corduroy( highp vec2 vs, vec2 across, vec2 dx, vec2 dy, float amount, float dist ) {
  const float PASS = 5.2; float id = floor( vs.x / PASS + 0.5 ), l = vs.x - id * PASS, w = abs( dot( dx, across ) ) + abs( dot( dy, across ) );
  float h1 = fract( sin( id * 12.9898 ) * 43758.5453 );
  // Ridges 4 cm apart, faded by the footprint of the pixel before they can alias.
  highp float ph = ( vs.x + 0.012 * sin( vs.y * 0.9 + h1 * 40.0 ) ) * 157.08 + h1 * 6.28; float cut = w * 157.08, fade = exp( - cut * cut * 0.11 );
  float ridge = ( sin( ph ) + 0.28 * sin( 2.0 * ph + 0.6 ) * fade ) * fade * 0.42;
  // Seam: a low windrow left by the edge of the tiller, higher here, lower there, and the joint in the middle of the comb. Past forty metres only the tone of the passes is left.
  float close1 = smoothstep( 48.0, 14.0, dist ), torn = 0.62 + 0.38 * sin( vs.y * 0.11 + h1 * 39.0 ) * sin( vs.y * 0.047 + h1 * 17.0 );
  float e = PASS * 0.5 - abs( l ) + 0.03 * sin( vs.y * 0.8 + h1 * 5.0 ), sw = max( 0.055, w ), seam = - sign( l ) * ( exp( - pow( ( e - 0.02 ) / sw, 2.0 ) ) - 0.6 * exp( - pow( ( e - 0.17 ) / sw, 2.0 ) ) ) * 0.17 * ( 0.055 / sw ) * close1 * torn;
  float joint = l / max( 0.05, w ) * exp( - l * l / pow( max( 0.05, w ), 2.0 ) ) * 0.07 * ( 0.05 / max( 0.05, w ) ) * close1;
  return vec2( ridge * amount + seam + joint, ( h1 - 0.5 ) + ( mod( id, 2.0 ) - 0.5 ) * 0.7 );
}

float rockFine = 0.0;      // what the grain adds to the snow-holding: cracks a hand wide, left out where the edge of the snow is looked for
/** One plane of the rock projection: buttresses and corners, blocks, slabs, grain. xy slope, z tone, w snow-holding. Octaves follow the pixel. */
vec4 rockPlane( highp vec2 q, vec2 dx, vec2 dy, float dist, float foot, float up ) {
  vec2 I = vec2( 1.0, 0.0 ); float l = clamp( log2( foot * 1.4 ) * 0.5, 0.0, 2.0 ), l0 = floor( l ), t = l - l0, sc = exp2( - 2.0 * l0 );
#ifdef LOWQ
  t = smoothstep( 0.35, 0.65, t );
#endif
  vec4 a = DETAIL( cliff, q, I, sc ), b = vec4( 0.0, 0.0, 0.5, 0.5 ); if ( t < 0.99 ) b = DETAIL( cliff, q + 31.0, vec2( 0.985, -0.173 ), sc * 5.3 ); vec4 o = vec4( a.xy * 0.72 + b.xy * 0.62 * ( 1.0 - t ), a.z + ( b.z - 0.5 ) * 0.8 * ( 1.0 - t ), mix( a.w, b.w, 0.45 - 0.45 * t ) );
  if ( t > 0.01 ) { vec4 c = DETAIL( cliff, q + 71.0, I, sc * 0.25 ); o.xy += c.xy * 0.62 * t; o.zw = mix( o.zw, c.zw, 0.5 * t ); }
  o.xy *= mix( 1.0, 0.72, smoothstep( 250.0, 1500.0, dist ) );      // from afar the air and the snow dust soften the joints
  if ( dist < 260.0 ) { vec4 r = DETAIL( rock, q, vec2( 0.996, 0.087 ), 1.0 ); float f = smoothstep( 260.0, 80.0, dist ), n1 = smoothstep( 60.0, 15.0, dist ); o.xy += r.xy * ( 0.70 + 0.35 * n1 ) * f; o.z = mix( o.z, 0.5 + ( o.z - 0.5 ) * 0.6, n1 ) + ( r.w - 0.5 ) * ( 0.9 + 0.8 * n1 ) * f; rockFine = ( ( 0.45 - r.z ) * 0.20 + r.y * up * -0.10 ) * f; o.w += rockFine; }
#ifndef LOWQ
  if ( dist < 40.0 ) { vec4 r = DETAIL( rock, q + 3.7, vec2( 0.95, -0.312 ), 4.3 ); float f = smoothstep( 40.0, 14.0, dist ); o.xy += r.xy * 0.75 * f; o.z += ( r.w - 0.5 ) * 0.9 * f; }
#endif
  return o;
}
/** Rock relief, projected on the planes it faces. Returns the 3D height gradient; hold = where snow stays. */
vec3 rockGradient( highp vec3 p, vec3 n, vec3 dpx, vec3 dpy, float dist, float foot, vec3 jit, out float hold, out float tone ) {
  // One plane wins nearly everywhere: three pictures laid over each other make a paste, not a stone. The border between two wanders with the patches of the ground.
  vec3 w = pow( abs( n ) + jit * 0.45, vec3( 22.0 ) ); w /= w.x + w.y + w.z; w = max( w - 0.12, 0.0 ); w /= w.x + w.y + w.z; vec3 g = vec3( 0.0 ); hold = 0.0; tone = 0.0; vec4 r; float fine = 0.0; rockFine = 0.0;
  if ( w.x > 0.0 ) { r = rockPlane( p.zy, dpx.zy, dpy.zy, dist, foot, 1.0 ); g.zy += r.xy * w.x; tone += r.z * w.x; hold += r.w * w.x; fine += rockFine * w.x; }
  if ( w.z > 0.0 ) { r = rockPlane( p.xy + vec2( 97.0, 0.0 ), dpx.xy, dpy.xy, dist, foot, 1.0 ); g.xy += r.xy * w.z; tone += r.z * w.z; hold += r.w * w.z; fine += rockFine * w.z; }
  if ( w.y > 0.0 ) { r = rockPlane( p.xz + vec2( 41.0, 7.0 ), dpx.xz, dpy.xz, dist, foot, 0.0 ); g.xz += r.xy * w.y; tone += r.z * w.y; hold += r.w * w.y; fine += rockFine * w.y; }
  rockFine = fine; return g;
}

/** Slope x, z, rock, forest of the far map. ASTC keeps unrelated channels in pairs, one layer each. */
#ifdef FAR_SPLIT
#define FAR_KIND 2.0
vec4 farGround( vec2 uv, vec2 gx, vec2 gy ) { return vec4( textureGrad( tFarLayers, vec3( uv, 1.0 ), gx, gy ).ra, textureGrad( tFarLayers, vec3( uv, 2.0 ), gx, gy ).ra ); }
#else
#define FAR_KIND 1.0
vec4 farGround( vec2 uv, vec2 gx, vec2 gy ) { return textureGrad( tFarLayers, vec3( uv, 1.0 ), gx, gy ); }
#endif

/**
 * Villages of the valley floor: one house at most on each lot of a loose grid, a gabled roof under snow on four walls, looked for along the ray between the ground and the eye.
 * Whatever decides that a house is there (numbers of the lot, maps read at its centre) is the same for all of its pixels, and it never leaves its lot: nothing can cut it.
 */
const float LOT = 30.0; float homeShade = 1.0;      // light of the sun that the houses leave to the ground
/** 0..1: how much of a settlement the maps show at this place. */
float settled( highp vec2 C ) {
  highp vec2 uv = ( C - uFarUv.xy ) * uFarUv.zw; vec2 z = vec2( 0.0 ); vec4 a = textureGrad( tFarLayers, vec3( uv, 0.0 ), z, z ), b = farGround( uv, z, z ); vec2 n = b.rg * 2.0 - 1.0; float light = dot( a.rgb * a.rgb, vec3( 0.3333 ) ), steep = 1.0 - sqrt( max( 0.0, 1.0 - dot( n, n ) ) );
  return smoothstep( 0.20, 0.42, 1.15 - a.a - b.b * 1.5 - b.a ) * smoothstep( 0.05, 0.14, light ) * smoothstep( 0.85, 0.55, light ) * smoothstep( 0.17, 0.08, steep ) * mix( 1.0, 0.5, smoothstep( 0.015, 0.05, steep ) );
}
struct Home { highp vec2 c; vec2 ax; vec3 size; float pitch; float dens; vec4 u; };      // centre, axis of the ridge, half length, half width, height of the eaves
bool home( highp vec2 lot, out Home h ) {
  uvec2 r = pcg2( uvec2( ivec2( lot ) ) ); h.u = vec4( r & 65535u, r >> 16u ) / 65535.0; if ( h.u.x > 0.60 ) return false; uvec2 g = pcg2( uvec2( ivec2( floor( lot * 0.25 ) ) ) + 7u );      // houses stand together in hamlets and look the same way
  h.dens = mix( 0.07, 0.60, smoothstep( 0.35, 0.75, float( g.x & 1023u ) / 1023.0 ) ); if ( h.u.x > h.dens ) return false; float a = float( g.y & 1023u ) * 0.0031 + step( 0.62, fract( h.u.y * 7.0 ) ) * 1.5708 + ( h.u.z - 0.5 ) * 0.4, big = step( 0.86, fract( h.u.w * 13.0 ) );
  h.ax = vec2( cos( a ), sin( a ) ); h.size = vec3( 5.6 + 2.6 * h.u.y + 1.8 * big, 4.4 + 1.5 * h.u.z + 0.6 * big, 4.6 + 1.8 * h.u.w + 3.0 * big ); h.pitch = 0.36 + 0.12 * h.u.z; h.c = ( lot + 0.5 ) * LOT + ( fract( h.u.zw * 17.0 ) - 0.5 ) * 2.0 * ( 14.5 - length( h.size.xy ) ); return true;
}
/** Ray from the ground (o, metres from the centre of the house) along d: where it leaves the house (s1), through which face (n1), and how far inside of the outline it passes. */
float through( Home h, highp vec3 o, vec3 d, out float s1, out vec3 n1 ) {
  float top = h.size.z + h.pitch * h.size.y; vec3 d1 = vec3( abs( d.x ) < 1e-3 ? 1e-3 : d.x, d.y, abs( d.z ) < 1e-3 ? 1e-3 : d.z ), sg = sign( d1 ), ad = abs( d1 ); vec3 b1, b0 = vec3( 0.0 ); float s0 = -1e4, s;
  s1 = ( h.size.x - sg.x * o.x ) / ad.x; n1 = vec3( sg.x, 0.0, 0.0 ); b1 = n1 / ad.x; s = ( h.size.y - sg.z * o.z ) / ad.z; if ( s < s1 ) { s1 = s; n1 = vec3( 0.0, 0.0, sg.z ); b1 = n1 / ad.z; }
  s0 = ( - h.size.x - sg.x * o.x ) / ad.x; b0 = vec3( sg.x / ad.x, 0.0, 0.0 ); s = ( - h.size.y - sg.z * o.z ) / ad.z; if ( s > s0 ) { s0 = s; b0 = vec3( 0.0, 0.0, sg.z / ad.z ); }
  for ( float k = -1.0; k < 2.0; k += 2.0 ) { vec3 n = vec3( 0.0, 1.0, k * h.pitch ); float b = dot( n, d1 ); if ( abs( b ) < 1e-3 ) b = 1e-3; s = ( top - dot( n, o ) ) / b; if ( b > 0.0 ) { if ( s < s1 ) { s1 = s; n1 = n; b1 = n / b; } } else if ( s > s0 ) { s0 = s; b0 = n / b; } }
  return min( ( s1 - s0 ) / max( length( b1 - b0 ), 1e-3 ), s1 );      // the ground cuts the foot of the walls
}
/** p: point of the ground, v: towards the eye, gn: plane of the ground, px: width of a pixel there, open1: the maps show a settlement around it, look for shadows. xyz colour, w how much of the pixel; the normal of the face and how much of it is snow. */
vec4 houses( highp vec3 p, vec3 v, vec3 gn, float px, bool open1, out vec3 face, out float white ) {
  vec4 o = vec4( 0.0 ); face = vec3( 0.0, 1.0, 0.0 ); white = 0.0; vec2 fall = gn.xz / max( gn.y, 0.3 );
#ifdef LOWQ
  const int RAYS = 1;
#else
  const int RAYS = 2;                                                        // the second one goes to the sun: shadows of the houses on the snow
#endif
  for ( int ray = 0; ray < RAYS; ray ++ ) {
    vec3 dir = ray == 0 ? v : uSunDir; float h1 = max( length( dir.xz ), 1e-3 ); vec2 d = dir.xz / h1; d = mix( d, vec2( 1e-3 ), lessThan( abs( d ), vec2( 1e-3 ) ) ); float reach = min( 13.0 / max( dir.y / h1 + dot( fall, d ), 0.05 ), 75.0 );
    if ( ray == 1 && ( ! open1 || o.w > 0.99 || dir.y < 0.02 ) ) break;
    highp vec2 g = p.xz / LOT, c = floor( g ); vec2 st = sign( d ), step1 = LOT / abs( d ), next = ( c + 0.5 + 0.5 * st - g ) / d * LOT;
    for ( int k = 0; k < 4; k ++ ) {
      Home h; bool there = home( c, h ); vec4 wall = vec4( 0.0 ), bough = vec4( 0.0 ); vec3 nw = vec3( 0.0, 1.0, 0.0 ); float s1 = - 1.0, s2 = - 1.0, wh = 0.0, wt = 0.0, town = - 1.0;
      if ( there ) {
        highp vec2 q = p.xz - h.c; vec3 l = vec3( dot( q, h.ax ), - dot( fall, q ), dot( q, vec2( - h.ax.y, h.ax.x ) ) ), e = vec3( dot( dir.xz, h.ax ), dir.y, dot( dir.xz, vec2( - h.ax.y, h.ax.x ) ) ), n1; float in1 = through( h, l, e, s1, n1 );
        if ( in1 > - 0.5 * px && s1 > 0.0 ) {
          town = settled( h.c ); wall.a = h.u.x < h.dens * town ? clamp( in1 / px + 0.5, 0.0, 1.0 ) : 0.0;
          if ( ray == 0 && wall.a > 0.0 ) {
            vec3 w = l + e * s1, snow1 = vec3( 0.90, 0.92, 0.95 ); float below = h.size.z + h.pitch * ( h.size.y - abs( w.z ) ) - w.y, a = max( px, 0.05 );      // metres under the roof: a hand of snow on the board of the eaves, its shade, then the wall
            wall.rgb = snow1; wh = 1.0; nw = normalize( vec3( n1.x * h.ax.x - n1.z * h.ax.y, n1.y, n1.x * h.ax.y + n1.z * h.ax.x ) );
            if ( n1.y < 0.5 ) {
              vec3 timber = mix( vec3( 0.115, 0.066, 0.040 ), vec3( 0.23, 0.15, 0.095 ), fract( h.u.y * 5.0 ) ), plaster = mix( vec3( 0.50, 0.45, 0.38 ), vec3( 0.64, 0.61, 0.55 ), fract( h.u.z * 9.0 ) );
              wall.rgb = mix( plaster, timber, step( h.u.w, 0.75 ) * smoothstep( 2.7 - a, 2.7 + a, w.y ) ); wh = 1.0 - smoothstep( 0.55 - 0.5 * a, 0.55 + 0.5 * a, below );
              vec2 f = vec2( abs( n1.x ) > 0.5 ? w.z : w.x, w.y - 0.2 ) / vec2( 2.4, 2.75 ), m = abs( fract( f ) - 0.5 ) * vec2( 2.4, 2.75 ), b = clamp( ( vec2( 0.45, 0.58 ) - m ) / a + 0.5, 0.0, 1.0 ); float glass = step( 0.25, fract( sin( dot( floor( f ), vec2( 12.9898, 78.233 ) ) + h.u.x * 90.0 ) * 43758.5453 ) );
              wall.rgb = mix( wall.rgb, vec3( 0.035, 0.040, 0.048 ), mix( b.x * b.y * glass, 0.12, smoothstep( 0.5, 1.6, px ) ) ); wall.rgb = mix( wall.rgb * mix( 1.0, 0.38, smoothstep( 1.5 + a, 0.9 - a, below ) ), snow1, wh );
            }
          }
        }
      }
      // A spruce or two in the corners of the lot, where no wall reaches.
      uvec2 r = pcg2( uvec2( ivec2( c ) ) + 191u ); vec4 u = vec4( r & 65535u, r >> 16u ) / 65535.0;
      if ( u.x < 0.62 ) {
        highp vec2 T = ( c + 0.5 ) * LOT + vec2( u.y < 0.5 ? - 1.0 : 1.0, fract( u.y * 8.0 ) < 0.5 ? - 1.0 : 1.0 ) * ( 7.0 + 5.0 * vec2( u.z, fract( u.z * 9.0 ) ) ), q = T - p.xz; float H = 6.5 + 7.0 * u.w, sd = dot( q, d ), y = sd * dir.y / h1 + dot( fall, q ), side = q.x * d.y - q.y * d.x;      // metres above its foot where the ray passes it
        if ( sd > 0.0 && y < H && y > - 0.5 && ! ( there && distance( T, h.c ) < length( h.size.xy ) + 1.0 ) ) {
          float up1 = y / H, fine = smoothstep( 1.1, 0.3, px ), saw = fract( y / 1.15 + u.z * 5.0 + 0.25 * sin( side * 1.9 ) ), wide = 0.20 * H * ( 1.0 - up1 ) * mix( 0.82, 1.1 - 0.55 * saw, fine ) + 0.12, on = clamp( ( wide - abs( side ) ) / px + 0.5, 0.0, 1.0 ) * min( 1.0, 2.0 * wide / px );
          if ( on > 0.0 ) {
            if ( town < 0.0 ) town = settled( T );
            if ( u.x < 0.62 * town ) { float n = fract( sin( dot( floor( vec2( side * 0.8 + 40.0, y / 1.15 + u.z * 5.0 + 0.25 * sin( side * 1.9 ) ) ), vec2( 12.9898, 78.233 ) ) + u.w * 50.0 ) * 43758.5453 ); wt = mix( 0.16, 0.42 * step( 0.6, n ), fine ); bough = vec4( mix( mix( vec3( 0.022, 0.031, 0.019 ), vec3( 0.058, 0.074, 0.046 ), up1 ) * ( 1.0 + 0.5 * fine * ( 0.5 - saw ) ), vec3( 0.60, 0.63, 0.66 ), wt ), on ); s2 = sd / h1; }
          }
        }
      }
      if ( ray == 1 ) homeShade = min( homeShade, 1.0 - max( wall.a, bough.a * 0.85 ) );
      else for ( int j = 0; j < 2; j ++ ) { // the farther one first
        bool tree = ( j == 0 ) == ( s2 < s1 ); vec4 t = tree ? bough : wall; if ( t.a <= 0.0 ) continue; float full1 = t.a + o.a * ( 1.0 - t.a ); if ( t.a > 0.5 ) face = tree ? normalize( vec3( d.x, 1.2, d.y ) ) : nw; o = vec4( mix( o.rgb, t.rgb, t.a / full1 ), full1 ); white = mix( white, tree ? wt : wh, t.a );
      }
      if ( min( next.x, next.y ) > reach ) break; if ( next.x < next.y ) { c.x += st.x; next.x += step1.x; } else { c.y += st.y; next.y += step1.y; }
    }
  }
  return o;
}

vec3 bump( vec3 n, vec3 g ) { return normalize( n - ( g - n * dot( n, g ) ) ); }

void terrainSurface() {
  highp vec2 P = vWorld.xz; vec3 toCam = cameraPosition - vWorld; float dist = length( toCam ); vec3 V = toCam / dist; dist *= uZoom;
  vec3 dpx = dFdx( vWorld ), dpy = dFdy( vWorld ); vec2 dx = dpx.xz, dy = dpy.xz; float foot = max( length( dpx ), length( dpy ) );
  vec2 e = min( P - uNearBox.xy, uNearBox.zw - P ); float near = smoothstep( 0.0, 48.0, min( e.x, e.y ) );
  vec4 m = vec4( 0.0, 0.0, 0.0, 1.0 ); vec2 nxz = vec2( 0.0 ); float snowMask = 0.0, forest = 0.0, rockMask = 0.0, other = 0.0, bumps = 0.0; vec3 far = vec3( 0.0 );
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
    if ( m.g > 0.02 && dist < 600.0 ) { // moguls: the smooth filter above rounds them off, so their edge is put back; crest (+) or trough (-) from the way the slope turns around this place
      vec2 o = 1.4 * uNearUv.zw;
#ifndef LOWQ
      if ( dist < 60.0 ) nxz += ( textureGrad( tNormal, q, gx, gy ).rg - nxz ) * 1.5 * m.g;
#endif
      bumps = m.g * ( textureGrad( tNormal, q + vec2( o.x, 0.0 ), gx, gy ).r - textureGrad( tNormal, q - vec2( o.x, 0.0 ), gx, gy ).r + textureGrad( tNormal, q + vec2( 0.0, o.y ), gx, gy ).g - textureGrad( tNormal, q - vec2( 0.0, o.y ), gx, gy ).g );
    }
    nxz = nxz * 2.0 - 1.0; snowMask = 1.0 - m.b; rockMask = m.b;
  }
  if ( near < 1.0 ) {
    vec2 uv = ( P - uFarUv.xy ) * uFarUv.zw, gx = dx * uFarUv.zw, gy = dy * uFarUv.zw; vec4 a = textureGrad( tFarLayers, vec3( uv, 0.0 ), gx, gy ), b = farGround( uv, gx, gy );
    vec2 fe = min( P - uFarBox.xy, uFarBox.zw - P ); float inside = smoothstep( 0.0, 2500.0, min( fe.x, fe.y ) ); vec2 fn = b.rg * 2.0 - 1.0;
    if ( inside < 1.0 ) { vec3 gn = normalize( cross( dpx, dpy ) ); gn *= sign( gn.y ); fn = mix( gn.xz, fn, inside ); float alt = smoothstep( 1300.0, 2100.0, vWorld.y ); a = mix( vec4( mix( vec3( 0.42, 0.42, 0.38 ), vec3( 0.9 ), alt ), alt ), a, inside ); b.ba = mix( vec2( 1.0 - alt, 0.0 ), b.ba, inside ); }
    nxz = mix( fn, nxz, near ); snowMask = mix( a.a, snowMask, near ); rockMask = mix( b.b, rockMask, near ); forest = b.a * ( 1.0 - near ); far = a.rgb * a.rgb; other = clamp( 1.15 - a.a - b.b * 1.5 - b.a, 0.0, 1.0 ) * ( 1.0 - near );
  }
  if ( near > 0.0 && dist > 500.0 ) { // past the first hundreds of metres the forest of the far map fills in between the trees that are drawn
    vec2 uv = ( P - uFarUv.xy ) * uFarUv.zw, gx = dx * uFarUv.zw, gy = dy * uFarUv.zw; float k = smoothstep( 500.0, 1700.0, dist ) * near * ( 1.0 - m.r ), w = k > 0.01 ? textureGrad( tFarLayers, vec3( uv, FAR_KIND ), gx, gy ).a * k : 0.0; if ( w > 0.01 ) { vec3 c = textureGrad( tFarLayers, vec3( uv, 0.0 ), gx, gy ).rgb; far = mix( far, c * c, near ); forest += w; }
  }
  vec3 N = vec3( nxz.x, sqrt( max( 0.02, 1.0 - dot( nxz, nxz ) ) ), nxz.y ); N = normalize( N );
#ifdef KICKER
  N = normalize( vKNormal ); rockMask = 0.0; snowMask = 1.0; forest = 0.0;
#endif
  vec3 Nm = N, grad = vec3( 0.0 ); float steep = 1.0 - N.y; vec2 I = vec2( 1.0, 0.0 );
#ifdef BIG_VERTEX
  vec4 big = vBig;                                                          // so slow that the vertices carry it
#else
  vec4 big = macro( P, 420.0 );
#endif
  vec4 mid = macro( P + 77.0, 61.0 ); float patchy = big.a * 0.55 + mid.b * 0.45;

  // ---- What the ground is made of
  float hold = 0.5, tone = 0.5, snow = 1.0, keep1 = 1.0, edge1 = 1.0; vec3 rg = vec3( 0.0 );
  float rocky = max( rockMask, mix( smoothstep( 0.30, 0.48, steep ) * ( 1.0 - 0.6 * other ), smoothstep( 0.46, 0.62, steep ) * ( 1.0 - m.r ) * ( 1.0 - m.g ), near ) );
#ifdef KICKER
  rocky = 0.0; float cut = smoothstep( 0.80, 0.50, N.y ), foot1 = smoothstep( 0.55, 1.0, vCut.z ) * cut;
  if ( cut > 0.0 ) { // wall of packed snow: layers left by the machine, flat cuts of the shovel side by side, crumbs at its foot. vCut lies on the wall: metres along, metres up.
    vec3 t = normalize( vec3( N.z, 0.0, - N.x ) ); vec2 q = vCut.xy, wx = vec2( dot( dpx, t ), dpx.y ), wy = vec2( dot( dpy, t ), dpy.y ); float wp = max( length( wx ), length( wy ) );
    float bend = q.y + 0.05 * sin( q.x * 1.7 ) + 0.02 * sin( q.x * 5.3 + 1.0 ), rowf = bend / 0.24, row = floor( rowf ), colf = q.x / 0.46 + fract( sin( row * 12.9898 ) * 43758.5453 ) * 7.0 + 0.10 * sin( q.y * 9.0 ), col = floor( colf ); vec2 cf = vec2( colf - col, rowf - row );
    uvec2 h = pcg2( uvec2( ivec2( int( col ), int( row ) ) ) ); vec4 u1 = vec4( h & 65535u, h >> 16u ) / 65535.0; float sharp = smoothstep( 0.10, 0.02, wp ), lipu = smoothstep( 0.80, 0.98, cf.y ) * sharp;
    sharp *= 0.25 + 0.75 * smoothstep( 0.35, 0.65, mid.b + 0.5 * ( u1.w - 0.5 ) ); vec2 blade = ( u1.xy - 0.5 ) * vec2( 0.24, 0.20 ) * sharp; blade.y -= 0.34 * lipu * sharp * ( 0.2 + u1.z );
    vec4 w = detail( L_scrape, K_scrape, q, vec2( 0.10, 0.995 ), 1.0, wx, wy ), v = detail( L_grain, K_grain, q, I, 1.0, wx, wy ), c = detail( L_chop, K_chop, q, I, 1.0, wx, wy ); float layer = texture( tDetail, vec3( q * vec2( 0.03, 0.55 ), 7.0 ) ).b - 0.5, crumb = 0.25 + 0.9 * foot1;
    vec2 s = blade * ( 1.0 - 0.8 * foot1 ) + w.xy * 0.40 + v.xy * 0.50 + c.xy * crumb * 0.55; grad += ( t * s.x + vec3( 0.0, s.y, 0.0 ) ) * cut;
    hold = ( w.z - 0.5 ) * 0.3 + ( v.z - 0.5 ) * 0.35 + ( c.z - 0.5 ) * crumb * 0.8 - 0.16 * lipu * sharp * u1.z - 0.10 * foot1; tone = 0.45 + layer * 0.9 + ( u1.z - 0.5 ) * 0.35 * sharp;
    mid = mix( mid, vec4( 0.5 ), cut ); big = mix( big, vec4( 0.5 ), cut );      // what is read from above draws curtains on a wall
  }
#endif
  if ( rocky > 0.02 ) {
    rg = rockGradient( vWorld, N, dpx, dpy, dist, sqrt( length( dpx ) * length( dpy ) ), mid.rab - 0.35, hold, tone ); vec3 rn = bump( N, rg * 0.5 );
    float hk = mix( 1.5, 1.9, near ), broad1 = snowMask * 1.05 - 0.05 + ( patchy - 0.5 ) * 0.35 - smoothstep( 0.28, 0.62, steep ) * 0.42 + 0.9 * ( 1.0 - smoothstep( 0.03, 0.30, rocky ) ) + uCondition.y * 0.16;
    keep1 = broad1 + ( hold - 0.47 ) * hk + ( rn.y - N.y ) * 0.9 * smoothstep( 15.0, 90.0, dist ); edge1 = broad1 + ( hold - rockFine - 0.47 ) * hk;
    float dust = smoothstep( 0.24, 0.46, keep1 + ( tone - 0.5 ) * 0.30 + ( hold - 0.45 ) * 0.4 ) * 0.42;                     // a thin veil where the snow does not hold
    snow = max( smoothstep( 0.41 - min( 0.05, foot * 0.8 ), 0.50 + min( 0.10, foot * 1.2 ) + min( 0.20, foot * 0.012 ), keep1 ), dust );
  }
  // Its edge is a rounded lip about a hand thick: the way into the snow and the distance to the edge come from how fast keep1 changes on the ground. On the rock side lies the shade of the lip.
  float contact = 0.0; vec3 lip = vec3( 0.0 ); vec2 dk = vec2( dFdx( edge1 ), dFdy( edge1 ) );
  if ( rocky > 0.02 && dist < 140.0 ) {
    vec3 r1 = cross( dpy, N ), r2 = cross( N, dpx ); float dt = dot( dpx, r1 ); vec3 g = ( dk.x * r1 + dk.y * r2 ) * sign( dt ) / max( abs( dt ), 1e-7 ); float gl = max( length( g ), 0.4 ), d = ( keep1 - 0.455 ) / gl, wide = max( 0.09, foot * 1.5 ), f = smoothstep( 140.0, 50.0, dist );
    vec2 sun = normalize( uSunDir.xz ); float side = dot( g.xz, sun ) / gl, reach = wide * ( 1.0 + 1.3 * max( side, 0.0 ) );
    lip = g / gl * min( 0.14 / wide, 1.5 ) * smoothstep( - wide, 0.0, d ) * exp( - max( d, 0.0 ) / wide ) * f; contact = exp( min( d, 0.0 ) / reach ) * ( 0.7 + 0.5 * side ) * min( 1.0, 0.09 / wide ) * f;
  }
  float floor1 = smoothstep( 0.20, 0.42, other ) * ( 1.0 - rocky ) * smoothstep( 0.34, 0.20, steep ), light1 = dot( far, vec3( 0.3333 ) );            // streets, yards and fields of the valley floor: the colour map knows them
  if ( floor1 > 0.0 ) { snow = mix( snow, smoothstep( 0.05, 0.26, light1 + ( mid.b - 0.5 ) * 0.12 ), floor1 ); }

  // ---- Snow surface
  float front1 = smoothstep( 0.38, 0.75, dot( N, uSunDir ) );      // snow that faces the light: RE_Direct_Terrain deepens its relief, here its patches get more tone
  float ice = 0.0, gl = 1.0, cav = 0.0, tint = 0.0; float piste = m.r, off = 1.0 - piste, worn = 0.0, detailFade = smoothstep( 260.0, 60.0, dist ), even = 1.0; highp vec2 frame = P; vec2 turn = I;      // frame: where the marks along the run are read; turn: its first axis
#ifdef KICKER
  detailFade *= 1.0 - cut;
#endif
  if ( snow > 0.01 && dist < 1200.0 ) {
    vec2 s = vec2( 0.0 );
    worn = piste * uCondition.z * smoothstep( 0.06, 0.28, steep * 1.6 + ( patchy - 0.5 ) * 0.5 );
    if ( piste > 0.02 ) {
      vec2 across; float alive; highp vec2 vs = groomed( P, across, alive ); float keep = uCondition.x * ( 1.0 - 0.75 * worn ) * smoothstep( 0.62, 0.42, mid.a * 0.7 + big.b * 0.3 - 0.12 * uCondition.x );
      even = smoothstep( 0.06, 0.45, abs( alive - 0.5 ) * 2.0 ); if ( alive > 0.5 ) { frame = vs; turn = across; }      // marks along the run where it has a direction, plain ones elsewhere: they change places where neither shows
      float k = alive * piste * ( 1.0 - m.g );
      if ( k > 0.01 ) {
        vec2 c = corduroy( vs, across, dx, dy, ( 0.25 + 0.75 * keep ) * ( 1.0 - m.g ) * uCondition.x, dist ); s += across * c.x * k; tint += c.y * 0.085 * k * ( 1.0 - 0.6 * uCondition.y );
        // Long streaks left by the tiller and by hundreds of skis, in the frame of the run.
        vec4 st = textureGrad( tDetail, vec3( vs * vec2( 0.11, 0.006 ), 7.0 ), vec2( dot( dx, across ), 0.0 ) * 0.11, vec2( dot( dy, across ), 0.0 ) * 0.11 );
        s += across * ( st.r - 0.5 ) * 0.11 * k; tint += ( st.b - 0.5 ) * 0.10 * k;
      }
      if ( dist < NEAR_CHOP ) {                                                    // where two runs meet everybody turns: skied out
        vec4 ch = bent( L_chop, K_chop, frame, turn, 1.0, dx, dy ); float cw = piste * even * ( 0.24 + 0.55 * worn + 0.4 * m.g + 0.3 * ( 1.0 - keep ) + 0.45 * ( 1.0 - alive ) ); s += ch.xy * cw * 0.6; cav += ( ch.z - 0.5 ) * cw; tint += ( ch.w - 0.45 ) * cw * 0.10;
        float hard = max( worn, m.g * 0.25 ) * smoothstep( 0.40, 0.62, mid.b * 0.6 + big.a * 0.5 );
        hard = max( hard, m.g * smoothstep( 0.10, 0.55, - bumps ) );                                    // skis run in the troughs: scraped to the ice there, the snow they push lies on the shoulders
        hard *= even; if ( hard > 0.01 ) { vec4 sc = bent( L_scrape, K_scrape, frame, turn, 1.0, dx, dy ); ice = hard * ( 0.35 + 0.65 * sc.w ); s = mix( s, sc.xy * 0.45, hard * 0.8 ); }
        s += ch.xy * m.g * smoothstep( 0.05, 0.5, bumps ) * 0.35;
      }
    }
    if ( off > 0.02 && dist < 260.0 ) {                                       // wind at work: crust, ripples, smooth powder in between
      vec2 r = vec2( 0.819, 0.574 ); float blow = smoothstep( 0.42, 0.64, patchy ) * ( 1.0 - 0.6 * uCondition.y );
#ifdef LOWQ
      vec4 a = DETAIL( wind, P, r, 1.0 ), b = a * 0.7;
#else
      vec4 a = DETAIL( wind, P, r, 1.0 ), b = DETAIL( wind, P + 13.0, vec2( 0.707, 0.707 ), 0.31 );
#endif
      s += ( a.xy * ( 0.08 + 0.66 * blow ) + b.xy * ( 0.16 + 0.20 * blow ) ) * off * ( 1.0 - m.g ); cav += ( a.z - 0.5 ) * blow * off * 0.4; tint += ( a.w - 0.5 ) * 0.05 * off;
    }
    if ( dist < 24.0 ) { vec4 g1 = DETAIL( grain, P, vec2( 0.936, 0.352 ), 1.0 ); float gw = smoothstep( 24.0, 8.0, dist ) * ( 1.0 - 0.75 * ice ); s += g1.xy * gw * mix( 0.42, 0.55, piste ); cav += ( g1.z - 0.5 ) * gw * 0.35; }
    cav += m.g * ( smoothstep( 0.1, 0.8, bumps ) * 0.18 - smoothstep( 0.05, 0.75, - bumps ) * 0.95 ); tint += m.g * smoothstep( 0.1, 0.6, bumps ) * 0.05;
    grad += vec3( s.x, 0.0, s.y ) * detailFade * snow;
#ifdef TRACKS
    if ( dist < 420.0 ) { vec4 t = trackSurface( P, dx, dy, dist ); grad = mix( grad, vec3( 0.0 ), min( 1.0, t.w * 1.25 ) ) + vec3( t.x, 0.0, t.y ); cav += clamp( t.z * 5.0, -0.8, 0.5 ); ice *= 1.0 - 0.7 * t.w; gl = 1.0 + t.w;
      tint -= trackPolish * 0.17;
      if ( trackPolish > 0.03 ) { // planed by a skid: fine scratches along the run, a little glaze where the snow is old
        float glaze = trackPolish * ( 0.25 + 0.75 * uCondition.z );
        if ( dist < 50.0 ) { vec4 sc = bent( L_scrape, K_scrape, frame, turn, 1.6, dx, dy ); grad += vec3( sc.x, 0.0, sc.y ) * trackPolish * 0.55; ice = max( ice, glaze * ( 0.45 + 0.75 * sc.w ) ); } else ice = max( ice, glaze * 0.8 );
      } }
#endif
  }
  if ( dist > 120.0 && snow > 0.01 && floor1 < 0.99 ) {                                        // metre to ten-metre structure of distant snowfields
    float far1 = smoothstep( 120.0, 500.0, dist ) * ( 1.0 - 0.8 * piste ) * ( 1.0 - floor1 ); vec2 r = vec2( 0.819, 0.574 ); 
#ifdef LOWQ
    vec4 a = DETAIL( wind, P, r, 0.03 ), b = a;
#else
    vec4 a = DETAIL( wind, P, r, 0.055 ), b = DETAIL( wind, P + 40.0, vec2( 0.96, 0.28 ), 0.013 );
#endif
    grad += vec3( a.x * 0.30 + b.x * 0.42, 0.0, a.y * 0.30 + b.y * 0.42 ) * far1 * snow;
  }
#ifdef KICKER
  cav *= 1.0 - cut; tint *= 1.0 - cut; ice *= 1.0 - cut;
#endif
  grad += rg * ( 1.0 - snow ) + ( rg * 0.10 + lip ) * snow * smoothstep( 0.02, 0.2, rocky ); cav -= 0.25 * smoothstep( 0.72, 0.46, keep1 );      // the snow thins out and sinks towards the rock
  vec3 albedo = mix( vec3( 0.905, 0.925, 0.945 ), vec3( 0.955, 0.965, 0.975 ), uCondition.y * 0.6 + 0.4 * off ) * ( 1.0 + tint * 0.7 + ( ( big.b - 0.5 ) * 0.05 + ( mid.b - 0.5 ) * 0.035 ) * ( 1.0 + front1 ) );
  albedo = mix( albedo, vec3( 0.70, 0.79, 0.86 ), ice * 0.6 );
  float ao = 1.0;
  if ( snow < 0.99 ) {
    vec3 stone = mix( vec3( 0.17, 0.165, 0.16 ), vec3( 0.47, 0.45, 0.42 ), clamp( tone * 1.05 + ( big.a - 0.5 ) * 0.5 + ( mid.b - 0.5 ) * 0.25 - 0.04, 0.0, 1.0 ) ); float own = ( tone - 0.5 ) * 0.30;      // the stains follow the blocks and the cracks
    stone = mix( stone, stone * vec3( 1.16, 0.96, 0.78 ), smoothstep( 0.52, 0.68, mid.a * 0.6 + big.b * 0.4 + own ) * 0.50 ); stone = mix( stone, stone * vec3( 0.60, 0.63, 0.62 ), smoothstep( 0.52, 0.64, big.r * 0.6 + mid.b * 0.4 - own ) );      // iron, then lichen and wet streaks
    float fl = light1; if ( near < 1.0 ) stone *= mix( vec3( 1.0 ), clamp( far / max( fl, 0.02 ), 0.6, 1.5 ) * clamp( 0.55 + fl * 1.6, 0.6, 1.3 ), 0.7 * ( 1.0 - near ) );
    stone = mix( stone, far * ( 0.8 + 0.6 * ( mid.b - 0.5 ) ), max( floor1, other * ( 1.0 - rocky ) ) ); stone *= 1.0 - 0.60 * contact;                       // damp and shaded under the edge of the snow
    albedo = mix( stone, albedo, snow ); ao = mix( clamp( 0.40 + tone * 0.85, 0.35, 1.05 ) * ( 1.0 - 0.5 * contact ), 1.0, snow );
  }
  vec4 built = vec4( 0.0 ); vec3 face = N; float white1 = 0.0; homeShade = 1.0;
#ifndef KICKER
  if ( near < 1.0 && vWorld.y < 2100.0 ) {
    float px = max( length( dpx - V * dot( dpx, V ) ), length( dpy - V * dot( dpy, V ) ) ); vec3 gn = normalize( cross( dpx, dpy ) ); gn *= sign( gn.y );
    if ( px < 5.0 && gn.y > 0.7 ) { built = houses( vWorld, V, gn, px, other > 0.17, face, white1 ); built.w *= ( 1.0 - near ) * smoothstep( 5.0, 3.0, px ); albedo = mix( albedo, built.rgb, built.w ); snow = mix( snow, white1, built.w ); ao = mix( ao, 1.0, built.w ); }
  }
#endif
  srf.wood = ( 1.0 - snow ) * 0.7; srf.wall = 0.0;
  // The colour map shows what is open: corridors of the avalanches, clearings, cuts. Between the houses only its dark places are groves; the single trees there come from houses().
  float open = smoothstep( 0.045, 0.34, light1 ), wood = max( clamp( forest * 1.2, 0.0, 1.0 ) * ( 1.0 - open ), 0.75 * floor1 * smoothstep( 0.20, 0.07, light1 ) );
  if ( wood > 0.02 ) {
    // A wood across the valley is a wall of tree tops: its picture stands upright and faces the eye, turning by steps of ten degrees around and seven up and down, here
    // sooner, there later. Seen from above a tree is as much shorter as the slope behind it is longer: lift is what one metre away from the eye adds to the picture.
    float jit = ( mid.a + mid.b - 1.0 ) * 1.5, az = floor( atan( V.z, V.x ) * 5.7295780 + jit + 0.5 ) * 0.17453293, lift = tan( floor( atan( V.y, length( V.xz ) ) * 8.1851 + jit + 0.5 ) * 0.12217 ); lift = clamp( lift < 0.0 ? lift : max( lift, 0.10 ), -0.9, 1.1 );
    vec2 o1 = vec2( cos( az ), sin( az ) ), a1 = vec2( - o1.y, o1.x ); highp vec2 q = vec2( dot( P, a1 ) + az * 31.0, vWorld.y - lift * dot( P, o1 ) ); vec2 gx = vec2( dot( dx, a1 ), dpx.y - lift * dot( dx, o1 ) ), gy = vec2( dot( dy, a1 ), dpy.y - lift * dot( dy, o1 ) );
    vec4 t = textureGrad( tDetail, vec3( q * K_forest.x, 6.0 ), gx * K_forest.x, gy * K_forest.x );
    float away = smoothstep( 600.0, 2100.0, dist / uZoom );                  // metres, whatever the lens: beyond a kilometre one sees stands of trees, gullies and ribs
#ifdef LOWQ
    float rib = mix( mid.a, big.g, away ), streak = big.a;
#else
    vec4 rib4 = textureGrad( tDetail, vec3( q * vec2( 0.0031, 0.0011 ), 7.0 ), gx * vec2( 0.0031, 0.0011 ), gy * vec2( 0.0031, 0.0011 ) ); float rib = rib4.b, streak = rib4.a;
#endif
    // The wood is denser on the ribs than in the gullies.
    float px1 = sqrt( length( gx ) * length( gy ) ), soft = smoothstep( 0.3, 5.0, px1 );
    float dens = wood * 0.95 + smoothstep( 0.0, 0.35, wood ) * ( ( rib - 0.5 ) * 0.75 + ( big.a - 0.5 ) * 0.45 + ( mid.b - 0.5 ) * 0.30 ), solid = away * smoothstep( 0.45, 0.80, wood ), soft1 = smoothstep( 600.0, 2100.0, dist ), bare = max( smoothstep( 0.29, 0.21, rib * 0.6 + big.r * 0.4 ), smoothstep( 0.72, 0.80, big.a * 0.65 + streak * 0.35 ) ); dens = mix( dens, 0.92 - 0.90 * bare, solid ); float rank = mix( t.a, 0.36 + 0.28 * t.a, solid * soft1 ), w = mix( 0.05, 0.34 - 0.18 * solid, soft ), cover = smoothstep( rank - w, rank + w, dens ) * smoothstep( 0.04, 0.16, dens );      // far off the snow shows down the gullies and where a dozen trees are missing, not where one is
    // Every tree has its own number (t.a), the lower the farther in front: those wear the snow, the ones behind are darker. Where a pixel is wider than a tree only the mean is left.
    float gap = smoothstep( 0.86, 0.98, t.a ), full = smoothstep( 0.55 - 0.3 * solid, 0.85 - 0.3 * solid, dens ), front = mix( smoothstep( 0.55, 0.08, t.a ), 0.45, soft ), top = mix( smoothstep( 0.30, 0.68, t.b ), 0.58, soft * 0.92 ); cover = max( cover, gap * full ) * ( 1.0 - built.w );
    float s1 = rib * 0.55 + big.b * 0.45, stand = mix( 1.0, 0.68 + 0.30 * smoothstep( 0.42, 0.46, s1 ) + 0.34 * smoothstep( 0.55, 0.59, s1 ), away ), frost = mix( 1.0, mix( 0.45, 0.05, smoothstep( 0.0, 0.5, soft ) ) + 1.1 * smoothstep( 0.54, 0.76, 0.4 * big.a + 0.3 * streak + 0.3 * rib + 0.14 * ( smoothstep( 1200.0, 2100.0, vWorld.y ) - 0.5 ) + 0.10 * uCondition.y ), away );      // stands of one age, tops white here and dark there
    vec3 tree = mix( mix( vec3( 0.036, 0.040, 0.030 ), vec3( 0.082, 0.086, 0.066 ), top * ( 0.6 + 0.4 * front ) ), mix( vec3( 0.050, 0.058, 0.028 ), vec3( 0.114, 0.126, 0.060 ), top * ( 0.6 + 0.4 * front ) ), away ) * stand; tree = mix( tree, vec3( 0.135, 0.114, 0.088 ) * ( 0.45 + 0.8 * t.b ), smoothstep( 0.50, 0.68, big.b * 0.6 + mix( mid.a, big.r, away ) * 0.4 ) * ( 0.35 + 0.25 * away ) ) * mix( 0.75 + 0.5 * mid.b, ( 0.08 + 0.52 * streak + 0.38 * big.a ) * mix( 0.35 + 1.35 * t.b, 1.0, soft ), away );        // larches are bare in winter
    tree *= 1.0 - 0.45 * gap; float white = front * smoothstep( 0.05, 0.85, top ) * ( 0.35 + 0.65 * smoothstep( 0.15, 0.55, t.g ) ) * ( 1.0 - gap );      // in a closed wood the holes are dark
    tree = mix( tree, mix( vec3( 0.60, 0.63, 0.66 ), vec3( 0.66, 0.64, 0.60 ), away ), white * frost * ( 0.26 + 0.42 * uCondition.y + 0.20 * away ) );
    tree *= mix( 0.45 + 1.35 * t.g, 1.0, soft ) * mix( 1.0, 0.68 + 0.64 * rib, away );
    albedo = mix( albedo * mix( 1.0, 0.45, smoothstep( 0.05, 0.6, dens ) ), tree, cover ); snow *= 1.0 - cover; vec3 tn = normalize( vec3( a1.x, 0.0, a1.y ) * ( t.r * 2.0 - 1.0 ) * 1.3 + vec3( o1.x, 0.0, o1.y ) * ( 0.6 - 0.4 * away ) + vec3( 0.0, 0.7 - 0.5 * away, 0.0 ) + vec3( N.x * 1.5, N.y, N.z * 1.5 ) * away );      // from afar the ribs and the gullies of the slope draw the wood, not its trees grad = mix( grad, ( N - tn ) / max( dot( tn, N ), 0.35 ), cover * 0.85 ); ao *= mix( 1.0, 0.45 + 0.55 * top, cover ); srf.wood = max( srf.wood, cover );
  }
#ifdef KICKER
  cav += hold * cut * 1.1; albedo *= 1.0 - 0.10 * cut + ( tone - 0.45 ) * 0.10 * cut; srf.wall = cut;
#endif
  if ( built.w > 0.0 ) grad *= 1.0 - built.w;
  srf.n = bump( N, grad ); srf.macro = normalize( mix( Nm, srf.n, 0.25 ) ); if ( built.w > 0.5 ) srf.n = srf.macro = face; srf.view = V; srf.albedo = albedo; srf.snow = snow; srf.gloss = ice * snow; srf.dist = dist; srf.px = dx; srf.py = dy;
  srf.ao = clamp( mix( 1.0, m.a, near ) * ao * ( 1.0 + cav * 0.55 * snow ), 0.15, 1.12 ); srf.glint = snow * gl * ( 0.6 + 0.8 * off ) * ( 1.0 - 0.8 * ice );
}
`).replace(/DETAIL\( (\w+), /g, 'DET( L_$1, K_$1, ');        // GLSL ES has no token pasting

/** Lighting, replaces RE_Direct of the Lambert model. */
export const LIGHT_PARS = /* glsl */`
#define WALL_BOUNCE 0.40      // share of the light of the ground that a steep wall gets: half of what it sees is ground, nine tenths of the light come back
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
  vec3 L = normalize( ( vec4( directLight.direction, 0.0 ) * viewMatrix ).xyz ), V = srf.view; float fine = dot( srf.n, L ), broad = dot( srf.macro, L ), front = srf.snow * smoothstep( 0.38, 0.75, broad ); fine = broad + ( fine - broad ) * ( 1.0 + 1.7 * front );      // a sun that stands before the slope draws nothing: the relief of the snow is deepened by as much as it is lost
  vec3 bleed = vec3( 0.14, 0.20, 0.30 ) * srf.snow; vec3 mu = max( mix( vec3( fine ), vec3( broad ), bleed ) + 0.02 * srf.snow, 0.0 ) * smoothstep( -0.04, 0.10, broad ) * homeShade;
  float shape = 1.0;
  if ( srf.snow > 0.01 ) {
    float m0 = clamp( broad, 0.06, 1.0 ), m1 = clamp( dot( srf.macro, V ), 0.10, 1.0 ), ang = acos( clamp( - dot( L, V ), -1.0, 1.0 ) ) * 57.2958;
    float r = ( 1.247 + 1.186 * ( m0 + m1 ) + 5.157 * m0 * m1 + 11.1 * exp( -0.087 * ang ) + 1.1 * exp( -0.014 * ang ) ) / ( 4.0 * ( m0 + m1 ) ); shape = mix( 1.0, min( r, 2.3 ), srf.snow * 0.85 );
  }
  #ifdef TRACKS
  mu *= mix( vec3( 0.10, 0.12, 0.16 ), vec3( 1.0 ), trackShade );
#endif
  reflectedLight.directDiffuse += directLight.color * mu * shape * srf.albedo * ( RECIPROCAL_PI * mix( 1.0, srf.ao, 0.5 * front ) );
  vec3 H = normalize( L + V ); float lit = max( fine, 0.0 );
  if ( srf.gloss > 0.01 ) { float nh = max( dot( srf.n, H ), 0.0 ), a2 = 0.022, k = nh * nh * ( a2 - 1.0 ) + 1.0, fr = 0.02 + 0.98 * pow( clamp( 1.0 - dot( H, V ), 0.0, 1.0 ), 5.0 ); reflectedLight.directDiffuse += directLight.color * min( a2 / ( PI * k * k ) * fr * 0.25 / max( 0.12, dot( srf.n, V ) ), 6.0 ) * lit * srf.gloss; }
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
    .replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.a = 1.0 - groundStreak( vAerial, srf.snow );')      // alpha of the picture: what the motion streaks leave alone, read by core/post
    .replace('#include <lights_fragment_maps>', THREE.ShaderChunk.lights_fragment_maps.replace('getIBLIrradiance( geometryNormal )', 'PI * shadeLight( srf.n )'))
    .replace('#include <aomap_fragment>', `float occ = srf.ao;      // a slope in the shade turns its back to the sun and faces slopes in full light: they answer, and that is what draws relief in the shade
      reflectedLight.indirectDiffuse *= mix( 0.84 + 0.60 * dot( srf.n, normalize( vec3( - uSunDir.x, 0.3, - uSunDir.z ) ) ), 1.0, srf.wall * ( 1.0 - 0.7 * uTerrainSun ) ); reflectedLight.indirectDiffuse *= mix( vec3( occ ), occ / ( 1.0 - ( 1.0 - occ ) * srf.albedo * 0.85 ), srf.snow );
#ifdef KICKER
      if ( srf.wall > 0.0 ) { // a wall of snow looks at the snow in front of it: where that lies in the sun it lights the wall more than the sky does
        vec2 h1 = normalize( vKNormal.xz ); float seen = 0.5 * ( keyVisibility( vAerial + vec3( h1.x, 0.0, h1.y ) * 2.2 - vec3( 0.0, 0.9 * vCut.y, 0.0 ), vec3( 0.0, 1.0, 0.0 ) ) + keyVisibility( vAerial + vec3( h1.x, 0.0, h1.y ) * 5.0 - vec3( 0.0, vCut.y, 0.0 ), vec3( 0.0, 1.0, 0.0 ) ) );
        reflectedLight.indirectDiffuse += uSunColor * RECIPROCAL_PI * srf.albedo * max( uSunDir.y, 0.15 ) * WALL_BOUNCE * seen * srf.wall * ( 1.0 - 0.9 * min( 1.0, reflectedLight.directDiffuse.g / max( uSunColor.g * RECIPROCAL_PI * 0.6, 1e-4 ) ) ) * ( 1.0 - 0.5 * max( srf.n.y, 0.0 ) ) * occ * ( 0.85 + 0.25 * vCut.z );
      }
#endif
      if ( srf.wood > 0.0 ) reflectedLight.indirectDiffuse *= mix( vec3( 1.0 ), dot( irradiance, vec3( 0.3, 0.5, 0.2 ) ) / max( irradiance, 1e-4 ) * 0.9 + 0.9, srf.wood );      // among snowfields a wood or a rock in the shade is lit by them as much as by the blue sky
      reflectedLight.indirectDiffuse += uFogColor * srf.gloss * 0.30 * pow( clamp( 1.0 - dot( srf.n, srf.view ), 0.0, 1.0 ), 4.0 ) * occ;`);
}
