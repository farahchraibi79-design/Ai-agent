/** Tracks of the skiers who were here before: deterministic, computed in the loading worker for world/tracks.js. */
import { clamp, clamp01, lerp, rng, smoothstep, wrapAngle } from '../../core/math.js';
import { centreline } from './pisteframe.js';

/**
 * Numbers per piece of track: ends x z x z, travel normals (right of travel) at both ends, half-width and depth at both ends (m), then at the start side
 * (-1..1, + = snow piles up on the right), skid, powder and the kind, and at the end side, skid, powder and the rank of the skier (0..1: the higher, the later in the day he came).
 */
export const FLOATS = 20;
/** Length of a piece (m), tightest turn (m), and how far from the fall line anybody lets his skis run (rad, on the map). */
const STEP = 2.6, TIGHT = 11, WIDE = 0.87, D = 2;

/** { data: FLOATS numbers per piece of track, count }. room: how many pieces at most. */
export function oldTracks(map, room) {
  const data = new Float32Array(room * FLOATS), S = {}, r = rng(map.id.length * 7919 + 17), ground = (x, z) => map.ground(x, z); let count = 0; const push = (...v) => { if (count < room) data.set(v, count++ * FLOATS); };
  const powder = (x, z) => { const s = map.surface(x, z, S); return clamp01(1 - s.piste * 1.1) * (1 - 0.7 * s.rock); }, hidden = (x, z) => { const s = map.surface(x, z, S); return s.rock > 0.3 || s.mogul > 0.4 || map.nearWeight(x, z) < 1; };
  /**
   * One skier down the line L from its point `from` to its point `to`. He steers: his heading swings around that of the run, never tighter than TIGHT, never further than WIDE from the
   * fall line; where the run traverses the slope or flattens out he lets his skis run, in a bend he makes less of his turns. wave: metres for two turns, swing: steepest angle to the run (rad),
   * off: his side of the run, -1..1, press: depth of a clean cut (m), slide: how much he skids in the turns, 0..1.
   */
  const ski = (L, { from = 0, to = L.length - 1, rank, off, wave, swing, press, slide, half = (w) => Math.max(1, w / 2 - 3) }) => {
    const f1 = r() * 6.28, f2 = r() * 6.28, P = [], most = Math.min(swing, wave / (6.283 * TIGHT * 1.15)); let phase = r() * 6.28, i = from, A = 0, k = 0, s = 0, h = L[i].a, u = off * half(L[i].w), x = L[i].x - Math.sin(h) * u, z = L[i].z + Math.cos(h) * u;
    for (; P.length < 3000; s += STEP) {
      while (i < to && (x - L[i + 1].x) * Math.cos(L[i + 1].a) + (z - L[i + 1].z) * Math.sin(L[i + 1].a) > 0) i++; if (i >= to) break;
      const c = L[i], q = L[Math.min(L.length - 1, i + 3)], lim = half(c.w), v = (z - c.z) * Math.cos(c.a) - (x - c.x) * Math.sin(c.a), gx = (ground(x + 6, z) - ground(x - 6, z)) / 12, gz = (ground(x, z + 6) - ground(x, z - 6)) / 12, steep = Math.hypot(gx, gz), away = Math.abs(wrapAngle(Math.atan2(-gz, -gx) - q.a));
      const W = wave * (1 + 0.16 * Math.sin(s * 0.019 + f1)), room = Math.min(most * (0.82 + 0.18 * Math.sin(s * 0.011 + f2)), WIDE - away) * smoothstep(0.07, 0.16, steep) * (1 - 0.6 * smoothstep(0.008, 0.018, c.bend)), goal = room < 0.12 ? 0 : room; A += clamp(goal - A, -0.018 * STEP, 0.012 * STEP);
      phase += (6.283 * STEP) / W; const y = clamp(off + 0.42 * Math.sin(s * 0.013 + f1) * Math.sin(s * 0.0041 + f2), -1, 1) * Math.max(0, lim - (A * W) / 6.283), turn = clamp(wrapAngle(q.a + clamp((y - v) * 0.02, -0.16, 0.16) + A * Math.cos(phase) - h) / 5, -1 / TIGHT, 1 / TIGHT);
      P.push({ x, z, h, k, on: !hidden(x, z) && (steep < 0.11 || Math.abs(wrapAngle(h - Math.atan2(-gz, -gx))) < 0.95) }); const k1 = k + clamp(turn - k, -0.035, 0.035); h += ((k + k1) / 2) * STEP; x += Math.cos(h - k1 * STEP / 2) * STEP; z += Math.sin(h - k1 * STEP / 2) * STEP; k = k1;
    }
    // Nobody flicks his skis from one side to the other and back within a few metres.
    for (let a = 0, sign = 0, last = -99; a < P.length; a++) { const g = Math.abs(P[a].k) > 1 / 70 ? Math.sign(P[a].k) : 0; if (g && g !== sign) { if (sign && (a - last) * STEP < 14) for (let b = last; b <= a; b++) P[b].on = false; if (sign) last = Math.max(a, 0); sign = g; } }
    // A mark begins and ends with nothing, also where he crosses rocks; what is left between two of them must be worth showing.
    const n = P.length, d = new Int32Array(n); for (let a = 0, c = 0; a < n; a++) d[a] = c = P[a].on ? c + 1 : 0; for (let a = n - 1, c = 0; a >= 0; a--) { c = P[a].on ? c + 1 : 0; d[a] = d[a] + c < 14 ? 0 : Math.min(d[a], c); }
    let q = null; for (let a = 0; a < n; a++) {
      const p = P[a]; if (!d[a]) { q = null; continue; } const Q = powder(p.x, p.z), hard = clamp01(Math.abs(p.k) * TIGHT * 1.1), sk = slide * smoothstep(0.35, 0.95, hard) * (1 - Q);
      const e = { x: p.x, z: p.z, nx: -Math.sin(p.h), nz: Math.cos(p.h), w: 0.030 + 0.055 * Q + 0.13 * sk, d: Math.min(1, (d[a] - 1) / 8) * lerp(press * (0.45 + 0.75 * hard) * (1 - 0.45 * sk), 0.13, Q), side: clamp(-p.k * TIGHT * 2.2, -1, 1), sk, Q };
      if (q) push(q.x, q.z, e.x, e.z, q.nx, q.nz, e.nx, e.nz, q.w, e.w, q.d, e.d, q.side, q.sk, q.Q, 2, e.side, e.sk, e.Q, rank); q = e;
    }
  };
  // Every run as its groomer follows it: heading of the line and how much it bends within twenty metres.
  const runs = (map.json.pistes ?? []).map((p) => { const C = centreline(p.points, D, 15), L = C.map(([x, z, w], i) => { const a = C[Math.max(0, i - 1)], b = C[Math.min(C.length - 1, i + 1)]; return { x, z, w, a: Math.atan2(b[1] - a[1], b[0] - a[0]), bend: 0 }; }); L.forEach((c, i) => { let m = 0; for (let q = Math.max(0, i - 4); q <= Math.min(C.length - 1, i + 10); q++) m = Math.max(m, Math.abs(C[q][3])); c.bend = m; }); return L; }).filter((L) => L.length > 40);
  const total = runs.reduce((n, L) => n + (L.length * D) / STEP, 0) || 1, each = Math.min(11, Math.floor((room * 0.86) / total)); // the same number of skiers per run
  runs.forEach((L, q) => {
    // Where the run begins on another one, that one has its own skiers: half of ours come in below.
    let own = 0; while (own < L.length * 0.3 && runs.some((O, m) => m < q && O.some((c) => (c.x - L[own].x) ** 2 + (c.z - L[own].z) ** 2 < (c.w / 2) ** 2))) own++;
    for (let n = 0; n < each; n++) {
      const off = ((n + 0.5 + (r() - 0.5) * 0.9) / each) * 2 - 1, rank = (((n * 7) % each) + r()) / each, kind = r(), from = n % 2 ? own : 0, one = { off, rank, from };
      if (kind < 0.28) ski(L, { ...one, wave: 60 + 60 * r(), swing: 0.08 + 0.12 * r(), press: 0.006 + 0.004 * r(), slide: 0 });                          // straight down
      else if (kind < 0.66) ski(L, { ...one, wave: 46 + 34 * r(), swing: 0.38 + 0.26 * r(), press: 0.009 + 0.006 * r(), slide: 0.15 * r() });           // carved, both skis cut
      else ski(L, { ...one, wave: 34 + 18 * r(), swing: 0.30 + 0.28 * r(), press: 0.007 + 0.004 * r(), slide: 0.6 + 0.4 * r() });                        // holiday turns, brushed
    }
    // Powder beside the run.
    for (let n = 0; n < 3; n++) { const from = Math.floor(r() * L.length * 0.5), to = Math.min(L.length - 1, from + Math.floor(90 + r() * 170)); ski(L, { from, to, rank: r(), off: n % 2 ? 1 : -1, wave: 30 + r() * 12, swing: 0.32 + 0.12 * r(), press: 0.01, slide: 0, half: (w) => w * (0.62 + 0.05 * n) }); }
  });
  return { data: data.slice(0, count * FLOATS), count };
}
