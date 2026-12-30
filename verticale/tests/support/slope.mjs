// Synthetic slopes for physics tests: same query API as GameMap, analytic heights.
import { game } from '../../tools/headless-map.mjs';
const { prepareFeature, featureOffset } = await game('world/features.js');

/** Plane falling towards +z (heading 180). grade = tan(slope). bump(x,z) is added to the height. */
export function slope(grade, { bump = null, surface = {}, features = [], y0 = 5000 } = {}) {
  const fs = features.map(prepareFeature), S = { piste: 1, mogul: 0, rock: 0, ...surface };
  return {
    features: fs, ground: (x, z) => y0 - grade * z + (bump ? bump(x, z) : 0),
    height(x, z) { let h = this.ground(x, z); for (const f of fs) h += featureOffset(f, x, z); return h; },
    normal(x, z, out, e = 0.35) { return out.set(this.height(x - e, z) - this.height(x + e, z), 2 * e, this.height(x, z - e) - this.height(x, z + e)).normalize(); },
    surface: (x, z, out) => Object.assign(out, S),
  };
}
/** Steps the simulation; input is an object or a function(t, state). Calls each(state, t) every step; stops when it returns true. */
export function run(p, seconds, input, each) {
  const dt = 1 / 120, inp = { steer: 0, tuck: 0, brake: 0, jump: false, spin: 0, flip: 0, grab: null };
  for (let i = 0; i < seconds * 120; i++) { const t = i * dt; Object.assign(inp, typeof input === 'function' ? input(t, p.state) : input); p.step(dt, inp); if (each?.(p.state, t)) return t; }
  return seconds;
}
