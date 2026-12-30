/**
 * Broadcast coverage of a run. A director places the next camera ahead of the skier (long lens beside the course, head-on from below, on the
 * snow next to a gate, helicopter, cable, jump, long shot of the mountain), checks that nothing stands in the way, stays on one side of
 * the course from one shot to the next, and cuts every 3 to 7 seconds of the viewer, never during a jump. The operators pan and zoom by hand.
 * The skier fills a quarter to half of the height of the picture. Among the places that allow it, those win that have him in the sun, a view
 * behind him rather than a wall of snow, and something at the edge of the frame.
 */
import { DEG, clamp, clamp01, headingOf, lerp, rng, smoothstep, wrapAngle } from '../../core/math.js';
import { AngleSpring, Glide, Spring, breath } from './spring.js';
import { Future } from './future.js';
import { expel, foreground, sight, smoothHeight, sunny, vista } from './ground.js';

const SIZE = 1.5, SMALL = 0.14;                                                // m of man to show; share of the height of the picture under which he is a dot
/** w: appeal. sit: how low he stands in the picture, 0 centre .. 1 edge. lens: field of view limits, degrees. pan: quickness of the operator. sided: he sees the skier cross the picture. moving: the camera flies along. */
const KINDS = {
  pan: { sit: 0.1, w: 1, lens: [6, 45], pan: 6.5, near: 1, sided: true },
  head: { sit: 0.12, w: 0.95, lens: [4.6, 30], pan: 5, near: 1 },
  gate: { sit: 0.08, w: 0.95, lens: [8, 52], pan: 8, near: 0.1, sided: true },
  jump: { sit: 0.06, w: 4, lens: [12, 48], pan: 6.5, near: 0.5, sided: true },
  wide: { sit: 0.30, w: 0.8, lens: [5, 26], pan: 4, near: 1.5, sided: true },
  heli: { sit: 0.26, w: 0.9, lens: [13, 45], pan: 5, near: 1, sided: true, moving: true },
  cable: { sit: 0.12, w: 0.85, lens: [22, 45], pan: 6, near: 0.3, moving: true },
  follow: { sit: 0, w: 0.3, lens: [0, 90], pan: 6, near: 0.1 },
};
const ORDER = ['jump', 'pan', 'head', 'jump', 'gate', 'heli', 'jump', 'cable', 'wide', 'pan', 'jump', 'gate', 'heli', 'pan', 'jump', 'wide', 'cable', 'head', 'follow', 'pan', 'jump', 'gate', 'wide'];
/** How many times the list is tried for each shot. */
const ROUNDS = 3;
/** Tangent of half the vertical field of view that shows `man` metres of him as the share `f` of the height, d metres away. */
const lens = (K, f, d, man) => clamp(man / (2 * f * d), Math.tan(K.lens[0] * DEG * 0.5), Math.tan(K.lens[1] * DEG * 0.5));
/** Where the picture is tried for scenery: height above the middle, then sideways, 1 = the edge. */
const SKY = [0.34, 0.64, 0.92], ACROSS = [-0.72, 0, 0.72], EMPTY = 150;      // m behind him from which a slope is scenery
const G = { rock: 0 }, P = { x: 0, y: 0, z: 0 }, V = { x: 0, y: 0, z: 0 }, U = { x: 0, y: 0, z: 0, v: 0 }, Q = { x: 0, y: 0, z: 0 }, C = { x: 0, y: 0, z: 0 }, FLY = [0, 0];
const shot = () => ({ kind: 'pan', side: 0, x: 0, y: 0, z: 0, from: 0, to: 0, f0: 0.3, f1: 0.3, a0: 0, a1: 0, r0: 0, r1: 0, h: 0, score: 0 });

/** How tall he stands in the picture, m: folded in a tuck, stretched over a jump. */
const stature = (s) => (s.airborne ? 1.85 : s.crashed ? 1.5 : 1.75 - 0.42 * Math.max(s.tuck ?? 0, 0.6 * (s.flex ?? 0)));
let clash = false, props = 0, reach = 9; const stands = (o, d) => { if (d < reach) props++; };
const tight = (o, d) => { if (o.kind !== 'person' && d < (o.kind === 'gate' ? 0.9 : o.kind === 'tree' ? 0.6 : 0.3)) clash = true; };

export class Television {
  /** chase: the follow camera, borrowed for a shot now and then. */
  constructor(ctx, chase) {
    this.ctx = ctx; this.chase = chase; this.future = new Future(ctx); this.shot = shot(); this.next = shot(); this.trial = shot(); /** cuts made so far */ this.cuts = 0; this.random = rng(20); this.past = ['', '', '']; this.lastSide = 0; this.free = true; this.clock = 0;
    const S = () => new Spring(), G = () => new Glide(); this.yaw = new AngleSpring(); this.pitch = S(); this.zoom = G(); this.man = S(); this.lead = S(); this.sit = S(); this.qx = G(); this.qy = G(); this.qz = G(); this.way = new AngleSpring(); this.high = G();
  }

  // ---- director -------------------------------------------------------------------------------------------------------------------------
  /** Starts the coverage from here: after a teleport, a seek, or when the television takes over. */
  cut(s, out) { this.free = true; this.next.score = 0; this.plan = -1; this.#open(s, out); }

  /** A camera on a tripod or in the air films with a fast shutter: no streaks on the snow. Only the shots that ride along with him keep them. */
  get sharp() { return this.shot.kind !== 'follow' && this.shot.kind !== 'cable'; }

  #open(s, out) {
    if (this.clock - this.next.from > 0.5) this.next.score = 0;                 // a flight held the previous shot: that idea is out of date
    if (!(this.next.score > 0)) { this.future.read(s); this.base = this.clock; this.next.score = 0; for (let i = 0; i < ORDER.length * ROUNDS && !(i >= ORDER.length && this.next.score > 0.5); i++) this.#propose(ORDER[i % ORDER.length], 0, s); if (!(this.next.score > 0)) this.#follow(this.next, 0); }
    const n = this.next; this.next = this.shot; this.shot = n; this.next.score = 0; this.plan = -1; this.past[2] = this.past[1]; this.past[1] = this.past[0]; this.past[0] = n.kind; this.lastSide = n.side || this.lastSide; this.free = !KINDS[n.kind].sided; this.cuts++; this.age = 0; this.blind = 0; this.look = 0; this.held = 0; this.fresh = true; this.update(0, s, out); this.fresh = false;
  }
  #follow(T, at) { T.kind = 'follow'; T.side = 0; T.from = this.base + at; T.to = this.base + this.future.when(this.future.viewer(at) + 4); T.score = 0.01; }

  /** Imagines one shot of this kind starting `at` seconds after the table was read; keeps it as `next` if it is the best so far. */
  #propose(kind, at, s) {
    const F = this.future, K = KINDS[kind], T = this.trial, r = this.random, t0 = F.viewer(at), map = this.ctx.map, mode = this.ctx.game?.mode, gates = mode?.course?.gates, jump = F.flight(at, FLY, 0.55), room = jump ? F.viewer(FLY[0]) - t0 : 99, over = (F.n - 1) * 0.25;
    if (kind === 'jump' ? !(room > 0.6 && room < 2.9) : room < 2.2 && room > 0) return; if (kind === 'follow' && room < 4) return;
    T.kind = kind; T.side = K.sided ? (this.free || !this.lastSide ? (r() < 0.5 ? -1 : 1) : this.lastSide) : 0; const side = T.side || (r() < 0.5 ? -1 : 1), k = r(), q = r(); let end = t0 + 4.4, mid = at;
    if (kind === 'follow') { end = t0 + 3.4 + k; } else if (kind === 'jump') { mid = lerp(FLY[0], FLY[1], 0.9); end = F.viewer(FLY[1]) + 1; T.f0 = 0.25; T.f1 = 0.36; }
    else if (kind === 'pan') { mid = F.when(t0 + 2.3 + 2.2 * k); end = Math.max(t0 + 3.4, F.viewer(mid) + 0.9 + 1.2 * q); T.f0 = 0.33; T.f1 = 0.5; }
    else if (kind === 'head') { F.way(at + 2, U, 2); const lead = clamp((80 + 25 * k) / U.v, 4.5, 8.5); mid = F.when(t0 + lead); end = t0 + Math.min(3.8 + 1.4 * q, lead - 1.2); T.f0 = 0.30; T.f1 = 0.5; }
    else if (kind === 'gate') { mid = F.when(t0 + 2.7 + 0.8 * k); T.f0 = 0.34; T.f1 = 0.6; if (gates?.length) mid = this.#passing(gates, mid); end = F.viewer(mid) + 0.5; if (end - t0 < 2.8) return; }
    else if (kind === 'wide') { mid = F.when(t0 + 2.6); end = t0 + 4.6 + 1.2 * k; T.f0 = 0.22; T.f1 = 0.30; }
    else if (kind === 'heli') { end = t0 + 5 + 1.4 * k; T.f0 = 0.26; T.f1 = 0.38; T.a0 = lerp(165, 125, q) * DEG; T.a1 = lerp(95, 45, k) * DEG; T.r0 = 13 + 6 * r(); T.r1 = T.r0 - 4; T.h = 3 + 3 * r(); }
    else { end = t0 + 4 + 1.2 * k; T.f0 = 0.34; T.f1 = 0.46; T.a0 = side * 14 * DEG; T.a1 = -side * 10 * DEG; T.r0 = 11 + 2 * q; T.r1 = 8.5; T.h = 2.9 + 1.3 * r(); }
    if (kind !== 'jump' && jump && FLY[0] < F.when(end) + 1.1) { const before = F.viewer(FLY[0]) - 0.9; end = before > t0 + 2.8 ? before : F.viewer(FLY[1]) + 0.7; if (kind === 'gate' || kind === 'head' || end > t0 + 7) return; } // never leave him in mid-air
    if (F.known && F.viewer(over) - end < 2.6) end = F.viewer(over) + 4;                                                        // the last shot runs to the end of the tape
    T.from = this.base + at; T.to = this.base + F.when(end); if (kind === 'follow') { T.score = K.w * (this.past[0] === kind ? 0.1 : 1) * (0.8 + 0.4 * k); this.#keep(); return; } const last = Math.min(over, F.when(end));
    if (!K.moving) { // a tripod
      F.pos(mid, P); F.way(mid, U, kind === 'head' ? 2.2 : 1.3); const rx = -U.z, rz = U.x; let a = 0, b = 0, h = 1.6;
      if (kind === 'pan') { a = 9 + 17 * r(); b = 4 + 6 * q; h = 1.7 + 3.4 * r(); } else if (kind === 'head') { a = 2.5 + 5 * q; h = 1.5 + 3 * r(); } else if (kind === 'gate') { a = 2.4 + 1.1 * r(); b = 1.4; h = 0.5 + 0.4 * r(); } else if (kind === 'jump') { a = 8 + 7 * r(); b = lerp(-3, 8, q); h = 0.9 + 2.2 * r(); } else { a = 26 + 44 * r(); b = 12 + 45 * q; h = 2 + 8 * r(); }
      T.x = P.x + rx * side * a + U.x * b; T.z = P.z + rz * side * a + U.z * b; T.y = map.height(T.x, T.z) + h; const B = map.bounds; if (B && (T.x < B.x0 + 30 || T.x > B.x1 - 30 || T.z < B.z0 + 30 || T.z > B.z1 - 30)) return;
      clash = false; this.ctx.obstacles?.query(T.x, T.z, 1, tight); if (clash) return;
    }
    // would he be seen, from how far, how big, in what light?
    let seen = 0, masked = 0, close = 1e9, far = 0, size = 0, least = 9, sun = 0; const n = 8; for (let i = 0; i < n; i++) { const t = lerp(at, Math.min(last, F.when(end - 0.3)), i / (n - 1)); F.pos(t, P); this.#where(T, t, C); const d = Math.hypot(P.x - C.x, P.y - C.y, P.z - C.z), ok = sight(this.ctx, C.x, C.y, C.z, P.x, P.y + 0.1, P.z) >= 1; close = Math.min(close, d); far = Math.max(far, d); if (ok) seen++; else if (kind === 'jump' && t < FLY[0] - 0.1 && t < at + 1.1) seen += 0.9; /* he will pop up over the lip */ else if (i < 2 || seen < i - 1) return;
      const big = SIZE / (2 * d * lens(K, lerp(T.f0, T.f1, i / (n - 1)), d, SIZE)); size += big / n; least = Math.min(least, big); if (i % 3 === 1) sun += sunny(this.ctx, P.x, P.y - 0.9, P.z) / 3; if (gates?.length && kind !== 'heli') masked += this.#masked(gates, C, P); if (!i) { Q.x = (C.x - P.x) / d; Q.y = (C.y - P.y) / d; Q.z = (C.z - P.z) / d; } }
    if (seen < n - 1 || (!K.moving && close < (kind === 'gate' ? 1.7 : 5)) || far > 200 || least < SMALL || size < 0.2) return;
    // the same view twice in a row is a jump cut
    let score = K.w * (seen / n) ** 2 * (0.75 + 0.5 * r()) * 0.6 ** masked; if (this.past[0] === kind) score *= 0.25; else if (this.past[1] === kind) score *= 0.45; else if (this.past[2] === kind) score *= 0.75; if (this.past[0]) { const c = this.out; if (c) { const x = c.pos.x - s.com.x, y = c.pos.y - s.com.y, z = c.pos.z - s.com.z, l = Math.hypot(x, y, z) || 1, dot = (x * Q.x + y * Q.y + z * Q.z) / l; if (dot > 0.86) score *= 0.35; } }
    if (gates?.length && kind === 'gate') score *= 1.25; if (this.ctx.game?.demo && (kind === 'wide' || kind === 'heli')) score *= 1.25; if (score <= this.next.score * 0.6) return; T.score = score * this.#beauty(T, F, F.when(lerp(t0, end, 0.6)), sun, K); this.#keep();
  }
  /** The picture in the middle of the shot: he stands in the sun, lit from the side or from behind rather than flat, there is a view behind him and something at the edge of the frame, no net across it. */
  #beauty(T, F, t, sun, K) {
    const { ctx } = this, key = ctx.env?.keyDir ?? ctx.env?.sunDir; F.pos(t, P); this.#where(T, t, C); let v = 0.35 + 0.8 * sun; if (key) { const dx = P.x - C.x, dz = P.z - C.z, c = (dx * key.x + dz * key.z) / (Math.hypot(dx, dz) * Math.hypot(key.x, key.z) || 1); v *= c > 0.9 && key.y < 0.35 ? 0.75 : c < -0.85 ? 0.9 : 1.08; }
    const open = vista(ctx, C, P, V); v *= open < 25 ? 0.55 : open < 120 ? 0.8 : open < 700 ? 1 : 1.2; if (open > 60 && open < 9000) v *= 0.75 + 0.35 * sunny(ctx, V.x, V.y, V.z);
    const d = Math.hypot(P.x - C.x, P.y - C.y, P.z - C.z), f = foreground(ctx, C, P, lens(K, 0.5 * (T.f0 + T.f1), d, SIZE) * (ctx.camera?.aspect ?? 1.6)); v *= (f.frame ? 1.18 : 1) * 0.72 ** Math.min(3, f.block); const l = T.to - this.base, from = T.from - this.base, b = Math.max(this.#bare(T, F, lerp(from, l, 0.25), K), this.#bare(T, F, lerp(from, l, 0.8), K)); return v * (1.1 - 1.02 * smoothstep(0.35, 0.95, b));
  }
  /** Share of the picture beside and above him that is nothing but near, empty snow: a man pasted on white paper. Something far away, the sky, rock, trees, people or cloth make a place of it. */
  #bare(T, F, t, K) {
    const { map, obstacles, camera } = this.ctx; this.#where(T, t, C); F.pos(t, P); F.way(t, U, 1.6); const dx = P.x - C.x, dy = P.y - C.y, dz = P.z - C.z, flat = Math.hypot(dx, dz) || 0.1, d = Math.hypot(flat, dy), vv = lens(K, lerp(T.f0, T.f1, this.#progress(T, this.base + t)), d, SIZE), hh = vv * (camera?.aspect ?? 1.6);
    const yaw = headingOf(dx, dz), aim = yaw + Math.tanh(Math.sin(wrapAngle(headingOf(U.x, U.z) - yaw)) * 2.2) * Math.atan(hh) * 0.31, up = Math.atan2(dy, flat) + Math.atan(vv) * K.sit; let bare = 0;
    for (const v of SKY) for (const u of ACROSS) {
      const p = up + Math.atan(vv * v), a = aim + Math.atan(hh * u), x = Math.sin(a) * Math.cos(p), y = Math.sin(p), z = -Math.cos(a) * Math.cos(p); let far = Infinity; for (let s = Math.max(3, d * 0.45); s < d + EMPTY; s = s * 1.16 + 0.5) if (C.y + y * s < map.height(C.x + x * s, C.z + z * s)) { far = s; break; }
      if (far === Infinity) continue; const hx = C.x + x * far, hz = C.z + z * far; props = 0; reach = clamp(far * hh * 0.35, 1, 9); obstacles?.query(hx, hz, reach, stands); map.surface?.(hx, hz, G); bare += props ? 0.3 : G.rock > 0.35 ? 0.3 : 1;
    } return bare / (SKY.length * ACROSS.length);
  }
  #keep() { if (this.trial.score > this.next.score) { const t = this.next; this.next = this.trial; this.trial = t; } this.trial.score = 0; }
  /** 1 when the cloth of a gate stands between the lens and him. */
  #masked(gates, a, b) {
    const dx = b.x - a.x, dz = b.z - a.z, L = dx * dx + dz * dz || 1; for (let i = 0; i < gates.length; i++) {
      const g = gates[i], w = g.width / 2 + 0.4, h = g.heading * DEG, cx = Math.cos(h) * w, cz = Math.sin(h) * w; for (let m = -1; m <= 1; m += 2) { const x = g.x + cx * m - a.x, z = g.z + cz * m - a.z, t = (x * dx + z * dz) / L; if (t > 0.02 && t < 0.97 && Math.abs(x * dz - z * dx) / Math.sqrt(L) < 0.7) { const y = lerp(a.y, b.y, t) - this.ctx.map.height(x + a.x, z + a.z); if (y > -0.2 && y < 2) return 1; } }
    } return 0;
  }
  /** Moment when he goes through the gate nearest to where he is at time t. */
  #passing(gates, t) { this.future.pos(t, P); let g = null, best = 1e9; for (let i = 0; i < gates.length; i++) { const d = Math.hypot(gates[i].x - P.x, gates[i].z - P.z); if (d < best) { best = d; g = gates[i]; } } if (best > 30) return t; let at = t; best = 1e9; for (let i = -10; i <= 10; i++) { const a = t + i * 0.15; if (a < 0) continue; this.future.pos(a, P); const d = Math.hypot(g.x - P.x, g.z - P.z); if (d < best) { best = d; at = a; } } return at; }
  /** Place of the camera of shot T, t seconds after the table was read. */
  #where(T, t, o) {
    if (!KINDS[T.kind].moving) { o.x = T.x; o.y = T.y; o.z = T.z; return o; } const F = this.future; F.pos(t, o); F.way(t, U, 1.6); const k = this.#progress(T, this.base + t), a = lerp(T.a0, T.a1, k) * (T.side || 1), r = lerp(T.r0, T.r1, k), c = Math.cos(a), n = Math.sin(a);
    o.x += (U.x * c - U.z * n) * r; o.z += (U.z * c + U.x * n) * r; o.y = this.ctx.map.height(o.x, o.z) + T.h; if (T.kind === 'heli') { F.pos(t, P); o.y = Math.max(o.y, P.y + T.h * 0.8); } return o;
  }
  #progress(T, clock) { return smoothstep(0, 1, clamp01((clock - T.from) / Math.max(0.5, T.to - T.from))); }

  // ---- on air ---------------------------------------------------------------------------------------------------------------------------
  update(dt, s, out) {
    const rep = this.ctx.game?.replay, pace = rep ? Math.max(0.05, (rep.rate ?? 1) * (rep.speed ?? 1)) : 1, T = this.shot; this.clock += dt; this.age += dt / pace; this.out = out;
    if (!this.fresh && dt > 0) {
      const left = T.to - this.clock; // the next camera is found during the shot, one idea per frame
      if (left < 2 * pace && this.age > 0.6) { if (this.plan < 0) { this.future.read(s); this.base = this.clock; this.at = Math.max(0, left); this.plan = 0; this.next.score = 0; this.free = !KINDS[T.kind].sided; } else if (this.plan < ORDER.length * ROUNDS) this.#propose(ORDER[this.plan++ % ORDER.length], this.at, s); }
      const flight = s.airborne && (s.airTime > 0.25 || s.landIn > 0.3), over = left <= 0 || this.lost; if (over && !flight && !(s.crashed && s.crashTime < 2.2 && this.held < 4)) { if (this.lost) this.next.score = 0; this.lost = false; this.#open(s, out); return; } if (over) this.held += dt;
    }
    out.near = KINDS[T.kind].near; if (T.kind === 'follow') { if (this.fresh) { this.chase.wantLow = 0.55; this.chase.cut(s, out); } else this.chase.update(dt, s, out); return; }
    this.#hold(dt, s, T, out); this.#operate(dt, s, T, out); if (!this.fresh) this.#watch(dt / pace, s, T, out);
  }
  /** Position of the camera. */
  #hold(dt, s, T, out) {
    const p = out.pos; if (!KINDS[T.kind].moving) { p.set(T.x, T.y, T.z); this.cx = this.cy = this.cz = 0; return; } const cut = this.fresh, c = s.com, v = s.vel, ox = p.x, oy = p.y, oz = p.z, heli = T.kind === 'heli', map = this.ctx.map;
    if (cut) { this.future.way(Math.max(0, this.clock - this.base), U, 1.6); this.qx.set(c.x, v.x); this.qy.set(c.y, v.y); this.qz.set(c.z, v.z); this.way.set(headingOf(U.x, U.z)); } const x = cut ? c.x : this.qx.track(c.x, 2.2, dt), y = cut ? c.y : this.qy.track(c.y, 2, dt), z = cut ? c.z : this.qz.track(c.z, 2.2, dt);
    const vs = Math.hypot(this.qx.v, this.qz.v), h = cut ? this.way.x : this.way.to(vs > 2 ? headingOf(this.qx.v, this.qz.v) : this.way.x, 1.1, dt), k = this.#progress(T, this.clock), a = h + lerp(T.a0, T.a1, k) * (T.side || 1), r = lerp(T.r0, T.r1, k); p.x = x + Math.sin(a) * r; p.z = z - Math.cos(a) * r;
    const g = smoothHeight(map, p.x, p.z, Math.sin(h), -Math.cos(h), heli ? 14 : 8) + T.h, goal = heli ? Math.max(g, y + T.h * 0.8) : g; if (cut) this.high.set(goal, v.y); p.y = cut ? goal : this.high.track(goal, 2.4, dt); const low = map.height(p.x, p.z) + 1.2; if (p.y < low) { this.high.shift(low - p.y); p.y = low; } expel(this.ctx, p);
    if (dt > 2e-3) { this.cx = (p.x - ox) / dt; this.cy = (p.y - oy) / dt; this.cz = (p.z - oz) / dt; } else if (cut) { this.cx = v.x; this.cy = v.y; this.cz = v.z; }
  }
  /** Pan, tilt and zoom, with the small delays of a man behind a heavy tripod. */
  #operate(dt, s, T, out) {
    const K = KINDS[T.kind], cut = this.fresh, cam = this.ctx.camera, calm = this.ctx.game?.settings?.motion === true, tall = smoothstep(1.25, 0.55, cam.aspect), v = s.airborne || s.crashed ? s.velCom : s.vel, p = out.pos;
    const face = Math.sin(wrapAngle(headingOf(v.x, v.z) - headingOf(s.com.x - p.x, s.com.z - p.z))) * clamp01(Math.hypot(v.x, v.z) / 6), room = Math.tanh(face * 2.2), rx = s.com.x - p.x, ry = s.com.y - p.y, rz = s.com.z - p.z, flat = Math.hypot(rx, rz) || 0.1, d = Math.hypot(flat, ry), vx = v.x - this.cx, vy = v.y - this.cy, vz = v.z - this.cz, spin = clamp((rx * vz - rz * vx) / (flat * flat), -9, 9), tilt = clamp((vy - (ry * (rx * vx + rz * vz)) / (flat * flat)) * flat / (d * d), -5, 5);
    // zoom: a chosen size of the man in the picture, reached by hand
    const k = this.#progress(T, this.clock), size = lerp(T.f0, T.f1, k) * lerp(1, 0.66, tall), man = cut ? this.man.set(stature(s)) : this.man.to(stature(s), 1.6, dt), half = clamp(man / (2 * size * d), Math.tan(K.lens[0] * DEG * 0.5), Math.tan(K.lens[1] * DEG * 0.5) * lerp(1, 1.25, tall)), z = Math.exp(cut ? this.zoom.set(Math.log(half)) : this.zoom.track(Math.log(half), 3, dt)), hh = Math.atan(z * cam.aspect), vv = Math.atan(z);
    // room in front of him, never behind
    const lead = (cut ? this.lead.set(room) : this.lead.to(room, 1.8, dt)) * hh * lerp(0.31, 0.2, tall), aim = headingOf(rx, rz) + lead, up = Math.atan2(ry, flat) + vv * (this.ctx.game?.demo ? lerp(K.sit * 0.4 - 0.08, K.sit, tall) : K.sit);                  // the menu writes its title at the bottom
    let yaw = cut ? this.yaw.set(aim, spin) : this.yaw.to(aim, K.pan, dt, spin * 0.94), pitch = cut ? this.pitch.set(up, tilt) : this.pitch.to(up, K.pan, dt, tilt * 0.94);
    const wide = hh * lerp(0.66, 0.6, tall), high = vv * 0.5, ey = wrapAngle(yaw - headingOf(rx, rz)), ep = pitch - Math.atan2(ry, flat); this.off = Math.abs(ey) / hh; if (Math.abs(ey) > wide) { yaw = this.yaw.x = headingOf(rx, rz) + Math.sign(ey) * wide; this.yaw.v = spin; } if (Math.abs(ep) > high) { pitch = this.pitch.x = Math.atan2(ry, flat) + Math.sign(ep) * high; this.pitch.v = tilt; }
    const n = calm ? 0 : vv * 0.022; out.yaw = yaw + breath(this.clock * 1.3, 1) * n; out.pitch = pitch + breath(this.clock * 1.1, 5) * n * 0.7; out.roll = 0; out.fov = (2 * vv) / DEG;
  }
  /** Leaves a shot that no longer works. */
  #watch(dt, s, T, out) {
    if (T.kind === 'gate' && this.off > 0.72 && this.age > 1.8) { const v = s.vel, p = out.pos; if ((s.com.x - p.x) * v.x + (s.com.z - p.z) * v.z > 0) this.lost = true; }      // he is gone
    this.look += dt; if (this.look < 0.12) return; const p = out.pos, c = s.com, d = Math.hypot(c.x - p.x, c.y - p.y, c.z - p.z), clear = sight(this.ctx, p.x, p.y, p.z, c.x, c.y + 0.15, c.z) >= 1 && d < 300; this.blind = clear ? 0 : this.blind + this.look; this.look = 0; if (this.blind > 0.45 && this.age > (T.kind === 'jump' ? 1.7 : 1.2)) this.lost = true;
  }
}
