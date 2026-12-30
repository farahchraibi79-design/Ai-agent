/**
 * Simulated people with a thumb. They see the game late (`react`), think a few times per second, aim at a point of the snow like a driver aims at the road,
 * and move a thumb that has inertia, a maximum speed, tremor, and sweeps an arc instead of a straight line. Nothing here reads or writes the input state:
 * only pointer events go in. Parameters come from the usual figures of manual tracking (reaction 80-150 ms on top of the screen, 2-4 Hz of thumb bandwidth).
 */
import { load } from './phone.mjs';
const { clamp, clamp01, lerp, noise2, rng, smoothstep, wrapAngle } = await load('core/math.js'), { curve, radiusFor } = await load('ui/touch.js'), { STEER_EXP, rollFreq = (k) => 9.2 * Math.sqrt(k.roll / 5.2), rollRate = (k) => k.roll } = await load('player/physics/skis.js'), { createAutopilot } = await load('player/autopilot.js');

/**
 * react   s before what is on the screen reaches the thumb       think  s between two decisions
 * look    s of path he looks ahead                                gain   naive: thumb asked per radian of error
 * model   0..1 how well he knows what the thumb does              guess  spread of that knowledge
 * lead    0..1 how much of the turn already under way he counts   hand   rad/s, bandwidth of the thumb     sag  arc of the thumb, share of the radius at full travel
 * comfort m/s above which he brakes in free skiing                swing  share of the piste he uses        rhythm  s per turn
 */
export const PLAYERS = {
  beginner: { react: 0.15, think: 0.24, look: 0.8, gain: 2.6, model: 0, guess: 0.35, lead: 0.1, hand: 12, sag: 0.24, tremor: 2.2, travel: 1.3, comfort: 11.5, swing: 0.34, rhythm: 3.2, late: 0.13, tuck: 0.05, line: 0, hop: 0.05, brakes: 0.5 },
  casual: { react: 0.12, think: 0.14, look: 1.05, gain: 2.0, model: 0.55, guess: 0.22, lead: 0.55, hand: 17, sag: 0.16, tremor: 1.5, travel: 1.1, comfort: 19, swing: 0.38, rhythm: 2.5, late: 0.08, tuck: 0.6, line: 0.35, hop: 0.02, brakes: 0.75 },
  good: { react: 0.09, think: 0.07, look: 1.15, gain: 1.8, model: 0.75, guess: 0.1, lead: 0.9, hand: 24, sag: 0.1, tremor: 1, travel: 1, comfort: 31, swing: 0.4, rhythm: 2.1, late: 0.04, tuck: 1, line: 1, hop: 0, brakes: 1 },
  expert: { react: 0.08, think: 0.05, look: 1.15, gain: 1.8, model: 1, guess: 0.07, lead: 0.95, hand: 27, sag: 0.08, tremor: 0.8, travel: 1, comfort: 36, swing: 0.4, rhythm: 2, late: 0.03, tuck: 1, line: 1, hop: 0, brakes: 1, skill: 0.95 },
};
/** Thumb travel (share of the radius) that gives the steering command y. */
function thumbFor(y) { const a = Math.min(1, Math.abs(y)); let lo = 0, hi = 1; for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; if (curve(m) < a) lo = m; else hi = m; } return Math.sign(y) * (lo + hi) * 0.5; }
/** Inverse of the smooth onset of the brake. */
function pullFor(b) { let lo = 0, hi = 1; for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; if (m * m * (3 - 2 * m) < b) lo = m; else hi = m; } return lo; }
const TRICKS = [{ x: 1 }, { x: -1 }, { y: 1 }, { x: 1, grab: 1 }, { grab: 1 }, { y: -1 }, { x: -1, grab: 1 }];

export class Human {
  constructor(G, who = 'casual', { seed = 1, attempt = 1, plan = null, sensitivity = 0.5 } = {}) {
    const P = (this.P = { ...(typeof who === 'string' ? PLAYERS[who] : who) }); this.G = G; this.r = rng(seed * 7919 + 13); this.seed = seed; this.R = radiusFor(sensitivity); this.plan = plan;
    // people learn: a second and third try know the course and the thumb better
    const learn = 1 - 0.72 ** (attempt - 1); P.model = lerp(P.model, 0.95, learn * 0.6); P.guess *= 1 - 0.45 * learn; P.line = lerp(P.line, 1, learn * 0.7); P.lead = lerp(P.lead, 0.9, learn * 0.7); P.gain = lerp(P.gain, 1.8, learn); P.late *= 1 - 0.4 * learn; P.comfort *= 1 + 0.15 * learn;
    this.hist = []; this.t = 0; this.next = 0; this.side = seed % 2 ? 1 : -1; this.turnT = 0; this.u = 0; this.w = 0; this.err = 1; this.x = this.y = this.vx = this.vy = 0; this.down = false; this.base = [innerWidth * 0.2, innerHeight * 0.66]; this.id = 1; this.act = null; this.fearT = 0; this.fail = 0; this.bias = 0; this.trickN = seed; this.stopping = false; this.learned = who !== 'beginner'; this.crashT = 0; this.nerve = 1;
  }
  gauss() { return Math.sqrt(-2 * Math.log(this.r() + 1e-9)) * Math.cos(6.283 * this.r()); }

  /** What the eyes take in; read back `react` seconds later. */
  #see() {
    const { G } = this, s = G.state, m = G.mode; this.hist.push({ t: this.t, x: s.pos.x, z: s.pos.z, vx: s.vel.x, vz: s.vel.z, h: s.heading, v: s.speed, k: s.curve, lean: s.lean, load: s.load, air: s.airborne, airTime: s.airTime, crashed: s.crashed, cap: s.turnCap, landIn: s.landIn, yaw: s.air.yaw, pitch: s.air.pitch, gate: m.referee?.next, nx: s.normal.x, nz: s.normal.z });
    while (this.hist.length > 2 && this.hist[1].t <= this.t - this.P.react) this.hist.shift(); return this.hist[0];
  }
  step(dt) {
    this.t += dt; const o = this.#see(), G = this.G, P = this.P; if (G.mode.holding) { this.#wait(dt); return; }
    if (o.crashed) { this.crashT += dt; this.u = this.w = 0; if (this.crashT > 0.6 && !this.tapped && !this.hadTap) { this.hadTap = true; this.#release(); G.press(9, innerWidth * 0.3, innerHeight * 0.6); this.tapped = true; } else if (this.tapped && this.crashT > 0.72) { this.tapped = false; G.lift(9, innerWidth * 0.3, innerHeight * 0.6); } if (this.act) this.#liftAct(); return; }
    if (this.tapped) { this.tapped = false; G.lift(9, 0, 0); } this.crashT = 0; this.hadTap = false;
    if (o.air) this.#fly(dt, o); else if (this.trick) { this.trick = null; this.#liftAct(); }
    if ((this.next -= dt) <= 0) { this.next = P.think * (0.75 + 0.5 * this.r()); this.err = Math.exp(P.guess * this.gauss()); this.#decide(o); }
    if (!o.air) { if (this.expert && !this.stopping) this.#recall(dt, o); else this.#steer(o); } this.#kickers(dt); this.#hand(dt);
  }
  #wait(dt) { const c = this.G.mode.countdown; if (this.P.model > 0.8 && this.G.mode.clock === false && c > 0 && c < 0.18 && !this.act) { this.act = { id: 5 }; this.G.press(5, innerWidth * 0.8, innerHeight * 0.6); } if (this.act && this.act.id === 5 && c > 1) this.#liftAct(); }

  // ---- where to go -------------------------------------------------------------------------------------------------------
  #decide(o) {
    const m = this.G.mode; this.brake = 0; this.tuck = 0; const P = this.P; if (this.plan) this.plan(this, o);
    if (m.course?.gates?.length) this.#race(o); else this.#free(o); this.#dodge(o);
    if (this.stopping) this.brake = 1; const L = m.out && m.id === 'school' ? m.out : null; if (L) this.#lesson(o, L); if (this.G.coach.active) this.#coached(o);
  }
  #path(o, ahead, lateral, out) { const p = this.G.mode.path, h = p.project(o.x, o.z, this.hint ?? -1, { s: 0 }); this.hint = h.dist > 60 ? -1 : h.index; this.at = h; p.at(Math.min(p.length + 30, h.s + ahead), (this.q ??= {})); const q = this.q, half = Math.max(2, q.width / 2 - 3), l = clamp(lateral, -half, half); out.x = q.x + Math.cos(q.heading) * l; out.z = q.z + Math.sin(q.heading) * l; return out; }
  #free(o) {
    const P = this.P, m = this.G.mode, L = clamp(o.v * P.look, 7, 50), T = (this.aim ??= {}); this.turnT += P.think; const width = this.at?.width ?? 30, flee = m.id === 'avalanche', park = m.id === 'park';
    if (this.turnT > P.rhythm * (0.8 + 0.4 * this.r()) || (this.at && this.side * this.at.lateral > width * 0.36)) { this.turnT = 0; this.side = -this.side; }
    let lat = this.side * width * 0.5 * P.swing * (flee ? 0.25 : 1) * 1.5; if (park) { const k = this.#nextKicker(o); lat = k ? null : 0; if (k) { const back = Math.max(3, -k.u - Math.max(6, o.v * P.look)); T.x = k.f.x - k.f.sx * (k.u < -16 ? back : 0) + (k.u > -16 ? k.f.sx * 12 : 0); T.z = k.f.z - k.f.sz * (k.u < -16 ? back : 0) + (k.u > -16 ? k.f.sz * 12 : 0); const c = clamp(k.w, -k.f.width * 0.28, k.f.width * 0.28); T.x += -k.f.sz * c; T.z += k.f.sx * c; this.#path(o, L, 0, {}); } }
    if (lat !== null) this.#path(o, L, lat, T); this.T = T;
    // too fast for his taste, or the edge of the piste is coming: brake, if he knows how
    const h = this.at, scare = Math.max(0, Math.abs(h.lateral) - (h.width / 2 - 2)), limit = flee ? P.comfort * 1.5 : P.comfort; if (o.v > limit && this.learned) this.fearT += P.think; else if (o.v < limit * 0.75) this.fearT = 0; if (this.fearT > 0.4) this.brake = Math.min(1, P.brakes + 0.3 * (this.fearT - 0.4)); if (scare > 1.5 && o.v > 9 && this.learned) this.brake = Math.max(this.brake, 0.7);
    if (P.tuck && !this.brake && (flee || park || (P.tuck > 0.9 && Math.abs(this.u) < 0.25)) && o.v < limit * 0.8) this.tuck = P.tuck * (park && o.v > 15 ? 0 : 1);
    if (o.v < 2.5 && P.tuck > 0.3 && !this.stopping) this.tuck = 1;
  }
  #race(o) {
    const P = this.P, m = this.G.mode, g = m.referee.gates, i = m.referee.next, T = (this.aim ??= {}), F = m.referee.finish, G0 = g[i] ?? F, G1 = g[i + 1] ?? F; this.#path(o, 0, 0, {}); if (m.referee.missed !== this.misses) { if (m.referee.missed > (this.misses ?? 0)) this.nerve = Math.max(0.72, (this.nerve ?? 1) * 0.88); this.misses = m.referee.missed; } else this.nerve = Math.min(1, (this.nerve ?? 1) + 0.06 * P.think);      // a missed gate makes anybody careful for a while
    const spot = (q) => { const l = q.turn ? q.turn * Math.max(0, q.half - lerp(q.half, m.discipline === 'sl' ? 1 : m.discipline === 'gs' ? 1.5 : 2.4, clamp01(P.line * 1.4))) : 0; return [q.x + q.rx * l, q.z + q.rz * l]; }, a = spot(G0), b = spot(G1), d = -((o.x - G0.x) * G0.fx + (o.z - G0.z) * G0.fz), k = smoothstep(o.v * lerp(0.3, 0.55, P.line), 0, d);
    T.x = lerp(a[0], b[0], k); T.z = lerp(a[1], b[1], k); this.T = T;
    if (P.line > 0.5) { this.expert = true; return; } this.expert = false;
    // he judges the bend between the two next gates, and what he is already late for
    const x0 = a[0] - o.x, z0 = a[1] - o.z, l0 = Math.hypot(x0, z0) || 1, x1 = b[0] - a[0], z1 = b[1] - a[1], l1 = Math.hypot(x1, z1) || 1, bend = Math.acos(clamp((x0 * x1 + z0 * z1) / (l0 * l1), -1, 1)), Rr = (0.5 * Math.min(l1, Math.max(l0, 0.85 * l1))) / Math.tan(Math.max(0.05, bend / 2)), al = Math.abs(wrapAngle(Math.atan2(T.x - o.x, -(T.z - o.z)) - Math.atan2(o.vx, -o.vz))), need = (2 * Math.sin(Math.min(1.5, al))) / Math.max(4, Math.hypot(T.x - o.x, T.z - o.z));
    const fit = Math.min(Math.sqrt(lerp(5, 11, P.model) * Rr), Math.sqrt(lerp(6, 11, P.model) / Math.max(1e-3, need)), P.comfort * (m.discipline === 'dh' ? 1.5 : 1.05)) * this.nerve, over = o.v / Math.max(3, fit * this.err ** 0.5); if (this.learned && over > 1.12 && o.v > 5) this.brake = P.brakes * clamp(0.5 + (over - 1.12) * 1.5, 0.5, 1); else if (P.tuck > 0.3 && over < 0.75 && al < 0.2) this.tuck = P.tuck;
  }
  /**
   * With practice a course is played from memory: he knows the line, feels how his skis answer and acts ahead of his own delay. That is what the autopilot of the
   * game does, so he thinks with it, on what he saw `react` seconds ago carried forward by dead reckoning, and with his own thumb.
   */
  #recall(dt, o) {
    const m = this.G.mode, s = this.G.state, P = this.P, S = (this.seen ??= { pos: s.pos.clone(), vel: s.vel.clone(), normal: s.normal.clone(), skis: s.skis }), hand = 1.8 / P.hand + 0.03, tp = P.react + hand, v = Math.max(1, o.v), C = (this.did ??= []);
    // his body image: from what he saw, through the orders his thumb has already received, to the moment the next one will count
    const h = 1 / 60, w = rollFreq(s.ski, 0.7), most = rollRate(s.ski, 0.7); let f = o.lean, fv = clamp((o.lean - (this.lean0 ?? o.lean)) * 60, -most, most), H = Math.atan2(o.vx, -o.vz), x = o.x, z = o.z; this.lean0 = o.lean; const n = Math.round(tp * 60), know = P.lead;
    for (let i = 0; i < n; i++) { const c = C[C.length - n + i] ?? 0, gP = 9.81 * (Math.cos(H) * o.nx + Math.sin(H) * o.nz), goal = Math.atan2(clamp(c * o.cap * v * v - gP, -28, 28), 9.81), acc = clamp(w * w * (goal - f) - 1.72 * w * fv, -most * 6.5, most * 6.5) * know; fv = clamp(fv + acc * h, -most, most); f = clamp(f + fv * h, -1.25, 1.25); H += ((9.81 * Math.tan(f) + gP) / v) * h; x += Math.sin(H) * v * h; z -= Math.cos(H) * v * h; }
    S.pos.set(x, 0, z); S.vel.set(Math.sin(H) * o.v, 0, -Math.cos(H) * o.v); S.normal.set(o.nx, Math.sqrt(Math.max(0, 1 - o.nx * o.nx - o.nz * o.nz)), o.nz); Object.assign(S, { heading: H, speed: o.v, lean: f, load: o.load, ski: s.ski, turnCap: o.cap, brake: s.brake, tuck: s.tuck, airborne: o.air, crashed: o.crashed, landIn: o.landIn, airTime: o.airTime, air: s.air });
    this.pilot ??= createAutopilot(() => S, m.course, m.map.json.pistes.find((p) => p.id === m.course.piste), { skill: P.skill ?? lerp(0.2, 0.85, clamp01((P.model - 0.55) * 2.5)), map: m.map, seed: this.seed }); const i = (this.cmd ??= { steer: 0 }); this.pilot(dt, i); C.push(Math.sign(i.steer) * Math.abs(i.steer) ** STEER_EXP); if (C.length > 60) C.shift(); this.u = clamp(thumbFor(i.steer) * this.err ** 0.5, -1.2, 1.2); this.brake = i.brake < 0.12 ? 0 : Math.max(0.34 + 0.55 * pullFor(i.brake), i.brake > 0.2 ? Math.abs(this.u) * 0.5 : 0); this.tuck = i.tuck > 0.5 ? P.tuck : 0;
  }
  /** Trees, rocks, people in the way: go round the side with more room. */
  #dodge(o) {
    if (o.v < 3 || !this.T) return; const far = clamp(o.v * this.P.look * 1.1, 6, 34), ux = o.vx / o.v, uz = o.vz / o.v; let near = far, hit = null; this.G.ctx.obstacles.query(o.x + ux * far * 0.5, o.z + uz * far * 0.5, far * 0.55, (q) => { if (q.kind === 'gate' || (q.top !== undefined && q.top < 0.3)) return; const dx = q.x - o.x, dz = q.z - o.z, a = dx * ux + dz * uz, l = -dx * uz + dz * ux; if (a > 1 && a < near && Math.abs(l) < q.r + 0.9 + a * 0.03) { near = a; hit = q; this.hitL = l; } });
    if (hit) { const s = this.hitL > 0 ? -1 : 1, w = hit.r + 2.4; this.T = { x: hit.x - uz * s * w, z: hit.z + ux * s * w }; if (this.learned && near < o.v * 0.7) this.brake = Math.max(this.brake, this.P.brakes); }
  }
  #nextKicker(o) { let best = null; for (const f of this.G.map.features) { const dx = o.x - f.x, dz = o.z - f.z, u = dx * f.sx + dz * f.sz, w = dz * f.sx - dx * f.sz; if (u < 0 && u > -95 && Math.abs(w) < 45 && (!best || u > best.u)) best = { f, u, w }; } return best; }

  // ---- lessons -----------------------------------------------------------------------------------------------------------
  #coached(o) {
    const c = this.G.coach; if (c.gap > 0) { this.readT = this.t + 0.9 + 0.5 * this.r(); return; } if (this.t < this.readT) return; const k = ['steer', 'brake', 'tuck', 'jump'][c.i];
    if (k === 'steer') { this.push = c.l > 0.35 ? 1 : -1; this.pushT = this.t + this.P.think * 2; } else if (k === 'brake') { this.brake = 0.9; this.learned = true; } else if (k === 'tuck') { this.brake = 0; this.tuck = 1; } else if (k === 'jump' && !this.act && !o.air) this.#hold(0.45 + 0.3 * this.r());
  }
  #lesson(o, L) {
    if (L.step !== this.lesson) { this.lesson = L.step; this.readT = this.t + 1.4 + this.r(); this.fast = false; } if (this.t < this.readT || L.done) return; this.brake = 0; const id = ['glide', 'turn', 'carve', 'brake', 'jump'][L.step - 1];
    if (id === 'glide') this.tuck = 1; else if (id === 'brake') { this.learned = true; if (o.v > 8.5) this.fast = true; if (this.fast) this.brake = 1; else this.tuck = 1; } else if (id === 'jump' && !this.act && !o.air && o.v > 4) this.#hold(0.5);
  }

  // ---- hands -------------------------------------------------------------------------------------------------------------
  /** Aim -> thumb. A novice pushes in proportion to what he sees; who knows the game asks for the turn that gets there. */
  #steer(o) {
    const P = this.P, T = this.T; if (!T) return; const v = Math.max(o.v, 1), go = o.v > 1.5 ? Math.atan2(o.vx, -o.vz) : o.h, dx = T.x - o.x, dz = T.z - o.z, L = Math.max(5, Math.hypot(dx, dz)); let al = wrapAngle(Math.atan2(dx, -dz) - go) - P.lead * o.k * v * (P.react + 0.14); al = clamp(al, -1.5, 1.5);
    const naive = clamp(P.gain * al, -P.travel, P.travel), k = (2 * Math.sin(al)) / L, share = clamp(Math.abs(k) / Math.max(1e-3, o.cap), 0, 1), known = thumbFor(Math.sign(k) * share ** (1 / STEER_EXP)); this.u = clamp(lerp(naive, known, P.model) * this.err, -1.35, 1.35); if (Math.abs(this.u) < 0.05) this.u = 0;
    if (this.push && this.t < this.pushT) this.u = this.push * 0.85; if (this.stopping) this.u *= o.v < 2.2 ? 0 : 0.45;
  }
  #hold(seconds) { this.act = { id: this.id += 2, t: seconds }; this.G.press(this.act.id, innerWidth * 0.8, innerHeight * 0.62); }
  #liftAct() { if (!this.act) return; this.G.lift(this.act.id, this.act.x ?? innerWidth * 0.8, this.act.y ?? innerHeight * 0.62); this.act = null; }
  /** Loads before a lip and lets go at it, more or less in time. */
  #kickers(dt) {
    const s = this.G.state, P = this.P; if (this.act?.t !== undefined && !s.airborne) { this.act.t -= dt; if (this.act.t <= 0) this.#liftAct(); return; } if (this.act || s.airborne || P.model < 0.3 || this.G.mode.id === 'school') return;
    const o = this.hist[0], k = this.#nextKicker(o); if (!k || Math.abs(k.w) > k.f.width / 2 || o.v < 4) return; const eta = -k.u / o.v - P.react; if (eta < 0.55 && eta > 0.1) this.#hold(Math.max(0.08, eta + P.late * this.gauss()));
  }
  /** In the air: another touch, a swipe, let go when the ground comes. */
  #fly(dt, o) {
    const P = this.P, G = this.G; if (!this.trick) { if (o.airTime < 0.12 || o.landIn < 0.35 || o.airTime + o.landIn < 0.7 || P.model < 0.3 || (G.mode.id !== 'park' && (G.mode.id !== 'free' || P.model < 0.8))) return; const big = o.airTime + o.landIn > 1.05; let k = TRICKS[this.trickN++ % TRICKS.length]; if (!big && k.y) k = { x: 1 }; this.#liftAct(); this.trick = { ...k, t: 0 }; this.act = { id: (this.id += 2), x: innerWidth * 0.8, y: innerHeight * 0.55 }; G.press(this.act.id, this.act.x, this.act.y); return; }
    const k = this.trick, a = this.act; if (!a) return; k.t += dt; const full = this.R * 1.05, w = smoothstep(0, 0.14, k.t); if (!k.gone) { const nx = innerWidth * 0.8 + (k.x ?? 0) * full * w, ny = innerHeight * 0.55 + (k.y ?? 0) * full * w; a.x = nx; a.y = ny; if (k.t < 0.2) G.drag(a.id, nx, ny); const spun = Math.abs(k.y ? o.pitch : o.yaw), late = o.landIn < 0.34 + P.react + Math.abs(P.late * this.gauss()); if (late || (spun > 5.2 && (k.x || k.y))) { k.gone = true; this.#liftAct(); } }
  }
  #release() { if (this.down) { this.down = false; this.G.lift(1, this.px, this.py); } this.x = this.y = this.vx = this.vy = 0; }
  #hand(dt) {
    const P = this.P, G = this.G, R = this.R; if (!this.down) { const jit = 14; this.down = true; this.base = [innerWidth * 0.2 + jit * this.gauss(), innerHeight * 0.64 + jit * this.gauss()]; this.px = this.base[0]; this.py = this.base[1]; this.x = this.y = this.vx = this.vy = 0; G.press(1, this.px, this.py); return; }
    const wob = (noise2(this.t * 3.1, this.seed * 5.1) - 0.5) * 2, X = this.u * R * (1 + 0.1 * wob * (1 - P.model * 0.6)), sag = P.sag * R * clamp((X / R) ** 2, 0, 1.4), Y = this.brake * R * 0.95 - this.tuck * R * 0.95 + sag * (this.tuck || this.brake ? 0.4 : 1);
    const Xt = clamp(X, -1.1 * R, 1.1 * R), Yt = clamp(Y, -1.1 * R, 1.1 * R), w = P.hand, q = dt / 6; for (let i = 0; i < 6; i++) { this.vx = clamp(this.vx + (w * w * (Xt - this.x) - 1.8 * w * this.vx) * q, -1300, 1300); this.vy = clamp(this.vy + (w * w * (Yt - this.y) - 1.8 * w * this.vy) * q, -1300, 1300); this.x += this.vx * q; this.y += this.vy * q; }
    // his idea of the centre follows the ring that is drawn under his thumb
    const st = G.touch.stick; if (st) { this.base[0] += (st.x0 - this.base[0]) * 0.15; this.base[1] += (st.y0 - this.base[1]) * 0.15; }
    this.px = clamp(this.base[0] + this.x + P.tremor * 0.5 * this.gauss(), 2, innerWidth * 0.5); this.py = clamp(this.base[1] + this.y + P.tremor * 0.5 * this.gauss(), 2, innerHeight - 2); G.drag(1, Math.round(this.px * 3) / 3, Math.round(this.py * 3) / 3);
  }
}
export { clamp, clamp01, lerp, smoothstep, wrapAngle, rng };
