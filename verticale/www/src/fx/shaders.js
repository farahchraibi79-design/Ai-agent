/** GLSL of the snow particles. Three draw calls: pooled plumes, falling flakes (or ice crystals), ground drift. */
import { AERIAL_PARS } from '../world/atmosphere.glsl.js';
import { SUNMAP_PARS } from '../world/sunmap.glsl.js';
import { SHADOW_PARS } from '../world/sky/shadow.glsl.js';

/** Ground height around the skier: 128 x 128 m toroidal patch kept up to date by particles.js (R32F, metres). */
const GROUND = /* glsl */`
uniform highp sampler2D uSnowPatch; uniform vec2 uPatchC;
float groundH( vec2 p ) {
  vec2 d = abs( p - uPatchC ); if ( max( d.x, d.y ) > 62.0 ) return -1e5;
  ivec2 i = ivec2( floor( p ) ); vec2 f = fract( p );
  float a = texelFetch( uSnowPatch, i & 127, 0 ).r, b = texelFetch( uSnowPatch, ( i + ivec2( 1, 0 ) ) & 127, 0 ).r;
  float c = texelFetch( uSnowPatch, ( i + ivec2( 0, 1 ) ) & 127, 0 ).r, e = texelFetch( uSnowPatch, ( i + 1 ) & 127, 0 ).r;
  return mix( mix( a, b, f.x ), mix( c, e, f.x ), f.y );
}`;

/**
 * World light, evaluated once per vertex (the shared functions are too heavy for so much overdraw): the air between the eye and
 * the sprite is affine in the colour, so transmittance and in-scattering travel as varyings; the key light is occluded by the
 * same cascades, mountains and floodlight cones as everything else.
 */
const WORLD = /* glsl */`
#define dFdx( x ) ( ( x ) * 0.0 )      // the shared functions are written for fragments; there are no derivatives here
#define dFdy( x ) ( ( x ) * 0.0 )
#define fwidth( x ) ( ( x ) * 0.0 )
${AERIAL_PARS}
${SUNMAP_PARS}
${SHADOW_PARS}
void airTo( vec3 p ) { vec3 v = p - cameraPosition; vAirS = applyAerial( vec3( 0.0 ), v ); vAirT = applyAerial( vec3( 1.0 ), v ) - vAirS; }
float keyAt( vec3 p ) { return keyVisibility( p - cameraPosition, uSnowSunDir ); }`;

/** Light reaching a cloud of snow. uSnowSun / uSnowAmb / uSnowLow are radiances of a white card in the sun / in the shade, read from the environment map that lights the ground. */
const LIGHT = /* glsl */`
uniform vec3 uSnowSun, uSnowAmb, uSnowLow, uSnowBounce;      // shade: what falls on top of the snow, and on the sides and from below
varying vec4 vSun;      // sun direction in the sprite's frame (x right, y up, z towards the eye), w = forward lobe
varying float vLit;     // visibility of the key light
varying vec3 vAirT, vAirS;`;

const PHASE = /* glsl */`
uniform vec3 uSnowSunDir;      // same value as uSunDir, own name so that it cannot clash with the shared chunks
float forwardLobe( float c ) { c = max( c, 0.0 ); float c2 = c * c, c8 = c2 * c2 * c2 * c2; return 0.55 * c2 + 1.5 * c8 + 3.2 * c8 * c8 * c8; }`;

const OUTPUT = /* glsl */`
  col = col * vAirT + vAirS;
  gl_FragColor = vec4( col, op );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb *= gl_FragColor.a;`;

export const PLUME_VERTEX = /* glsl */`
#include <common>
attribute vec4 iA; // birth place, birth time
attribute vec4 iB; // birth velocity, life
attribute vec4 iC; // size at birth, size at death, drag (1/s), stretch along the motion
attribute vec4 iD; // tile + random, opacity, spin (rad/s), kind + share of the sunlight that reaches this depth of the plume (0 plume, 1 clings to the ground, 2 solid, 3 shadow on the snow, 4 plume of a weak flow, 5 plume that may stand alone)
uniform float uNow, uNear, uLocalSun, uPixelSize; uniform vec3 uAir, uCamVel, uBody;
varying vec2 vUv; varying vec4 vFx; // opacity, threshold of the dissolve map, its softness, glitter (-1: shadow)
varying float vAbove, vShade; varying vec4 vGnd; varying vec4 vTie; varying float vTone; // vGnd: radiance of the snow below, and how much of the puff is lit like it. vTie: how much its light is measured against that snow, how far it has melted into it, blur (mip levels), what such a cloud sends back on average; vTone: what it may, in times the light of the ground
${GROUND}
${LIGHT}
${PHASE}
${WORLD}
/** Radiance of the snow on the ground below c (ground at height g there), of which the key light reaches the share lit: same law as RE_Direct_Terrain (world/terrain/snow.glsl.js). */
vec3 groundLight( vec3 c, float g, float lit ) {
  vec3 n = normalize( vec3( g - groundH( c.xz + vec2( 0.8, 0.0 ) ), 0.8, g - groundH( c.xz + vec2( 0.0, 0.8 ) ) ) ), V = normalize( cameraPosition - c );
  float nl = dot( n, uSnowSunDir ), m0 = clamp( nl, 0.06, 1.0 ), m1 = clamp( dot( n, V ), 0.10, 1.0 ), ang = acos( clamp( - dot( uSnowSunDir, V ), - 1.0, 1.0 ) ) * 57.2958;
  float shape = mix( 1.0, min( ( 1.247 + 1.186 * ( m0 + m1 ) + 5.157 * m0 * m1 + 11.1 * exp( - 0.087 * ang ) + 1.1 * exp( - 0.014 * ang ) ) / ( 4.0 * ( m0 + m1 ) ), 2.3 ), 0.85 );
  return uSnowSun * lit * max( nl + 0.02, 0.0 ) * smoothstep( - 0.04, 0.10, nl ) * shape * 0.95 + uSnowAmb * 0.86;
}
void main() {
  float age = uNow - iA.w, t = age / iB.w;
  gl_Position = vec4( 0.0, 0.0, 2.0, 1.0 ); vUv = vec2( 0.0 ); vFx = vec4( 0.0 ); vAbove = 0.0; vShade = 0.0; vSun = vec4( 0.0 ); vLit = 0.0; vGnd = vec4( 0.0 ); vTie = vec4( 0.0 ); vTone = 1.0;
  vAirT = vec3( 1.0 ); vAirS = vec3( 0.0 );
  if ( age < 0.0 || t >= 1.0 ) return;
  float tile = floor( iD.x ), rnd = fract( iD.x ), k = iC.z, kind = floor( iD.w ); bool thin = kind == 4.0, lone = kind == 5.0; if ( kind > 3.5 ) kind = 0.0;

  // Exact flight under gravity with linear drag towards the air's velocity (particles.js #arrange does the same sum to sort).
  vec3 drift = uAir * min( 1.0, k * 0.25 ) - vec3( 0.0, 9.81 / k, 0.0 ), rel = iB.xyz - drift; float decay = exp( - k * age );
  vec3 c = iA.xyz + drift * age + rel * ( 1.0 - decay ) / k, vel = drift + rel * decay;
  float size = mix( iC.x, iC.y, kind == 2.0 ? 0.0 : ( 1.0 - exp( - 3.0 * t ) ) * 1.052 );
  float late = kind == 0.0 ? smoothstep( 0.38, 1.0, t ) : 0.0; size *= 1.0 + 0.6 * late;      // the last part of its life: it spreads and thins out evenly, never into islands

  // Turbulence shared by neighbours: the cloud folds as a whole.
  float swirl = kind == 2.0 ? 0.0 : min( age, 1.6 ) * min( 1.0, k * 0.16 );
  vec3 q = iA.xyz * 1.3 + vec3( uNow * 0.7, rnd * 1.5, - uNow * 0.5 );
  c += swirl * vec3( 0.20 * sin( q.z * 1.7 + q.y ) + 0.09 * sin( q.x * 4.1 ), 0.13 * sin( q.x * 2.1 + q.z ) + 0.08 * sin( q.z * 3.7 ), 0.20 * sin( q.x * 1.9 - q.y ) + 0.09 * sin( q.z * 4.3 ) );

  // At first a puff is eaten into: the threshold climbs through the dissolve map. Then it stops climbing and the puff dissolves as a whole. Grains go one by one.
  bool grain = tile > 7.5 && tile < 11.5, rag = ! grain && tile > 3.5; float worn = pow( grain ? t : 0.62 * ( 1.0 - exp( - t / 0.62 ) ), grain ? 1.8 : 1.35 );
  float faint = 1.0 - iD.y;                                                  // thin snow has soft edges, packed snow crisp ones
  vec3 wear = kind == 2.0 ? vec3( 0.30, 0.30, 0.25 ) : grain ? vec3( 0.03 + 0.55 * worn, 0.34 + 0.30 * faint, 1.0 ) : rag ? vec3( 0.95 * worn, 0.62 + 0.45 * faint - 0.30 * t, 0.25 ) : vec3( 0.93 * worn, 0.42 + 0.75 * faint - 0.25 * t, 0.25 );
  wear.y += 0.55 * late;
  if ( kind == 1.0 ) wear = vec3( 0.02 + 0.10 * t, grain ? 0.45 : 0.85, 0.0 );      // a breath of snow thins out as a whole

  float g = groundH( c.xz ), h = c.y - g, op = iD.y;
  vec2 cell = vec2( mod( tile, 4.0 ), 3.0 - floor( tile * 0.25 ) ) + 0.5;
  if ( kind == 3.0 ) {                                                      // shadow of the plume, thrown along the sun ray onto the snow
    if ( g < - 1e4 || uSnowSunDir.y < 0.09 ) return;
    c.xz -= uSnowSunDir.xz * max( h, 0.0 ) / max( uSnowSunDir.y + 0.25, 0.3 ); vec2 s = normalize( uSnowSunDir.xz + 1e-4 );
    c.xz += ( s * position.y * min( 2.2, 0.6 + 0.35 / uSnowSunDir.y ) + vec2( s.y, - s.x ) * position.x ) * size * 0.5;
    c.y = groundH( c.xz ) + 0.03; vec4 mvPosition = viewMatrix * vec4( c, 1.0 );
    vLit = keyAt( c ) * uLocalSun; op *= vLit * smoothstep( 0.0, 0.10, t ) * ( 1.0 - smoothstep( 0.6, 1.0, t ) ) * smoothstep( uNear * 0.5, uNear * 2.0, - mvPosition.z ); if ( op < 0.004 ) return;
    vUv = ( cell + position.xy * 0.5 ) * 0.25; vFx = vec4( op, wear.x * 0.5, 0.9, - 1.0 ); vAbove = 1.0;
    gl_Position = projectionMatrix * vec4( mvPosition.xyz * 0.997, 1.0 ); airTo( c );
    return;
  }
  if ( kind == 2.0 ) op *= smoothstep( - 0.06, 0.0, h );                    // lumps stop where they hit
  else { float rest = size * ( kind == 1.0 ? 0.20 : 0.12 ); if ( g > - 1e4 && h < rest ) { op *= smoothstep( - 1.1, 0.0, h ); c.y = g + rest; } }

  vec4 mv = viewMatrix * vec4( c, 1.0 ); float dist = - mv.z;
  op *= smoothstep( uNear * 0.35, uNear + size * 0.6, dist ) * smoothstep( 0.0, 0.05, t + 0.03 ) * ( 1.0 - smoothstep( 0.86, 1.0, t ) ) * ( kind == 2.0 ? 1.0 : kind == 1.0 ? ( 1.0 - t ) * ( 1.0 - 0.4 * t ) : ( 1.0 - ( grain ? 0.97 : thin ? 0.90 : 0.70 ) * worn ) * ( 1.0 - late ) * ( 1.0 - late ) );     // the last ones to go must not be seen going
  // The skier stays readable: snow between him and the camera is thinned along the line of sight.
  vec3 toBody = uBody - cameraPosition, toC = c - cameraPosition; float far = length( toBody ), s0 = dot( toC, toBody ) / max( far, 1e-3 );
  if ( kind != 2.0 && s0 < far + 0.2 && far < 16.0 ) op *= mix( 0.30, 1.0, smoothstep( 0.25, 1.0 + 0.35 * size, length( toC - toBody * ( s0 / max( far, 1e-3 ) ) ) ) );
  if ( op < 0.004 ) return; 
  float soft = kind == 2.0 ? 0.0 : smoothstep( 0.04, 0.30, 0.5 * projectionMatrix[1][1] * size / dist ); wear.y += 0.55 * soft;      // by its share of the height of the picture: what is that large is out of focus and has no edge, neither in its outline nor in its relief

  // Sprite axes in view space: along the apparent motion when stretched, otherwise turned at random.
  float ang = rnd * 6.2832 + iD.z * age; vec2 ay = vec2( - sin( ang ), cos( ang ) ), stretch = vec2( 1.0 );
  if ( iC.w > 0.0 ) {
    vec3 vv = mat3( viewMatrix ) * ( vel - uCamVel * 0.22 ); float s = length( vv.xy );
    ay = mix( ay, vv.xy / max( s, 1e-3 ), step( 0.4, s ) ); ay = normalize( ay + 1e-4 );
    stretch = vec2( 1.0 / ( 1.0 + 0.22 * iC.w ), 1.0 + iC.w * min( s, 14.0 ) * 0.10 );
  }
  if ( kind == 1.0 ) { vec3 up = mat3( viewMatrix ) * vec3( 0.0, 1.0, 0.0 ); ay = normalize( up.xy + vec2( 0.0, 1e-3 ) ); stretch = vec2( 1.25, 0.70 ); }
  vec2 ax = vec2( ay.y, - ay.x ), corner = position.xy * stretch * size * 0.5;
  if ( kind == 2.0 ) corner *= max( 1.0, uPixelSize * 2.2 * dist / size );      // a grain never gets thinner than a pixel, it gets paler
  mv.xy += ax * corner.x + ay * corner.y; if ( kind == 2.0 ) op *= min( 1.0, size / ( uPixelSize * 2.2 * dist ) );

  vec3 world = c + ( vec4( ( ax * corner.x + ay * corner.y ), 0.0, 0.0 ) * viewMatrix ).xyz;
  float gc = groundH( world.xz ); vAbove = kind == 2.0 ? 1.0 : gc < - 1e4 ? 1.0 : ( world.y - gc ) / ( 0.06 + size * 0.20 );

  vec3 L = mat3( viewMatrix ) * uSnowSunDir; vSun.xyz = vec3( dot( L.xy, ax ), dot( L.xy, ay ), L.z );
  vSun.w = forwardLobe( dot( normalize( c - cameraPosition ), uSnowSunDir ) );
  vLit = keyAt( c ) * ( g > - 1e4 ? uLocalSun : 1.0 );
  // Snow in the air near the snow on the ground is measured against it: vTie.x of a plume (the fragment shader keeps it from ever being the darker of the two), all of what clings, most of a thin flow; a lump keeps some of its own shade.
  bool over = g > - 1e4; vGnd = vec4( over ? groundLight( c, g, vLit ) : vec3( 0.0 ), ! over || kind == 2.0 ? 0.0 : kind == 1.0 ? 1.0 : ( thin ? 0.85 : 0.0 ) * ( 1.0 - smoothstep( 0.12, 0.75, h ) ) );
  vTie = vec4( over ? ( kind == 2.0 ? 0.7 : 1.0 ) * ( 1.0 - 0.5 * smoothstep( 0.7, 2.2, h ) - 0.5 * smoothstep( 2.2, 5.0, h ) ) : 0.0, late, soft * ( 2.7 + max( 0.0, log2( size / ( dist * uPixelSize * 256.0 ) ) ) ), 1.0 );
  const vec3 Y = vec3( 0.2126, 0.7152, 0.0722 ); float G = max( dot( vGnd.rgb, Y ), 1e-4 ), sky = dot( uSnowAmb, Y );
  // What such a cloud sends back on average, and what it may: the camera sees its bright side or its dark one, but none is darker than the ground, and the brightest does not burn out. A low sun brushes the ground and hits the cloud in full (R).
  vTie.w = max( dot( uSnowSun, Y ) * vLit * ( 0.30 + 0.76 * mix( 0.56, 0.90, vSun.z > 0.0 ? vSun.z * vSun.z : 0.0 ) + 0.25 * vSun.w ) * mix( 0.70, 0.93, 0.5 + 0.5 * vSun.z ) + sky * 0.80, 1e-4 );
#ifdef KEY_FLOOD
  const float LIFT = 0.10, SIDE = 0.17; if ( lone ) vTie.x *= 0.70;          // a burst keeps some light of its own, or it would melt into the piste
#else
  const float LIFT = 0.03, SIDE = 0.07; if ( lone ) vTie.x *= 0.35;                                    // by day the piste itself is close to the white of the picture: what stands out there is the relief of the cloud, above all in the large billows of powder
  if ( kind == 0.0 && tile < 3.5 ) vTie.x *= 1.0 - 0.65 * smoothstep( 0.65, 1.05, iC.y ) * smoothstep( 0.70, 0.95, iB.w );
#endif
  float R = max( vTie.w / G - 1.0, 0.0 ); vTone = 1.0 + LIFT + SIDE * ( 1.0 - sky * 0.86 / G ) + 0.45 * R * R / ( R * R + 8.0 );
  bool flip = rnd > 0.5 && kind == 0.0; vUv = ( cell + position.xy * vec2( flip ? - 0.5 : 0.5, 0.5 ) ) * 0.25; if ( flip ) vSun.x = - vSun.x;
  vShade = fract( iD.w ) * 1.0101; vFx = vec4( op, wear );
  gl_Position = projectionMatrix * mv;
  airTo( c );
}`;

export const PLUME_FRAGMENT = /* glsl */`
#include <common>
uniform sampler2D uMapA, uMapB; uniform float uNow;
varying vec2 vUv; varying vec4 vFx; varying float vAbove, vShade; varying vec4 vGnd; varying vec4 vTie; varying float vTone;
${LIGHT}
void main() {
  vec3 b = texture2D( uMapB, vUv, vTie.z + ( vFx.w > 0.9 ? - 0.8 : 0.0 ) ).rgb; float raw = b.z;
  float op = smoothstep( vFx.y, vFx.y + vFx.z, raw ) * vFx.x * clamp( vAbove, 0.0, 1.0 );
  if ( op < 0.003 ) discard;
  vec3 col;
  if ( vFx.w < - 0.5 ) col = uSnowAmb * 0.86;
  else {
    vec3 a = texture2D( uMapA, vUv, vTie.z ).rgb, w = vSun.xyz * vSun.xyz; float open = ( a.x + a.y + a.z + b.x ) * 0.25;                              // open: how far this spot is from the heart of the puff
    float side = w.x * ( vSun.x > 0.0 ? a.x : a.y ) + w.y * ( vSun.y > 0.0 ? a.z : b.x ) + w.z * ( vSun.z > 0.0 ? min( 1.0, 0.32 + 0.95 * open ) : b.y );
    float thin = 1.0 - 0.75 * raw, spark = fract( sin( dot( floor( vUv * 620.0 ), vec2( 12.9898, 78.233 ) ) + floor( uNow * 24.0 ) * 0.37 ) * 43758.5453 );
    float sun = ( 0.30 + 0.76 * side ) * mix( 0.45, 1.0, vShade ) + vSun.w * ( 0.30 + b.y ) * thin * 0.75 * ( 0.10 + 0.90 * vShade ) + vFx.w * step( 0.955, spark ) * ( 0.4 + 1.6 * vSun.w ) * raw * vShade;
    col = uSnowSun * ( vLit * sun ) + mix( uSnowLow, uSnowAmb, 0.35 + 0.5 * a.z ) * ( ( 0.80 + 0.34 * open ) * mix( 0.80, 1.04, vShade ) ) + uSnowBounce * ( vLit * b.x );
    // Snow does not absorb: what enters a cloud of it comes out again, on every side, and the piste lights it from below. So its dark side is no darker than the piste, and its bright side stands out less the more it has thinned out.
    float own = dot( col, vec3( 0.2126, 0.7152, 0.0722 ) ), rel = own / vTie.w - 1.0, tone = vTone * ( 1.0 + ( rel < 0.0 ? 1.0 : 0.32 ) * rel ), ground = dot( vGnd.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ); tone = tone > 1.02 ? tone : 1.02 - ( 0.28 - 0.18 * vTie.x ) * ( 1.0 - exp( ( tone - 1.02 ) / ( 0.28 - 0.18 * vTie.x ) ) );
    vec3 hue = mix( vGnd.rgb, col * ( ground / max( own, 1e-4 ) ), 0.5 + 1.2 * clamp( vTone - 1.2, 0.0, 0.35 ) );      // as bright as the ground; at sunset the cloud is in the sun while the ground is half in the light of the sky
    col = mix( col, hue * mix( min( tone, 1.8 ), 1.05, 0.9 * vTie.y ), vTie.x );
    col = mix( col, hue * ( 0.96 + 0.12 * raw + 0.30 * vSun.w * vLit * thin ), vGnd.w );
  }
${OUTPUT}
}`;

/**
 * Falling snow: every flake is one small quad of its own, in three boxes wrapped around the camera (close, middle, far), so that there is no sprite to see an edge of.
 * A flake is a soft ellipse from where it is to where it was when the shutter opened, never longer than three and a half times its width.
 */
export const FLAKE_VERTEX = /* glsl */`
#include <common>
attribute vec4 iR;      // four uniform randoms
uniform float uNow, uShutter, uCrystal, uPixel, uAmount; uniform vec3 uDrift, uFlakeVel, uCamVel;
varying vec2 vUv; varying vec3 vFx;
${LIGHT}
${PHASE}
${WORLD}
void main() {
  gl_Position = vec4( 0.0, 0.0, 2.0, 1.0 ); vUv = vec2( 0.0 ); vFx = vec3( 0.0 ); vSun = vec4( 0.0 ); vLit = 0.0;
  vAirT = vec3( 1.0 ); vAirS = vec3( 0.0 );
  float layer = float( gl_InstanceID % 20 ); layer = layer < 5.0 ? 0.0 : layer < 15.0 ? 1.0 : 2.0;    // 5 close, 10 in the middle, 5 far out of 20
  vec3 box = uCrystal > 0.5 ? vec3( 26.0, 9.0, 26.0 ) : layer < 0.5 ? vec3( 9.0, 7.0, 9.0 ) : layer < 1.5 ? vec3( 19.0, 12.0, 19.0 ) : vec3( 42.0, 22.0, 42.0 );
  float fall = ( uCrystal > 0.5 ? 0.25 : 1.0 ) * ( 0.75 + 0.6 * iR.w );
  vec3 flutter = vec3( sin( uNow * ( 1.1 + iR.x ) + iR.y * 40.0 ), 0.0, cos( uNow * ( 0.9 + iR.z ) + iR.x * 40.0 ) ) * ( uCrystal > 0.5 ? 0.12 : 0.22 );
  vec3 p = iR.xyz * box + uDrift * ( 0.85 + 0.3 * iR.w ) - vec3( 0.0, fall * uNow, 0.0 ) + flutter;
  p = cameraPosition + ( fract( ( p - cameraPosition ) / box ) - 0.5 ) * box;
  vec3 e = abs( p - cameraPosition ) / ( box * 0.5 ); float edge = 1.0 - smoothstep( 0.55, 1.0, max( e.x, max( e.y, e.z ) ) );
  vec4 a = viewMatrix * vec4( p, 1.0 ); if ( a.z > - 0.45 || edge <= 0.0 ) return;
  vec3 rel = mat3( viewMatrix ) * ( uFlakeVel - vec3( 0.0, fall, 0.0 ) - uCamVel );
  float op = edge * uAmount, dist = - a.z, focal = projectionMatrix[1][1], aspect = focal / projectionMatrix[0][0], w3 = iR.w * iR.w * iR.w;
  vec4 ca = projectionMatrix * a;
  // Width on the picture: the flake (5 to 20 mm across, as they fall in clusters), its blur when it is close to the lens, and never less than a pixel: what is smaller gets paler.
#ifdef KEY_FLOOD
  const float BIG = 1.0, THIN = 0.75;                                      // THIN: how much paler a streak is than a dot
#else
  const float BIG = 1.8, THIN = 0.3;                                                  // by day the sky is as bright as they are: only the larger ones are seen
#endif
  float r0 = ( uCrystal > 0.5 ? 0.0016 : ( 0.0022 + 0.0030 * iR.x + 0.0046 * w3 ) * BIG ) * focal / dist, blur = 0.0060 * max( 0.0, 1.0 / dist - 0.35 ), r = max( r0 + blur, uPixel * ( 0.85 + 0.45 * iR.y ) ), cover = r0 / r;
  vec4 b = a; b.xyz -= rel * uShutter; b.z = min( b.z, - 0.3 ); vec4 cb = projectionMatrix * b;
  vec2 d = ( ca.xy / ca.w - cb.xy / cb.w ) * vec2( aspect, 1.0 ); float len = length( d ); vec2 dir = len > 1e-5 ? d / len : vec2( 0.0, 1.0 );
  float half_ = min( len * 0.5, uCrystal > 0.5 ? 0.0 : r * 2.5 ), l = r + half_;
  op *= mix( 1.0, cover * cover, layer > 1.5 ? 0.50 : 0.62 ) * ( r / mix( r, l, THIN ) ) * ( 1.0 - smoothstep( 0.0042 * BIG, 0.0080 * BIG, r ) );
  op *= mix( 1.35, 0.95, blur / r );
#ifdef KEY_FLOOD
  vSun.x = mix( 0.95, 1.45, iR.z );                                       // lit by the lamps against the dark
#else
  vSun.x = uCrystal > 0.5 ? mix( 0.95, 1.45, iR.z ) : mix( 0.55, 0.82, iR.z );                                       // seen from below, where less light comes from: a grey speck against the white sky and the snow, a white one against the forest
#endif
  if ( uCrystal > 0.5 ) {                                                 // plates flash when a face lines up with the sun
    float f = sin( uNow * ( 1.5 + 5.0 * iR.x ) + iR.z * 60.0 ); f = pow( max( f, 0.0 ), 26.0 );
    op = edge * uAmount * f * smoothstep( 2.0, 4.5, dist ) * mix( 1.0, cover * cover, 0.35 );
  }
  if ( op < 0.004 ) return;
  vec2 o = ( vec2( dir.y, - dir.x ) * position.x * r + dir * position.y * l ) * 1.6; ca.xy += ( vec2( o.x / aspect, o.y ) - dir * vec2( 1.0 / aspect, 1.0 ) * half_ ) * ca.w; gl_Position = ca;
  vSun.w = forwardLobe( dot( normalize( p - cameraPosition ), uSnowSunDir ) ) * ( uCrystal > 0.5 ? 6.0 : 1.0 ) + ( uCrystal > 0.5 ? 1.5 : 0.0 ); vLit = keyAt( p );
  vUv = position.xy * 1.6; vFx = vec3( min( op, 1.0 ), 0.0, 0.0 );
  airTo( p );
}`;

export const FLAKE_FRAGMENT = /* glsl */`
#include <common>
varying vec2 vUv; varying vec3 vFx;
${LIGHT}
void main() {
  float r2 = dot( vUv, vUv ), op = vFx.x * ( exp( - 2.2 * r2 ) - 0.0036 ); if ( op < 0.003 ) discard;
  vec3 col = ( uSnowSun * vLit * ( 0.55 + 1.1 * vSun.w ) + mix( uSnowAmb, uSnowLow, 0.4 ) ) * vSun.x;
${OUTPUT}
}`;

export const DRIFT_VERTEX = /* glsl */`
#include <common>
attribute vec4 iR;
uniform float uNow, uAmount; uniform vec3 uSwept, uSweep;      // way and speed of the wind along the ground
varying vec2 vUv; varying vec3 vFx;
${GROUND}
${LIGHT}
${PHASE}
${WORLD}
void main() {
  gl_Position = vec4( 0.0, 0.0, 2.0, 1.0 ); vUv = vec2( 0.0 ); vFx = vec3( 0.0 ); vSun = vec4( 0.0 ); vLit = 0.0;
  vAirT = vec3( 1.0 ); vAirS = vec3( 0.0 );
  vec2 wind = normalize( uSweep.xz + 1e-4 ), across = vec2( - wind.y, wind.x );
  vec2 p = iR.xy * 116.0 + uSwept.xz * ( 0.62 + 0.5 * iR.z ) + across * 1.6 * sin( uNow * 0.5 + iR.w * 30.0 );
  p = uPatchC + ( fract( ( p - uPatchC ) / 116.0 ) - 0.5 ) * 116.0;
  vec2 e = abs( p - uPatchC ) / 58.0; float op = uAmount * ( 1.0 - smoothstep( 0.72, 1.0, max( e.x, e.y ) ) );
  // Gusts sweep across the slope; snow snakes only show inside them.
  vec2 g = ( p - uSwept.xz * 0.55 ) * 0.045; float gust = sin( g.x * 1.9 + 1.7 * sin( g.y * 1.3 ) ) * sin( g.y * 2.3 + 1.3 * sin( g.x * 1.7 ) );
  op *= smoothstep( - 0.35, 0.55, gust ) * ( 0.45 + 0.55 * iR.w ) * ( 0.65 + 0.35 * sin( uNow * ( 0.7 + iR.z ) + iR.x * 50.0 ) );
  if ( op < 0.004 ) return;
  float len = 4.5 + 8.0 * iR.z, high = ( 0.38 + 0.95 * iR.w * iR.w ) * ( 0.55 + 0.75 * uAmount );
  vec2 q = p + wind * position.x * len * 0.5; float y = groundH( q ); if ( y < - 1e4 ) return;
  vec3 w = vec3( q.x, y - 0.02, q.y ); vec3 eye = cameraPosition - w; float dist = length( eye );
  vec3 up = normalize( vec3( 0.0, 1.0, 0.0 ) + 0.55 * normalize( eye ) );   // leans to the eye so that it never becomes a line
  w += up * high * ( position.y * 0.5 + 0.5 );
  op *= smoothstep( 1.6, 5.0, dist );
  vec4 mvPosition = viewMatrix * vec4( w, 1.0 ); gl_Position = projectionMatrix * vec4( mvPosition.xyz * 0.982, 1.0 ); if ( op < 0.004 ) gl_Position = vec4( 0.0, 0.0, 2.0, 1.0 );
  vSun = vec4( 0.0, 0.7, 0.0, forwardLobe( - dot( eye / dist, uSnowSunDir ) ) ); vLit = keyAt( w );
  vUv = ( vec2( 3.0, 0.0 ) + 0.5 + position.xy * vec2( 0.5, 0.485 ) ) * 0.25; vFx = vec3( op, position.y * 0.5 + 0.5, 0.0 );
  airTo( w );
}`;

export const DRIFT_FRAGMENT = /* glsl */`
#include <common>
uniform sampler2D uMapB;
varying vec2 vUv; varying vec3 vFx;
${LIGHT}
void main() {
  float op = min( texture2D( uMapB, vUv ).b * vFx.x * 2.6, 0.85 ); if ( op < 0.003 ) discard;
  vec3 col = uSnowSun * vLit * ( mix( 0.26, 1.30, smoothstep( 0.10, 0.85, vFx.y ) ) + 0.9 * vSun.w ) + mix( uSnowLow, uSnowAmb, 0.4 ) * mix( 0.85, 1.12, vFx.y );   // the base of a snow snake sits in its own shade
${OUTPUT}
}`;


/** Environment map -> bytes: four directions times three channels in a row of 12 pixels, 24 bits per value, 8 = full scale. */
export const PROBE_FRAGMENT = /* glsl */`
#include <common>
#include <cube_uv_reflection_fragment>
uniform sampler2D envMap; uniform vec3 uDirs[ 4 ];
void main() {
  int i = int( gl_FragCoord.x ), k = i / 3; vec3 d = k == 0 ? uDirs[ 0 ] : k == 1 ? uDirs[ 1 ] : k == 2 ? uDirs[ 2 ] : uDirs[ 3 ], c = textureCubeUV( envMap, d, 1.0 ).rgb;
  float v = clamp( ( i % 3 == 0 ? c.r : i % 3 == 1 ? c.g : c.b ) / 8.0, 0.0, 0.9999 ) * 255.0, a = floor( v ), b = floor( fract( v ) * 255.0 ); gl_FragColor = vec4( a, b, floor( fract( fract( v ) * 255.0 ) * 255.0 ), 255.0 ) / 255.0;
}`;
