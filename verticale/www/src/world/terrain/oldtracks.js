/** Tracks of the skiers who were here before: deterministic, computed in the loading worker for world/tracks.js. */
import { clamp, clamp01, lerp, rng, smoothstep } from '../../core/math.js';
import { smooth } from './pisteframe.js';

/**
 * Numbers per piece of track: ends x z x z, travel normals (right of travel) at both ends, half-width and depth at both ends (m), then at the start side
 * (-1..1, + = snow piles up on the right), skid, powder and the kind, and at the end side, skid, powder and the distance along the line.
 */
export const FLOATS = 20;
/** { data: FLOATS numbers per piece of track, count }. room: how many pieces at most. */
export function oldTracks(map, room) {
  const data = new Float32Array(room * FLOATS), S = {}, STEP = 2.6; let count = 0; const push = (...v) => { if (count < room) data.set(v, count++ * FLOATS); };
  const r = rng(map.id.length * 7919 + 17), powder = (x, z) => { const s = map.surface(x, z, S); return clamp01(1 - s.piste * 1.1) * (1 - 0.7 * s.rock); }, wall = (x, z) => map.surface(x, z, S).rock > 0.3 || map.nearWeight(x, z) < 1;
  /**
   * One skier over the control points `pts`: linked turns whose length and swing change slowly on the way. swing: steepest angle to the run (rad), wave: metres for two
   * turns, off: his side of the run, -1..1, press: depth of a clean cut (m), slide: how much he skids in the turns, 0..1.
   */
  const ski = (pts, { off, wave, swing, press, slide, room: half = (w) => Math.max(1, w / 2 - 2.5) }) => {
    const n = pts.length, f1 = r() * 6.28, f2 = r() * 6.28; let phase = r() * 6.28, q = null; for (let i = 0; i < n - 1; i++) {
      const [ax, az, w] = pts[i], dx = pts[i + 1][0] - ax, dz = pts[i + 1][1] - az, l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l, s = i * STEP;
      const W = wave * (1 + 0.28 * Math.sin(s * 0.019 + f1) + 0.12 * Math.sin(s * 0.053 + f2)), A = swing * (0.72 + 0.28 * Math.sin(s * 0.011 + f2)), lim = half(w), amp = Math.min(lim * 0.8, (W * Math.tan(A)) / 6.283); phase += (6.283 * l) / W;
      const mid = clamp((off + 0.22 * Math.sin(s * 0.006 + f1)) * lim, amp - lim, lim - amp), y = mid + amp * Math.sin(phase), x = ax + nx * y, z = az + nz * y, a = Math.sin(phase), hard = Math.abs(a);
      if (q && !wall(x, z)) {
        const ex = x - q.x, ez = z - q.z, el = Math.hypot(ex, ez) || 1, P = powder(x, z), sk = slide * smoothstep(0.35, 0.95, hard) * (1 - P), ends = Math.min(1, i / 8, (n - 2 - i) / 8);
        const e = { x, z, nx: -ez / el, nz: ex / el, w: 0.030 + 0.055 * P + 0.13 * sk, d: ends * lerp(press * (0.45 + 0.75 * hard) * (1 - 0.45 * sk), 0.13, P), side: clamp(a * 2, -1, 1), sk, P };
        // The direction of travel belongs to the corners between two pieces.
        if (q.on) { const mx = q.nx + e.nx, mz = q.nz + e.nz, ml = Math.hypot(mx, mz) || 1; q.nx = mx / ml; q.nz = mz / ml; if (q.p && el < 9) { const p = q.p; push(p.x, p.z, q.x, q.z, p.nx, p.nz, q.nx, q.nz, p.w, q.w, p.d, q.d, p.side, p.sk, p.P, 2, q.side, q.sk, q.P, 0); } e.p = q; q.p = null; }
        e.on = true; q = e;
      } else q = { x, z, on: false };
    }
  };
  const pistes = map.json.pistes ?? [], runs = pistes.map((p) => smooth(p.points, STEP)), total = runs.reduce((n, p) => n + p.length, 0) || 1, each = Math.min(11, Math.floor((room * 0.86) / total)); // the same number of skiers per run
  runs.forEach((pts) => {
    for (let n = 0; n < each; n++) {
      const off = ((n + 0.5 + (r() - 0.5) * 0.9) / each) * 2 - 1, kind = r();
      if (kind < 0.22) ski(pts, { off, wave: 60 + 60 * r(), swing: 0.10 + 0.14 * r(), press: 0.006 + 0.004 * r(), slide: 0 });                                       // straight down
      else if (kind < 0.55) ski(pts, { off, wave: 26 + 20 * r(), swing: 0.45 + 0.35 * r(), press: 0.009 + 0.006 * r(), slide: 0.15 * r() });                          // carved, both skis cut
      else if (kind < 0.85) ski(pts, { off, wave: 20 + 18 * r(), swing: 0.45 + 0.42 * r(), press: 0.007 + 0.004 * r(), slide: 0.6 + 0.4 * r() });                      // holiday turns, brushed
      else ski(pts, { off, wave: 10 + 5 * r(), swing: 0.35 + 0.22 * r(), press: 0.008 + 0.004 * r(), slide: 0.5 + 0.4 * r() });                                        // short turns
    }
    // Powder beside the run.
    for (let n = 0; n < 3; n++) { const side = n % 2 ? 1 : -1, from = Math.floor(r() * pts.length * 0.5), part = pts.slice(from, from + Math.floor(70 + r() * 130)); ski(part, { off: side, wave: 13 + r() * 8, swing: 0.42 + 0.2 * r(), press: 0.01, slide: 0, room: (w) => w * (0.62 + 0.05 * n) }); }
  });
  return { data: data.slice(0, count * FLOATS), count };
}
