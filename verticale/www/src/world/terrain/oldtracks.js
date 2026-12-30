/** Tracks of the skiers who were here before: deterministic, computed in the loading worker for world/tracks.js. */
import { clamp, clamp01, rng, smoothstep } from '../../core/math.js';
import { smooth } from './pisteframe.js';

export const FLOATS = 16;
/** { data: FLOATS numbers per piece of track, count }. room: how many pieces at most. */
export function oldTracks(map, room) {
  const data = new Float32Array(room * FLOATS), S0 = {}; let count = 0; const push = (...v) => { if (count >= room) return; const o = count++ * FLOATS; for (let i = 0; i < FLOATS; i++) data[o + i] = v[i]; }, powder = (x, z) => { const s = map.surface(x, z, S0); return clamp01(1 - s.piste * 1.1) * (1 - 0.7 * s.rock); };
  const r = rng(map.id.length * 7919 + 17), line = (pts, off, amp, wave, phase, gain, stop) => {
    const cut = (0.013 + 0.012 * r()) * gain; let s = 0, q = null; for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az, w] = pts[i], dx = pts[i + 1][0] - ax, dz = pts[i + 1][1] - az, l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l; s += l;
      const a = (s / wave) * 6.283 + phase + Math.sin(s * 0.013 + phase) * 1.4, y = clamp(off * w, -w, w) + amp * Math.sin(a), turn = Math.cos(a), x = ax + nx * y, z = az + nz * y;
      if (q && !stop(x, z)) { const ex = x - q[0], ez = z - q[1], el = Math.hypot(ex, ez) || 1, mx = -ez / el, mz = ex / el, P = powder(x, z), sk = smoothstep(0.72, 0.1, Math.abs(turn)) * 0.5 * (1 - P) * gain, hw = 0.032 + 0.05 * P + 0.05 * sk, d = cut + 0.13 * P; if (el < 6) push(q[0], q[1], x, z, q[2], q[3], mx, mz, q[4], hw, q[5], d, Math.sin(a) > 0 ? 1 : -1, sk, P, 2); q = [x, z, mx, mz, hw, d]; } else q = [x, z, nx, nz, 0.03, 0];
    } };
  const pistes = map.json.pistes ?? [], total = pistes.reduce((n, p) => n + p.points.length, 0) || 1, S = {}, wall = (x, z) => map.surface(x, z, S).rock > 0.3 || map.nearWeight(x, z) < 1;
  for (const p of pistes) {
    const pts = smooth(p.points, 1.5), share = Math.max(2, Math.round((room * 0.72 * p.points.length / total) / pts.length));
    for (let n = 0; n < Math.min(9, share); n++) { const wave = 17 + r() * 38, tight = (wave * wave) / 330; line(pts, (r() - 0.5) * 0.62, tight * (0.35 + 0.65 * r()), wave, r() * 6.28, 0.5 + 0.5 * r(), wall); }
    for (let n = 0; n < 2; n++) { const side = n ? 1 : -1, from = Math.floor(r() * pts.length * 0.5), part = pts.slice(from, from + Math.floor(100 + r() * 220)); line(part, side * (0.68 + 0.22 * r()), 0.9 + r() * 0.8, 15 + r() * 6, r() * 6.28, 1, wall); }   // powder beside the run
  }
  return { data: data.slice(0, count * FLOATS), count };
}
