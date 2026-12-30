/**
 * Long-range sun visibility: mountains (and, past the shadow cascades, the forest) shadowing the ground. Built by
 * terrain/build.js (sunMap, in a worker), consumed by the directional light of every material. terrainSun(world xz) -> 0 shadow .. 1 lit.
 * uSunMap layer 0 = near map (r mountains, g forest), layer 1 = far map. uSunFade: camera distances over which the forest
 * shadows of the map replace the ones of the cascades (the shadow owner may set it).
 */
import * as THREE from 'three';

export function sunmapUniforms() {
  const lit = new THREE.DataArrayTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, 2); lit.format = THREE.RGFormat; lit.needsUpdate = true;
  return { uSunMap: { value: lit }, uSunNear: { value: new THREE.Vector4(0, 0, 0, 0) }, uSunFar: { value: new THREE.Vector4(0, 0, 0, 0) }, uSunFade: { value: new THREE.Vector2(110, 170) } };
}
export const SUNMAP_PARS = /* glsl */`
uniform mediump sampler2DArray uSunMap; uniform vec4 uSunNear, uSunFar; uniform vec2 uSunFade;
float forestSun = 1.0; // after a call of terrainSun: the shade of the forest alone, soft (1 = no tree between here and the sun)
float terrainSun( vec2 xz ) {
  vec2 a = ( xz - uSunNear.xy ) * uSunNear.z, e = min( a, 1.0 - a ); float w = smoothstep( 0.0, 0.015, min( e.x, e.y ) ), s = 1.0;
  if ( w < 1.0 ) s = textureLod( uSunMap, vec3( ( xz - uSunFar.xy ) * uSunFar.z, 1.0 ), 0.0 ).r;
  if ( w > 0.0 ) { vec2 t = textureLod( uSunMap, vec3( a, 0.0 ), 0.0 ).rg; forestSun = t.g; s = mix( s, t.r * mix( 1.0, t.g, smoothstep( uSunFade.x, uSunFade.y, distance( xz, cameraPosition.xz ) ) ), w ); }
  return s;
}`;
