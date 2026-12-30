/** Full-screen passes of core/post.js. GLSL ES 3.0, raw shaders. Colours are linear HDR until the grading table. */
export const VERT = /* glsl */`in vec3 position; out vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4( position.xy, 0.0, 1.0 ); }`;

/** 13-tap downsample (Jimenez). KARIS: first level, weights by luminance so that glints do not flicker. */
export const DOWN = /* glsl */`precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D t; uniform vec2 px;
vec3 s( float x, float y ) { return clamp( texture( t, vUv + vec2( x, y ) * px ).rgb, 0.0, 64.0 ); } // one broken pixel must not spread
float w( vec3 c ) { return 1.0 / ( 1.0 + max( c.r, max( c.g, c.b ) ) ); }
void main() {
  vec3 a = s( -2., 2. ), b = s( 0., 2. ), c = s( 2., 2. ), d = s( -2., 0. ), e = s( 0., 0. ), f = s( 2., 0. ), g = s( -2., -2. ), h = s( 0., -2. ), i = s( 2., -2. ), j = s( -1., 1. ), k = s( 1., 1. ), l = s( -1., -1. ), m = s( 1., -1. );
  #ifdef KARIS
  vec3 q0 = ( j + k + l + m ) * 0.25, q1 = ( a + b + d + e ) * 0.25, q2 = ( b + c + e + f ) * 0.25, q3 = ( d + e + g + h ) * 0.25, q4 = ( e + f + h + i ) * 0.25;
  float w0 = 0.5 * w( q0 ), w1 = 0.125 * w( q1 ), w2 = 0.125 * w( q2 ), w3 = 0.125 * w( q3 ), w4 = 0.125 * w( q4 );
  o = vec4( ( q0 * w0 + q1 * w1 + q2 * w2 + q3 * w3 + q4 * w4 ) / ( w0 + w1 + w2 + w3 + w4 ), 1.0 );
  #else
  o = vec4( e * 0.125 + ( a + c + g + i ) * 0.03125 + ( b + d + f + h ) * 0.0625 + ( j + k + l + m ) * 0.125, 1.0 );
  #endif
}`;
/** Tent upsample added onto the next larger level. */
export const UP = /* glsl */`precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D t; uniform vec2 px; uniform float k;
void main() { vec4 d = vec4( 1., 1., -1., 0. ) * px.xyxy;
  vec3 c = texture( t, vUv ).rgb * 4.0 + ( texture( t, vUv + d.wy ).rgb + texture( t, vUv - d.wy ).rgb + texture( t, vUv + d.xw ).rgb + texture( t, vUv - d.xw ).rgb ) * 2.0
    + texture( t, vUv + d.xy ).rgb + texture( t, vUv - d.xy ).rgb + texture( t, vUv + d.zy ).rgb + texture( t, vUv - d.zy ).rgb;
  o = vec4( c * 0.0625, k ); }`;
/** Shafts: bright sky smeared away from the sun, quarter resolution. */
export const SHAFTS = /* glsl */`precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D t; uniform vec2 uSun;
void main() { vec2 d = ( uSun - vUv ) * ( 0.9 / 14.0 ), p = vUv + d * fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ); vec3 c = vec3( 0.0 ); float w = 1.0;
  for ( int i = 0; i < 14; i ++ ) { c += min( max( texture( t, p ).rgb - 0.9, 0.0 ), vec3( 3.0 ) ) * w; w *= 0.93; p += d; } o = vec4( c / 9.4, 1.0 ); }`;

/** Depth of field for photographs (fx.focus): golden-angle gather, 85 mm at f/2.8. */
export const DOF = /* glsl */`precision highp float; precision highp sampler2D; in vec2 vUv; out vec4 o; uniform sampler2D t, tDepth; uniform vec4 uLens; uniform float uAspect; // near, far, focus (m), strength
float coc( vec2 uv ) { float d = texture( tDepth, uv ).r, z = uLens.x * uLens.y / ( uLens.y - d * ( uLens.y - uLens.x ) ); return clamp( uLens.w * ( 1.0 / uLens.z - 1.0 / z ), -0.02, 0.02 ); }
void main() {
  float c0 = coc( vUv ), a = 6.2832 * fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ), W = 1.0; vec3 s = clamp( texture( t, vUv ).rgb, 0.0, 24.0 );
  for ( int i = 0; i < 48; i ++ ) { float r = sqrt( ( float( i ) + 0.5 ) / 48.0 ) * 0.02; a += 2.3999632; vec2 p = vUv + vec2( cos( a ) / uAspect, sin( a ) ) * r; float c = coc( p ), k = c > c0 ? min( abs( c ), abs( c0 ) * 2.0 ) : abs( c ), w = smoothstep( r - 0.0012, r + 0.0006, k ); s += clamp( texture( t, p ).rgb, 0.0, 24.0 ) * w; W += w; }
  o = vec4( s / W, 1.0 ); }`;

/**
 * Exposure and white balance, one pixel blended over time: log2 of the level the camera sees, then log2 of red and of blue against green. It meters the snow around the skier
 * (uSpots: places on the snow within 25 m of him as they lie in the picture, x y weight, chosen by core/post.js) for about 70 %, the whole picture for the rest, sky and far slopes at
 * the top counting half: a bright bowl behind a piste in the shade may burn, the piste may not go dark. Quadratic means: dark clothes, gates and trees weigh little.
 */
export const METER = /* glsl */`precision highp float; out vec4 o; uniform sampler2D t; uniform float k; uniform vec3 uSpots[ SPOTS ];
const vec3 Y = vec3( 0.2126, 0.7152, 0.0722 ); vec3 at( vec2 p ) { return clamp( textureLod( t, p, 0.0 ).rgb, 0.0, 1.5 ); }
void main() { vec4 g = vec4( 0.0 ), n = vec4( 0.0 ); float W = 0.0, V = 0.0;
  for ( int j = 0; j < 8; j ++ ) for ( int i = 0; i < 12; i ++ ) { vec3 c = at( vec2( ( float( i ) + 0.5 + 0.5 * float( j & 1 ) ) / 12.5, ( float( j ) + 0.5 ) / 8.0 ) ); float w = j > 5 ? 1.0 : 2.0, l = dot( c, Y ); g += w * vec4( c * l, l * l ); W += w; }
  for ( int i = 0; i < SPOTS; i ++ ) if ( uSpots[ i ].z > 0.0 ) { vec3 c = at( uSpots[ i ].xy ); float l = dot( c, Y ); n += uSpots[ i ].z * vec4( c * l, l * l ); V += uSpots[ i ].z; }
  float all = 0.5 * log2( max( g.a / W, 1e-5 ) ), here = V > 0.0 ? 0.5 * log2( max( n.a / V, 1e-5 ) ) : all, share = smoothstep( 0.05, 0.18, V / float( SPOTS ) ) * mix( 0.7, 0.9, smoothstep( 0.0, 0.8, here - all ) );
  vec3 h = max( mix( g.rgb / W, n.rgb / max( V, 1e-3 ), step( 0.01, share ) ), 1e-6 ); o = vec4( mix( all, here, share ), log2( h.r / h.g ), log2( h.b / h.g ), k ); }`;

/** Final vertex stage: sun visibility is measured once per frame here, by reading the picture where the sun should be. */
export const FINAL_VERT = /* glsl */`in vec3 position; out vec2 vUv; out vec3 vRay; flat out float vSun, vExposure; flat out vec3 vGain;
uniform sampler2D tScene, tMeter; uniform float uExposure; uniform vec3 uAdapt, uBalance; uniform vec3 uSun; uniform vec2 uPx; uniform vec3 uRayX, uRayY, uRayZ;
void main() { vUv = position.xy * 0.5 + 0.5; vRay = uRayZ + uRayX * position.x + uRayY * position.y; vSun = 0.0; vec3 m = texelFetch( tMeter, ivec2( 0 ), 0 ).rgb; float stops = uAdapt.x - m.r; vExposure = uExposure * clamp( exp2( stops * ( stops < 0.0 ? 0.65 : max( 0.62 - 0.07 * stops, 0.45 ) ) ), uAdapt.y, uAdapt.z );
  vec2 hue = m.gb + uBalance.xy; float cool = uBalance.z * smoothstep( 0.0, 0.5, hue.y - hue.x ); vGain = vExposure * vec3( exp2( - cool * min( hue.x, 0.0 ) ), 1.0, exp2( - cool * max( hue.y, 0.0 ) ) );      // white balance follows the snow into the shade, half way: there a camera takes some of the blue out
  if ( uSun.z > 0.0 ) { const vec2 k[ 8 ] = vec2[ 8 ]( vec2( 0., 0. ), vec2( 1.5, .5 ), vec2( -1.5, -.5 ), vec2( .5, -1.5 ), vec2( -.5, 1.5 ), vec2( 2.2, -2. ), vec2( -2.2, 2. ), vec2( 2., 2.2 ) );
    for ( int i = 0; i < 8; i ++ ) { vec3 c = textureLod( tScene, clamp( uSun.xy + k[ i ] * uPx, vec2( 0.002 ), vec2( 0.998 ) ), 0.0 ).rgb; vSun += smoothstep( 6.0, 24.0, max( c.r, c.g ) ) * 0.125; } vSun *= uSun.z; }
  gl_Position = vec4( position.xy, 0.0, 1.0 ); }`;

export const FINAL = /* glsl */`precision highp float; precision highp sampler3D;
in vec2 vUv; in vec3 vRay; flat in float vSun, vExposure; flat in vec3 vGain; out vec4 o;
uniform sampler2D tScene, tBloom, tShafts; uniform sampler3D tLut;
uniform vec2 uPx; uniform vec3 uSun, uSunTint, uGrain; uniform float uBloom, uClarity, uSharp, uVignette, uFade, uImpact, uAspect, uStreak, uShaft;
uniform vec4 uMotion, uSkier; uniform vec3 uFoe, uGround;
float ign( vec2 p ) { return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) ); }
float hash( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
float luma( vec3 c ) { return dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ); }
vec3 tone( vec3 c ) { return texture( tLut, log2( max( c, 0.0 ) * 64.0 + 1.0 ) * ( 0.1 * 31.0 / 32.0 ) + 0.5 / 32.0 ).rgb; }
vec3 scene( vec2 uv ) { return clamp( textureLod( tScene, uv, 0.0 ).rgb, 0.0, 64.0 ); } // no material may blacken or burn an area with a value out of range
vec4 sound( vec3 c ) { return min( c.r, min( c.g, c.b ) ) > 0.0 ? vec4( c, 1.0 ) : vec4( 0.0 ); }
vec3 mend( vec3 n, vec3 s, vec3 e, vec3 w ) { vec4 t = sound( n ) + sound( s ) + sound( e ) + sound( w ); return t.rgb / max( t.a, 1.0 ); }
#ifdef FXAA
vec3 aa( vec2 uv ) {
  vec3 m = scene( uv ), a = scene( uv + vec2( -0.5, -0.5 ) * uPx ), b = scene( uv + vec2( 0.5, -0.5 ) * uPx ), c = scene( uv + vec2( -0.5, 0.5 ) * uPx ), d = scene( uv + vec2( 0.5, 0.5 ) * uPx );
  float M = sqrt( luma( m ) ), A = sqrt( luma( a ) ), B = sqrt( luma( b ) ), C = sqrt( luma( c ) ), D = sqrt( luma( d ) ), lo = min( M, min( min( A, B ), min( C, D ) ) ), hi = max( M, max( max( A, B ), max( C, D ) ) );
  if ( sound( m ).a < 1.0 ) return mend( scene( uv + vec2( uPx.x, 0.0 ) ), scene( uv - vec2( uPx.x, 0.0 ) ), scene( uv + vec2( 0.0, uPx.y ) ), scene( uv - vec2( 0.0, uPx.y ) ) ); // a broken sample
  if ( hi - lo < max( 0.02, hi * 0.08 ) ) return m;
  vec2 g = vec2( ( C + D ) - ( A + B ), ( A + C ) - ( B + D ) ); g = clamp( g / ( min( abs( g.x ), abs( g.y ) ) + ( A + B + C + D ) * 0.03 + 0.004 ), -6.0, 6.0 ) * uPx;
  vec3 p = 0.5 * ( scene( uv - g / 6.0 ) + scene( uv + g / 6.0 ) ), q = p * 0.5 + 0.25 * ( scene( uv - g * 0.5 ) + scene( uv + g * 0.5 ) ); float Q = sqrt( luma( q ) );
  float crumb = clamp( ( ( min( min( A, B ), min( C, D ) ) - M ) / max( hi, 0.05 ) - 0.1 ) / 0.3, 0.0, 1.0 ); // a dark pixel all alone, at the edge of a crown or a net, melts into what surrounds it
  return mix( Q < lo || Q > hi ? p : q, ( a + b + c + d ) * 0.25, 0.8 * crumb );
}
#endif
void main() {
  vec2 uv = vUv, asp = vec2( uAspect, 1.0 );
  vec3 c;
  #ifdef FXAA
  c = aa( uv );
  #else
  vec4 here = textureLod( tScene, uv, 0.0 ); c = clamp( here.rgb, 0.0, 64.0 );
  #endif
  #ifdef SHARPEN
  { vec3 n = scene( uv + vec2( 0.0, uPx.y ) ), s = scene( uv - vec2( 0.0, uPx.y ) ), e = scene( uv + vec2( uPx.x, 0.0 ) ), w = scene( uv - vec2( uPx.x, 0.0 ) );
    if ( sound( c ).a < 1.0 ) c = mend( n, s, e, w );          // a channel at zero does not exist in lit air: a broken sample, which its neighbours replace
    float lc = sqrt( luma( c ) ), ln = sqrt( luma( n ) ), ls = sqrt( luma( s ) ), le = sqrt( luma( e ) ), lw = sqrt( luma( w ) ), hi = max( lc, max( max( ln, ls ), max( le, lw ) ) ), lo = min( lc, min( min( ln, ls ), min( le, lw ) ) );
    float k = uSharp * ( 1.0 - smoothstep( 0.08, 0.55, hi - lo ) ), t = clamp( lc + ( lc - 0.25 * ( ln + ls + le + lw ) ) * k * 4.0, lo * 0.94, hi * 1.06 ); c *= ( t * t ) / max( lc * lc, 1e-5 ); }
  #endif
  #ifdef MOTION
  if ( uMotion.x > 0.001 ) { // Streaks of the ground plane under the skier: parallax of a plane at height uGround, exact for the snow, nothing for the far mountains. Alpha of the picture: 1 for all that is not snow of that plane (groundStreak() in world/sky/shadow.glsl.js); such a place neither blurs nor smears over the snow beside it.
    vec3 r = vRay; float down = max( - dot( r, uGround ), 0.0 ), z = max( uMotion.y / max( down, 1e-4 ), 2.0 ), near = uMotion.x / z + uMotion.x * 0.006 * uMotion.z;
    vec2 v = ( uv - uFoe.xy ) * uFoe.z * near; float l = length( v * asp ); v *= min( 1.0, 0.07 / max( l, 1e-5 ) );
    vec2 q = ( uv - uSkier.xy ) * asp / uSkier.zw; float keep = smoothstep( 0.8, 1.7, length( q ) ); v *= keep;
    #ifndef FXAA
    v *= clamp( 1.0 - here.a, 0.0, 1.0 );
    #endif
    if ( dot( v * asp, v * asp ) > 1.5e-6 ) { float j = ign( gl_FragCoord.xy ) - 0.5, W = 1.0; vec3 a = c;
      for ( int i = 0; i < 8; i ++ ) { vec2 p = uv + v * ( ( float( i ) + 0.5 + j ) / 8.0 - 0.5 ); vec2 h = ( p - uSkier.xy ) * asp / uSkier.zw; vec4 t = textureLod( tScene, p, 0.0 ); float w = smoothstep( 0.5, 1.0, length( h ) ) * clamp( 1.0 - t.a, 0.0, 1.0 ); a += clamp( t.rgb, 0.0, 64.0 ) * w; W += w; }
      c = a / W; } }
  #endif
  vec2 q = ( uv - 0.5 ) * asp; float r2 = dot( q, q );
  if ( uImpact > 0.01 ) { vec2 k = ( uv - 0.5 ) * uImpact * 0.018 * ( 0.3 + r2 ); k *= min( 1.0, 0.0022 / max( length( k ), 1e-6 ) ); // two or three pixels at most: a lens that is shaken, not a printing fault
    #ifndef FXAA // the difference of two raw samples, added: a raw one in the place of a smoothed one draws every edge in green and red. Without MSAA the colours stay together, a shift of a pixel is not worth it
    vec3 raw = scene( uv ); c.r = max( c.r + 0.8 * ( scene( uv - k ).r - raw.r ), 0.0 ); c.b = max( c.b + 0.8 * ( scene( uv + k ).b - raw.b ), 0.0 );
    #endif
    c *= 1.0 - uImpact * 0.35 * smoothstep( 0.1, 0.9, r2 ); }
  #ifdef BLOOM
  vec3 halo = texture( tBloom, uv ).rgb; // the blurred picture also serves as the local average: relief is drawn a little deeper than it is, like the local contrast of a phone camera
  c *= pow( clamp( luma( c ) / clamp( luma( halo ), 1e-3, 1.2 / vExposure ), 0.5, 1.8 ), uClarity );
  c *= pow( max( luma( halo ) * vExposure * 1.1, 1.0 ), -0.5 );        // a slope in the sun behind a piste in the shade is held back like in the print of a photograph, so that it keeps its shape
  c = mix( c, halo, uBloom );
  if ( uShaft > 0.001 ) c += texture( tShafts, uv ).rgb * uShaft;
  #endif
  if ( vSun > 0.003 ) { // veil, small starburst and faint ghosts of a stopped-down lens
    vec2 d = ( uv - uSun.xy ) * asp; float l = length( d ), a = atan( d.y, d.x );
    float g = 0.016 / ( l * l * 9.0 + 0.012 ) + 0.42 * exp( - l * 7.0 ) + 0.15 * exp( - l * 2.4 ), st = pow( abs( cos( a * 7.0 + 0.35 ) ), 40.0 ) * exp( - l * 9.0 ) + pow( abs( cos( a * 7.0 + 0.6 ) ), 90.0 ) * 0.4 * exp( - l * 7.0 );
    vec3 f = uSunTint * ( g * 0.55 + st * uStreak );
    vec2 ax = ( 0.5 - uSun.xy ) * asp, p = ( uv - 0.5 ) * asp;
    float g1 = ( 1.0 - smoothstep( 0.046, 0.052, length( p - ax * 0.62 ) ) ), g2 = ( 1.0 - smoothstep( 0.085, 0.10, length( p - ax * 1.28 ) ) ) * smoothstep( 0.02, 0.1, length( p - ax * 1.28 ) ), g3 = ( 1.0 - smoothstep( 0.018, 0.022, length( p + ax * 0.35 ) ) );
    f += uSunTint * ( vec3( 0.35, 0.8, 0.55 ) * g1 * 0.010 + vec3( 0.75, 0.45, 0.9 ) * g2 * 0.008 + vec3( 1.0, 0.7, 0.35 ) * g3 * 0.014 );
    c += f * vSun;
  }
  c *= vGain * ( ( 1.0 - uVignette * r2 * ( 1.35 - 0.4 * r2 ) ) * uFade );
  c = tone( c );
  float n = hash( gl_FragCoord.xy + uGrain.yz ) + hash( gl_FragCoord.yx + uGrain.zy + 17.0 ) - 1.0, L = luma( c );
  c += n * ( uGrain.x * ( 0.35 + 0.65 * ( 1.0 - smoothstep( 0.3, 1.0, L ) ) ) + 0.5 / 255.0 );
  o = vec4( c, 1.0 );
}`;
