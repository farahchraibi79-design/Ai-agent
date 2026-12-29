/**
 * Procedural stance from the physics state: athletic flexed position, inclination and angulation in turns, tuck, legs glued to the skis,
 * arms carrying the poles. Kept simple on purpose: an animator can replace `Pose` and drive the same bones (docs/SKIER.md).
 */
import * as THREE from 'three';
import { clamp, damp, lerp, smoothstep, DEG } from '../../core/math.js';
import { ANKLE, solveLeg, setWorldQuat, twistForearms } from './ik.js';

export const STAND = 0.046;   // boot sole above the ski base
const V = () => new THREE.Vector3(), A = V(), B = V(), UP = V(), RIGHT = V(), BACK = V(), S0 = [V(), V()], Q = new THREE.Quaternion(), E = new THREE.Euler(), M = new THREE.Matrix4(), WHITE = V(), P0 = new THREE.Quaternion();
/** Joint angles in degrees [x, y, z]; z and y are for the right side and mirrored on the left. x > 0 lifts a limb forward. */
const STANCE = { spine1: [-6, 0, 0], spine2: [-6, 0, 0], chest: [-6, 0, 0], neck: [6, 0, 0], clavicle: [0, 6, 0], upperarm: [60, 0, 28], forearm: [80, 0, -8], hand: [-6, 0, 0] };
const TUCK = { spine1: [-10, 0, 0], spine2: [-10, 0, 0], chest: [-8, 0, 0], neck: [16, 0, 0], clavicle: [0, 16, 0], upperarm: [126, 0, 14], forearm: [86, 0, -30], hand: [-14, 0, 0] };
const AIR = { spine1: [-8, 0, 0], spine2: [-7, 0, 0], chest: [-6, 0, 0], neck: [8, 0, 0], clavicle: [0, 4, 0], upperarm: [46, 0, 48], forearm: [70, 0, -4], hand: [-4, 0, 0] };
const euler = (out, a, k) => out.setFromEuler(E.set(a[0] * DEG, a[1] * DEG * k, a[2] * DEG * k, 'XYZ')), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion();

export class Pose {
  constructor(skier) { this.k = skier; this.flex = 0.35; this.tuck = 0; this.edge = 0; this.lean = 0; this.air = 0; this.t = 0; this.first = true; }
  joint(name, tuck, air) {
    const { bones } = this.k; for (const [side, k] of [['', 1], ['_R', 1], ['_L', -1]]) { const b = bones[name + side]; if (!b) continue; euler(q1, STANCE[name], k); if (tuck > 0.001) q1.slerp(euler(q2, TUCK[name], k), tuck); if (air > 0.001) q1.slerp(euler(q2, AIR[name], k), air); b.quaternion.copy(q1); }
  }
  update(dt, s) {
    const k = this.k, b = k.bones, r = this.first ? 1e6 : 1; this.first = false; this.t += dt;
    this.flex = damp(this.flex, s.flex ?? 0.35, 14 * r, dt || 1); this.tuck = damp(this.tuck, s.tuck ?? 0, 7 * r, dt || 1); this.edge = damp(this.edge, s.edge ?? 0, 16 * r, dt || 1); this.lean = damp(this.lean, s.lean ?? 0, 16 * r, dt || 1); this.air = damp(this.air, s.airborne ? 1 : 0, 6 * r, dt || 1);
    const { edge, lean, air } = this, tuck = smoothstep(0, 1, this.tuck) * (1 - air), flex = clamp(this.flex, 0, 1);
    // skis: exactly where the physics puts them
    for (let i = 0; i < 2; i++) { const ski = k.skis[i], p = s.skis[i]; ski.position.copy(p.pos); ski.quaternion.copy(p.quat); S0[i].set(0, STAND, 0).applyQuaternion(p.quat).add(p.pos); ski.updateMatrix(); }
    // pelvis: inside the turn, over the boots, lower with flexion
    UP.set(0, 1, 0).applyQuaternion(s.quat); RIGHT.set(1, 0, 0).applyQuaternion(s.quat); BACK.set(0, 0, 1).applyQuaternion(s.quat);
    const inc = lean + 0.22 * (edge - lean), h = lerp(lerp(0.99, 0.70, flex), 0.60, tuck) - 0.05 * air, z = lerp(lerp(0.09, 0.27, flex), 0.36, tuck), pel = b.pelvis;
    A.addVectors(S0[0], S0[1]).multiplyScalar(0.5).addScaledVector(UP, Math.cos(inc) * h).addScaledVector(RIGHT, Math.sin(inc) * h).addScaledVector(BACK, z);
    const roll = -inc * 0.55, trunk = inc * 0.42; Q.copy(s.quat).multiply(q1.setFromEuler(E.set(-(lerp(20, 45, tuck) + 6 * flex) * DEG, edge * 0.20, roll, 'YZX')));
    for (const n of Object.keys(STANCE)) this.joint(n, tuck, air);
    for (const n of ['spine1', 'spine2', 'chest']) b[n].quaternion.multiply(q1.setFromEuler(E.set(0, 0, trunk / 3, 'XYZ'))); // shoulders level: angulation
    k.body.position.set(0, 0, 0); k.body.quaternion.identity(); k.body.updateMatrixWorld(); setPelvis(pel, A, Q);
    for (let n = 0; n < 3; n++) { // keep both hips within reach of the boots
      let gap = 0, m = 0; for (let i = 0; i < 2; i++) { const g = solveLeg(b, i ? 'R' : 'L', S0[i], s.skis[i].quat, true).gap; if (Math.abs(g) > Math.abs(gap)) { gap = g; m = i; } } if (Math.abs(gap) < 0.002) break;
      B.copy(ANKLE).applyQuaternion(s.skis[m].quat).add(S0[m]); WHITE.setFromMatrixPosition(b[m ? 'thigh_R' : 'thigh_L'].matrixWorld).sub(B).normalize(); A.addScaledVector(WHITE, -gap * 0.9); setPelvis(pel, A, Q);
    }
    for (let i = 0; i < 2; i++) solveLeg(b, i ? 'R' : 'L', S0[i], s.skis[i].quat);
    this.head(s, tuck); this.arms(s, flex, tuck, air); this.poles(s, tuck); twistForearms(b);
  }
  /** Hands stay up and in front when the body gets lower or leans in. */
  arms(s, flex, tuck, air) {
    const b = this.k.bones, free = (1 - tuck) * (1 - air), up = (16 * flex + 12 * Math.abs(this.lean)) * free * DEG; b.chest.updateWorldMatrix(true, false);
    for (const S of ['L', 'R']) {
      const arm = b[`upperarm_${S}`], hand = b[`hand_${S}`]; arm.quaternion.premultiply(q1.setFromAxisAngle(B.set(1, 0, 0), up)); b[`forearm_${S}`].quaternion.multiply(q1.setFromAxisAngle(B, -up * 0.25));
      hand.updateWorldMatrix(true, false); const low = 0.84 - A.setFromMatrixPosition(hand.matrixWorld).sub(s.pos).dot(UP.set(0, 1, 0).applyQuaternion(s.quat)); if (low > 0) arm.quaternion.premultiply(q1.setFromAxisAngle(B, Math.min(low * 1.9, 0.8) * free));
    }
  }
  /** Eyes on the line ahead, horizon almost level. */
  head(s, tuck) {
    const b = this.k.bones; b.pelvis.updateWorldMatrix(false, false); let o = b.neck; o.updateWorldMatrix(true, false); const v = s.speed > 2 ? A.copy(s.vel).normalize() : A.set(0, 0, -1).applyQuaternion(s.quat); B.set(1, 0, 0).applyQuaternion(s.quat); v.addScaledVector(B, clamp(this.edge, -1, 1) * 0.30).normalize(); v.y = Math.max(v.y, -0.55) + 0.06;
    B.set(0, 1, 0).applyQuaternion(s.quat).lerp(WHITE.set(0, 1, 0), 0.75).normalize(); M.lookAt(WHITE.set(0, 0, 0), v, B); Q.setFromRotationMatrix(M); const h = b.head; h.parent.matrixWorld.decompose(WHITE, q1, B); q1.invert().multiply(Q); const max = 52 * DEG, a = 2 * Math.acos(clamp(Math.abs(q1.w), 0, 1)); if (a > max) q1.slerp(q2.identity(), 1 - max / a); h.quaternion.copy(q1);
  }
  /** The tip has to clear the snow behind the skier: the wrist takes the first part of the swing, the fist lets the rest slip. */
  poles(s, tuck) {
    B.set(0, 1, 0).applyQuaternion(s.quat); BACK.set(0, 0, 1).applyQuaternion(s.quat); RIGHT.set(1, 0, 0).applyQuaternion(s.quat);
    for (let i = 0; i < 2; i++) {
      const hand = this.k.bones[i ? 'hand_R' : 'hand_L'], p = this.k.poles[i]; hand.updateWorldMatrix(true, false); A.copy(p.position).applyMatrix4(hand.matrixWorld); const height = A.sub(s.pos).dot(B) - 0.03; hand.matrixWorld.decompose(WHITE, q1, A); q2.copy(q1).multiply(this.k.grip[i]); A.set(0, -1, 0).applyQuaternion(q2);
      const need = Math.max(Math.acos(clamp(height / 1.12, 0.12, 1)), tuck * 78 * DEG, 18 * DEG), have = A.dot(BACK) < 0 ? 0 : Math.acos(clamp(-A.dot(B), -1, 1)); p.quaternion.copy(this.k.grip[i]); if (need <= have) continue;
      UP.copy(B).multiplyScalar(-Math.cos(need)).addScaledVector(BACK, Math.sin(need)).addScaledVector(RIGHT, A.dot(RIGHT) * 0.6).normalize(); Q.setFromUnitVectors(A, UP); const turn = 2 * Math.acos(clamp(Math.abs(Q.w), 0, 1)), share = Math.min(1, (34 * DEG) / Math.max(turn, 1e-3)) * (turn > 34 * DEG ? 1 : 0.8);
      const pole = Q.multiply(q2), wrist = q2.copy(Q).multiply(P0.copy(this.k.grip[i]).invert()); q1.slerp(wrist, share); setWorldQuat(hand, q1); hand.updateMatrixWorld(true); p.quaternion.copy(q1.invert()).multiply(pole);
    }
  }
}
function setPelvis(p, pos, q) { p.position.copy(pos); p.quaternion.copy(q); p.updateMatrix(); p.matrixWorld.multiplyMatrices(p.parent.matrixWorld, p.matrix); for (const c of p.children) if (c.isBone) { c.updateMatrix(); c.matrixWorld.multiplyMatrices(p.matrixWorld, c.matrix); } }
export { setWorldQuat };
