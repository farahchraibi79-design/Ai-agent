/** Polyline on the map measured in metres of arc length: piste centre lines and race lines. No allocation after construction, no three.js. */
import { clamp, headingOf, wrapAngle } from '../core/math.js';

export class Path {
  /** points: [[x, z, width?], ...] */
  constructor(points, width = 40) {
    const n = (this.n = points.length); this.x = new Float64Array(n); this.z = new Float64Array(n); this.w = new Float64Array(n); this.s = new Float64Array(n);
    for (let i = 0; i < n; i++) { this.x[i] = points[i][0]; this.z[i] = points[i][1]; this.w[i] = points[i][2] ?? width; if (i) this.s[i] = this.s[i - 1] + Math.hypot(this.x[i] - this.x[i - 1], this.z[i] - this.z[i - 1]); }
    this.length = this.s[n - 1]; this.hit = { s: 0, lateral: 0, width: 0, heading: 0, dist: 0, index: 0 };
  }

  /** Race line of a map.json course: start, every gate centre, finish. Where gates are far apart (downhill) it follows the piste in between. */
  static course(c, piste = null) {
    const knots = [[c.start[0], c.start[1]], ...(c.gates ?? []).map((g) => [g.x, g.z, g.width]), [c.finish[0], c.finish[1]]]; if (!piste) return new Path(knots, 10);
    const P = Path.smooth(piste.points, 6), o = {}, out = [knots[0]]; let from = P.project(knots[0][0], knots[0][1]), s0 = from.s, l0 = from.lateral;
    for (let i = 1; i < knots.length; i++) {
      const h = P.project(knots[i][0], knots[i][1]), s1 = h.s, l1 = h.lateral, gap = s1 - s0, n = Math.floor(gap / 18);
      if (gap > 45 && Math.max(Math.abs(l0), Math.abs(l1)) < 60) for (let k = 1; k < n; k++) { P.at(s0 + (gap * k) / n, o); const l = l0 + ((l1 - l0) * k) / n; out.push([o.x + Math.cos(o.heading) * l, o.z + Math.sin(o.heading) * l]); }
      out.push(knots[i]); s0 = s1; l0 = l1;
    }
    return new Path(out, 10);
  }

  /** Catmull-Rom resampling every `step` metres followed by a light relaxation: the smooth centre line other skiers and cameras follow. */
  static smooth(points, step = 5, passes = 6) {
    const raw = new Path(points), n = Math.max(4, Math.round(raw.length / step) + 1), out = [];
    for (let k = 0, i = 0; k < n; k++) {
      const s = (raw.length * k) / (n - 1); while (i < raw.n - 2 && raw.s[i + 1] < s) i++;
      const t = clamp((s - raw.s[i]) / (raw.s[i + 1] - raw.s[i] || 1), 0, 1), a = Math.max(0, i - 1), d = Math.min(raw.n - 1, i + 2);
      const cr = (v) => 0.5 * (2 * v[i] + (v[i + 1] - v[a]) * t + (2 * v[a] - 5 * v[i] + 4 * v[i + 1] - v[d]) * t * t + (3 * v[i] - v[a] - 3 * v[i + 1] + v[d]) * t * t * t);
      out.push([cr(raw.x), cr(raw.z), raw.w[i] + (raw.w[i + 1] - raw.w[i]) * t]);
    }
    for (let p = 0; p < passes; p++) for (let c = 0; c < 2; c++) { let prev = out[0][c]; for (let i = 1; i < n - 1; i++) { const v = out[i][c]; out[i][c] = v * 0.5 + (prev + out[i + 1][c]) * 0.25; prev = v; } }
    return new Path(out);
  }

  /** Closest point of the path. `hint` = index found last time (searches around it only); -1 searches everywhere. Returns a reused object.
   *  lateral is signed, + = right of the direction of travel. s goes below 0 / above length when the skier is before the start / past the end. */
  project(x, z, hint = -1, out = this.hit) {
    const from = hint < 0 ? 0 : Math.max(0, hint - 6), to = hint < 0 ? this.n - 2 : Math.min(this.n - 2, hint + 14); let best = Infinity, bi = from, bt = 0;
    for (let i = from; i <= to; i++) {
      const ax = this.x[i], az = this.z[i], dx = this.x[i + 1] - ax, dz = this.z[i + 1] - az, L = dx * dx + dz * dz || 1, t = clamp(((x - ax) * dx + (z - az) * dz) / L, 0, 1);
      const ex = ax + dx * t - x, ez = az + dz * t - z, d = ex * ex + ez * ez; if (d < best) { best = d; bi = i; bt = t; }
    }
    const dx = this.x[bi + 1] - this.x[bi], dz = this.z[bi + 1] - this.z[bi], L = Math.hypot(dx, dz) || 1, px = x - this.x[bi], pz = z - this.z[bi];
    let along = (px * dx + pz * dz) / L; if (!(bi === 0 && along < 0) && !(bi === this.n - 2 && along > L)) along = bt * L;
    out.s = this.s[bi] + along; out.lateral = (-dz * px + dx * pz) / L; out.dist = Math.sqrt(best); out.index = bi; out.heading = headingOf(dx, dz); out.width = this.w[bi] + (this.w[bi + 1] - this.w[bi]) * bt;
    return out;
  }

  /** Position at arc length s: {x, z, heading, width}, heading blended across vertices. */
  at(s, out) {
    let a = 0, b = this.n - 2; while (a < b) { const m = (a + b + 1) >> 1; if (this.s[m] <= s) a = m; else b = m - 1; }
    const i = a, L = this.s[i + 1] - this.s[i] || 1, t = (s - this.s[i]) / L, u = clamp(t, 0, 1), dx = this.x[i + 1] - this.x[i], dz = this.z[i + 1] - this.z[i];
    out.x = this.x[i] + dx * t; out.z = this.z[i] + dz * t; out.width = this.w[i] + (this.w[i + 1] - this.w[i]) * u; let h = headingOf(dx, dz);
    if (u > 0.5 && i < this.n - 2) h += wrapAngle(headingOf(this.x[i + 2] - this.x[i + 1], this.z[i + 2] - this.z[i + 1]) - h) * (u - 0.5);
    else if (u < 0.5 && i > 0) h += wrapAngle(headingOf(this.x[i] - this.x[i - 1], this.z[i] - this.z[i - 1]) - h) * (0.5 - u);
    out.heading = h; return out;
  }
}
