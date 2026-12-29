/**
 * Long-range sun visibility: mountains (and distant trees) shadowing the ground. Produced by terrain.js, consumed by the
 * directional light of every material. terrainSun(world xz) -> 0 shadow .. 1 lit. (bootstrap: always lit)
 */
export const SUNMAP_PARS = /* glsl */`float terrainSun( vec2 xz ) { return 1.0; }`;
