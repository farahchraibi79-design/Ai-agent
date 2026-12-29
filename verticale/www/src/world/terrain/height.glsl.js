/**
 * Terrain height on the GPU, the same surface as GameMap.ground(): Catmull-Rom bicubic on the 1 m near grid, cross-faded into
 * the bilinear far grid (tFar holds the part of it around the near map). Valid wherever the player can go.
 * Usable by any vertex shader: patch the material with the uniforms `terrain.heightUniforms`.
 */
export const HEIGHT_PARS = /* glsl */`
uniform highp sampler2D tNear, tFar;      // R32F, read with texelFetch only (float textures are not filterable on iOS)
uniform vec4 uNearBox;                            // x0, z0, x1, z1
uniform vec3 uNearG, uFarG;                       // x0, z0, 1 / res
float gridLinear( highp sampler2D t, vec3 g, vec2 p ) {
  ivec2 s = textureSize( t, 0 ); vec2 u = clamp( ( p - g.xy ) * g.z, vec2( 0.0 ), vec2( s ) - 1.001 ); ivec2 i = ivec2( u ); vec2 f = u - vec2( i );
  return mix( mix( texelFetch( t, i, 0 ).r, texelFetch( t, i + ivec2( 1, 0 ), 0 ).r, f.x ), mix( texelFetch( t, i + ivec2( 0, 1 ), 0 ).r, texelFetch( t, i + ivec2( 1, 1 ), 0 ).r, f.x ), f.y );
}
vec4 cubicW( float a ) { return vec4( a * ( -0.5 + a * ( 1.0 - 0.5 * a ) ), 1.0 + a * a * ( 1.5 * a - 2.5 ), a * ( 0.5 + a * ( 2.0 - 1.5 * a ) ), a * a * ( 0.5 * a - 0.5 ) ); }
float nearCubic( vec2 p ) {
  vec2 u = ( p - uNearG.xy ) * uNearG.z; ivec2 i = ivec2( floor( u ) ); vec2 f = u - vec2( i );
  if ( f.x + f.y == 0.0 ) return texelFetch( tNear, i, 0 ).r;
  vec4 a = cubicW( f.x ), b = cubicW( f.y ); float h = 0.0;
  for ( int j = 0; j < 4; j ++ ) { ivec2 q = i + ivec2( -1, j - 1 ); h += b[ j ] * dot( a, vec4( texelFetch( tNear, q, 0 ).r, texelFetch( tNear, q + ivec2( 1, 0 ), 0 ).r, texelFetch( tNear, q + ivec2( 2, 0 ), 0 ).r, texelFetch( tNear, q + ivec2( 3, 0 ), 0 ).r ) ); }
  return h;
}
float nearWeight( vec2 p ) { vec2 e = min( p - uNearBox.xy, uNearBox.zw - p ); return smoothstep( 0.0, 48.0, min( e.x, e.y ) ); }
float terrainHeight( vec2 p ) {
  float w = nearWeight( p ); if ( w >= 1.0 ) return nearCubic( p );
  float f = gridLinear( tFar, uFarG, p ); return w <= 0.0 ? f : mix( f, gridLinear( tNear, uNearG, p ), w );
}
/** Earth curvature as seen from the camera (refraction included), nothing within 3 km. */
float earthDrop( vec2 p ) { float d = max( 0.0, distance( p, cameraPosition.xz ) - 3000.0 ); return d * d * 6.83e-8; }`;
