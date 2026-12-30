/** Light, air, weather and shadow uniforms shared by every patched material (created once, in game.js). See docs/ARCHITECTURE.md "Light". */
import * as THREE from 'three';
import { shadowUniforms } from './shadows.js';
const V = (x = 0, y = 0, z = 0) => ({ value: new THREE.Vector3(x, y, z) }), W = (x = 0, y = 0, z = 0, w = 0) => ({ value: new THREE.Vector4(x, y, z, w) });
export const lightUniforms = () => ({
  uSunDir: V(0, 1, 0), uSunColor: V(1, 1, 1), uSkyColor: V(0.1, 0.15, 0.3), uFogColor: V(0.5, 0.6, 0.8), uFogDensity: { value: 0 },
  uAirRay: V(5.802e-3, 13.558e-3, 33.1e-3), uAirSun: V(3, 3, 3), uAirAmb: V(0.1, 0.15, 0.2), uAirMie: W(1.6e-3, 1.8e-3, 1 / 1.2, 0.78), uAirHaze: W(0, 1, 2, 0),
  uVeil: W(), uVeilLow: V(), uVeilHigh: V(), uVeilSun: V(), uVeilDir: V(0, 1, 0), uGround: W(0, 1, 0, 0), ...shadowUniforms(),
});
