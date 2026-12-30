/**
 * Terrain settings per graphics tier. range: cells between a LOD change and the camera; finest: cell size at the skier (m); detail: size of the detail
 * textures; far: error of the far mesh, m per m; sun: size of the sun-visibility map; farSize: ground colour of the far mountains.
 */
export const TERRAIN_TIERS = {
  low: { range: 52, finest: 0.5, detail: 512, far: 0.008, sun: 512, farSize: 1024, glints: false, shadowReach: 60, simple: true },
  medium: { range: 60, finest: 0.25, detail: 512, far: 0.005, sun: 1024, farSize: 1024, glints: true, shadowReach: 90 },
  high: { range: 76, finest: 0.125, detail: 768, far: 0.0034, sun: 1024, farSize: 2048, glints: true, shadowReach: 110 },
  ultra: { range: 104, finest: 0.125, detail: 768, far: 0.0026, sun: 1024, farSize: 2048, glints: true, shadowReach: 150 },
};
/** Skiable rectangle of a map, and the rectangle covered by the LOD grid: a margin around it that ends on lines of the far grid, where both meshes agree. */
export function extents({ near, far }) {
  const res = near.res / 2, b = { x0: near.x0, z0: near.z0, x1: near.x0 + (near.w * 2 - 1) * res, z1: near.z0 + (near.h * 2 - 1) * res }, snap = (x, o, up) => o + (up ? Math.ceil((x - o) / far.res) : Math.floor((x - o) / far.res)) * far.res;
  return { bounds: b, rect: [snap(b.x0 - 64, far.x0, 0), snap(b.z0 - 64, far.z0, 0), snap(b.x1 + 64, far.x0, 1), snap(b.z1 + 64, far.z0, 1)], span: Math.max(near.w, near.h) * near.res };
}
