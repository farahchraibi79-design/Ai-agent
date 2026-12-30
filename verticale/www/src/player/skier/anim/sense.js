/**
 * What the body feels: the physics state read once per picture and turned into smooth signals. Works with the bare minimum of a ghost
 * (pos, vel, quat, heading, lean, flex, skis) and survives teleports, replays, slow motion, and the sudden attitudes a physics engine may take.
 */
import * as THREE from 'three';
import { clamp, clamp01, lerp, smoothstep, wrapAngle, DEG } from '../../../core/math.js';
import { Melt, Spring, SpringQ, log, exp } from './springs.js';

const V = () => new THREE.Vector3(), Qn = () => new THREE.Quaternion(), S1 = () => new Spring(), A = V(), B = V(), D = V(), M = new THREE.Matrix4(), Q = Qn(), QC = Qn(), P = Qn(), X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1);
const TALL = 1.02, TRAVEL = 0.52, SHORT = 0.5;                                     // physics: feet to centre of mass (m) from `flex`
const RACE = { slalom: 1, geant: 1, descente: 1 }, HOLD = { slalom: 1.5, geant: 3.2, descente: 4, allmountain: 2.1, freeride: 2.6, freestyle: 2.2 }; // rad/s at which the chest gives up facing the old direction
export const SNOW = 0, AIR = 1, FALL = 2;

export class Sense {
  constructor(ctx) {
    this.ctx = ctx; /** Forget the past at the next update; `cut` is true during a picture that does. */ this.fresh = true; this.cut = true; this.t = 0; this.dt = 1 / 60; this.mode = SNOW;
    /** Where the centre of mass should be; middle of the two skis. */ this.com = V(); this.feet = V();
    /** Frame of the body: x right (R), y up (U: slow snow normal on the ground, attitude of the skis in the air), z back (F forward). */ this.q = Qn(); this.R = V(); this.U = V(); this.F = V();
    this.up = V().set(0, 1, 0); this.upV = V(); this.rawQ = Qn(); this.lastQ = Qn(); this.lastC = V(); this.lastPos = V(); this.jumpQ = new Melt(); this.jumpP = new Melt(); /** Correction of the attitude in the air, about the centre of mass. */ this.tame = Qn(); this.tamed = new SpringQ();
    for (const k of ['leanS', 'leanGap', 'edgeS', 'edgeGap', 'tallS', 'tallGap', 'side', 'fore', 'slow', 'accS', 'loadS', 'speedS', 'crouchS', 'look', 'pitch']) this[k] = S1();
    this.heading = 0; this.dHeading = 0; this.rest = 0; this.still = 0; this.sinceAir = this.sinceLand = 9; this.sinceUp = 99; this.impact = 0; this.sinking = 0; this.yawRate = this.flipRate = 0; this.yaw0 = this.pitch0 = 0; this.landIn = 0; this.popped = false; this.landed = false; this.floor = (x, z) => this.ctx.map.height(x, z);
  }
  /** Height of the snow, or null without a map. */
  get height() { return this.ctx.map?.height ? this.floor : null; }
  #to(S, x, w) { return this.cut ? S.set(x) : S.to(x, w, this.dt); }
  /** Follows a signal of the physics without lag; when it jumps (faster than max per second), the gap melts away. */
  #track(S, gap, x, w, max) { if (this.cut) { gap.set(0); return S.set(x); } gap.x -= S.leap(x, this.dt, max); return S.track(x, w, this.dt) + gap.to(0, 12, this.dt); }

  update(dt, s, lite) {
    this.dt = dt; this.t += dt; const mode = s.crashed ? FALL : s.airborne ? AIR : SNOW, was = this.mode, v = s.vel, speed = (this.speed = s.speed ?? v.length());
    const gone = A.subVectors(s.pos, this.lastPos).length(), cut = (this.cut = this.fresh || gone > 2.6 + speed * dt * 2.5 + (mode !== was ? 1.5 : 0)), change = (this.change = !cut && mode !== was); this.fresh = false; this.lastPos.copy(s.pos); this.mode = mode; // a jump that the speed does not explain is a teleport
    if (cut) { this.jumpQ.clear(); this.jumpP.clear(); this.still = this.rest = 0; this.sinceAir = this.sinceLand = 9; this.sinceUp = 99; this.impact = 0; }
    this.sinceAir += dt; this.sinceLand += dt; this.sinceUp += dt; this.landed = false; if (mode === AIR && was !== AIR) { this.sinceAir = s.airTime ?? 0; this.popped = !cut && this.crouchS.x > 0.12; } if (mode === SNOW && was === AIR && !cut) { this.sinceLand = 0; this.landed = true; this.impact = clamp(this.sinking, 0, 14); } if (was === FALL && mode !== FALL) this.sinceUp = cut ? 99 : 0;

    // ---- numbers
    this.lean = this.#track(this.leanS, this.leanGap, s.lean ?? 0, 38, 11); this.leanV = clamp(this.leanS.v, -9, 9); this.edge = this.#track(this.edgeS, this.edgeGap, s.edge ?? 0, 38, 16); this.h = clamp(this.#track(this.tallS, this.tallGap, TALL - TRAVEL * (s.flex ?? 0.35), mode ? 30 : 42, 6), SHORT, TALL);
    this.load = this.#to(this.loadS, mode === SNOW ? s.load ?? 1 : mode === AIR ? 0 : 1, 16); this.crouch = this.#to(this.crouchS, s.crouch ?? 0, 14); const v0 = this.speedS.x; this.fast = this.#to(this.speedS, speed, 10); this.push = this.#to(this.accS, cut || change ? 0 : clamp((this.fast - v0) / Math.max(dt, 1e-4), -14, 14), 8);
    this.wobble = clamp01(s.wobble ?? 0); this.skid = Math.abs(wrapAngle(s.skid ?? 0)); this.wedge = s.wedge ?? 0; this.ski = s.ski?.id ?? 'allmountain'; this.race = RACE[this.ski] ?? 0; this.still = speed < 0.35 && mode === SNOW ? this.still + dt : 0; this.rest = mode === FALL && speed < 0.7 ? this.rest + dt : 0; if (mode === AIR) this.sinking = Math.max(0, -v.dot(this.up));

    // ---- frame of the body
    if (mode === SNOW) this.#stand(s, was, cut, lite ? 9 : 7.5); else this.#fly(s, was, cut);
    log(QC.copy(Q).invert().premultiply(this.rawQ), A); this.rawQ.copy(Q); if (change && was === FALL) this.jumpQ.clear(); else if (change) { this.jumpQ.clear(); log(QC.copy(Q).invert().premultiply(this.lastQ), this.jumpQ.p); } else if (!cut && A.length() > 13 * dt + 0.05) this.jumpQ.p.add(A);   // attitudes that change in no time melt away
    if (!cut) this.jumpQ.step(mode === AIR ? 6.5 : 10, dt); this.q.copy(Q).premultiply(exp(this.jumpQ.p, QC)); this.lastQ.copy(this.q); this.R.set(1, 0, 0).applyQuaternion(this.q); this.U.set(0, 1, 0).applyQuaternion(this.q); this.F.set(0, 0, -1).applyQuaternion(this.q);

    // ---- centre of mass above the skis; upright legs are never quite straight
    const tall = this.h > 0.86 ? 0.86 + (this.h - 0.86) * 0.55 : this.h; this.feet.addVectors(s.skis[0].pos, s.skis[1].pos).multiplyScalar(0.5); this.lean += this.side.x;
    if (mode === SNOW) this.com.copy(this.feet).addScaledVector(this.U, Math.cos(this.lean) * tall).addScaledVector(this.R, Math.sin(this.lean) * tall).addScaledVector(this.F, Math.sin(this.fore.x) * tall * 0.4); else { this.com.copy(s.com ?? s.pos); if (!s.com) this.com.addScaledVector(this.U, tall); else if (mode === AIR) this.com.addScaledVector(this.U, tall - this.h); }
    if (change) { this.jumpP.clear(); if (was !== FALL) this.jumpP.p.copy(this.lastC).addScaledVector(v, dt).sub(this.com); } if (!cut) this.com.add(this.jumpP.step(mode === FALL ? 20 : 13, dt)); this.lastC.copy(this.com);

    this.#directions(dt, s, v, speed, mode, was, cut, change); this.#spins(dt, s, mode, was, cut);
  }

  /** Skis give the direction, the snow a slow vertical: the trunk does not nod with every bump. */
  #stand(s, was, cut, w) {
    const quat = s.quat, up = this.up, n = s.normal ?? B.set(0, 1, 0).applyQuaternion(quat); if (cut || was === FALL) { up.copy(n); this.upV.set(0, 0, 0); this.side.set(0); this.fore.set(0); }
    else { if (was === AIR) up.copy(this.U); const e = Math.exp(-w * this.dt); for (let i = 0; i < 3; i++) { const g = n.getComponent(i), y = up.getComponent(i) - g, o = this.upV.getComponent(i), j = o + w * y; up.setComponent(i, g + (y + j * this.dt) * e); this.upV.setComponent(i, (o - w * j * this.dt) * e); } up.normalize(); }
    D.set(0, 0, -1).applyQuaternion(quat); D.addScaledVector(up, -D.dot(up)).normalize(); A.crossVectors(D, up); this.#to(this.side, clamp(Math.atan2(n.dot(A), n.dot(up)), -0.7, 0.7), 11); this.#to(this.fore, clamp(Math.atan2(n.dot(D), n.dot(up)), -0.6, 0.6), 9);      // bumps tilt the snow under him: the lean of the physics is measured from there
    M.makeBasis(A, up, D.negate()); Q.setFromRotationMatrix(M);
  }
  /** In the air he turns with the skis. Thrown off a bank they keep to the path of the flight, unless he spins them on purpose. */
  #fly(s, was, cut) {
    const v = s.vel, l = v.length(), a = s.air; Q.copy(s.quat); this.upV.set(0, 0, 0); this.#to(this.side, 0, 9); this.#to(this.fore, 0, 9); if (this.mode !== AIR || was !== AIR) this.tamed.set(this.tame.identity()); if (this.mode !== AIR) return; QC.identity();
    if (l > 3) { // attitude without the tricks, against the perpendicular to the flight
      D.set(0, 1, 0).applyQuaternion(P.copy(s.quat).multiply(QC.setFromAxisAngle(Z, a?.roll ?? 0)).multiply(QC.setFromAxisAngle(X, -(a?.pitch ?? 0)))); B.copy(v).multiplyScalar(1 / l); A.set(0, 1, 0).addScaledVector(B, -B.y).normalize(); const off = Math.acos(clamp(A.dot(D), -1, 1)) - lerp(16, 60, smoothstep(0.5, 0.05, s.landIn ?? 1)) * DEG;
      if (off > 0) QC.setFromAxisAngle(B.crossVectors(D, A).normalize(), off); else QC.identity();
    }
    this.tame.copy(cut ? this.tamed.set(QC) : this.tamed.to(QC, 13, this.dt)); Q.premultiply(this.tame);
  }

  /** Where the skis point, where he goes, the slower direction his chest is loyal to, what comes next. */
  #directions(dt, s, v, speed, mode, was, cut, change) {
    A.set(0, 0, -1).applyQuaternion(s.quat); const vh = Math.sqrt(v.x * v.x + v.z * v.z), skis = A.x * A.x + A.z * A.z < 0.0225 ? s.heading ?? 0 : Math.atan2(A.x, -A.z), old = this.heading, travel = vh > 0.4 ? skis + wrapAngle(Math.atan2(v.x, -v.z) - skis) * smoothstep(1.2, 3.5, speed) : skis; this.dHeading = cut || mode || change ? 0 : wrapAngle(skis - old); this.heading = skis;
    const slow = this.slow; if (cut || (change && was === FALL)) slow.set(travel); slow.to(slow.x + wrapAngle(travel - slow.x), mode === AIR ? 5 : lerp(1.6, HOLD[this.ski] ?? 2.1, smoothstep(2, 9, speed)), dt); /** Directions relative to the skis, + = to their right. */ this.facing = wrapAngle(slow.x - skis); this.travel = wrapAngle(travel - skis);
    this.#to(this.look, clamp((s.curve ?? (Math.tan(this.lean) * 9.8) / Math.max(25, speed * speed)) * speed, -2.4, 2.4), 7); this.#to(this.pitch, vh > 1.5 ? Math.atan2(v.y, vh) : Math.asin(clamp(this.F.y, -0.9, 0.9)) * 0.5, 5);
    /** Phase of the turn: 1 entering .. -1 leaving; seconds before the edges change. */ this.entry = Math.tanh((Math.sign(this.lean) * this.leanV) / 2.2) * smoothstep(0.05, 0.4, Math.abs(this.lean)); this.next = this.lean * this.leanV < 0 && Math.abs(this.leanV) > 0.35 ? (Math.abs(this.lean) - 0.3) / Math.abs(this.leanV) : 9;
  }
  /** Speed of the tricks, rad/s: + = to the right, nose up. */
  #spins(dt, s, mode, was, cut) {
    if (mode !== AIR) { const k = Math.exp(-8 * dt); this.yawRate *= k; this.flipRate *= k; this.landIn = 0; return; } const yaw = s.air?.yaw ?? 0, pitch = s.air?.pitch ?? 0; this.landIn = s.landIn ?? 1;
    if (cut || was !== AIR) this.yawRate = this.flipRate = 0; else { const k = 1 - Math.exp(-14 * dt), i = 1 / Math.max(dt, 1e-4); this.yawRate += (clamp((yaw - this.yaw0) * i, -14, 14) - this.yawRate) * k; this.flipRate += (clamp((pitch - this.pitch0) * i, -14, 14) - this.flipRate) * k; } this.yaw0 = yaw; this.pitch0 = pitch;
  }
}
