/**
 * Lines on the snow: racing line through gates, linked turns down a piste, run through a snowpark. Each returns a path sampled every metre:
 *   { n, end, x, z, tx, tz, k, kc, grade, v }   tangent t, curvature k of the skis (+ = right), curvature kc felt by the centre of mass,
 *                                               grade = sine of the descent angle, v = speed the skier can hold there, end = index of the finish
 * Pure logic, no three.js; run once per run, never per frame.
 */
import { DEG, clamp, clamp01, lerp, noise2, smoothstep } from '../../core/math.js';

/** Skier state -> mountain it is simulated on, so that an autopilot given only a state can read the slope. Filled by SkierPhysics. */
export const mapOf = new WeakMap();

const G = 9.81, DS = 1;                                  // sampling step, m
const SWING = 0.2;                                       // s: over this time scale the feet turn tighter than the centre of mass (see `swing` in physics.js)
/** By discipline, [skill 0, skill 1]: margin to the turning pole, m; share of the ski's lateral ability; brake gain; net deceleration, m/s2, he counts on. */
export const RACE = {
  sl: { margin: [1.2, 0.8], ability: [0.42, 0.96], check: 0.3, shed: [0.5, 0.5] },
  gs: { margin: [1.9, 1.45], ability: [0.42, 1.05], check: 0.25, shed: [0.5, 0.6] },
  dh: { margin: [2.6, 2.2], ability: [0.45, 0.88], check: 0.2, shed: [0.2, -0.4] },
};

/** Second derivatives of the natural cubic spline through y at knots t; slope0 clamps the first tangent. */
function spline(t, y, slope0, slopeN) {
  const n = t.length, m = new Float64Array(n), c = new Float64Array(n), d = new Float64Array(n);
  const h0 = t[1] - t[0]; if (slope0 === null) { c[0] = 0; d[0] = 0; } else { c[0] = 0.5; d[0] = (3 / h0) * ((y[1] - y[0]) / h0 - slope0); }
  for (let i = 1; i < n - 1; i++) { const a = t[i] - t[i - 1], b = t[i + 1] - t[i], w = 2 * (a + b) - a * c[i - 1]; c[i] = b / w; d[i] = (6 * ((y[i + 1] - y[i]) / b - (y[i] - y[i - 1]) / a) - a * d[i - 1]) / w; }
  const hn = t[n - 1] - t[n - 2]; m[n - 1] = slopeN === null ? 0 : ((6 / hn) * (slopeN - (y[n - 1] - y[n - 2]) / hn) - d[n - 2]) / (2 - c[n - 2]);
  for (let i = n - 2; i >= 0; i--) m[i] = d[i] - c[i] * m[i + 1];
  return m;
}
/** Knots {x, z, nx, nz, lo, hi, u}: a knot may slide on its gate line between lo and hi. Relaxes them towards the least-bending line. */
function relax(k, dir0, dirN, rounds) {
  const n = k.length, t = new Float64Array(n), x = new Float64Array(n), z = new Float64Array(n); let mx, mz;
  for (let r = 0; r <= rounds; r++) {
    for (let i = 0; i < n; i++) { x[i] = k[i].x + k[i].nx * k[i].u; z[i] = k[i].z + k[i].nz * k[i].u; t[i] = i ? t[i - 1] + Math.max(0.5, Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1])) : 0; }
    mx = spline(t, x, dir0[0], dirN ? dirN[0] : null); mz = spline(t, z, dir0[1], dirN ? dirN[1] : null); if (r === rounds) break;
    for (let i = 1; i < n - 1; i++) {                    // the bending energy pushes a knot along the jump of the third derivative
      const a = t[i] - t[i - 1], b = t[i + 1] - t[i], jx = (mx[i + 1] - mx[i]) / b - (mx[i] - mx[i - 1]) / a, jz = (mz[i + 1] - mz[i]) / b - (mz[i] - mz[i - 1]) / a, L = Math.min(a, b);
      k[i].u = clamp(k[i].u - (jx * k[i].nx + jz * k[i].nz) * L * L * L * 0.045, k[i].lo, k[i].hi);
    }
  }
  return { t, x, z, mx, mz };
}
/** Points along the spline every `step` metres of parameter, as a flat [x, z, ...] list; `at` receives the point index of every knot. */
function trace({ t, x, z, mx, mz }, step, at = null) {
  const P = [], n = t.length;
  for (let i = 0, s = 0; i < n - 1; i++) { const h = t[i + 1] - t[i]; at?.push(Math.round(s / step));
    for (; s < t[i + 1]; s += step) { const b = (s - t[i]) / h, a = 1 - b, f = (h * h) / 6, A = (a * a * a - a) * f, B = (b * b * b - b) * f; P.push(a * x[i] + b * x[i + 1] + A * mx[i] + B * mx[i + 1], a * z[i] + b * z[i + 1] + A * mz[i] + B * mz[i + 1]); } }
  return P;
}
/**
 * Rounds a line: a spline peaks its curvature at the gates, a racer spreads the turn above and below them. Minimises the fourth power of the
 * curvature by reweighted least squares, moving points sideways only, with the points listed in `fixed` staying put. Pentadiagonal, O(n).
 */
function round(P, fixed, rounds = 14) {
  const n = P.length / 2, nx = new Float64Array(n), nz = new Float64Array(n), w = new Float64Array(n).fill(1), d = new Float64Array(n), pin = new Uint8Array(n), D = new Float64Array(n), E = new Float64Array(n), F = new Float64Array(n), r = new Float64Array(n); pin[0] = pin[1] = pin[n - 1] = pin[n - 2] = 1; for (const i of fixed) pin[Math.min(n - 1, i)] = 1;
  for (let i = 0; i < n; i++) { const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), x = P[2 * b] - P[2 * a], z = P[2 * b + 1] - P[2 * a + 1], l = Math.hypot(x, z) || 1; nx[i] = -z / l; nz[i] = x / l; }
  const bend = (i) => { const x = P[2 * i - 2] + d[i - 1] * nx[i - 1] - 2 * (P[2 * i] + d[i] * nx[i]) + P[2 * i + 2] + d[i + 1] * nx[i + 1], z = P[2 * i - 1] + d[i - 1] * nz[i - 1] - 2 * (P[2 * i + 1] + d[i] * nz[i]) + P[2 * i + 3] + d[i + 1] * nz[i + 1]; return Math.hypot(x, z); };
  for (let q = 0; q < rounds; q++) {
    let peak = 0; for (let i = 1; i < n - 1; i++) peak = Math.max(peak, bend(i)); if (peak < 1e-9) break;
    for (let i = 1; i < n - 1; i++) w[i] = lerp(w[i], (bend(i) / peak) ** 2 + 0.02, q ? 0.5 : 1);
    D.fill(1e-7); E.fill(0); F.fill(0); r.fill(0);                                                   // normal equations: D diagonal, E first, F second off-diagonal
    for (let i = 1; i < n - 1; i++) { const W = w[i], bx = P[2 * i - 2] - 2 * P[2 * i] + P[2 * i + 2], bz = P[2 * i - 1] - 2 * P[2 * i + 1] + P[2 * i + 3], ax = nx[i - 1], az = nz[i - 1], cx = -2 * nx[i], cz = -2 * nz[i], ex = nx[i + 1], ez = nz[i + 1];
      D[i - 1] += W * (ax * ax + az * az); D[i] += W * (cx * cx + cz * cz); D[i + 1] += W * (ex * ex + ez * ez); E[i - 1] += W * (ax * cx + az * cz); E[i] += W * (cx * ex + cz * ez); F[i - 1] += W * (ax * ex + az * ez); r[i - 1] -= W * (ax * bx + az * bz); r[i] -= W * (cx * bx + cz * bz); r[i + 1] -= W * (ex * bx + ez * bz); }
    for (let i = 0; i < n; i++) if (pin[i]) { D[i] = 1; r[i] = 0; E[i] = F[i] = 0; if (i) E[i - 1] = 0; if (i > 1) F[i - 2] = 0; }
    for (let i = 0; i < n; i++) { const p = D[i], e = E[i], f = F[i]; if (i + 1 < n) { D[i + 1] -= (e * e) / p; if (i + 2 < n) E[i + 1] -= (e * f) / p; r[i + 1] -= (e / p) * r[i]; } if (i + 2 < n) { D[i + 2] -= (f * f) / p; r[i + 2] -= (f / p) * r[i]; } }   // LDL', symmetric band
    for (let i = n - 1; i >= 0; i--) d[i] = (r[i] - (i + 1 < n ? E[i] * d[i + 1] : 0) - (i + 2 < n ? F[i] * d[i + 2] : 0)) / D[i];
  }
  return P.map((v, i) => v + d[i >> 1] * (i & 1 ? nz[i >> 1] : nx[i >> 1]));
}
/** Tangents and curvature of the sampled points. */
function frames(p) {
  const N = p.n, X = p.x, Z = p.z;
  for (let i = 0; i < N; i++) { const a = Math.max(0, i - 1), b = Math.min(N - 1, i + 1), l = Math.hypot(X[b] - X[a], Z[b] - Z[a]) || 1; p.tx[i] = (X[b] - X[a]) / l; p.tz[i] = (Z[b] - Z[a]) / l; }
  for (let i = 1; i < N - 1; i++) p.k[i] = clamp((p.tx[i - 1] * p.tz[i + 1] - p.tz[i - 1] * p.tx[i + 1]) / (2 * DS), -0.4, 0.4);   // x east, z south: positive = right turn
  for (let r = 0; r < 2; r++) for (let i = 1, o = p.k[0]; i < N - 1; i++) { const c = p.k[i]; p.k[i] = 0.25 * o + 0.5 * c + 0.25 * p.k[i + 1]; o = c; }
}
/** Evenly sampled path: x z tx tz k(+ = right) grade(sin of the descent angle) and n points. `gates`: knots to keep while rounding. */
function sample(spl, map, tail, gates = null) {
  let P; if (gates) { const at = []; P = trace(spl, DS, at); P = round(P, gates.map((g) => at[g])); } else P = trace(spl, 0.25);
  const X = [P[0]], Z = [P[1]]; let need = DS;
  for (let i = 2; i < P.length; i += 2) { let px = P[i - 2], pz = P[i - 1], d = Math.hypot(P[i] - px, P[i + 1] - pz); while (d >= need) { const f = need / d; px += (P[i] - px) * f; pz += (P[i + 1] - pz) * f; X.push(px); Z.push(pz); d -= need; need = DS; } need -= d; }
  const e = X.length - 1, dx = X[e] - X[e - 1], dz = Z[e] - Z[e - 1], endIndex = e; for (let i = 0; i < tail; i++) { X.push(X[X.length - 1] + dx); Z.push(Z[Z.length - 1] + dz); }
  const N = X.length, p = { n: N, end: endIndex, x: Float64Array.from(X), z: Float64Array.from(Z), tx: new Float64Array(N), tz: new Float64Array(N), k: new Float64Array(N), grade: new Float64Array(N), v: new Float64Array(N).fill(60), cap: new Float64Array(N).fill(99) };
  frames(p);
  if (map) for (let i = 0; i < N; i++) { const a = Math.max(0, i - 4), b = Math.min(N - 1, i + 4), h = (map.height(X[a], Z[a]) - map.height(X[b], Z[b])) / ((b - a) * DS); p.grade[i] = h / Math.sqrt(1 + h * h); } else p.grade.fill(0.3);
  return p;
}
/** Curvature felt by the centre of mass: the path of the skis smoothed over SWING seconds, forwards and backwards. */
function smoothed(p, out, from) {
  let y = 0; for (let i = 0; i < p.n; i++) { y += (from[i] - y) * Math.min(1, DS / (Math.min(p.v[i], 30) * SWING)); out[i] = y; }
  y = 0; for (let i = p.n - 1; i >= 0; i--) { y += (out[i] - y) * Math.min(1, DS / (Math.min(p.v[i], 30) * SWING)); out[i] = y; }
}
/** Allowed speed at every point: lateral ability in the curves, then what the brakes can do before them. Fills p.v and p.kc. */
function speeds(p, ability, lean, brakes, top, { careful = 0, shed = 1 } = {}) {
  p.kc = Float64Array.from(p.k); p.v.fill(Math.min(top, 16)); const a = new Float64Array(p.n), hump = new Float64Array(p.n);
  // hump: how much the ground falling away takes off the lateral ability, per v2 (a turn over a roll is skied light)
  for (let i = 0; i < p.n; i++) { a[i] = Math.max(3, Math.tan(lean) * G * Math.sqrt(1 - p.grade[i] ** 2) * ability - 0.3 * G * Math.max(0, p.grade[i])); const l = Math.max(0, i - 8), r = Math.min(p.n - 1, i + 8); hump[i] = Math.max(0, (p.grade[r] - p.grade[l]) / ((r - l) * DS)) * Math.tan(lean) * ability; }
  for (let r = 0; r < 4; r++) {
    smoothed(p, p.kc, p.k); for (let i = 0; i < p.n; i++) p.v[i] = Math.min(p.cap[i], top * (1 - careful * clamp01((p.grade[i] - 0.3) / 0.35)), Math.sqrt(a[i] / Math.max(1e-4, Math.abs(p.kc[i]) + hump[i] * Math.min(1, Math.abs(p.kc[i]) * 60))));
    for (let i = p.n - 2; i >= 0; i--) p.v[i] = Math.min(p.v[i], Math.sqrt(Math.max(25, p.v[i + 1] ** 2 + 2 * DS * Math.max(shed, brakes - G * p.grade[i]))));
  }
  smoothed(p, p.kc, p.k); return p;
}

/** Piste centre line as {x, z, w, s}: arc length s, half usable width w. */
function centre(piste) { let s = 0; return piste.points.map((q, i, a) => { if (i) s += Math.hypot(q[0] - a[i - 1][0], q[1] - a[i - 1][1]); return { x: q[0], z: q[1], w: (q[2] ?? 36) / 2, s }; }); }
/** Position of (x,z) along (s) and across (d, + = right) a centre line, searched after `from`. */
function project(c, x, z, from = 0) {
  let best = 1e18, out = { s: 0, d: 0, i: from };
  for (let i = from; i < c.length - 1; i++) { const a = c[i], b = c[i + 1], ux = b.x - a.x, uz = b.z - a.z, L2 = ux * ux + uz * uz || 1, t = clamp(((x - a.x) * ux + (z - a.z) * uz) / L2, 0, 1), dx = x - a.x - ux * t, dz = z - a.z - uz * t, q = dx * dx + dz * dz; if (q < best) { best = q; out = { s: a.s + (b.s - a.s) * t, d: (-dx * uz + dz * ux) / Math.sqrt(L2), i }; } }
  return out;
}
/** Between two distant knots the racer may use the width of the piste, no more: inserts sliding knots across it. */
function alongPiste(k, piste, gap = 34) {
  if (!piste?.points?.length) return k; const c = centre(piste), out = [k[0]]; let from = 0, prev = project(c, k[0].x, k[0].z);
  for (let i = 1; i < k.length; i++) {
    const q = project(c, k[i].x, k[i].z, from), n = Math.floor((q.s - prev.s) / gap), ua = Math.abs(prev.d) < 60 ? prev.d : 0; from = q.i;
    for (let m = 1; m < n; m++) { const s = lerp(prev.s, q.s, m / n); let j = Math.max(0, prev.i); while (j < c.length - 2 && c[j + 1].s < s) j++; const a = c[j], b = c[j + 1], t = (s - a.s) / (b.s - a.s || 1), l = b.s - a.s || 1, tx = (b.x - a.x) / l, tz = (b.z - a.z) / l, half = Math.max(3, lerp(a.w, b.w, t) - 5); out.push({ x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t), nx: -tz, nz: tx, lo: -half, hi: half, u: clamp(lerp(ua, q.d, m / n), -half, half) }); }
    out.push(k[i]); prev = q;
  }
  return out;
}

/**
 * Where a racer at the allowed speed leaves the snow, he cannot steer: the line there becomes the chord from take-off to landing. A flight that
 * would leave the bend it lies in is made shorter by a lower speed at the lip (p.cap). Returns true while speeds still have to come down.
 */
function straightenFlights(p, map) {
  const y = new Float64Array(p.n); for (let i = 0; i < p.n; i++) y[i] = map.height(p.x[i], p.z[i]); let v = 4, any = false, again = false;
  for (let i = 1; i < p.n - 30; i++) {
    v = Math.min(p.v[i], Math.sqrt(Math.max(4, v * v + 2 * DS * (G * p.grade[i] - 0.45 - 0.0031 * v * v)))); if (v < 14 || i < 4) continue;
    const s0 = (y[i] - y[i - 3]) / (3 * DS), c = 1 / Math.sqrt(1 + s0 * s0), vh = v * c, vy = vh * s0; let j = i + 2, gap = 0, top = 0;
    for (; j < p.n - 1; j++) { const t = ((j - i) * DS) / vh; gap = y[i] + vy * t - 0.5 * G * t * t - y[j]; top = Math.max(top, gap); if (gap <= 0.05) break; }
    if (top < 0.45 || (j - i) / vh < 0.45) continue;
    const a = Math.max(1, i - Math.round(v * 0.25)), b = Math.min(p.n - 2, j + Math.round(v * 0.15)); let off = 0; for (let k = a; k <= b; k++) off = Math.max(off, Math.abs((p.x[k] - p.x[a]) * (p.z[b] - p.z[a]) - (p.z[k] - p.z[a]) * (p.x[b] - p.x[a])) / ((b - a) * DS)); if (off > 2.2) { for (let k = Math.max(0, i - 4); k <= i + 4; k++) p.cap[k] = Math.min(p.cap[k], v * 0.9); again = true; i = j; continue; }
    for (let k = a; k <= b; k++) { const f = (k - a) / (b - a); p.x[k] = lerp(p.x[a], p.x[b], f); p.z[k] = lerp(p.z[a], p.z[b], f); } any = true; i = j;
  }
  if (any) frames(p); return again;
}

export function racingLine(course, piste, { skill = 1, map = null, lean = 63 * DEG } = {}) {
  const r = RACE[course.discipline] ?? RACE.gs, k = [], a0 = course.start[2] * DEG, a1 = course.finish[2] * DEG; k.push({ x: course.start[0], z: course.start[1], nx: 0, nz: 0, lo: 0, hi: 0, u: 0 });
  for (const g of course.gates) { const a = g.heading * DEG, m = Math.min(lerp(r.margin[0], r.margin[1], skill), g.width * 0.42), h = g.width / 2 - m, t = g.turn ?? 0; k.push({ x: g.x, z: g.z, nx: Math.cos(a), nz: Math.sin(a), lo: -h, hi: h, u: t * h, gate: true }); }
  k.push({ x: course.finish[0], z: course.finish[1], nx: Math.cos(a1), nz: Math.sin(a1), lo: -2.5, hi: 2.5, u: 0 });
  const knots = alongPiste(k, piste), poles = []; knots.forEach((q, i) => { if (q.gate) poles.push(i); });
  const p = sample(relax(knots, [Math.sin(a0), -Math.cos(a0)], null, 120), map, 90, course.discipline === 'dh' ? null : poles);
  const pace = () => speeds(p, lerp(r.ability[0], r.ability[1], skill), lean, lerp(3.4, 4.6, skill), course.discipline === 'dh' ? lerp(22, 60, skill) : 60, { shed: lerp(r.shed[0], r.shed[1], skill) });
  pace(); if (map && course.discipline === 'dh') for (let q = 0; q < 7; q++) { const again = straightenFlights(p, map); pace(); if (!again) break; }
  return p;
}

/** Linked turns down a piste: rounder and closer on steep ground, long and relaxed on flats. */
export function freeLine(piste, { skill = 1, map = null, seed = 1, from = null, lean = 55 * DEG } = {}) {
  const pts = piste.points, cx = [], cz = [], cw = []; let start = 0;
  if (from) { let best = 1e18; pts.forEach((q, i) => { const d = (q[0] - from.x) ** 2 + (q[1] - from.z) ** 2; if (d < best) { best = d; start = i; } }); start = Math.min(start + (best < 400 ? 1 : 0), pts.length - 3); }
  for (let i = Math.max(0, start); i < pts.length; i++) { cx.push(pts[i][0]); cz.push(pts[i][1]); cw.push(pts[i][2] ?? 30); }
  if (from && Math.hypot(cx[0] - from.x, cz[0] - from.z) > 4) { cx.unshift(from.x); cz.unshift(from.z); cw.unshift(cw[0]); }
  const k = cx.map((x, i) => ({ x, z: cz[i], nx: 0, nz: 0, lo: 0, hi: 0, u: 0 })), d = [cx[1] - cx[0], cz[1] - cz[0]], l = Math.hypot(d[0], d[1]) || 1, c = sample(relax(k, [d[0] / l, d[1] / l], null, 0), map, 0);
  const cum = [0]; for (let i = 1; i < cx.length; i++) cum.push(cum[i - 1] + Math.hypot(cx[i] - cx[i - 1], cz[i] - cz[i - 1])); const widthAt = (s) => { let i = 0; while (i < cum.length - 2 && cum[i + 1] < s) i++; return Math.min(cw[i], cw[i + 1]); };
  let phase = (seed * 2.4) % (2 * Math.PI); const cruise = lerp(8.5, 17, skill), q = [];
  for (let i = 0; i < c.n; i++) {
    const steep = clamp01((c.grade[i] - 0.12) / 0.3), wall = clamp01((c.grade[i] - 0.38) / 0.25), n = noise2(i * 0.011 + seed * 7.7, seed * 3.1) - 0.5, lambda = cruise * lerp(4.3, 3.1, steep) * lerp(1, 0.72, wall) * (1 + 0.5 * n), room = widthAt(i * DS) / 2 - 3;
    phase += (2 * Math.PI * DS) / lambda; const amp = Math.min(room * 0.8, lambda * (lerp(0.075, 0.135, steep) + 0.1 * wall) * (1 + 0.5 * n)) * smoothstep(0, 25, i) * smoothstep(0, 30, c.n - i), drift = Math.max(0, room - amp) * 0.5 * (noise2(i * 0.006, seed * 5.3) - 0.5) * 2 * smoothstep(0, 40, i);
    if (i % 3 === 0 || i === c.n - 1) q.push({ x: c.x[i] - c.tz[i] * (amp * Math.sin(phase) + drift), z: c.z[i] + c.tx[i] * (amp * Math.sin(phase) + drift), nx: 0, nz: 0, lo: 0, hi: 0, u: 0 });
  }
  const p = sample(relax(q, [c.tx[0], c.tz[0]], null, 0), map, 60); speeds(p, lerp(0.4, 0.72, skill), lean, lerp(2.6, 4.5, skill), cruise * 1.25, { careful: 0.5 });
  if (map?.surface) { const o = {}; for (let i = p.n - 1, ahead = 60; i >= 0; i--) { const m = map.surface(p.x[i], p.z[i], o).mogul; ahead = Math.min(Math.sqrt(ahead * ahead + 2 * DS), lerp(60, lerp(5.5, 9, skill), m)); p.v[i] = Math.min(p.v[i], ahead); } }     // moguls are skied slowly
  return p;
}

/** The three lines through the kickers of a map, nearest first from the start of the piste. */
export function parkLine(piste, map, opts) {
  const pts = piste.points, feats = (map.features ?? []).filter((f) => f.type === 'kicker').map((f) => { let best = 1e18, at = 0; pts.forEach((q, i) => { const d = (q[0] - f.x) ** 2 + (q[1] - f.z) ** 2; if (d < best) { best = d; at = i; } }); return { f, at, best }; }).filter((o) => o.best < 45 ** 2);
  if (!feats.length) return null; const list = feats.sort((a, b) => a.at - b.at || a.f.z - b.f.z), k = [], from = opts.from ?? { x: pts[0][0], z: pts[0][1] }; let last = 0, prev = null, end = null;
  k.push({ x: from.x, z: from.z });
  for (const { f, at } of list) {
    const bx = f.x - f.sx * (f.length + 14), bz = f.z - f.sz * (f.length + 14); if (prev && (bx - prev.x) * f.sx + (bz - prev.z) * f.sz < 8) continue;      // side by side with the previous one: pick one line
    if (!prev) for (let i = last + 1; i < at - 2; i++) if (Math.hypot(pts[i][0] - bx, pts[i][1] - bz) > 25) k.push({ x: pts[i][0], z: pts[i][1] });
    k.push({ x: bx, z: bz }, { x: f.x, z: f.z }, { x: f.x + f.sx * 26, z: f.z + f.sz * 26 }); prev = { x: f.x + f.sx * 26, z: f.z + f.sz * 26 }; last = at; end = f;
  }
  for (let i = last; i < pts.length; i++) if ((pts[i][0] - prev.x) * end.sx + (pts[i][1] - prev.z) * end.sz > 20) k.push({ x: pts[i][0], z: pts[i][1] });
  for (const q of k) Object.assign(q, { nx: 0, nz: 0, lo: 0, hi: 0, u: 0 });
  const d = [k[1].x - k[0].x, k[1].z - k[0].z], l = Math.hypot(d[0], d[1]) || 1, p = speeds(sample(relax(k, [d[0] / l, d[1] / l], null, 0), map, 50), 0.6, 50 * DEG, 4, 17);
  p.kickers = list.map((o) => o.f); return p;
}
