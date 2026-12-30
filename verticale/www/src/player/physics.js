/**
 * Skier dynamics, fixed 120 Hz, no allocation per step, no DOM: also runs in Node.
 *
 * The body is an inverted pendulum standing on two edged skis. The player asks for a turn; the body rolls towards the inclination that
 * balances it, at the finite rate a real skier can roll; the snow under the edges supplies the matching centripetal force if the ski,
 * its edge angle and the snow can hold it, otherwise the skis wash out sideways. Legs are a spring with travel: they absorb rolls and
 * bumps, load the skis in compressions, and leave the snow when the ground drops faster than they can extend.
 *
 * All accelerations below are per unit of body mass (m/s2). F, R, N: ski forward, right, snow normal. T, P: velocity direction, its right.
 */
import * as THREE from 'three';
import { DEG, clamp, clamp01, damp, lerp, smoothstep, wrapAngle } from '../core/math.js';
import { SKIS, STEER_EXP, carveCurvature, carveEdge, rollFreq, rollRate, steerRate } from './physics/skis.js';
import { DEFAULT_SNOW, snowAt } from './physics/snow.js';
import { mapOf } from './physics/line.js';
import { collide } from './physics/collide.js';
import { launch, fly } from './physics/air.js';
import { help } from './physics/help.js';
import { startCrash, tumble, standUp } from './physics/crash.js';
export { SKIS, skiForDiscipline } from './physics/skis.js';

export const G = 9.81;
export const LEG = { max: 1.02, min: 0.5, stand: 0.86 };      // feet to centre of mass along the body, m
const AIR = 0.5 * 1.04 / 85;                                  // rho / 2m : 85 kg skier with gear, air at ~1700 m
const FAST_FRICTION = 0.0016;                                 // snow resistance growing with v2 (vibration, micro-ploughing)
const EDGE_MAX = 76 * DEG, ANGULATION = 28 * DEG;             // edge the body can add to its own inclination

const ALONG = [-0.8, -0.5, -0.2, 0.2, 0.5, 0.8], TILT = 13;   // where a ski feels the snow, m from the boot; fastest tilt of the skis with the ground, rad/s
const POP = 0.14;                                             // s before the lip: the best moment for the legs to spring

const V = new THREE.Vector3(), M = new THREE.Matrix4(), B = new THREE.Vector3(), Q = new THREE.Quaternion(), Z = new THREE.Vector3(0, 0, 1);
const v3 = () => new THREE.Vector3();

export function createSkierState() {
  return {
    pos: v3(), vel: v3(), quat: new THREE.Quaternion(), normal: new THREE.Vector3(0, 1, 0), heading: 0, speed: 0,
    edge: 0, lean: 0, skid: 0, flex: 0.3, tuck: 0, brake: 0, load: 1,
    airborne: false, airTime: 0, air: { yaw: 0, pitch: 0, roll: 0 }, grab: null, landIn: 0,
    spray: 0, spraySide: 1, surface: { piste: 1, mogul: 0, rock: 0, powder: 0, ice: 0 },
    crashed: false, crashTime: 0, crashKind: null, /** 0..1 getting up after a fall, and the heading he will take then (rad) */ rise: 0, riseTo: 0, pole: { side: 0, phase: 0 }, distance: 0, time: 0,
    com: v3(), velCom: v3(), wobble: 0, push: 0, pushPhase: 0, wedge: 0, crouch: 0, carve: 0, curve: 0, turnCap: 0.1, ski: SKIS.allmountain,
    skis: [0, 1].map(() => ({ pos: v3(), quat: new THREE.Quaternion(), edge: 0, load: 0.5, contact: true })),
  };
}

export class SkierPhysics {
  constructor(map, obstacles, bus, params = {}) {
    this.map = map; this.obstacles = obstacles; this.bus = bus; this.state = createSkierState(); mapOf.set(this.state, map);
    this.F = new THREE.Vector3(0, 0, -1); this.R = new THREE.Vector3(1, 0, 0); this.N = this.state.normal; this.T = v3(); this.P = v3();
    this.snow = { ice: 0, slush: 0, powder: 0, piste: 1, rock: 0, mogul: 0, mu: 0.04, tol: 0, shear: 30, skid: 1, sink: 0 };
    this.assist = 1; this.ski = SKIS.allmountain; this.conditions = { ...DEFAULT_SNOW }; this.autoRecover = true; /** What the help knows about the run, see physics/help.js. */ this.way = null;
    this.configure(params); this.#clear();
  }
  /** { ski: key of SKIS, assist: 0..1, snow: {ice, slush, fresh}, autoRecover } */
  configure({ ski, assist, snow, autoRecover } = {}) {
    if (ski !== undefined) this.ski = SKIS[ski] ?? this.ski;
    if (assist !== undefined) this.assist = clamp01(assist);
    if (snow) Object.assign(this.conditions, snow);
    if (autoRecover !== undefined) this.autoRecover = autoRecover;
    this.state.ski = this.ski; return this;
  }
  #clear() {
    this.steer = 0; this.leanV = 0; this.edgeV = 0; this.yawV = 0; this.h = LEG.stand; this.hv = 0; this.tone = G; this.legF = G; this.an = G; this.force = 0; this.slip = 0;
    this.kc = 1 / this.ski.radius; this.brakeSide = 0; this.lastSide = 1; this.hold = false; this.slow = true; this.popT = 0; this.popK = 0; this.windYaw = 0; this.windPitch = 0;
    this.poleT = 9; this.wedgeT = 0; this.shake = 0; this.gateHit = null; this.jumpHeld = false; this.caught = 0; this.kPath = 0; this.idle = 0; this.cross = 0; this.nudge = this.nudgeTo = this.check = this.checkTo = 0; this.helpT = 0; this.wayAt = -1; this.wait = 0; this.linked = 0;
    this.spinV = 0; this.flipV = 0; this.up = this.up ?? v3(); this.air0 = 0; this.announced = false; this.landN = this.landN ?? new THREE.Vector3(0, 1, 0); this.sweep = 0;
  }
  reset(x, z, headingDeg, speed = 0) {
    const s = this.state, a = headingDeg * DEG; this.#clear();
    s.edge = s.lean = s.skid = s.tuck = s.brake = s.airTime = s.spray = s.crashTime = s.rise = s.distance = s.time = s.wobble = s.push = s.pushPhase = s.wedge = s.crouch = s.carve = s.curve = s.landIn = 0;
    s.flex = 0.3; s.load = 1; s.airborne = s.crashed = false; s.grab = s.crashKind = null; s.spraySide = 1; s.air.yaw = s.air.pitch = s.air.roll = 0; s.pole.side = 0; s.pole.phase = 0;
    this.place(x, z, a, speed); this.settle(); return s;
  }
  /** Puts the skis flat on the snow at (x,z), heading in radians. */
  place(x, z, heading, speed) {
    const s = this.state; s.pos.set(x, this.map.height(x, z), z); this.F.set(Math.sin(heading), 0, -Math.cos(heading));
    this.sampleNormal(x, z); this.frame(); s.vel.copy(this.F).multiplyScalar(speed); s.speed = speed; this.slow = speed < 1.7;
  }
  recover(x, z, headingDeg, speed) { standUp(this, x, z, headingDeg, speed); }

  step(dt, input) {
    const s = this.state; s.time += dt;
    this.steer = damp(this.steer, clamp(input.steer || 0, -1, 1), steerRate(this.ski, this.assist), dt);
    s.tuck = damp(s.tuck, s.crashed ? 0 : clamp01(input.tuck || 0) * (1 - 0.8 * smoothstep(0.5, 1, Math.abs(s.lean))), 4.5, dt); s.brake = damp(s.brake, s.crashed ? 0 : clamp01(input.brake || 0), 9, dt);
    s.wobble = Math.max(0, s.wobble - dt * lerp(0.7, 1.25, this.assist)); this.shake += dt;
    const p = s.pole; if (p.side) { p.phase += dt / 0.55; if (p.phase >= 1) { p.side = 0; p.phase = 0; } } this.poleT += dt;
    if (s.crashed) tumble(this, dt, input); else if (s.airborne) fly(this, dt, input); else this.#ride(dt, input);
    if (!s.crashed) { const c = collide(this); if (c) this.crash(c); }
    this.settle(); s.speed = s.vel.length(); s.distance += s.speed * dt; return s;
  }
  crash(cause) { if (!this.state.crashed) startCrash(this, cause); }

  /**
   * Plane under both skis: least squares through the snow at six points of each ski, leaning on the plane of the last step. A point that hangs in the air
   * (over a lip, beside a ledge) does not carry, so the edge of a kicker stays crisp and nobody tips sideways off its flank; short bumps are bridged.
   * With `dt` the plane turns at the pace of a real pair of skis; without it (placing, landing) it is taken at once. Keeps F in the tangent plane.
   */
  sampleNormal(x, z, dt = 0) {
    const m = this.map, { F, N } = this, l = Math.hypot(F.x, F.z) || 1, fx = F.x / l, fz = F.z / l, h0 = m.height(x, z), y = 1 / Math.max(0.2, N.y); let gx = -N.x * y, gz = -N.z * y;
    for (let r = dt ? 1 : 3; r > 0; r--) {
      let ff = 1e-4, fr = 0, rr = 1e-4, bf = 0, br = 0; for (let i = 0; i < 12; i++) {
        const u = ALONG[i >> 1], v = i & 1 ? 0.24 : -0.24, dx = fx * u - fz * v, dz = fz * u + fx * v, e = Math.min(0.5, m.height(x + dx, z + dz) - h0 - gx * dx - gz * dz), w = r > 1 ? 1 : 1 - smoothstep(0.18, 0.42, -e);
        ff += w * u * u; fr += w * u * v; rr += w * v * v; bf += w * u * e; br += w * v * e;
      }
      const d = ff * rr - fr * fr, a = (bf * rr - br * fr) / d, b = (br * ff - bf * fr) / d; gx += a * fx - b * fz; gz += a * fz + b * fx;
    }
    V.set(-gx, 1, -gz).normalize(); if (dt) { const a = Math.acos(Math.min(1, V.dot(N))); if (a > 1e-5) N.lerp(V, Math.min(1 - Math.exp(-50 * dt), (TILT * dt) / a)).normalize(); } else N.copy(V);
    F.addScaledVector(N, -F.dot(N)).normalize(); this.R.crossVectors(F, N); return h0;
  }
  frame() { const s = this.state; M.makeBasis(this.R, this.N, B.copy(this.F).negate()); s.quat.setFromRotationMatrix(M); s.heading = Math.atan2(this.F.x, -this.F.z); }
  /** Turns the skis by `a` radians to the right about the snow normal. */
  yaw(a) { const F = this.F, c = Math.cos(a), n = Math.sin(a); F.multiplyScalar(c).addScaledVector(this.R, n).normalize(); this.R.crossVectors(F, this.N); }

  /** Tightest curvature (1/m) this ski, speed and snow allow. */
  #turnCap(v, gn) {
    const r = this.ski.radius * (1 - 0.25 * this.snow.powder); let k = this.kc;
    for (let i = 0; i < 2; i++) k = lerp(k, carveCurvature(r, Math.min(EDGE_MAX - 2 * DEG, Math.atan((v * v * k) / gn) + ANGULATION)), 0.5);
    this.kc = k; const skid = Math.min((this.ski.pivot * 0.4) / v, (0.74 * G * (1 - 0.3 * this.snow.ice)) / (v * v));
    return Math.min(Math.max(k, skid * (1 - 0.5 * this.snow.powder)), lerp(0.34, 0.13, this.snow.powder), 1 / (lerp(0.1, 0.8, this.assist * smoothstep(10, 6, v)) * v));   // deep snow: long round turns on the bases
  }

  /**
   * With help, a held turn ends in a slow traverse instead of facing up the hill: the turn away from the fall line fades once gravity hardly pulls along the skis
   * any more. Only at low speed: a fast skier may still turn across, or up, to slow down. Returns 0..1. `g` = gravity along the skis.
   */
  #across(g, steep, v) { const k = this.assist * smoothstep(9, 5, v) * smoothstep(0.06, 0.13, steep); return k > 0 ? 1 - k * (1 - smoothstep(0.55, Math.max(1.5, 5 * steep), g)) : 1; }

  #ride(dt, input) {
    const s = this.state, { F, R, N, T, P, ski, snow, assist } = this, pos = s.pos, vel = s.vel, steep = Math.hypot(N.x, N.z) / N.y;
    snowAt(this.map, this.conditions, pos.x, pos.z, steep, s.surface, snow);
    const gn = G * N.y, gF = -G * F.y, gR = -G * R.y; let v = vel.length();
    if (this.slow ? v > 2.1 : v < 1.6) this.slow = !this.slow;
    this.#jump(dt, input);

    // ---- brake: snowplough when slow on gentle ground; otherwise drifted turns (light), skidded turns, then skis thrown across the slope (hard)
    const turning = smoothstep(0.25, 0.65, Math.abs(this.steer)); this.linked = damp(this.linked, turning, turning > this.linked ? 14 : 1.5, dt);      // he is in the middle of linked turns, edge changes included
    const b = s.brake; let drift = 0, scrub = 0, stop = 0, wedge = 0, ease = 0;
    if (b > 0.04 && v > 0.3) {
      const gentle = (1 - smoothstep(0.2, 0.34, steep)) * (1 - smoothstep(4.5, 7, v)); if (this.brakeSide === 0) this.wedgeT = gentle > 0.5 ? 1 : 0;
      if (this.wedgeT && gentle <= 0.05) this.wedgeT = 0;
      if (this.wedgeT) wedge = b * 30 * DEG; else { drift = clamp01(b / 0.32) * 0.15; const bend = assist * this.linked * (1 - smoothstep(0.8, 1, b)); scrub = smoothstep(0.3, 0.6, b) * (1 - 0.8 * bend); stop = smoothstep(0.5, 1, b) * (1 - 0.95 * bend); ease = 2.4 * b * bend; }   // braking inside a turn: with help the edges keep the line, the turn only costs more speed
      const want = Math.abs(this.steer) > 0.25 ? Math.sign(this.steer) : 0;
      if (this.brakeSide === 0) this.brakeSide = want || (Math.abs(s.skid) > 0.15 ? Math.sign(s.skid) : Math.abs(s.lean) > 0.14 ? Math.sign(s.lean) : steep > 0.06 && Math.abs(gR) > 0.5 ? -Math.sign(gR) : -this.lastSide);
      else if (stop < 0.15 ? Math.abs(s.lean) > 0.12 : want && Math.abs(this.steer) > 0.5) this.brakeSide = stop < 0.15 ? Math.sign(s.lean) : want;
    } else if (b < 0.03) this.brakeSide = 0;
    s.wedge = damp(s.wedge, wedge, 7, dt);
    if (b > 0.3 && v < 0.6) this.hold = true; else if (b < 0.2 && (Math.abs(input.steer || 0) > 0.12 || (input.tuck || 0) > 0.2 || input.hand || this.popT > 0)) this.hold = false;      // he stands until somebody touches the controls again

    // ---- poling and skating
    let push = 0;
    if (b < 0.1 && !this.hold && Math.abs(s.skid) < 0.5) {
      const ask = clamp01(input.tuck || 0), stuck = gF < 1 && v < (steep < 0.16 ? lerp(2.6, 8, assist) : 2.6) && (Math.abs(this.steer) < 0.95 || assist > 0.3); this.idle = stuck ? this.idle + dt : 0;
      push = Math.max(ask * (v < 7.5 ? 1 : 0) * smoothstep(7.5, 4.5, v), this.idle > 0.5 ? 0.75 * smoothstep(lerp(2.8, 8, assist), lerp(1.8, 5.5, assist), v) : 0) * smoothstep(4.6, 3.2, gF);
    }
    s.push = damp(s.push, push, 5, dt); let drive = 0;
    if (s.push > 0.03) { s.pushPhase = (s.pushPhase + dt * lerp(0.95, 1.35, clamp01(v / 7))) % 1; const c = s.pushPhase; drive = c < 0.5 ? s.push * (6.4 * lerp(1, 0.6, clamp01(v / 7.5)) + 4.5 * clamp01(-gF) * clamp01(2 - v)) * Math.sin((c / 0.5) * Math.PI) : 0; } else s.pushPhase = 0;

    const cap = this.#turnCap(Math.max(v, 1), gn), sharp = snow.shear * (1 + 4 * ski.hold), strong = lerp(1.25, 0.96, assist) * sharp * (0.45 + 0.55 * clamp(this.an / gn, 0, 1.4)), body = Math.tan(ski.lean + lerp(3, 0, assist) * DEG - 8 * DEG * snow.powder - 5 * DEG * snow.slush) * gn;
    s.turnCap = Math.min(cap, Math.min(body, strong) / Math.max(1, v * v)); const muSkid = (0.12 + 0.75 * Math.sin(clamp(Math.abs(s.edge) + snow.tol, 0.05, 1.25)) + 0.5 * Math.max(0, steep - 0.35)) * snow.skid;
    let side = 0, fl = 0, purity = 1, skidRate = 0, drag = 0;     // side: lateral snow force along R; fl: its along-track part

    if (this.slow) {
      // ---- standing, shuffling, side-stepping: the edges hold like a static friction
      const calm = 1 - Math.min(1, Math.abs(this.steer) * 1.4); let rate = this.steer * lerp(1.8, 0.8, clamp01(gF / 2)) * (1 - 0.6 * b) * (this.steer * gR < 0 ? this.#across(gF, steep, 0) : 1);
      if (!this.hold && b < 0.1) rate += Math.atan2(gR, Math.max(gF, 0.01)) * calm * 1.6 * assist * smoothstep(0.06, 0.14, steep);                  // a flat ski seeks the fall line: nobody stays stuck across the hill
      if (steep > 0.06 && rate * gR < 0) rate *= smoothstep(-0.9, 0.1, gF);                       // held turns end across the hill, not facing up it
      if (this.hold && steep > 0.05) rate = clamp(-gF * 1.6, -1.6, 1.6) * (gR >= 0 ? 1 : -1);   // finish across the slope
      this.yawV = damp(this.yawV, rate, 9, dt); this.yaw(this.yawV * dt);
      const lat = vel.dot(R) + gR * dt, grip = gn * (0.75 + 0.5 * steep) * dt; side = clamp(-lat, -grip, grip) / dt; vel.addScaledVector(R, (side + gR) * dt);
      const along = vel.dot(F) + (gF + drive) * dt, fr = (snow.mu * gn + 0.8 * snow.sink * (1 - 0.6 * ski.float) * gn + (this.hold ? 12 : 0) + b * 3.5 + Math.sin(s.wedge) * 7 * snow.skid + 0.02 * Math.abs(this.yawV) * G) * dt;
      vel.addScaledVector(F, clamp(-along, -fr, fr) + (gF + drive) * dt); if (s.push > 0.05) vel.addScaledVector(F, Math.max(0, -vel.dot(F)));      // herringbone: no sliding back
      this.kPath = 0; this.slip = 0; this.edgeV = 0; s.curve = 0; this.#lean(dt, Math.atan2(-gR, gn), gn, 0.6);
      s.edge = damp(s.edge, s.lean + clamp(-gR * 0.05, -0.12, 0.12), 12, dt); s.carve = damp(s.carve, 0, 8, dt); s.skid = damp(s.skid, 0, 8, dt);
    } else {
      T.copy(vel).multiplyScalar(1 / v); P.crossVectors(T, N); const gP = -G * P.y, gT = -G * T.y, beta = Math.atan2(F.dot(P), F.dot(T));
      // ---- the turn asked for, as a curvature of the path, then as the inclination that balances it
      const wob = s.wobble * (0.5 + 0.5 * v / (v + 12)), st = clamp(this.steer + wob * 0.35 * Math.sin(this.shake * 9.3), -1, 1);
      const kd = Math.sign(st) * Math.abs(st) ** STEER_EXP * s.turnCap * (1 - 0.35 * wob) * (st * gP < 0 && b < 0.1 ? this.#across(gT, steep, v) : 1) + ((1 - Math.abs(st)) * lerp(0.07, 0.3, assist * smoothstep(9, 4, v)) * gP + help(this, dt)) / (v * v);
      let want = clamp(kd * v * v - gP, -Math.min(body * 1.06, strong), Math.min(body * 1.06, strong));
      const q = Math.max(stop, 0.35 * scrub * (1 - Math.min(1, Math.abs(st) * 1.6)));                      // share of the lateral force given to braking instead of the path
      if (this.slip > 0.2) { const w = lerp(3, 0.95, smoothstep(0.2, 0.8, this.slip)) * muSkid * gn; want = clamp(want, -w, w); }   // sliding skis support less: stand up over them
      if (q > 0) want = lerp(want, this.brakeSide * muSkid * gn, q);
      const acc = this.#lean(dt, Math.atan2(want, gn), gn, 0.55 + 0.45 * smoothstep(2, 9, v));
      // ---- the snow must push along the leaning body; the feet, lighter, also swing out under it as it rolls from one turn to the next
      const anS = this.an < gn ? Math.max(this.an, 0.12 * gn) : lerp(gn, Math.min(this.an, 2.2 * gn), 0.35), lp = s.lean + this.leanV * 0.075;
      let ask = anS * Math.tan(s.lean); if (q > 0) ask = lerp(ask, this.brakeSide * muSkid * this.an, q);
      const loose = lerp(lerp(0.25, 0.12, assist), lerp(1, 0.85, assist), smoothstep(0, 0.3, -Math.sign(acc) * s.lean)), ripple = 1.3 * this.an;
      const swing = clamp(-loose * this.h * (acc * Math.cos(s.lean) - this.leanV * this.leanV * Math.sin(s.lean)), -ripple, ripple) * (1 - scrub) * (1 - this.slip) * smoothstep(3, 6, v);
      const k = (ask + gP + swing) / (v * v), al = Math.abs(lp), rs = ski.radius * clamp(1.05 - 0.05 * s.load, 0.82, 1) * (1 - 0.25 * snow.powder);
      // ---- edge angle: enough to hold the platform, more (knees, hips) if the arc needs it, flatter when drifting downhill
      const same = clamp(0.5 + lp * Math.sign(k) * 6, 0, 1), margin = (5 * DEG + 9 * DEG * snow.ice) * Math.tanh(al / 0.12);
      const carve = Math.max(0, carveEdge(rs, Math.abs(k), EDGE_MAX) - al - margin); let e = al + lerp(-4 * DEG, margin + Math.min(ANGULATION, carve), same) * Math.tanh(al / 0.05);
      e = clamp(e, 0, EDGE_MAX) * Math.sign(lp || 1); if (al < 0.1) e = lerp(Math.sign(k) * Math.min(carve, 0.2) * same, e, al / 0.1);
      if (stop > 0) e = lerp(e, this.brakeSide * ((18 + 28 * stop) * DEG + 0.4 * Math.atan(steep)), stop);
      this.edgeV = clamp(this.edgeV + (1225 * (e - s.edge) - 70 * this.edgeV) * dt, -10, 10); s.edge = clamp(s.edge + this.edgeV * dt, -EDGE_MAX, EDGE_MAX); const ae = Math.abs(s.edge);
      // ---- what the snow gives back
      const hold = Math.min(this.an * Math.tan(clamp(ae + snow.tol + ski.hold, 0.05, 1.42)), sharp * (0.35 + 0.65 * clamp(this.an / gn, 0, 1.6)));
      const kin = Math.min(muSkid * this.an, sharp), over = Math.abs(ask) > hold;
      this.slip = damp(this.slip, over || Math.abs(beta) > 0.21 || scrub > 0.2 ? 1 : 0, over ? 14 : 10, dt);
      const lim = lerp(hold, kin * 1.12, this.slip); side = clamp(ask, -lim, lim); let act = side;
      const sb = R.dot(T), cb = R.dot(P); if (Math.abs(beta) > 0.05 && side * beta < 0) act *= clamp(1 - (Math.abs(beta) - 0.05) * 9, 0, 1);   // scraping cannot push along the slide
      const spare = 1 - Math.min(0.85, 1.15 * assist) * smoothstep(10, 6, v) * smoothstep(0.1, 0.04, b); fl = Math.min(0, act * sb) * spare; const ap = act * cb + gP + swing, turn = ap / v; this.kPath = turn / v;
      s.curve = damp(s.curve, this.kPath, 30, dt);
      // ---- skis: follow the path when carving, get ahead of it when steered, braked or washing out
      const kSki = carveCurvature(rs, ae), need = Math.abs(k) / Math.max(kSki, 1e-4); purity = kSki > 1e-4 ? clamp(Math.abs(this.kPath) / kSki, 0, 1) : 1;
      let bt = Math.sign(k || 1) * clamp((need - 1.12) * 0.3, 0, 0.55) * smoothstep(0.02, 0.12, Math.abs(k) * 2.2) * Math.min(1, Math.abs(st) * 2);
      bt += Math.sign(ask) * clamp((Math.abs(ask) - Math.abs(act)) / gn, 0, 1) * 0.55; if (drift > 0) bt = Math.sign(ask) * Math.max(Math.abs(bt), drift * Math.min(1, Math.abs(ask) / 5)); if (scrub > 0) bt = lerp(lerp(bt, this.brakeSide * 0.5, scrub), this.brakeSide * 1.35, stop);
      const free = ski.pivot * lerp(1, 0.55, clamp01(s.load - 1)) * (1 + 0.5 * stop) * (1 - 0.35 * snow.powder);
      const rate = turn + clamp((bt - beta) * 9, -free, free); this.yawV = damp(this.yawV, rate, 30, dt); this.yaw(this.yawV * dt); skidRate = Math.abs(vel.dot(R));
      s.skid = beta; const slide = 1 - Math.max(0, Math.cos(beta));
      // ---- resistances along the path
      const press = Math.max(0, this.legF), pow = snow.sink * (1 - 0.6 * ski.float) / (1 + (v / 9) ** 2);
      drag = snow.mu * ski.glide * press + 0.85 * pow * gn + (0.012 * Math.sin(ae) + 0.05 * (1 - purity) * smoothstep(0.12, 0.6, ae)) * press * (1 - 0.35 * ski.damp) + Math.sin(s.wedge) * 6.5 * snow.skid + slide * 0.12 * gn * spare + b * 1.1 + ease + 4 * this.check;
      const bow = ski.length * Math.abs(this.kPath); drag += Math.abs(side) * Math.min(0.34, bow * (0.35 + 1.6 * bow)) * (1 - 0.4 * snow.powder) * spare;             // the shovel ploughs at the angle of the arc: tight turns brake
      drag += FAST_FRICTION * v * v * (0.7 + 0.3 * ski.glide) * (1 + 1.2 * snow.powder + snow.slush * 0.6) + AIR * lerp(ski.drag + 0.12 * b, 0.22, s.tuck * (1 - 0.6 * clamp01(al))) * v * v;
      const nv = Math.max(0, v + (gT + fl - drag + drive) * dt), a = turn * dt;
      vel.copy(T).multiplyScalar(nv * Math.cos(a)).addScaledVector(P, nv * Math.sin(a)); v = nv;
      s.carve = damp(s.carve, (1 - this.slip) * smoothstep(0.12, 0.5, ae) * (1 - 0.4 * (1 - purity)), 8, dt);
      this.#poles(dt, want, v); this.#abuse(dt, beta, side, v);
    }
    this.force = damp(this.force, side, 25, dt);

    // ---- move, then let the ground push back through the legs
    const oy = pos.y; pos.x += vel.x * dt; pos.z += vel.z * dt; const ground = this.map.height(pos.x, pos.z), drop = oy + vel.y * dt - ground;
    if (drop > 0.035 + 0.12 * dt * v) { pos.y = oy + vel.y * dt; this.#leave(); return; }          // the edge of a lip
    pos.y = ground; const before = Math.sqrt(Math.max(0, vel.lengthSq() + 2 * G * clamp(drop, -0.3, 0.3))); this.sampleNormal(pos.x, pos.z, dt); const vn = vel.dot(N); vel.addScaledVector(N, -vn);
    const loss = Math.max(0, Math.abs(vn) - 0.05 * before - 0.1); if (before > 0.05) vel.multiplyScalar(Math.sqrt(Math.max(0, before * before - loss * loss)) / Math.max(1e-6, vel.length()));
    const cl = Math.cos(s.lean); this.hv += vn * cl;
    if (vn < -lerp(5.5, 7.5, assist)) { this.crash('impact'); return; }
    this.#legs(dt, gn * cl + side * Math.sin(s.lean)); this.an = Math.max(0, this.legF * cl);
    this.frame(); const flap = this.hv > 3.4 || (this.h >= LEG.max && this.hv > 0.12); if (flap) { this.#leave(); return; }

    // ---- what the others see: spray, balance
    const thrown = (skidRate * Math.abs(side)) / 55 + clamp01(Math.abs(s.edge) - 0.25) * s.load * v / 60 + snow.powder * v / 24 * (0.35 + Math.abs(s.edge)) + Math.sin(s.wedge) * v / 14;
    s.spray = damp(s.spray, clamp01(thrown), 14, dt); if (Math.abs(this.force) > 0.8) s.spraySide = -Math.sign(this.force);
    if (snow.rock > 0.35 && v > 5) s.wobble = Math.min(1, s.wobble + (snow.rock - 0.3) * v * 0.18 * dt * lerp(1.6, 1, assist));
    if (s.wobble >= 0.999) this.crash(snow.rock > 0.35 ? 'rock' : 'balance');
  }

  /** Second-order roll of the body towards `target`, with the finite speed and torque of a real skier. Returns the angular acceleration. */
  #lean(dt, target, gn, vigour) {
    const s = this.state, max = rollRate(this.ski, this.assist) * vigour * (1 - 0.3 * s.tuck), w = rollFreq(this.ski, this.assist), t = clamp(target, -72 * DEG, 72 * DEG);
    const a = clamp(w * w * (t - s.lean) - 2 * 0.86 * w * this.leanV, -max * 6.5, max * 6.5), o = this.leanV;
    this.leanV = clamp(this.leanV + a * dt, -max, max); s.lean += this.leanV * dt; return (this.leanV - o) / dt;
  }

  /**
   * Hold to sink, let go to spring up. Timing is forgiving in proportion to the help: let go a little early before the lip of a kicker and the legs wait for it;
   * still holding when the snow ends, they spring by themselves, a little weaker. The sideways or up-down pull while holding winds up a spin or a flip.
   */
  #jump(dt, input) {
    const s = this.state, held = !!input.jump;
    if (held) { s.crouch = Math.min(1, s.crouch + dt / 0.4); this.windYaw = damp(this.windYaw, input.spin || 0, 16, dt); this.windPitch = damp(this.windPitch, input.flip || 0, 16, dt); this.wait = 0; }
    else if (this.jumpHeld && s.crouch > 0.08) { this.popK = lerp(0.45, 1, s.crouch); const t = this.assist > 0 ? this.#lipIn() : 9; this.wait = t > POP && t < POP + 0.42 * this.assist ? t - POP : 1e-6; }
    if (!held && this.wait > 0 && (this.wait -= dt) <= 0) { this.wait = 0; this.popT = 0.24; }
    this.jumpHeld = held; if (!held && !(this.wait > 0)) s.crouch = Math.max(0, s.crouch - dt * 5); if (this.popT > 0) this.popT -= dt; else if (!held && !(this.wait > 0)) this.popK = this.windYaw = this.windPitch = 0;
  }
  /** Seconds to the lip he is riding up, or 9. */
  #lipIn() {
    const s = this.state, v = s.speed; for (const f of this.map.features ?? []) { const dx = s.pos.x - f.x, dz = s.pos.z - f.z, u = dx * f.sx + dz * f.sz; if (u > 0 || u < -f.length || Math.abs(dz * f.sx - dx * f.sz) > f.width / 2) continue; const go = s.vel.x * f.sx + s.vel.z * f.sz; if (go > 0.5 * v && v > 2) return -u / go; } return 9;
  }
  /** Leaves the snow; legs that are still loaded, or were about to spring, do it now. */
  #leave() {
    const s = this.state; if (this.popT <= 0 && s.crouch > 0.25 && (this.jumpHeld || this.wait > 0) && this.assist > 0) { this.popK = lerp(0.45, 1, s.crouch) * Math.min(1, 1.4 * this.assist); this.hv = Math.max(this.hv, 0) + (this.wait > 0 ? 2.5 : 1.7) * this.popK * this.ski.pop; launch(this, true); }
    else { if (this.popT > 0) this.hv = Math.max(this.hv, 0) + 2.2 * this.popK * this.ski.pop * this.assist * Math.max(0, this.popT / 0.24 - 0.35); launch(this, this.popT > 0); } this.wait = 0; this.jumpHeld = false;
  }

  /** Leg spring: travel, muscle tone that follows the steady load with a lag (so a released turn springs the body up), hard limits. */
  #legs(dt, need) {
    const s = this.state, bumpy = this.snow.mogul, turn = Math.abs(s.lean);
    this.cross = damp(this.cross, smoothstep(1.4, 4.5, Math.abs(this.leanV)) * smoothstep(6, 11, s.speed), 18, dt);   // fast transitions: the legs fold and let the body cross over the skis
    let rest = LEG.stand - 0.21 * s.tuck * (1 - s.crouch) - 0.07 * bumpy + 0.05 * smoothstep(0.3, 1, turn) - 0.15 * this.cross - 0.26 * s.crouch - 0.04 * s.brake;
    if (s.push > 0.05) rest -= 0.13 * s.push * Math.sin(Math.min(1, s.pushPhase / 0.6) * Math.PI);
    if (this.poleT < 0.22) rest += 0.07 * (1 - smoothstep(7, 13, s.speed));            // slow turns start with an extension
    this.tone += (clamp(need, 2, 34) - this.tone) * Math.min(1, dt / (need < this.tone ? 0.05 : 0.03));
    let f = this.tone + lerp(80, 46, bumpy) * (rest - this.h) - lerp(16, 9, bumpy) * this.hv;
    if (this.popT > 0) f += (rest - this.h > -0.2 ? 44 : 0) * this.popK * this.ski.pop;
    if (this.h < LEG.min + 0.08) f += 900 * (LEG.min + 0.08 - this.h) - 14 * Math.min(0, this.hv);
    f = clamp(f, 0, this.popT > 0 ? 42 + Math.max(G, need) : 52); this.legF = f; this.hv += (f - need) * dt; this.h += this.hv * dt;
    if (this.h < LEG.min) { this.h = LEG.min; if (this.hv < -1) s.wobble = Math.min(1, s.wobble - this.hv * lerp(0.14, 0.07, this.assist)); this.hv = Math.max(0, this.hv); }
    s.flex = clamp01((LEG.max - this.h) / (LEG.max - LEG.min)); s.load = damp(s.load, f / G, 40, dt);
  }

  /** Pole plant on the inside of the coming turn, as the body crosses over the skis. */
  #poles(dt, want, v) {
    const s = this.state; if (this.poleT < 0.55 || v < 2 || v > 17 || s.tuck > 0.5 || s.brake > 0.5) return;
    if (Math.abs(want) > 1.5 && want * this.lastSide < 0 && Math.abs(s.lean) < 0.4 && want * this.leanV > 0) { const side = Math.sign(want); this.lastSide = side; this.poleT = 0; s.pole.side = side; s.pole.phase = 0; this.bus?.emit('pole', { side }); }
  }

  /** The downhill edge bites when the skis slide sideways and are flattened or reversed brutally. Rare by design. */
  #abuse(dt, beta, side, v) {
    const s = this.state, wrong = v > lerp(9, 15, this.assist) && Math.abs(beta) > lerp(0.6, 0.95, this.assist) && s.edge * beta < -0.12;
    if (v > 19) s.wobble = Math.min(1, s.wobble + dt * smoothstep(19, 34, v) * Math.max(0, Math.abs(beta) - 0.3) * lerp(3.4, 2.3, this.assist));      // skis thrown across at motorway speed shake him; under 70 km/h never
    this.caught = wrong ? this.caught + dt : 0; if (this.caught > lerp(0.12, 0.3, this.assist)) { this.caught = 0; s.wobble = Math.min(1, s.wobble + 0.6 + 0.3 * (1 - this.assist)); }
  }

  /** Derived pose: centre of mass, both skis. */
  settle() {
    const s = this.state, { F, R, N } = this; if (s.crashed || s.airborne) { this.#skisWithBody(); return; }
    const c = Math.cos(s.lean), n = Math.sin(s.lean); s.com.copy(s.pos).addScaledVector(N, this.h * c).addScaledVector(R, this.h * n); s.velCom.copy(s.vel).addScaledVector(N, this.hv * c).addScaledVector(R, this.hv * n);
    const half = Math.max(0.17 + 0.05 * Math.abs(n), 0.035 + 0.92 * Math.sin(s.wedge)) + 0.02 * Math.sin(s.wedge), lead = 0.05 * Math.sign(n) * Math.min(1, Math.abs(n) * 8) + 0.13 * n, bias = clamp(0.5 * Math.tanh(1.5 * this.force / Math.max(3, this.an)), -0.42, 0.42) * (1 - 0.6 * this.snow.powder);
    for (let i = 0; i < 2; i++) {
      const k = s.skis[i], m = i ? 1 : -1; k.pos.copy(s.pos).addScaledVector(R, m * half).addScaledVector(F, m * lead); const flat = s.pos.y - (N.x * (k.pos.x - s.pos.x) + N.z * (k.pos.z - s.pos.z)) / N.y, y = this.map.height(k.pos.x, k.pos.z), hang = smoothstep(0.2, 0.4, flat - y); k.pos.y = lerp(y, flat, hang);      // one ski over a lip or a ledge stays beside the other
      k.load = 0.5 - m * bias; k.contact = this.legF > 0.5 && hang < 0.5; const inner = m * n > 0; k.edge = s.edge * (inner ? 0.94 : 1) - m * s.wedge * 0.5; // the inside ski leads and is a little flatter
      if (s.wedge > 0.01) { V.copy(F).addScaledVector(R, -m * Math.tan(s.wedge)).normalize(); B.crossVectors(V, N); M.makeBasis(B, N, V.negate()); k.quat.setFromRotationMatrix(M); } else k.quat.copy(s.quat);
      k.quat.multiply(Q.setFromAxisAngle(Z, -k.edge));
    }
  }
  #skisWithBody() {
    const s = this.state; for (let i = 0; i < 2; i++) { const k = s.skis[i], m = i ? 1 : -1; k.quat.copy(s.quat); k.pos.set(m * 0.16, 0, 0).applyQuaternion(s.quat).add(s.pos); k.edge = s.edge; k.quat.multiply(Q.setFromAxisAngle(Z, -k.edge)); k.load = 0; k.contact = false; }
  }
}
