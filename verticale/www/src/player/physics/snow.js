/** What the snow does to a ski: friction, edge hold, skid resistance, sinking. */
import { DEG, clamp01, lerp, noise2, smoothstep } from '../../core/math.js';

export const DEFAULT_SNOW = { ice: 0.5, slush: 0, fresh: 0.5 };

/** Wind- and race-polished patches on groomers, 0..1. Pure function of position so visuals or sound can use it too. */
export const icePatch = (x, z) => smoothstep(0.57, 0.69, noise2(x * 0.052 + 31.7, z * 0.052 - 12.3) * 0.75 + noise2(x * 0.17 - 4.1, z * 0.17 + 9.4) * 0.25);

/**
 * Fills `out` for the snow under (x,z). steep = tan of the slope.
 * mu    glide friction coefficient            tol   extra lean (rad) the groove holds beyond the edge angle
 * shear strongest lateral reaction, m/s2      skid  multiplier of the sideways scraping friction
 * sink  m of snow displaced
 */
export function snowAt(map, cfg, x, z, steep, surf, out) {
  map.surface(x, z, surf);
  const piste = surf.piste, rock = surf.rock, off = clamp01(1 - piste), powder = off * (1 - 0.85 * rock);
  const ice = cfg.ice * piste * (1 - 0.8 * surf.mogul) * (1 - cfg.slush) * icePatch(x, z) * (0.3 + 0.7 * smoothstep(0.22, 0.5, steep)), slush = cfg.slush * (1 - 0.4 * powder);
  surf.powder = powder; surf.ice = ice;
  out.piste = piste; out.powder = powder; out.ice = ice; out.slush = slush; out.rock = rock; out.mogul = surf.mogul;
  out.mu = 0.04 + 0.035 * powder - 0.014 * ice + 0.045 * slush + 0.3 * rock * rock;
  out.tol = lerp(9 * DEG, 15 * DEG, powder) - 15 * DEG * ice + 4 * DEG * slush - 8 * DEG * rock;
  out.shear = (lerp(28, 16, powder) - 20 * ice - 9 * slush) * (1 - 0.4 * rock);
  out.skid = lerp(1, 1.15, powder) - 0.45 * ice + 0.12 * slush;
  out.sink = powder * (0.12 + 0.26 * cfg.fresh) + 0.04 * slush;
  return out;
}
