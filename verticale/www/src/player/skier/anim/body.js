/**
 * From the skis to the shoulders. The skis are where the physics puts them; the pelvis goes where it must be for the centre of mass of the whole
 * body to be where the physics has it, as far as the legs allow. So the hips move back when the chest goes down and into the turn when it stays upright.
 */
import * as THREE from 'three';
import { DEG, smoothstep } from '../../../core/math.js';
import { ARM, SKI, CX, CY, CZ, PP, PY, PR, TP, TY, TR, CU, CP, SX, SY, SZ, SP, SW, SR } from './channels.js';
import { Melt, Spring, log, exp } from './springs.js';

const V = () => new THREE.Vector3(), Qn = () => new THREE.Quaternion(), two = (f) => [f(), f()], A = V(), B = V(), C = V(), U = V(), W = V(), Q = Qn(), P = Qn(), E = new THREE.Euler();
/** Shares of the mass of a skier and his gear, 85 kg: trunk with head and arms, then for each leg thigh, shank, boot and ski. */
const TRUNK = 0.610, THIGH = 0.0878, SHANK = 0.0408, BOOT = (1 - TRUNK) / 2 - THIGH - SHANK, GAIN = 1 / 0.79;
const PELVIS = 0.125, CHEST = 0.312, HEAD = 0.079, UPPER = 0.0246, FORE = 0.0140, HAND = 0.0088, ALL = PELVIS + CHEST + HEAD + 2 * (UPPER + FORE + HAND);
const KNEES = 17 * DEG, ANKLES = 30 * DEG, FOLD = 108 * DEG, SOLE = 0.166, SLACK = 0.018;        // edge that knees and hips add to the lean, tilt of the snow a boot follows, hip flexion, ankle above the snow, what the shin may lack or have too much
const limit = (x, m) => m * Math.tanh(x / m);
/** Where a ski is laid on the snow: metres behind the boot centre (a ski of 1.77 m), how deep each point may push into soft snow, and the part of z² that is neither height nor slope. */
const AT = [-0.80, -0.52, -0.24, 0.02, 0.27, 0.49, 0.71], GIVE = [0.020, 0.008, 0, 0, 0, 0.005, 0.014], K = AT.length, ZM = AT.reduce((a, z) => a + z, 0) / K, ZZ = AT.reduce((a, z) => a + (z - ZM) ** 2, 0), Z2 = AT.reduce((a, z) => a + z * z, 0) / K, ZB = AT.reduce((a, z) => a + (z - ZM) * z * z, 0) / ZZ;
const ARC = AT.map((z) => z * z - Z2 - ZB * (z - ZM)), AA = ARC.reduce((a, g) => a + g * g, 0), DEEP = new Float64Array(K), BOW = 0.13;

export class Body {
  constructor(rig, bank, fall) {
    this.rig = rig; this.x = bank.x; this.fall = fall; /** What the skis are drawn with, and the boots stand on. */ this.skiPos = two(V); this.skiQuat = two(Qn); this.lastPos = two(V); this.lastQuat = two(Qn); this.rawPos = two(V); this.rawQuat = two(Qn);
    this.meltP = two(() => new Melt()); this.meltQ = two(() => new Melt()); this.tilt = two(() => new Spring()); this.reach = [new Spring(), new Spring(), new Spring()]; this.fold = new Spring(); this.pel = V(); this.free = V(); this.qPel = Qn(); /** Curvature of each ski, 1/m, + = tips up: skier.js bends the model with it. */ this.bow = new Float64Array(2); this.hollow = new Float64Array(2); this.nod = [new Spring(), new Spring()]; this.lift = [new Spring(), new Spring()]; /** Pelvis before its flexion was limited. */ this.qHips = Qn(); this.qChest = Qn(); /** Frame of the arms: turns half as much as the chest (hands stay on their own side), does not nod with it. */ this.qArm = Qn(); /** Centre of mass above the hips, from the hips, body frame. */ this.upper = V(); this.mode = 0; /** Share of the fall in the pose. */ this.w = 0;
  }

  skis(dt, S, s) {
    const x = this.x, height = S.height, ground = S.mode === 0, fresh = S.cut || S.mode !== this.mode, centre = ground ? S.feet : s.com ?? s.pos; this.mode = S.mode;
    for (let i = 0; i < 2; i++) {
      const k = s.skis[i], a = SKI[i], m = i ? 1 : -1, p = this.skiPos[i].copy(k.pos), q = this.skiQuat[i].copy(k.quat), mp = this.meltP[i], mq = this.meltQ[i];
      if (ground) { // a body does not follow everything the ground does under one ski
        const over = (k.edge ?? 0) - (s.lean ?? 0), t = limit(over, KNEES), roll = fresh ? this.tilt[i].set(t) : this.tilt[i].to(t, 24, dt); if (Math.abs(over - roll) > 1e-4) q.multiply(Q.setFromEuler(E.set(0, 0, over - roll)));
        const d = A.subVectors(p, S.feet).dot(S.U), h = limit(d, 0.17); if (Math.abs(d - h) > 0.004) p.addScaledVector(S.U, h - d); A.set(0, 1, 0).applyQuaternion(q); const r = Math.atan2(A.dot(S.R), Math.max(0.05, A.dot(S.U))) - S.lean, l = limit(r, ANKLES); if (Math.abs(r - l) > 1e-3) q.multiply(Q.setFromEuler(E.set(0, 0, r - l)));
      } else if (S.mode === 1 && S.tame.w < 0.99999) { p.sub(centre).applyQuaternion(S.tame).add(centre); q.premultiply(S.tame); }
      // jumps of the physics (a wall, a lip) melt away in a tenth of a second
      B.subVectors(p, centre); if (!fresh) { A.subVectors(this.rawPos[i], B); if (A.length() > (ground ? 8 : 12) * dt + 0.04) mp.p.add(A); if (log(Q.copy(q).invert().premultiply(this.rawQuat[i]), A).length() > 12 * dt + 0.06) mq.p.add(A); } this.rawPos[i].copy(B); this.rawQuat[i].copy(q);
      const out = x[a + SX], up = x[a + SY], back = x[a + SZ]; if (Math.abs(out) + Math.abs(up) + Math.abs(back) > 1e-4) { const y = height && ground ? p.y - height(p.x, p.z) : 0; p.addScaledVector(S.R, m * out).addScaledVector(S.F, -back); if (height && ground) p.y = height(p.x, p.z) + y; p.addScaledVector(S.U, up); }
      if (Math.abs(x[a + SP]) + Math.abs(x[a + SW]) + Math.abs(x[a + SR]) > 1e-4) q.multiply(Q.setFromEuler(E.set(x[a + SP], -m * x[a + SW], -m * x[a + SR], 'YXZ')));
      if (S.cut) { mp.clear(); mq.clear(); } else if (fresh) { mp.clear(); mq.clear(); mp.p.copy(this.lastPos[i]).addScaledVector(s.vel, dt).sub(p); log(Q.copy(q).invert().premultiply(this.lastQuat[i]), mq.p); }
      p.add(mp.step(24, dt)); if (mq.p.lengthSq() + mq.v.lengthSq() > 1e-10) q.premultiply(exp(mq.step(24, dt), Q)); this.#keep(i); this.#lay(i, dt, S, s, ground);
    }
  }
  /**
   * The physics only knows the middle of a ski. Here the whole of it is laid on the real snow: an edged ski bends until its lower edge touches all along (tangent of the edge over
   * the sidecut radius, plus the hollow it lies in), nods with the bump under it, and rises by whatever would be buried, less the bite of the edge. Off the snow it only keeps out of it.
   */
  #lay(i, dt, S, s, ground) {
    const h = S.height, p = this.skiPos[i], q = this.skiQuat[i], ski = this.rig.skier.lod ? null : s.ski, R = ski?.radius ?? 17, w0 = (ski?.waist ?? 82) / 2000, l = (ski?.length ?? 1.77) / 1.77, nod = this.nod[i], lift = this.lift[i], follow = 1 - Math.exp(-26 * dt); if (!h) return;
    const bumps = s.surface?.mogul ?? 0, soft = 1 + 3 * bumps, near = ground || p.y - h(p.x, p.z) < 1.4; let sn = 0, side = 1; A.set(1, 0, 0).applyQuaternion(q); B.set(0, 1, 0).applyQuaternion(q); C.set(0, 0, 1).applyQuaternion(q);
    if (near) { const r = h(p.x + A.x * w0, p.z + A.z * w0) - h(p.x - A.x * w0, p.z - A.z * w0) - 2 * w0 * A.y; side = r > 0 ? 1 : -1; sn = Math.min(0.94, (Math.abs(r) * S.U.y) / (2 * w0)); } const cs = Math.sqrt(1 - sn * sn);
    const want = ground ? Math.max(-0.06, Math.min(BOW, sn / cs / R) + this.hollow[i]) : S.mode === 1 ? -0.010 : 0, bow = (this.bow[i] += (want - this.bow[i]) * (S.cut ? 1 : follow)); let top = -9, mean = 0, tilt = 0, arc = 0;
    if (near) {
      for (let k = 0; k < K; k++) { const z = AT[k] * l, w = side * (w0 + (z * z) / (2 * R)), y = 0.5 * bow * z * z; DEEP[k] = h(p.x + A.x * w + B.x * y + C.x * z, p.z + A.z * w + B.z * y + C.z * z) - p.y - A.y * w - B.y * y - C.y * z; mean += DEEP[k] / K; tilt += (DEEP[k] * (AT[k] - ZM)) / ZZ; }
      if (ground) { for (let k = 0; k < K; k++) arc += ((DEEP[k] - mean - tilt * (AT[k] - ZM)) * ARC[k]) / AA; const g = Math.max(-0.08, Math.min(0.20, this.hollow[i] + (2 * arc) / (l * l * Math.max(0.35, cs)))); this.hollow[i] += (g - this.hollow[i]) * (S.cut ? 1 : follow); } else this.hollow[i] = 0;
    }
    const a = ground ? -limit(tilt / l, 0.34) : 0, turn = S.cut ? nod.set(a) : nod.to(a, 46 - 18 * bumps, dt); if (Math.abs(turn) > 1e-4) q.premultiply(exp(W.set(-C.x, -C.y, -C.z).cross(S.U).normalize().multiplyScalar(turn), Q));
    if (near) for (let k = 0; k < K; k++) top = Math.max(top, DEEP[k] + AT[k] * l * turn - (ground ? GIVE[k] * soft : 0));
    const edge = smoothstep(0.05, 0.28, sn), up = ground ? limit(top - (edge * 0.009 - 0.005) - 0.008 * (s.surface?.powder ?? 0), 0.16 - 0.06 * bumps) : Math.min(0.08, Math.max(0, top + 0.004)); p.y += S.cut ? lift.set(up) : Math.max(lift.to(up, 60 - 25 * bumps, dt), up - 0.005 - 0.045 * bumps);
  }
  #keep(i) { this.lastPos[i].copy(this.skiPos[i]); this.lastQuat[i].copy(this.skiQuat[i]); }

  /** Orientation of a block of the trunk: bends over its own hips, leans across the skis whatever way it faces. */
  #turn(S, pitch, yaw, roll, out) { const c = Math.cos(yaw), n = Math.sin(yaw); return out.copy(S.q).multiply(Q.setFromEuler(E.set(-(pitch + roll * n), -yaw, -roll * c, 'YZX'))); }
  #hips(i) { const h = this.rig.hip[i].copy(this.rig.ot[i]).applyQuaternion(this.qPel).add(this.pel); this.rig.bend(i, this.skiPos[i], this.skiQuat[i]); return h; }

  trunk(dt, S, busy) {
    const { rig, pel, skiPos, x, fall, reach } = this; this.#turn(S, x[PP], x[PY], x[PR], this.qPel); this.#turn(S, x[TP], x[TY], x[TR], this.qChest);
    // ---- balance: move the pelvis until the whole body weighs where it should
    C.copy(S.com).addScaledVector(S.R, x[CX]).addScaledVector(S.U, x[CY]).addScaledVector(S.F, -x[CZ]); U.copy(this.upper).applyQuaternion(S.q); pel.copy(C).addScaledVector(U, -0.6);
    for (let n = 0; n < 4; n++) {
      A.copy(pel).add(U).multiplyScalar(TRUNK); for (let i = 0; i < 2; i++) A.addScaledVector(this.#hips(i), THIGH * 0.567).addScaledVector(rig.knee[i], THIGH * 0.433 + SHANK * 0.567).addScaledVector(rig.ankle[i], SHANK * 0.433).addScaledVector(skiPos[i], BOOT).addScaledVector(S.U, BOOT * 0.05); pel.addScaledVector(A.subVectors(C, A), GAIN);
    }
    // ---- legs end: a soft stop before the knees lock, and none may fold more than the boot allows; what they refuse arrives without a jolt
    this.free.copy(pel); for (let n = 0; n < 8; n++) {
      let worst = 0; for (let i = 0; i < 2; i++) {
        this.#hips(i); if (Math.abs(rig.tight[i]) > 1e-4) { W.copy(rig.pull[i]).multiplyScalar(rig.tight[i] * 0.7); pel.add(W); worst = Math.max(worst, W.length()); }
        const h = this.#hips(i), g = rig.gap[i]; if (Math.abs(g) > 5e-4) { W.subVectors(h, rig.knee[i]).normalize(); pel.addScaledVector(W, -g * 0.7); worst = Math.max(worst, Math.abs(g)); }
      } if (worst < 1e-3) break;
    }
    P.copy(S.q).invert(); W.subVectors(pel, this.free).applyQuaternion(P); for (let c = 0; c < 3; c++) W.setComponent(c, S.cut ? reach[c].set(W.getComponent(c)) : reach[c].to(W.getComponent(c), 42, dt)); pel.copy(this.free).add(W.applyQuaternion(S.q));
    for (let n = 0; n < 4; n++) { let worst = 0; for (let i = 0; i < 2; i++) { const h = this.#hips(i), g = rig.gap[i], over = Math.abs(g) - SLACK; if (over > 0) { W.subVectors(h, rig.knee[i]).normalize(); pel.addScaledVector(W, -Math.sign(g) * over * 0.7); worst = Math.max(worst, over); } } if (worst < 2e-3) break; }      // a bump that comes faster than that: the hips follow at once, legs are not elastic
    // ---- a fall takes over
    this.w = fall.on ? fall.w : 0; if (fall.on) { pel.lerp(A.addVectors(fall.pel, fall.base), this.w); this.qPel.slerp(fall.qPel, this.w); this.qChest.slerp(fall.qChest, this.w); for (let i = 0; i < 2; i++) { skiPos[i].lerp(A.addVectors(fall.skiPos[i], fall.base), fall.wSki); this.skiQuat[i].slerp(fall.skiQuat[i], fall.wSki); this.#keep(i); } }
    // ---- hips flex so far, then the pelvis rolls back and the spine rounds
    let f = 0; this.qHips.copy(this.qPel); P.copy(this.qPel).invert(); for (let i = 0; i < 2; i++) { this.#hips(i); W.subVectors(rig.knee[i], rig.hip[i]).applyQuaternion(P); const a = Math.atan2(-W.z, -W.y); f = Math.max(f, (a > -1 ? a : a + 2 * Math.PI) - FOLD); }
    f = f > 0 ? (f * f) / (f + 0.1) : 0; f = S.cut ? this.fold.set(f) : this.fold.to(f, 24, dt); if (f > 1e-4) this.qPel.multiply(Q.setFromEuler(E.set(Math.min(f, 0.9), 0, 0)));

    rig.trunk(pel, this.qPel, this.qChest); if (this.w > 0 && S.height) { A.set(0, 0.17, -0.04).applyQuaternion(rig.qChest).add(rig.neck); const low = (S.height(A.x, A.z) + 0.13 - A.y) * this.w; if (low > 0) { pel.y += low; for (let i = 0; i < 2; i++) skiPos[i].y += low; rig.trunk(pel, this.qPel, this.qChest); } }      // rolling over his head, he is carried by his helmet
    if (busy.grabW > 0 && busy.grab) this.#legsFirst(busy.grab, busy.grabW); for (let i = 0; i < 2; i++) rig.collar(i, x[ARM[i] + CU], x[ARM[i] + CP]); this.qArm.copy(S.q).multiply(Q.setFromEuler(E.set(0, -x[TY] * (0.55 + 0.35 * smoothstep(0.5, 1.1, Math.abs(x[TY]))), -x[TR] * 0.55 * Math.cos(x[TY]), 'YZX')));
  }

  /** In a grab the legs lead and the skis follow. */
  #legsFirst(g, w) {
    const r = this.rig; for (let i = 0; i < 2; i++) {
      const l = g.legs[i], m = i ? 1 : -1; P.copy(this.qPel).multiply(Q.setFromEuler(E.set(l[0] * DEG, -m * l[2] * DEG, m * l[1] * DEG, 'XYZ'))); A.set(0, -r.L1, 0).applyQuaternion(P).add(r.hip[i]); P.multiply(Q.setFromEuler(E.set(-l[3] * DEG, 0, 0))); A.add(B.set(0, -r.L2, 0).applyQuaternion(P)); P.multiply(Q.setFromEuler(E.set(l[4] * DEG, 0, 0)));
      B.set(0, -SOLE, -0.07).applyQuaternion(P).add(A); this.skiPos[i].lerp(B, w); this.skiQuat[i].slerp(P, w); const gap = r.bend(i, this.skiPos[i], this.skiQuat[i]); this.skiPos[i].addScaledVector(W.subVectors(r.hip[i], r.knee[i]).normalize(), gap); this.#keep(i);
    }
  }

  /** Centre of mass of what is above the hips, for the balance of the next picture. */
  weigh(dt, S) {
    const r = this.rig; A.set(0, 0.05, 0).applyQuaternion(this.qPel).add(r.pel).multiplyScalar(PELVIS); A.addScaledVector(B.set(0, 0.12, 0.02).applyQuaternion(r.qChest).add(r.chest), CHEST); A.addScaledVector(B.set(0, 0.09, -0.01).applyQuaternion(r.qHead).add(r.head), HEAD);
    for (let i = 0; i < 2; i++) A.addScaledVector(r.shoulder[i], UPPER * 0.56).addScaledVector(r.elbow[i], UPPER * 0.44 + FORE * 0.57).addScaledVector(r.wrist[i], FORE * 0.43 + HAND);
    A.multiplyScalar(1 / ALL).sub(r.pel).applyQuaternion(P.copy(S.q).invert()); if (S.cut) this.upper.copy(A); else this.upper.lerp(A, 1 - Math.exp(-16 * dt));
  }
}
