/**
 * Skeleton solver in world space: spine and neck share a rotation within the range of real joints, arms reach a wrist, hands turn to hold a
 * pole direction, legs close on the boots. Quaternions only, nothing allocated; `write()` hands the result to the bones.
 */
import * as THREE from 'three';
import { clamp, DEG } from '../../../core/math.js';
import { ANKLE, CUFF } from '../ik.js';
import { Spring, log, exp } from './springs.js';

const V = () => new THREE.Vector3(), Qn = () => new THREE.Quaternion(), two = (f) => [f(), f()], pair = () => new Float64Array(2);
const A = V(), B = V(), X = V(), Y = V(), Z = V(), H = V(), K = V(), Q = Qn(), P = Qn(), M = new THREE.Matrix4(), E = new THREE.Euler();
export const GRIP = [new THREE.Vector3(0.030, -0.078, -0.004), new THREE.Vector3(-0.030, -0.078, -0.004)], POLE = 1.128;                      // palm in the hand frame, palm to tip
const TILT = 24 * DEG, SHAFT = new THREE.Vector3(0, Math.sin(TILT), Math.cos(TILT)), REST = Math.PI / 2 - TILT, SLIP = 11 * DEG, PLANTED = 9 * DEG, TWIST = 15;               // direction of the shaft in the fist, its angle to the forearm, how far it may lean in the closed fingers, and more while the tip is held by the snow; rad/s: how fast a leg may roll about itself
const SPINE = { x0: -22 * DEG, x1: 8 * DEG, y: 14 * DEG, z: 12 * DEG }, NECK = { x0: -20 * DEG, x1: 35 * DEG, y: 35 * DEG, z: 20 * DEG };

/** Clamp with a soft shoulder of width m. */
export const soft = (x, a, b, m) => { if (x > b - m) return b - m + m * Math.tanh((x - b + m) / m); if (x < a + m) return a + m + m * Math.tanh((x - a - m) / m); return x; };
const basis = (x, y, out) => { Z.crossVectors(x, y).normalize(); X.crossVectors(y, Z); M.makeBasis(X, y, Z); return out.setFromRotationMatrix(M); };

export class Rig {
  constructor(skier) {
    const b = (this.b = skier.bones), p = (n) => b[n].position.clone(), S = ['L', 'R']; this.skier = skier; this.o1 = p('spine1'); this.o2 = p('spine2'); this.o3 = p('chest'); this.o4 = p('neck'); this.o5 = p('head');
    this.oc = S.map((s) => p(`clavicle_${s}`)); this.oa = S.map((s) => p(`upperarm_${s}`)); this.ot = S.map((s) => p(`thigh_${s}`)); this.A1 = -p('forearm_R').y; this.A2 = -p('hand_R').y; this.L1 = -p('shin_R').y; this.L2 = -p('foot_R').y;
    this.names = S.map((s) => ({ cl: b[`clavicle_${s}`], ua: b[`upperarm_${s}`], fa: b[`forearm_${s}`], tw: b[`forearm_twist_${s}`], ha: b[`hand_${s}`], th: b[`thigh_${s}`], sh: b[`shin_${s}`], fo: b[`foot_${s}`] }));
    // world pose
    this.pel = V(); this.qPel = Qn(); this.chest = V(); this.qChest = Qn(); this.neck = V(); this.head = V(); this.qHead = Qn(); this.qs = Qn(); this.qn = Qn(); this.qh = Qn(); this.qNeck = Qn();
    this.qCl = two(Qn); this.shoulder = two(V); this.elbow = two(V); this.wrist = two(V); this.palm = two(V); this.qUa = two(Qn); this.qFa = two(Qn); this.qHa = two(Qn); this.qPole = two(Qn); this.tip = two(V); this.shaft = two(V); this.tau = [new Spring(), new Spring()]; this.dev = [new Spring(), new Spring()];
    this.bow = two(V); this.bowV = pair(); /** Turn of the body frame since the last picture. */ this.moved = Qn(); this.hip = two(V); this.knee = two(V); this.ankle = two(V); this.qTh = two(Qn); this.qSh = two(Qn); this.qFo = two(Qn); this.stretch = pair(); this.shin = pair(); this.phi = pair(); this.axis = [V(), V(), V(), V()]; /** Per leg: distance missing at the hip; share of a nearly straight (+) or crushed (-) leg to give back along `pull`. */ this.gap = pair(); this.tight = pair(); this.pull = two(V); this.cut = true; this.dt = 0;
  }
  /** Pelvis and wanted chest; the spine takes what it can. */
  trunk(pel, qPel, qChest) {
    this.pel.copy(pel); this.qPel.copy(qPel); const r = log(Q.copy(qPel).invert().multiply(qChest), A).multiplyScalar(1 / 3); r.set(soft(r.x, SPINE.x0, SPINE.x1, 0.06), soft(r.y, -SPINE.y, SPINE.y, 0.05), soft(r.z, -SPINE.z, SPINE.z, 0.05)); exp(r, this.qs);
    this.chest.copy(this.o1).applyQuaternion(Q.copy(qPel)).add(pel); Q.multiply(this.qs); this.chest.add(A.copy(this.o2).applyQuaternion(Q)); Q.multiply(this.qs); this.chest.add(A.copy(this.o3).applyQuaternion(Q)); this.qChest.copy(Q.multiply(this.qs)); this.neck.copy(this.o4).applyQuaternion(this.qChest).add(this.chest);
    for (let i = 0; i < 2; i++) this.hip[i].copy(this.ot[i]).applyQuaternion(qPel).add(pel);
  }
  look(q) {
    const r = log(Q.copy(this.qChest).invert().multiply(q), A), n = NECK; r.set(soft(r.x, n.x0 / 0.55, n.x1 / 0.55, 0.15), soft(r.y, -n.y / 0.55, n.y / 0.55, 0.2), soft(r.z, -n.z / 0.55, n.z / 0.55, 0.12)); exp(B.copy(r).multiplyScalar(0.45), this.qn); exp(B.copy(r).multiplyScalar(0.55), this.qh);
    this.qNeck.copy(this.qChest).multiply(this.qn); this.head.copy(this.o5).applyQuaternion(this.qNeck).add(this.neck); this.qHead.copy(this.qNeck).multiply(this.qh);
  }
  collar(i, up, fwd) { const k = i ? 1 : -1; this.qCl[i].setFromEuler(E.set(0, k * soft(fwd, -15 * DEG, 25 * DEG, 0.08), k * soft(up, -5 * DEG, 30 * DEG, 0.05), 'XYZ')); this.shoulder[i].copy(this.oa[i]).applyQuaternion(this.qCl[i]).add(this.oc[i]).applyQuaternion(this.qChest).add(this.chest); }
  /** Two-bone reach. hint: world direction the elbow points to; it swings round the arm instead of flipping. firm 0..1: follows closely (falls), as far as the direction means something. */
  arm(i, wrist, hint, firm = -1) {
    const { A1, A2 } = this, S = this.shoulder[i], W = this.wrist[i], el = this.elbow[i]; A.subVectors(wrist, S); let d = A.length(); const u = A.multiplyScalar(1 / Math.max(d, 1e-5)); d = soft(d, 0.15, A1 + A2 - 0.003, 0.012);
    const c = (A1 * A1 + d * d - A2 * A2) / (2 * A1 * d), e = this.bow[i], w = this.bowV; B.copy(hint).addScaledVector(u, -hint.dot(u)); const sure = Math.min(1, B.length() / Math.max(1e-4, hint.length()) * 1.6); B.normalize();
    if (this.cut) { e.copy(B); w[i] = 0; } else { e.applyQuaternion(this.moved).addScaledVector(u, -e.dot(u)).normalize(); const a = Math.atan2(X.crossVectors(e, B).dot(u), e.dot(B)), o = firm < 0 ? 6 + 16 * sure : 3 + 40 * firm, j = w[i] - o * a, m = Math.exp(-o * this.dt), x = a + (j * this.dt - a) * m; w[i] = (w[i] - o * j * this.dt) * m; e.applyAxisAngle(u, x); B.copy(e); } el.copy(S).addScaledVector(u, A1 * c).addScaledVector(B, A1 * Math.sqrt(Math.max(0, 1 - c * c))); W.copy(S).addScaledVector(u, d);
    K.crossVectors(B, u); Y.subVectors(S, el).normalize(); basis(K, Y, this.qUa[i]); Y.subVectors(el, W).normalize(); basis(K, Y, this.qFa[i]);
  }
  /** Turns the hand (forearm roll, then wrist) so that the shaft points along d; the rest slips in the fist. d is corrected when it is out of reach. loose 0..1: the pole hangs from its strap. */
  grasp(i, d, loose = 0, held = 0, height = null) {
    const q = this.qFa[i]; X.set(1, 0, 0).applyQuaternion(q); Y.set(0, 1, 0).applyQuaternion(q); Z.set(0, 0, 1).applyQuaternion(q); const x = d.dot(X), y = d.dot(Y), z = d.dot(Z);
    const T = this.tau[i], S = this.dev[i], t = soft(Math.atan2(x, z + 0.28 * (1 - Math.min(1, x * x + Math.max(0, z) ** 2))), -78 * DEG, 78 * DEG, 0.2) * (z < -0.4 ? Math.max(0, 1 + (z + 0.4) * 2.5) : 1), a = soft(Math.acos(clamp(y, -1, 1)) - REST, -48 * DEG, 48 * DEG, 0.2); if (this.cut) { T.set(t); S.set(a); } else { T.to(t, 26, this.dt); S.to(a, 32, this.dt); }
    const h = this.qHa[i].copy(q).multiply(Q.setFromEuler(E.set(0, T.x, 0))).multiply(Q.setFromEuler(E.set(S.x, 0, 0))); B.copy(SHAFT).applyQuaternion(h); const s = Math.acos(clamp(B.dot(d), -1, 1)); const slip = SLIP + PLANTED * held + loose * 2; this.palm[i].copy(GRIP[i]).applyQuaternion(h).add(this.wrist[i]);
    if (s > slip) { const p = this.palm[i]; Y.copy(d).lerp(B, 1 - slip / s).normalize(); if (height && Y.y < d.y) { const low = height(p.x + Y.x * POLE, p.z + Y.z * POLE) - p.y - Y.y * POLE; if (low > 0) Y.lerp(d, Math.min(1, low / ((d.y - Y.y) * POLE + 0.01))).normalize(); } d.copy(Y); }      // the tip stays out of the snow, whatever the fingers say
    Q.setFromUnitVectors(B, d); this.qPole[i].copy(h).multiply(this.skier.grip[i]).premultiply(Q); this.shaft[i].copy(d); this.tip[i].copy(this.palm[i]).addScaledVector(d, POLE);
  }
  /** Knee of a leg whose boot stands on a ski: the shin stays in the plane of the ski. Returns the distance missing at the hip (+ = too far). */
  bend(i, ski, quat) {
    const { L1, L2 } = this, hip = this.hip[i], a = this.ankle[i].copy(ANKLE).applyQuaternion(quat).add(ski); Y.set(0, 1, 0).applyQuaternion(quat); a.addScaledVector(Y, 0.046); Z.set(0, 0, -1).applyQuaternion(quat); A.subVectors(hip, a);
    const u = A.dot(Y), f = A.dot(Z), r = Math.sqrt(u * u + f * f) || 1e-6, c = (A.lengthSq() + L2 * L2 - L1 * L1) / (2 * L2 * r), phi = clamp(Math.atan2(f, u) + Math.acos(clamp(c, -1, 1)), CUFF.min, CUFF.max); this.phi[i] = phi;
    const l = A.dot(X.crossVectors(Y, Z)), long = Math.sqrt(Math.max(0.04, L1 * L1 - l * l)) + L2, over = r / long - 0.960, short = 0.43 - r; this.tight[i] = over > 0 ? ((over * over) / (over + 0.014)) * long / r : short > 0 ? -(short * short) / (short + 0.03) / r : 0; this.pull[i].copy(Y).multiplyScalar(-u).addScaledVector(Z, -f);   // nearly straight: how much of the leg to give back, along it; negative when he sits on his heels
    this.knee[i].copy(a).addScaledVector(Y, L2 * Math.cos(phi)).addScaledVector(Z, L2 * Math.sin(phi)); return (this.gap[i] = this.knee[i].distanceTo(hip) - L1);
  }
  /** Axis of the knee: across the ski, seen from the bone y; when the two line up (falls) the last one is kept, and it never turns over from one picture to the next. Result in A. */
  #hinge(last, R, y) {
    A.copy(R).addScaledVector(y, -R.dot(y)); const l = A.length(), w = this.cut ? 1 : Math.min(1, l / 0.4); A.multiplyScalar(w / Math.max(l, 1e-6)).addScaledVector(last, 1 - w).addScaledVector(y, -A.dot(y)).normalize();
    if (!this.cut && this.dt > 0) { K.copy(last).addScaledVector(y, -last.dot(y)); const m = K.length(); if (m > 0.05) { K.multiplyScalar(1 / m); const a = Math.atan2(B.crossVectors(K, A).dot(y), K.dot(A)), top = TWIST * this.dt; if (Math.abs(a) > top) A.copy(K).applyAxisAngle(y, a < 0 ? -top : top); } } last.copy(A);
  }
  leg(i, ski, quat) {
    const g = clamp(this.bend(i, ski, quat), -0.03, 0.03), hip = this.hip[i], k = this.knee[i], R = H.set(1, 0, 0).applyQuaternion(quat); this.stretch[i] = g; Y.subVectors(hip, k).normalize(); this.#hinge(this.axis[i], R, Y); basis(A, Y, this.qTh[i]); // the shin starts where the thigh really ends, so the boot is always on its ski
    B.copy(hip).addScaledVector(Y, -this.L1 - g); Y.subVectors(B, this.ankle[i]); this.shin[i] = Y.length(); Y.normalize(); this.#hinge(this.axis[i + 2], R, Y); basis(A, Y, this.qSh[i]); this.qFo[i].copy(quat);
  }
  write() {
    const b = this.b; b.pelvis.position.copy(this.pel); b.pelvis.quaternion.copy(this.qPel); b.spine1.quaternion.copy(this.qs); b.spine2.quaternion.copy(this.qs); b.chest.quaternion.copy(this.qs); b.neck.quaternion.copy(this.qn); b.head.quaternion.copy(this.qh);
    for (let i = 0; i < 2; i++) {
      const n = this.names[i]; n.cl.quaternion.copy(this.qCl[i]); Q.copy(this.qChest).multiply(this.qCl[i]); n.ua.quaternion.copy(Q.invert()).multiply(this.qUa[i]); n.fa.quaternion.copy(Q.copy(this.qUa[i]).invert()).multiply(this.qFa[i]); n.ha.quaternion.copy(Q.copy(this.qFa[i]).invert()).multiply(this.qHa[i]); n.tw.quaternion.setFromAxisAngle(A.set(0, 1, 0), this.tau[i].x * 0.5);
      n.th.quaternion.copy(P.copy(this.qPel).invert()).multiply(this.qTh[i]); n.sh.quaternion.copy(P.copy(this.qTh[i]).invert()).multiply(this.qSh[i]); n.sh.position.y = -this.L1 - this.stretch[i]; n.fo.position.y = -this.shin[i]; n.fo.quaternion.copy(P.copy(this.qSh[i]).invert()).multiply(this.qFo[i]);
      const p = this.skier.poles[i]; p.quaternion.copy(P.copy(this.qHa[i]).invert()).multiply(this.qPole[i]);
    }
  }
}
