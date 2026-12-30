/**
 * Follow camera: a skier with a gimbal, a few metres behind and above. He takes a calmer line than the racer, knows the course and the mountain
 * (so he looks where the turn is going and climbs before a breakover hides it), absorbs every bump and never enters the snow or a tree.
 * The same operator does the low, close variant: `low` 0..1 blends the two.
 * Once per avalanche, when the front comes within forty metres for the first time, he runs round to the front for a moment and shows what is behind (lookBack).
 */
import { clamp, clamp01, headingOf, lerp, smoothstep, wrapAngle } from '../../core/math.js';
import { AngleSpring, Glide, Operator, Spring } from './spring.js';
import { expel, sidestep, smoothHeight, swell } from './ground.js';
import { Line } from './line.js';

const DEG = Math.PI / 180, BODY = 0.92;                                        // m: height of the centre of mass above the snow, on average
const ROLL = 6 * DEG, BACK = 1.5;                                               // s: the whole look back

export class Chase extends Operator {
  constructor(ctx) {
    super(ctx); this.line = new Line(ctx); const S = () => new Spring(), G = () => new Glide();
    this.px = G(); this.py = G(); this.pz = G();                               // the skier, smoothed
    this.yaw = new AngleSpring(); this.dist = S(); this.high = S(); this.fov = S(); this.look = S(); this.sit = S(); this.roll = S();
    this.y = G(); this.lift = G(); this.crest = G(); this.side = G(); this.air = S(); this.kick = S(); this.drop = S(); this.low = S(); this.tall = S(); this.fast = S(); this.fall = S(); this.trust = S(); this.rough = S();
    this.seen = null; this.turned = 9; this.swing = 1;                         // look back at an avalanche: the pursuit it was for, s since it began, side of the way round
    this.course = 0; this.flying = false; this.vn = 0; this.wantLow = 0; this.lx = 0; this.lz = 0;
  }
  /** Cut: everything at its goal at once. */
  cut(s, out) { this.fresh = true; this.line.reset(); this.course = s.heading; this.flying = s.airborne; this.kick.set(0); this.side.set(0); this.lift.set(0); this.crest.set(0); this.low.set(this.wantLow); this.update(0, s, out); this.fresh = false; }

  update(dt, s, out) {
    const { map, camera } = this.ctx, cut = this.fresh, calm = this.calm; this.dt = dt;
    const v = s.airborne || s.crashed ? s.velCom : s.vel, vh = Math.hypot(v.x, v.z), low = this.go(this.low, this.wantLow, 7), fast = this.go(this.fast, smoothstep(4, 34, vh), 2.2), fall = this.go(this.fall, s.crashed ? 1 : 0, s.crashed ? 3 : 1.8), air = this.go(this.air, s.airborne ? 1 : 0, s.airborne ? 3.2 : 4.5);
    const portrait = this.go(this.tall, smoothstep(1.25, 0.55, camera.aspect), 6);
    // ---- the subject
    const X = s.com.x, Z = s.com.z; if (!cut && Math.hypot(X - this.lx, Z - this.lz) > 0.6 + vh * dt * 2.5) this.jumped(X - this.lx, Z - this.lz); this.lx = X; this.lz = Z;
    if (cut) { this.px.set(X, v.x); this.pz.set(Z, v.z); } const rough = this.go(this.rough, clamp01((s.surface?.mogul ?? 0) * 1.4), 1.5), firm = lerp(5.8, 2.3, rough), px = this.track(this.px, X, firm), pz = this.track(this.pz, Z, firm); // among moguls he bounces, the camera floats
    // ---- where he goes, and where the course goes
    const vx = this.px.v, vz = this.pz.v, vs = Math.hypot(vx, vz); if (!s.crashed) this.course = vs > 0.3 ? s.heading + wrapAngle(headingOf(vx, vz) - s.heading) * smoothstep(0.3, 2.5, vs) : s.heading;
    const L = this.line.read(px, pz, this.course, vh), lead = clamp(s.crashed ? 0 : s.curve * vh, -1.6, 1.6), trust = this.go(this.trust, L.trust, 2.5), onto = wrapAngle(L.heading - this.course - lead * 0.3);
    const yaw = this.go(this.yaw, this.course + lead * 0.3 + onto * trust * (L.race ? 0.66 : 0.52), lerp(3.1, 1.2, fall)), ux = Math.sin(yaw), uz = -Math.cos(yaw);
    // ---- the frame: distance, height, lens. In the start gate he comes closer with every beep.
    const hold = this.ctx.game?.mode, wait = hold?.holding ? clamp(hold.countdown || 0, 0, 3.7) : 0;
    const wide = lerp(0, 1.15, portrait), dist = this.go(this.dist, lerp(4.55 + 0.6 * fast + wide - 0.4 * s.tuck, 2.75 + 0.5 * fast + wide * 0.6 - 0.2 * s.tuck, low) + 1.3 * air + 2.4 * fall + 0.4 * wait, 2.6);
    const high = this.go(this.high, lerp(2.08 + 0.25 * fast + 0.3 * portrait - 0.42 * s.tuck, 0.74 + 0.1 * fast + 0.12 * portrait - 0.1 * s.tuck + 0.32 * rough, low) + 0.9 * fall, 3);
    const tan = Math.tan(this.go(this.fov, lerp(56 + (calm ? 7 : 15) * fast, 63 + (calm ? 8 : 18) * fast, low) - 4 * fall, 2.4) * DEG * 0.5) * lerp(Math.min(1, (1.9 / Math.max(1.9, camera.aspect)) ** 0.5), 1.3, portrait), half = Math.min(tan, 0.93);
    // ---- the snow under both, seen from far enough to forget the bumps
    const reach = lerp(7, lerp(4.5, 7, rough), low), under = smoothHeight(map, px, pz, ux, uz, reach), rise = clamp(s.com.y - under - BODY, -1.5, 14), py = this.track(this.py, under + BODY + rise * lerp(0.4, lerp(0.72, 0.81, low), air), lerp(lerp(5.5, 2.7, rough), lerp(7, 3.4, rough), low));
    // ---- out of the trees
    let cx = px - ux * dist, cz = pz - uz * dist; const y0 = cut ? map.height(cx, cz) + high : this.y.x + this.lift.x + this.crest.x, push = clamp(sidestep(this.ctx, cx, y0, cz, ux, uz, dist, lerp(0.75, 0.45, low)), -2.2, 2.2), side = this.go(this.side, push, 6); cx += uz * -side; cz += ux * side;
    const y = this.track(this.y, smoothHeight(map, cx, cz, ux, uz, reach) + high + clamp(rise, 0, 6) * 0.42 * air, lerp(lerp(4.5, 2.9, rough), lerp(6, 3.2, rough), low));
    // ---- never in the snow, also a third of a second from now; and over the hump that hides him
    const gap = lerp(1.05, 0.42, low); let need = 0; for (let k = 0; k <= 3; k++) { const f = Math.min(0.7, (k * vh * 0.12) / dist) * dist; need = Math.max(need, swell(map, cx + ux * f, cz + uz * f) + gap - y - (k ? 0.35 * k * 0.33 : 0)); }
    for (let k = 1; k <= 3; k++) { const t = k / 4, h = swell(map, cx + ux * dist * t, cz + uz * dist * t) + 0.25; need = Math.max(need, (h - (py - 0.3) * t) / (1 - t) - y); }
    const lift = this.go(this.lift, clamp(need, 0, 5), need > this.lift.x ? lerp(9, 5, rough) : 2.2);
    // ---- the line ahead over a roll and over his head
    const far = clamp(vh * 1.9, 16, 48), tx = px + ux * far, tz = pz + uz * far, ty = swell(map, tx, tz) + 0.7, total = far + dist; let see = (py + 0.75 - ty) * (dist / far) + py + 0.75 - y;
    for (let k = 1; k <= 5; k++) { const f = far * (k / 8.5), x = swell(map, px + ux * f, pz + uz * f) + 0.25, d = dist + f; see = Math.max(see, (x - ty) * (d / (total - d)) + x - y); }
    const crest = this.go(this.crest, clamp(see, 0, 2.4) * (1 - fall) * lerp(1, 0.18, low), 2.6), kick = calm ? 0 : this.shock(dt, s, cut), cy = y + lift + crest + kick;
    // ---- aim: he sits a little low in the picture, the picture opens to the side of the turn and keeps the horizon when it can
    const pitch0 = Math.atan2(py - cy, Math.hypot(px - cx, pz - cz)), yaw0 = headingOf(px - cx - uz * side * 0.65, pz - cz + ux * side * 0.65), room = Math.atan(half * camera.aspect);
    const turn = wrapAngle(L.heading - yaw0) * trust * 0.5 + lead * 0.17, limit = room * lerp(0.34, 0.3, portrait), look = this.go(this.look, limit * Math.tanh((turn * (1 - fall)) / limit), 3.4);
    const sky = clamp((4 * DEG - pitch0 - Math.atan(half)) / Math.atan(half), 0, 1), sit = this.go(this.sit, lerp(lerp(0.15 + 0.17 * sky, 0.02, low), 0.32 + 0.08 * sky, portrait) * (1 - 0.6 * fall) - 0.1 * air * (1 - 2.6 * low), lerp(2.4, 4, air * low));
    out.pos.set(cx, cy, cz); if (this.floor(out.pos, lerp(0.55, 0.28, low))) this.lift.shift(out.pos.y - cy);
    out.yaw = yaw0 + look; out.pitch = clamp(pitch0 + Math.atan(sit * half) + (calm ? 0 : kick * 0.1), -1.35, 0.9); out.roll = calm ? 0 : this.go(this.roll, ROLL * Math.tanh((s.crashed ? 0 : s.lean) * 1.25) * (1 - 0.7 * air), 4.2); out.fov = (2 * Math.atan(half)) / DEG;
    this.lookBack(dt, s, out, ux, uz, portrait, cut || calm);
  }
  /**
   * The player looks down the hill: an avalanche behind him is a number on the screen until he sees it. Half a second of it, in slow motion so that he loses no ground: the camera swings round the
   * skier, holds him in the foreground with the wall above him, and comes back the way it went. Not when the player has asked for calm pictures, not in the air, not in a replay.
   */
  lookBack(dt, s, out, ux, uz, portrait, off) {
    const { map, game } = this.ctx, P = game?.mode?.pursuit; if (!P) return; if (off && this.turned < BACK) this.turned = 9;
    if (P !== this.seen && P.released && P.t > 6 && P.gap < 40 && !P.caught && !P.spent) { if (s.airborne || s.crashed || game.replay) return; this.seen = P; if (off) return; this.turned = 0; this.swing = s.lean > 0 ? -1 : 1; game.slowMotion?.(0.32, BACK - 0.25); }
    if (this.turned >= BACK) return; this.turned += dt / clamp(game.warp ?? 1, 0.2, 1); const t = this.turned, k = smoothstep(0, 0.42, t) * (1 - smoothstep(BACK - 0.48, BACK, t)); if (k <= 0) return;
    const X = s.com.x, Z = s.com.z, dx = out.pos.x - X, dz = out.pos.z - Z, r0 = Math.hypot(dx, dz), a0 = Math.atan2(dx, -dz), yaw0 = headingOf(-dx, -dz), pitch0 = Math.atan2(s.com.y - out.pos.y, r0);     // where he stands now, seen from the skier
    const a = a0 + this.swing * k * (Math.PI - 0.30), r = lerp(r0, 5.4 + 1.2 * portrait, k), sx = Math.sin(a), sz = -Math.cos(a), h0 = out.pos.y - map.height(X + dx, Z + dz); out.pos.set(X + sx * r, 0, Z + sz * r); out.pos.y = smoothHeight(map, out.pos.x, out.pos.z, ux, uz, 5) + lerp(h0, 1.25, k); this.floor(out.pos, 0.6);
    const seen = Math.atan2(s.com.y - out.pos.y, r), half = (out.fov * DEG) / 2; out.yaw = headingOf(X - out.pos.x, Z - out.pos.z) + wrapAngle(out.yaw - yaw0) * (1 - k) + this.swing * 0.16 * k * (1 - portrait); // he stands beside the middle, the cloud has the rest
    out.pitch = clamp(lerp(seen + (out.pitch - pitch0) * (1 - k), seen + half * 0.52, k), -1.2, 0.9); out.roll *= 1 - k;
  }
  /** Compression of the operator's legs when both land. */
  shock(dt, s, cut) {
    const k = this.kick; if (cut) { this.flying = s.airborne; k.set(0); return this.drop.set(0); } if (s.airborne) this.vn = Math.max(0, -s.vel.dot(s.normal)); else if (this.flying && !s.crashed && s.airTime > 0.2) k.v -= clamp(this.vn - 1.5, 0, 8) * 0.68; this.flying = s.airborne; k.to(0, 11, dt); return this.drop.to(k.x, 22, dt, k.v);
  }
  /** Out of the snow and out of whatever is solid. */
  floor(p, gap) { expel(this.ctx, p); const g = this.ctx.map.height(p.x, p.z) + gap; if (p.y >= g) return false; p.y = g; return true; }
  /** He was put somewhere else a few metres away (back on his skis after a fall): glide there, without a jolt. */
  jumped(dx, dz) { this.px.a.goal += dx; this.pz.a.goal += dz; }
}
