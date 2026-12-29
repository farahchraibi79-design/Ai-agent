/** Aerial perspective shared by every material. applyAerial(linear colour, camera->fragment vector in metres). */
export const AERIAL_PARS = /* glsl */`
uniform vec3 uFogColor; uniform float uFogDensity; uniform vec3 uSunDir; uniform vec3 uSunColor;
vec3 applyAerial( vec3 color, vec3 toFrag ) {
  float d = length( toFrag ); vec3 v = toFrag / max( d, 1e-3 );
  float t = exp( - d * uFogDensity ); float s = pow( max( dot( v, uSunDir ), 0.0 ), 8.0 );
  return mix( uFogColor + uSunColor * s * 0.03, color, t );
}`;
