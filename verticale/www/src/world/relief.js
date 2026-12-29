/**
 * Metre-scale relief added to the baked terrain inside the map worker. Pure functions, no DOM, no three.js.
 * relief(x, z, piste, mogul, rock) -> metres. Whatever is returned here is both skied on and rendered.
 */
import { fbm2, noise2 } from '../core/math.js';

export function relief(x, z, piste, mogul, rock) {
  const off = 1 - piste;
  let h = off * 0.55 * (fbm2(x * 0.06, z * 0.06, 3) - 0.5) + off * rock * 1.4 * (fbm2(x * 0.17, z * 0.17, 3) - 0.5);
  h += piste * 0.10 * (noise2(x * 0.05, z * 0.05) - 0.5);
  if (mogul > 0.01) { const a = Math.sin(x * 1.25 + 1.3 * Math.sin(z * 0.31)), b = Math.sin(z * 1.25 + 1.3 * Math.sin(x * 0.27)); h += mogul * 0.42 * a * b; }
  return h;
}
