/** Showcase: a crane turning slowly around the skier at eye height, for the finish and the portraits. Starts from wherever the lens was when it is close enough. */
import { clamp, clamp01, headingOf, lerp, smoothstep, wrapAngle } from '../../core/math.js';
import { AngleSpring, Glide, Spring } from './spring.js';
import { expel, sight, swell } from './ground.js';

const DEG = Math.PI / 180, RATE = 0.2;                       // rad/s
export class Orbit {
  constructor(ctx) { this.ctx = ctx; const S = () => new Spring(), G = () => new Glide(); this.x = G(); this.y = G(); this.z = G(); this.az = new AngleSpring(); this.r = G(); this.up = G(); this.fov = S(); this.sit = S(); this.clear = S(); this.goal = 0; this.t = 0; }
  /** Three-quarter front view, on the side of the light. */
  aim(s) { const sun = this.ctx.env?.keyDir ?? this.ctx.env?.sunDir, a = sun ? headingOf(sun.x, sun.z) : s.heading, h = s.heading; this.goal = Math.cos(h + 0.7 - a) > Math.cos(h - 0.7 - a) ? h + 0.7 : h - 0.7; this.turn = Math.sign(wrapAngle(this.goal - h)) || 1; this.t = 0; }
  /** from: the present view when the move may start there, or null for a cut. */
  cut(s, out, from = null) {
    this.aim(s); const c = s.com, wide = smoothstep(1.25, 0.55, this.ctx.camera.aspect); this.x.set(c.x, s.vel.x); this.y.set(c.y, s.vel.y); this.z.set(c.z, s.vel.z); this.clear.set(1);
    if (from) { const dx = from.pos.x - c.x, dz = from.pos.z - c.z; this.az.set(headingOf(dx, dz)); this.r.set(Math.hypot(dx, dz)); this.up.set(from.pos.y - c.y); this.fov.set(from.fov); this.sit.set(this.#sit(from, c)); } else { this.az.set(this.goal); this.r.set(this.#radius(wide)); this.up.set(0.42); this.fov.set(lerp(36, 47, wide)); this.sit.set(0.05); this.settle = true; }
    this.update(0, s, out); this.settle = false;
  }
  #radius(wide) { return lerp(4.4, 4.9, wide); }
  #sit(v, c) { const p = Math.atan2(c.y - v.pos.y, Math.hypot(c.x - v.pos.x, c.z - v.pos.z)); return Math.tan(v.pitch - p) / Math.tan((v.fov * DEG) / 2); }
  update(dt, s, out) {
    const { map, camera } = this.ctx, calm = this.ctx.game?.settings?.motion === true, wide = smoothstep(1.25, 0.55, camera.aspect), c = s.com, x = this.x.track(c.x, 5, dt), y = this.y.track(c.y, 4, dt), z = this.z.track(c.z, 5, dt); this.t += dt;
    const az = this.az.to(this.goal + this.turn * (calm ? 0 : RATE * this.t), lerp(0.9, 2.2, clamp01(this.t / 1.2)), dt, calm ? 0 : this.turn * RATE), ux = Math.sin(az), uz = -Math.cos(az), full = this.#radius(wide) + 0.35 * Math.sin(this.t * 0.17), open = this.clear.to(clamp(sight(this.ctx, x, y + 0.35, z, x + ux * (full + 0.5), y + 0.45, z + uz * (full + 0.5), true) * (full + 0.5) - 0.5, 2.3, full) / full, 2, dt);
    const r = this.r.to(full * open, 1.8, dt), cx = x + ux * r, cz = z + uz * r, ground = Math.max(swell(map, cx, cz), swell(map, cx - uz * 0.7, cz + ux * 0.7), swell(map, cx + uz * 0.7, cz - ux * 0.7)), goal = Math.max(0.42 + 0.14 * Math.sin(this.t * 0.23), ground + 0.75 - y), up = this.settle ? this.up.set(goal) : this.up.to(goal, 2.2, dt);
    out.pos.set(cx, y + up, cz); expel(this.ctx, out.pos); const low = map.height(out.pos.x, out.pos.z) + 0.35; if (out.pos.y < low) { this.up.shift(low - out.pos.y); out.pos.y = low; }
    const fov = this.fov.to(lerp(36, 47, wide), 1.6, dt), sit = this.sit.to(0.05, 1.8, dt); out.yaw = headingOf(x - out.pos.x, z - out.pos.z); out.pitch = Math.atan2(y - out.pos.y, Math.hypot(x - out.pos.x, z - out.pos.z)) + Math.atan(sit * Math.tan((fov * DEG) / 2)); out.roll = 0; out.fov = fov;
  }
}
