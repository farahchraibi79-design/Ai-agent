/**
 * Visibility of the key light, compiled into every patched material: three cascades (two in one atlas) times the long-range
 * terrainSun(), or times the floodlight map at night.
 *   float keyShadow( vec3 rel, vec3 n )      cascades only. rel = vAerial (camera -> point), n = world normal of the geometry
 *   float keyVisibility( vec3 rel, vec3 n )  what directionalLights[0] is multiplied by
 *   float groundStreak( vec3 rel, float snow ) how far the motion streaks of core/post may blur this place of the ground (the ground writes 1 minus this into the alpha of the picture)
 */
import { FLOOD_PARS } from '../atmosphere.glsl.js';
export const SHADOW_PARS = /* glsl */`
uniform highp sampler2DShadow uShadowNear, uShadowFar;
uniform vec3 uFocus; uniform vec4 uGround; // the skier; normal of the snow under him, how high he is above it
uniform float uShadowSoft;
uniform mat4 uShadowView; uniform vec4 uShadowBox[ 3 ], uShadowTexel, uShadowSize; uniform float uTerrainSun;
${FLOOD_PARS}
float shadowTent( highp sampler2DShadow map, vec2 uv, vec2 size, float z ) { // 3x3 tent in four bilinear comparisons, no noise
  z = min( z, 1.0 ); // float depth buffers do not clamp the reference
#ifdef LOWQ
  return texture( map, vec3( uv, z ) );
#else
  vec2 p = uv * size, b = floor( p + 0.5 ), s = p + 0.5 - b; b = ( b - 0.5 ) / size;
  vec2 w0 = 3.0 - 2.0 * s, w1 = 1.0 + 2.0 * s, o0 = ( ( 2.0 - s ) / w0 - 1.0 ) / size, o1 = ( s / w1 + 1.0 ) / size;
  return ( w0.x * w0.y * texture( map, vec3( b + o0, z ) ) + w1.x * w0.y * texture( map, vec3( b + vec2( o1.x, o0.y ), z ) )
    + w0.x * w1.y * texture( map, vec3( b + vec2( o0.x, o1.y ), z ) ) + w1.x * w1.y * texture( map, vec3( b + o1, z ) ) ) * 0.0625;
#endif
}
float keyShadow( vec3 rel, vec3 n ) {
  vec3 p = ( uShadowView * vec4( rel, 1.0 ) ).xyz, q = mat3( uShadowView ) * n, a; vec2 c; float e, f, w = 1.0, s = 0.0, g = 0.0;
  #if ! defined( attribute ) && ! defined( VERTEX_STAGE ) // three defines "attribute" in vertex shaders only
  g = max( length( dFdx( p.xy ) ), length( dFdy( p.xy ) ) ); // metres per pixel: coarser cascades take over like mip levels
  #endif
  a = p + q * uShadowTexel.x * 1.6; c = ( a.xy - uShadowBox[ 0 ].xy ) * uShadowBox[ 0 ].z; e = max( abs( c.x ), abs( c.y ) );
  float fine = 1.0;
  #ifdef LOWQ // One comparison draws an edge as wide as a texel. Under trees and at the border of the cloud of an avalanche the coarser map is the right one: a hand, like the shadow of a branch ten metres up. The skier's own, however long, keeps the fine one (seen from the light it is as wide as he is).
  if ( forestSun < 0.97 || uShadowSoft > 0.0 ) fine = 1.0 - smoothstep( 1.6, 2.4, distance( p.xy, ( uShadowView * vec4( uFocus - cameraPosition + vec3( 0.0, 0.9, 0.0 ), 1.0 ) ).xy ) );
  #endif
  if ( e < 0.49 && fine > 0.0 ) { f = fine * ( 1.0 - smoothstep( 0.43, 0.49, e ) ) * ( 1.0 - smoothstep( 2.0, 4.5, g / uShadowTexel.x ) ); s += f * shadowTent( uShadowNear, vec2( 0.25 + c.x * 0.5, 0.5 + c.y ), uShadowSize.xy, ( uShadowBox[ 0 ].w - a.z - uShadowTexel.x * 0.6 ) * uShadowTexel.w ); w -= f; }
  if ( w > 0.0 ) {
    a = p + q * uShadowTexel.y * 1.6; c = ( a.xy - uShadowBox[ 1 ].xy ) * uShadowBox[ 1 ].z; e = max( abs( c.x ), abs( c.y ) );
    if ( e < 0.49 ) { f = ( 1.0 - smoothstep( 0.43, 0.49, e ) ) * ( 1.0 - smoothstep( 2.0, 4.5, g / uShadowTexel.y ) ) * w; s += f * shadowTent( uShadowNear, vec2( 0.75 + c.x * 0.5, 0.5 + c.y ), uShadowSize.xy, ( uShadowBox[ 1 ].w - a.z - uShadowTexel.y * 0.6 ) * uShadowTexel.w ); w -= f; }
    if ( w > 0.0 ) {
      a = p + q * uShadowTexel.z * 1.6; c = ( a.xy - uShadowBox[ 2 ].xy ) * uShadowBox[ 2 ].z; e = max( abs( c.x ), abs( c.y ) );
      if ( e < 0.49 ) { f = ( 1.0 - smoothstep( 0.4, 0.49, e ) ) * w; s += f * shadowTent( uShadowFar, 0.5 + c, uShadowSize.zw, ( uShadowBox[ 2 ].w - a.z - uShadowTexel.z * 0.6 ) * uShadowTexel.w ); w -= f; }
    }
  }
  return s + w;
}
float groundStreak( vec3 rel, float snow ) { // streaks follow the plane under his skis: nothing on ground that leaves it (banks, outcrops), little on rock, nothing within reach of his ski tips
  vec3 p = cameraPosition + rel - uFocus; return ( 0.15 + 0.85 * snow ) * ( 1.0 - smoothstep( 0.5, 1.8, abs( dot( p, uGround.xyz ) + uGround.w ) ) ) * smoothstep( 1.1, 2.0, length( p ) );
}
float keyVisibility( vec3 rel, vec3 n ) {
  vec2 xz = cameraPosition.xz + rel.xz;
  #ifdef KEY_FLOOD
  vec2 u = ( xz - uFloodBox.xy ) * uFloodBox.zw; float t = texture2D( uFloodMap, u ).r;
  #else
  float t = uTerrainSun > 0.0 ? mix( 1.0, terrainSun( xz ), uTerrainSun ) : 1.0;
  #endif
  #ifdef KEY_FLOOD
  return t > 0.004 ? t * ( 0.28 + 0.72 * keyShadow( rel, n ) ) : 0.0; // the next masts fill in: nobody casts a black shadow in a stadium
  #else
  return t > 0.004 ? t * keyShadow( rel, n ) : 0.0;
  #endif
}`;
