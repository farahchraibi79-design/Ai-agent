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

/** Light reaching a cloud of snow. uSnowSun / uSnowAmb are radiances of a white sunlit / shaded snow patch. */
const LIGHT = /* glsl */`
uniform vec3 uSnowSun, uSnowAmb, uSnowBounce;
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
attribute vec4 iD; // tile + random, opacity, spin (rad/s), kind + share of sunlight lost in the plume (0 plume, 1 clings to the ground, 2 solid, 3 shadow on the snow)
uniform float uNow, uNear, uLocalSun; uniform vec3 uAir, uCamVel, uBody;
varying vec2 vUv; varying vec3 vFx; // opacity, erosion, glitter
varying float vAbove, vShade;
${GROUND}
${LIGHT}
${PHASE}
${WORLD}
void main() {
  float age = uNow - iA.w, t = age / iB.w;
  gl_Position = vec4( 0.0, 0.0, 2.0, 1.0 ); vUv = vec2( 0.0 ); vFx = vec3( 0.0 ); vAbove = 0.0; vShade = 0.0; vSun = vec4( 0.0 ); vLit = 0.0;
  vAirT = vec3( 1.0 ); vAirS = vec3( 0.0 );
  if ( age < 0.0 || t >= 1.0 ) return;
  float tile = floor( iD.x ), rnd = fract( iD.x ), k = iC.z, kind = floor( iD.w ), lost = fract( iD.w );

  // Exact flight under gravity with linear drag towards the air's velocity.
  vec3 drift = uAir * min( 1.0, k * 0.25 ) - vec3( 0.0, 9.81 / k, 0.0 ), rel = iB.xyz - drift; float decay = exp( - k * age );
  vec3 c = iA.xyz + drift * age + rel * ( 1.0 - decay ) / k, vel = drift + rel * decay;
  float size = mix( iC.x, iC.y, kind == 2.0 ? 0.0 : 1.0 - exp( - 2.6 * t ) * ( 1.0 - t ) );

  // Turbulence shared by neighbours: the cloud folds as a whole.
  float swirl = min( age, 1.6 ) * min( 1.0, k * 0.16 );
  vec3 q = iA.xyz * 1.3 + vec3( uNow * 0.7, rnd * 1.5, - uNow * 0.5 );
  c += swirl * vec3( 0.20 * sin( q.z * 1.7 + q.y ) + 0.09 * sin( q.x * 4.1 ), 0.13 * sin( q.x * 2.1 + q.z ) + 0.08 * sin( q.z * 3.7 ), 0.20 * sin( q.x * 1.9 - q.y ) + 0.09 * sin( q.z * 4.3 ) );

  float g = groundH( c.xz ), h = c.y - g, op = iD.y;
  if ( kind == 3.0 ) {                                                      // shadow of the plume, thrown along the sun ray onto the snow
    if ( g < - 1e4 || uSnowSunDir.y < 0.09 ) return;
    c.xz -= uSnowSunDir.xz * max( h, 0.0 ) / max( uSnowSunDir.y + 0.25, 0.3 ); vec2 s = normalize( uSnowSunDir.xz + 1e-4 );
    c.xz += ( s * position.y * min( 2.2, 0.6 + 0.35 / uSnowSunDir.y ) + vec2( s.y, - s.x ) * position.x ) * size * 0.5;
    c.y = groundH( c.xz ) + 0.03; vec4 mvPosition = viewMatrix * vec4( c, 1.0 );
    vLit = keyAt( c ) * uLocalSun; op *= vLit * smoothstep( 0.0, 0.12, t ) * ( 1.0 - smoothstep( 0.45, 1.0, t ) ) * smoothstep( uNear * 0.5, uNear * 2.0, - mvPosition.z ); if ( op < 0.004 ) return;
    vUv = ( vec2( mod( tile, 4.0 ), 3.0 - floor( tile * 0.25 ) ) + 0.5 + position.xy * 0.5 ) * 0.25; vFx = vec3( op, 0.0, - 1.0 ); vAbove = 1.0;
    gl_Position = projectionMatrix * vec4( mvPosition.xyz * 0.997, 1.0 ); airTo( c );
    return;
  }
  if ( kind == 2.0 ) op *= smoothstep( - 0.06, 0.0, h );                    // lumps stop where they hit
  else { float rest = kind == 1.0 ? size * 0.32 : size * 0.12; if ( g > - 1e4 && h < rest ) { op *= smoothstep( - 1.1, 0.0, h ); c.y = g + rest; } }

  vec4 mv = viewMatrix * vec4( c, 1.0 ); float dist = - mv.z;
  op *= smoothstep( uNear * 0.35, uNear + size * 0.6, dist ) * smoothstep( 0.0, 0.06, t + 0.03 ) * ( 1.0 - smoothstep( 0.55, 1.0, t ) );
  // The skier stays readable: snow between him and the camera is thinned along the line of sight.
  vec3 toBody = uBody - cameraPosition, toC = c - cameraPosition; float far = length( toBody ), s0 = dot( toC, toBody ) / max( far, 1e-3 );
  if ( kind != 2.0 && s0 < far + 0.2 && far < 16.0 ) op *= mix( 0.30, 1.0, smoothstep( 0.25, 1.15 + 0.35 * size, length( toC - toBody * ( s0 / max( far, 1e-3 ) ) ) ) );
  if ( op < 0.004 ) return;

  // Sprite axes in view space: along the apparent motion when stretched, otherwise turned at random.
  float ang = rnd * 6.2832 + iD.z * age; vec2 ay = vec2( - sin( ang ), cos( ang ) ), stretch = vec2( 1.0 );
  if ( iC.w > 0.0 ) {
    vec3 vv = mat3( viewMatrix ) * ( vel - uCamVel * 0.22 ); float s = length( vv.xy );
    ay = mix( ay, vv.xy / max( s, 1e-3 ), step( 0.4, s ) ); ay = normalize( ay + 1e-4 );
    stretch = vec2( 1.0 / ( 1.0 + 0.22 * iC.w ), 1.0 + iC.w * min( s, 14.0 ) * 0.10 );
  }
  if ( kind == 1.0 ) { ay = vec2( 0.0, 1.0 ); stretch.y = 0.62; }
  vec2 ax = vec2( ay.y, - ay.x ), corner = position.xy * stretch * size * 0.5;
  mv.xy += ax * corner.x + ay * corner.y;

  vec3 world = c + ( vec4( ( ax * corner.x + ay * corner.y ), 0.0, 0.0 ) * viewMatrix ).xyz;
  float gc = groundH( world.xz ); vAbove = kind == 2.0 ? 1.0 : gc < - 1e4 ? 1.0 : ( world.y - gc ) / ( 0.10 + size * 0.22 );

  vec3 L = mat3( viewMatrix ) * uSnowSunDir; vSun.xyz = vec3( dot( L.xy, ax ), dot( L.xy, ay ), L.z );
  vSun.w = forwardLobe( dot( normalize( c - cameraPosition ), uSnowSunDir ) );
  vLit = keyAt( c ) * ( g > - 1e4 ? uLocalSun : 1.0 );
  vUv = ( vec2( mod( tile, 4.0 ), 3.0 - floor( tile * 0.25 ) ) + 0.5 + position.xy * vec2( rnd > 0.5 && kind == 0.0 ? - 0.5 : 0.5, 0.5 ) ) * 0.25;
  if ( rnd > 0.5 && kind == 0.0 ) vSun.x = - vSun.x;
  vShade = 1.0 - lost * ( 1.0 - 0.7 * t ); vFx = vec3( op, kind == 2.0 ? 0.0 : 0.62 * t * t, tile > 7.5 && tile < 11.5 ? 1.0 : 0.25 );
  gl_Position = projectionMatrix * mv;
  airTo( c );
}`;

export const PLUME_FRAGMENT = /* glsl */`
#include <common>
uniform sampler2D uMapA, uMapB; uniform float uNow, uFlat;
varying vec2 vUv; varying vec3 vFx; varying float vAbove, vShade;
${LIGHT}
void main() {
  vec3 b = texture2D( uMapB, vUv, vFx.z > 0.9 ? - 1.0 : 0.0 ).rgb; float raw = b.z;
  float op = smoothstep( vFx.y * 0.8, vFx.y * 0.8 + 1.0 - 0.45 * vFx.y, raw ) * vFx.x * clamp( vAbove, 0.0, 1.0 );   // thin parts dissolve first
  if ( op < 0.002 ) discard;
  vec3 col;
  if ( vFx.z < - 0.5 ) col = uSnowAmb * 0.82;
  else {
    vec3 a = texture2D( uMapA, vUv ).rgb, w = vSun.xyz * vSun.xyz;
    float side = w.x * ( vSun.x > 0.0 ? a.x : a.y ) + w.y * ( vSun.y > 0.0 ? a.z : b.x ) + w.z * ( vSun.z > 0.0 ? 1.0 - 0.18 * raw : b.y );
    side = 0.40 + 0.66 * side;                                              // snow hardly absorbs: light leaks deep into the cloud
    float thin = 1.0 - 0.72 * raw, spark = fract( sin( dot( floor( vUv * 620.0 ), vec2( 12.9898, 78.233 ) ) + floor( uNow * 24.0 ) * 0.37 ) * 43758.5453 );
    float sun = side * ( 0.83 + 0.25 * thin ) + vSun.w * ( 0.30 + b.y ) * thin * 0.75 + vFx.z * step( 0.955, spark ) * ( 0.5 + 1.6 * vSun.w ) * raw;
    col = uSnowSun * mix( vec3( 0.86, 0.97, 1.16 ), vec3( 1.0 ), vShade * min( side, 1.0 ) ) * ( vLit * vShade * sun ) + uSnowAmb * ( mix( 0.62 + 0.55 * a.z, 0.16 + 0.98 * a.z, uFlat ) * mix( 1.0, vShade, 0.25 + 0.75 * uFlat ) ) + uSnowBounce * ( vLit * b.x );
  }
${OUTPUT}
}`;

export const FLAKE_VERTEX = /* glsl */`
#include <common>
attribute vec4 iR;      // four uniform randoms
uniform float uNow, uShutter, uCrystal, uSheets, uPixel, uAmount; uniform vec3 uDrift, uFlakeVel, uCamVel;
varying vec2 vUv; varying vec3 vFx;
${LIGHT}
${PHASE}
${WORLD}
void main() {
  gl_Position = vec4( 0.0, 0.0, 2.0, 1.0 ); vUv = vec2( 0.0 ); vFx = vec3( 0.0 ); vSun = vec4( 0.0 ); vLit = 0.0;
  vAirT = vec3( 1.0 ); vAirS = vec3( 0.0 );
  vSun.x = mix( 0.60, 1.12, iR.x );                                       // a flake against a bright slope is a grey speck, against the forest a white one
  float id = float( gl_InstanceID ); bool sheet = id < uSheets;
  vec3 box = sheet ? vec3( 74.0, 34.0, 74.0 ) : uCrystal > 0.5 ? vec3( 26.0, 9.0, 26.0 ) : vec3( 18.0, 11.0, 18.0 );
  float fall = ( uCrystal > 0.5 ? 0.25 : 1.0 ) * ( 0.75 + 0.6 * iR.w );
  vec3 flutter = vec3( sin( uNow * ( 1.1 + iR.x ) + iR.y * 40.0 ), 0.0, cos( uNow * ( 0.9 + iR.z ) + iR.x * 40.0 ) ) * ( uCrystal > 0.5 ? 0.12 : 0.22 );
  vec3 p = iR.xyz * box + uDrift * ( 0.85 + 0.3 * iR.w ) - vec3( 0.0, fall * uNow, 0.0 ) + flutter;
  p = cameraPosition + ( fract( ( p - cameraPosition ) / box ) - 0.5 ) * box;
  vec3 e = abs( p - cameraPosition ) / ( box * 0.5 ); float edge = 1.0 - smoothstep( 0.7, 1.0, max( e.x, max( e.y, e.z ) ) );
  vec4 a = viewMatrix * vec4( p, 1.0 ); if ( a.z > - 0.35 || edge <= 0.0 ) return;
  vec3 rel = mat3( viewMatrix ) * ( uFlakeVel - vec3( 0.0, fall, 0.0 ) - uCamVel );
  float op = edge * uAmount, dist = - a.z;
  vSun.w = forwardLobe( dot( normalize( p - cameraPosition ), uSnowSunDir ) ); vLit = keyAt( p );
  if ( sheet ) {                                                          // far flakes, many per sprite
    if ( dist < 5.0 ) return;
    vSun.x = mix( 0.74, 1.0, iR.x ); float s = 1.6 + 2.2 * iR.w, ang = atan( rel.x, rel.y ); mat2 r = mat2( cos( ang ), - sin( ang ), sin( ang ), cos( ang ) );
    a.xy += r * ( position.xy * vec2( 1.0, 1.0 + min( 1.6, length( rel.xy ) * uShutter * 0.9 ) ) * s );
    float tile = 8.0 + floor( iR.x * 3.99 );
    vUv = ( vec2( tile - 8.0, 1.0 ) + 0.5 + position.xy * 0.5 ) * 0.25; vFx = vec3( op * 0.42 * smoothstep( 5.0, 12.0, dist ), 1.0, 0.0 );
    gl_Position = projectionMatrix * a; airTo( p );
    return;
  }
  // One flake: a capsule from where it is to where it was when the shutter opened.
  vec4 b = a; b.xyz -= rel * uShutter; b.z = min( b.z, - 0.3 );
  vec4 ca = projectionMatrix * a, cb = projectionMatrix * b; float aspect = projectionMatrix[1][1] / projectionMatrix[0][0];
  vec2 sa = ca.xy / ca.w, sb = cb.xy / cb.w, d = ( sa - sb ) * vec2( aspect, 1.0 ); float len = length( d );
  vec2 dir = len > 1e-5 ? d / len : vec2( 0.0, 1.0 );
  float radius = uCrystal > 0.5 ? 0.0020 + 0.002 * iR.w : 0.0068 + 0.013 * iR.w * iR.w * iR.w * iR.w;
  bool head = position.y > 0.0; vec4 cc = head ? ca : cb;
  float r0 = radius * projectionMatrix[1][1] / dist, r = max( r0, uPixel );
  vec2 o = ( vec2( dir.y, - dir.x ) * position.x + dir * position.y ) * max( radius * projectionMatrix[1][1] / ( head ? - a.z : - b.z ), uPixel );
  cc.xy += vec2( o.x / aspect, o.y ) * cc.w; gl_Position = cc;
  float spread = ( r0 / r ) * ( r0 / r );                                 // sub-pixel flakes keep their energy
  float smear = r / ( r + 0.5 * len );
  op *= mix( 1.0, spread, 0.4 ) * pow( smear, 0.40 ) * smoothstep( 0.35, 1.1, dist ) * 2.4;
  if ( uCrystal > 0.5 ) {                                                 // plates flash when a face lines up with the sun
    float f = sin( uNow * ( 1.5 + 5.0 * iR.x ) + iR.z * 60.0 ); f = pow( max( f, 0.0 ), 26.0 );
    op = edge * uAmount * f * smoothstep( 0.35, 1.5, dist ) * mix( 1.0, spread, 0.35 ); vSun.w = 1.5 + 6.0 * vSun.w;
  }
  if ( op < 0.003 ) gl_Position = vec4( 0.0, 0.0, 2.0, 1.0 );
  vUv = vec2( position.x, head ? 1.0 : - 1.0 ); vFx = vec3( min( op, 1.0 ), 0.0, len / max( r, 1e-5 ) );
  airTo( p );
}`;

export const FLAKE_FRAGMENT = /* glsl */`
#include <common>
uniform sampler2D uMapB;
varying vec2 vUv; varying vec3 vFx;
${LIGHT}
void main() {
  float op;
  if ( vFx.y > 0.5 ) op = texture2D( uMapB, vUv ).b * vFx.x;
  else { float l = 0.5 * vFx.z + 1.0, y = max( abs( vUv.y ) * l - 0.5 * vFx.z, 0.0 ); float r2 = vUv.x * vUv.x + y * y; op = vFx.x * exp( - 2.6 * r2 ) * smoothstep( 1.0, 0.6, r2 ); }
  if ( op < 0.003 ) discard;
  vec3 col = ( uSnowSun * vLit * ( 0.55 + 1.1 * vSun.w ) + uSnowAmb ) * vSun.x;
${OUTPUT}
}`;

export const DRIFT_VERTEX = /* glsl */`
#include <common>
attribute vec4 iR;
uniform float uNow, uAmount; uniform vec3 uDrift, uAir;
varying vec2 vUv; varying vec3 vFx;
${GROUND}
${LIGHT}
${PHASE}
${WORLD}
void main() {
  gl_Position = vec4( 0.0, 0.0, 2.0, 1.0 ); vUv = vec2( 0.0 ); vFx = vec3( 0.0 ); vSun = vec4( 0.0 ); vLit = 0.0;
  vAirT = vec3( 1.0 ); vAirS = vec3( 0.0 );
  vec2 wind = normalize( uAir.xz + 1e-4 ), across = vec2( - wind.y, wind.x );
  vec2 p = iR.xy * 116.0 + uDrift.xz * ( 0.62 + 0.5 * iR.z ) + across * 1.6 * sin( uNow * 0.5 + iR.w * 30.0 );
  p = uPatchC + ( fract( ( p - uPatchC ) / 116.0 ) - 0.5 ) * 116.0;
  vec2 e = abs( p - uPatchC ) / 58.0; float op = uAmount * ( 1.0 - smoothstep( 0.72, 1.0, max( e.x, e.y ) ) );
  // Gusts sweep across the slope; snow snakes only show inside them.
  vec2 g = ( p - uDrift.xz * 0.55 ) * 0.045; float gust = sin( g.x * 1.9 + 1.7 * sin( g.y * 1.3 ) ) * sin( g.y * 2.3 + 1.3 * sin( g.x * 1.7 ) );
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
  vec3 col = uSnowSun * vLit * ( mix( 0.26, 1.30, smoothstep( 0.10, 0.85, vFx.y ) ) + 0.9 * vSun.w ) + uSnowAmb * mix( 0.9, 1.3, vFx.y );   // the base of a snow snake sits in its own shade
${OUTPUT}
}`;
