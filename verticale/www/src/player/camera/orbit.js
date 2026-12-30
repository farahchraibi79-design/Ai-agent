/**
 * Showcase: a crane turning slowly around the skier at eye height, for the finish and the portraits. It starts from wherever the lens was when
 * that is close enough, shows him from the front on the side of the light, and swings back when fences, people or trees close the circle.
 */
import { DEG, clamp, headingOf, lerp, smoothstep, wrapAngle } from '../../core/math.js';
import { Glide, Operator, Spring } from './spring.js';
import { expel, panorama, swell } from './ground.js';

const RATE = 0.2, N = 36, TAU = 2 * Math.PI;                 // rad/s, slices of the compass
export class Orbit extends Operator {
  constructor(ctx) {
    super(ctx); const S = () => new Spring(), G = () => new Glide(); this.x = G(); this.y = G(); this.z = G(); this.az = S(); this.r = G(); this.up = G(); this.fov = S(); this.sit = S(); this.turn = S();
    this.bins = new Uint8Array(N); this.goal = 0; this.dir = 1; this.lo = -1e9; this.hi = 1e9; this.t = 0; this.sx = 0; this.sz = 0; this.wait = 0;
  }
  /** from: the present view when the move may start there, or null for a cut. */
  cut(s, out, from = null) {
    const c = s.com; this.t = this.t0 = 0; this.fresh = true; this.x.set(c.x, s.vel.x); this.y.set(c.y, s.vel.y); this.z.set(c.z, s.vel.z); this.turn.set(0); this.swinging = false; if (from) { this.goal = this.az.set(headingOf(from.pos.x - c.x, from.pos.z - c.z)); this.lo = -1e9; this.hi = 1e9; } else { this.#survey(s, true); this.swinging = true; }
    if (from) { const d = Math.hypot(from.pos.x - c.x, from.pos.z - c.z), p = Math.atan2(c.y - from.pos.y, d); this.r.set(d); this.up.set(from.pos.y - c.y); this.fov.set(from.fov); this.sit.set(Math.tan(from.pitch - p) / Math.tan((from.fov * DEG) / 2)); } else this.az.set(this.goal);
    if (from) this.fresh = false; this.update(0, s, out); this.fresh = false;
  }
  /**
   * Looks where the circle is open and picks the best place on it: three-quarter front view, lit rather than against the light. When the lens
   * already stands in a wide opening it stays in there, so the crane never flies over a fence. Angles are unwrapped around the present one.
   */
  #survey(s, cut) {
    const c = s.com, B = panorama(this.ctx, c.x, c.y + 0.35, c.z, 5, 0.5, this.bins), w = TAU / N, sun = this.ctx.env?.keyDir ?? this.ctx.env?.sunDir, light = sun ? headingOf(sun.x, sun.z) : s.heading, now = this.az.x; this.sx = c.x; this.sz = c.z;
    const side = Math.cos(s.heading + 0.7 - light) > Math.cos(s.heading - 0.7 - light) ? 0.7 : -0.7, ideal = s.heading + side; let shut = 0; for (let i = 0; i < N; i++) shut += B[i];
    if (shut === 0 || shut === N) { this.lo = -1e9; this.hi = 1e9; if (this.swinging) return; this.goal = cut ? ideal : now + wrapAngle(ideal - now); this.dir = Math.sign(this.goal - now) || Math.sign(side); return; } // open all round, or nowhere
    const span = (i) => { l = h = 0; while (l < N && !B[(i - l - 1 + 2 * N) % N]) l++; while (h < N && !B[(i + h + 1) % N]) h++; }; let l = 0, h = 0, best = -9, at = -1; const here = ((Math.round(now / w) % N) + N) % N, stay = !cut && !B[here] && (span(here), l + h >= 9);
    for (let i = 0; i < N; i++) { if (B[i] || (stay && (here - i + N) % N > l && (i - here + N) % N > h)) continue; let free = 0; while (free < 4 && !B[(i + free + 1) % N] && !B[(i - free - 1 + N) % N]) free++; const v = Math.cos(i * w - ideal) + 0.25 * free; if (v > best) { best = v; at = i; } }
    let a = cut ? at * w : now + wrapAngle(at * w - now); if (stay) { const up = ((at - here + N) % N) * w; a = Math.round(now / w) * w + (up <= h * w + 1e-6 ? up : up - TAU); } span(at); this.lo = a - Math.max(0, l - 0.7) * w; this.hi = a + Math.max(0, h - 0.7) * w; const face = a + wrapAngle(ideal - a); this.lo = Math.max(this.lo, Math.min(a, face - 1.6)); this.hi = Math.min(this.hi, Math.max(a, face + 1.6)); // his face, not his back
    if (!(this.swinging && this.goal >= this.lo && this.goal <= this.hi)) { this.goal = a; this.dir = this.hi - a > a - this.lo ? 1 : -1; }
  }
  update(dt, s, out) {
    const { map, camera } = this.ctx, wide = smoothstep(1.25, 0.55, camera.aspect), c = s.com; this.dt = dt; this.t += dt; const x = this.track(this.x, c.x, 5), y = this.track(this.y, c.y, 4), z = this.track(this.z, c.z, 5);
    // while he is still braking the crane only closes in; it swings round to his face once it is clear where he stops
    if (!this.swinging) { if (s.speed < 3 || this.t > 3.5) { this.#survey(s, false); this.swinging = true; this.t0 = this.t; } } else if ((this.wait -= dt) < 0) { this.wait = 0.4; if (Math.hypot(c.x - this.sx, c.z - this.sz) > 0.6) this.#survey(s, false); }
    if (this.goal > this.hi - 0.12) this.dir = -1; else if (this.goal < this.lo + 0.12) this.dir = 1; const rate = this.turn.to(this.calm || this.hi - this.lo < 0.5 ? 0 : this.swinging ? this.dir * RATE : 0, 1.5, dt); this.goal = clamp(this.goal + rate * dt, this.lo, this.hi);
    const az = this.az.to(this.goal, lerp(0.8, 1.7, smoothstep(0, 1.2, this.t - (this.t0 ?? 0))), dt, rate), ux = Math.sin(az), uz = -Math.cos(az), r = this.go(this.r, lerp(4.4, 4.9, wide) + 0.3 * Math.sin(this.t * 0.17), 1.8), cx = x + ux * r, cz = z + uz * r;
    const ground = Math.max(swell(map, cx, cz), swell(map, cx - uz * 0.7, cz + ux * 0.7), swell(map, cx + uz * 0.7, cz - ux * 0.7)), up = this.go(this.up, Math.max(0.42 + 0.12 * Math.sin(this.t * 0.23), ground + 0.75 - y), 2.2);
    out.pos.set(cx, y + up, cz); expel(this.ctx, out.pos); const low = map.height(out.pos.x, out.pos.z) + 0.35; if (out.pos.y < low) { this.up.shift(low - out.pos.y); out.pos.y = low; }
    const fov = this.go(this.fov, lerp(36, 47, wide), 1.6), sit = this.go(this.sit, 0.05, 1.8), dx = x - out.pos.x, dz = z - out.pos.z; out.yaw = headingOf(dx, dz); out.pitch = Math.atan2(y - out.pos.y, Math.hypot(dx, dz)) + Math.atan(sit * Math.tan((fov * DEG) / 2)); out.roll = 0; out.fov = fov;
  }
}
