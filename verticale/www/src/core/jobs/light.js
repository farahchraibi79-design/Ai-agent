/** Worker side of world/sky.js. */
import { bakeLight } from '../../world/sky/bake.js';
export function light(job) { const r = bakeLight(job); return { value: r, transfer: [r.view.base.buffer, r.view.mie.buffer, r.lut.buffer, ...(r.flood ? [r.flood.data.buffer] : []), ...(r.billows ? [r.billows.D.buffer, r.billows.h.buffer] : [])] }; }
