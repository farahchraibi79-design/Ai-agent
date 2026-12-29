/**
 * Analytic jumps, added on top of the height grid so lips stay razor sharp at any grid resolution.
 * feature: { type:'kicker', x, z, heading(deg, travel direction), length(m, run-up), height(m, at the lip), width(m) }
 * The lip centre is (x, z). Shared by physics (map.height) and by the mesh builder in terrain.js.
 */
import { DEG, clamp01, smoothstep } from '../core/math.js';

export function prepareFeature(f) {
  const a = f.heading * DEG;
  return { ...f, sx: Math.sin(a), sz: -Math.cos(a), r: Math.hypot(f.length, f.width / 2) + 2 };
}
/** Height above the terrain at world (x,z), metres. Lip slope is 2*height/length relative to the ground. */
export function featureOffset(f, x, z) {
  const dx = x - f.x, dz = z - f.z;
  if (dx * dx + dz * dz > f.r * f.r) return 0;
  const u = dx * f.sx + dz * f.sz;                 // along travel, 0 at the lip
  if (u > 0 || u < -f.length) return 0;
  const v = Math.abs(-dx * f.sz + dz * f.sx);      // lateral
  const s = clamp01((u + f.length) / f.length);
  return f.height * s * s * (1 - smoothstep(f.width / 2 - 0.6, f.width / 2 + 0.6, v));
}
