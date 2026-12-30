/**
 * Aerial perspective shared by every material: the same Rayleigh / Mie / valley-haze air as the sky (world/sky/atmosphere.js),
 * integrated analytically along the view ray, so it needs no texture. Distances in the air are in kilometres (highp).
 * applyAerial( linear colour, camera -> fragment vector in metres ). skyVeil(v) is the colour of falling snow / fog in direction v.
 */
/** Map of the floodlit runs, declared by whichever chunk comes first. */
export const FLOOD_PARS = /* glsl */`
#if defined( KEY_FLOOD ) && ! defined( FLOOD_MAP )
#define FLOOD_MAP
uniform sampler2D uFloodMap; uniform vec4 uFloodBox;
#endif`;
export const AERIAL_PARS = /* glsl */`${FLOOD_PARS}
uniform vec3 uSunDir, uSunColor, uSkyColor, uFogColor; uniform float uFogDensity, uTime;
uniform vec3 uAirRay, uAirSun, uAirAmb; uniform vec4 uAirMie, uAirHaze;
uniform vec4 uVeil; uniform vec3 uVeilLow, uVeilHigh, uVeilSun, uVeilDir, uWind;
float airMean( float h, float dh, float k ) { float x = dh * k; return exp( - h * k ) * ( abs( x ) < 0.02 ? 1.0 - 0.5 * x : ( 1.0 - exp( - x ) ) / x ); }
float miePhase( float g, float c ) { float k = 1.0 + g * g - 2.0 * g * c; return 0.1193662 * ( 1.0 - g * g ) * ( 1.0 + c * c ) / ( ( 2.0 + g * g ) * k * sqrt( k ) ); }
float airGlare( float c ) { return mix( miePhase( uAirMie.w, c ), miePhase( 0.97, c ), 0.12 ); }
vec3 skyVeil( vec3 v ) {
  float c = max( dot( v, uVeilDir ), 0.0 ), c2 = c * c, c8 = c2 * c2 * c2 * c2;
  vec3 l = mix( uVeilLow, uVeilHigh, smoothstep( - 0.1, 0.75, v.y ) );
  #ifndef KEY_FLOOD
  l += uVeilSun * ( 0.16 * c2 + 0.3 * c8 + 0.8 * c8 * c8 * c8 * c8 );
  #endif
  return l;
}
float veilBank( vec3 p ) { // drifting banks, 0..2 around 1
  vec2 q = ( p.xz - uWind.xz * uTime ) * 0.0095; float h = p.y * 0.034; // about 300 m from one bank to the next, layers of 90 m
  q += 0.7 * vec2( sin( q.y * 1.7 + h ), sin( q.x * 1.3 - h * 0.7 ) );
  return clamp( 1.0 + uVeil.y * ( sin( q.x + h ) * sin( q.y * 1.21 - h * 0.6 ) + 0.55 * sin( q.x * 2.7 - q.y * 1.9 + h * 2.1 ) * sin( q.y * 3.1 + q.x + uTime * 0.05 ) ), 0.05, 2.4 );
}
vec4 veil( vec3 v, float d ) { // light of the falling snow or fog along the ray, and what still gets through
  float k = uVeil.x * d, b = 1.0;
  if ( uVeil.y > 0.0 ) { float s = min( d, uVeil.z ); float n = veilBank( cameraPosition + v * s * 0.3 ), f = veilBank( cameraPosition + v * s * 0.85 ); b = 0.5 * ( n + f ); k *= b; }
  vec4 r = vec4( skyVeil( v ) * ( 1.0 + uVeil.w * ( 1.0 - b ) ), exp( - k ) );
  #ifdef KEY_FLOOD // the air shines where the floodlights cross it, up to the height of the masts
  float s = min( d, 170.0 ), up = max( v.y, 0.0 ) * s * 0.09; vec2 o = cameraPosition.xz - uFloodBox.xy;
  float l = texture2D( uFloodMap, ( o + v.xz * s * 0.2 ) * uFloodBox.zw ).r * exp( - 0.2 * up ) + texture2D( uFloodMap, ( o + v.xz * s * 0.65 ) * uFloodBox.zw ).r * exp( - 0.65 * up );
  r.rgb += uVeilSun * ( 0.5 * l * ( 1.0 - exp( - uVeil.x * b * s ) ) / max( 1.0 - r.a, 1e-3 ) );
  #endif
  return r;
}
vec3 applyAerial( vec3 color, vec3 toFrag ) {
  float d = length( toFrag ); vec3 v = toFrag / max( d, 1e-3 );
  float km = d * 0.001, h = cameraPosition.y * 0.001, dh = toFrag.y * 0.001, c = dot( v, uSunDir );
  float m = airMean( h, dh, uAirMie.z ), z = airMean( h - uAirHaze.y, dh, uAirHaze.z ) * uAirHaze.x, sm = m * uAirMie.x + z * 0.95;
  vec3 sr = uAirRay * airMean( h, dh, 0.125 ), e = sr + m * uAirMie.y + z, t = exp( - e * km );
  color = color * t + ( sr * ( uAirSun * ( 0.0596831 * ( 1.0 + c * c ) ) + uAirAmb ) + sm * ( uAirSun * airGlare( c ) + uAirAmb ) ) / e * ( 1.0 - t );
  if ( uVeil.x > 0.0 ) { vec4 f = veil( v, d ); color = mix( f.rgb, color, f.a ); }
  return color;
}`;
