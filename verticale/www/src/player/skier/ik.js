/** Inverse kinematics on the skier's skeleton. World space, no allocation. See docs/SKIER.md for the bone conventions. */
import * as THREE from 'three';
import { clamp, smoothstep } from '../../core/math.js';

const V = () => new THREE.Vector3(), X = V(), Y = V(), Z = V(), H = V(), D = V(), T1 = V(), T2 = V(), T3 = V(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Quaternion();
/** Ankle joint in the boot frame (origin on the sole under the boot centre), as authored in tools/skier/body.py. */
export const ANKLE = new THREE.Vector3(0, 0.12, 0.07);
/** Range of the shin in the boot: the plastic cuff only lets it lean forward (rad). */
export const CUFF = { min: 2 * Math.PI / 180, max: 40 * Math.PI / 180 };

/** Gives `bone` the world orientation q (its parent's matrixWorld must be current). */
export function setWorldQuat(bone, q) { bone.parent.matrixWorld.decompose(T3, P, T2); bone.quaternion.copy(P.invert()).multiply(q); return bone; }
const basis = (x, y, out) => { Z.crossVectors(x, y).normalize(); X.crossVectors(y, Z); M.makeBasis(X, y, Z); return out.setFromRotationMatrix(M); };

/**
 * Where the knee goes: the boot is rigid sideways, so the shin stays in the ski's fore-aft plane and only leans forward by phi; the thigh
 * closes the triangle. out: { phi, gap } gap = distance (m) by which the hip is too far (+) or too close (-) for the bone lengths.
 */
export function solveKnee(hip, ankle, up, fwd, thigh, shin, knee, out, cuff = CUFF) {
  D.subVectors(ankle, hip); const a = 2 * shin * D.dot(up), b = 2 * shin * D.dot(fwd), c = thigh * thigh - D.lengthSq() - shin * shin, r = Math.hypot(a, b) || 1e-9, mid = Math.atan2(b, a), k = Math.acos(clamp(c / r, -1, 1));
  let p = mid + k, q = mid - k; const w = (t) => Math.atan2(Math.sin(t), Math.cos(t)); p = w(p); q = w(q); const best = Math.max(p, q) <= cuff.max + 0.6 ? Math.max(p, q) : Math.min(p, q), phi = clamp(best, cuff.min, cuff.max);
  knee.copy(ankle).addScaledVector(up, shin * Math.cos(phi)).addScaledVector(fwd, shin * Math.sin(phi)); out.phi = phi; out.gap = knee.distanceTo(hip) - thigh; return out;
}

const KNEE = V(), UP = V(), FWD = V(), RIGHT = V(), A = V(), QT = new THREE.Quaternion(), R = { phi: 0, gap: 0 };
/** Glues one leg to a boot. sole: world position of the boot origin, quat: world orientation of the ski. Returns {phi, gap}. */
export function solveLeg(bones, S, sole, quat, dry = false) {
  const thigh = bones[`thigh_${S}`], shin = bones[`shin_${S}`], foot = bones[`foot_${S}`], L1 = -shin.position.y, L2 = -foot.position.y;
  UP.set(0, 1, 0).applyQuaternion(quat); FWD.set(0, 0, -1).applyQuaternion(quat); RIGHT.set(1, 0, 0).applyQuaternion(quat); A.copy(ANKLE).applyQuaternion(quat).add(sole); H.copy(thigh.position).applyMatrix4(thigh.parent.matrixWorld);
  solveKnee(H, A, UP, FWD, L1, L2, KNEE, R); if (dry) return R;
  Y.subVectors(H, KNEE).normalize(); T1.copy(RIGHT).addScaledVector(Y, -RIGHT.dot(Y)).normalize(); setWorldQuat(thigh, basis(T1, Y, QT)); thigh.updateMatrix(); thigh.matrixWorld.multiplyMatrices(thigh.parent.matrixWorld, thigh.matrix);
  T2.setFromMatrixPosition(M.multiplyMatrices(thigh.matrixWorld, M.makeTranslation(shin.position))); Y.subVectors(T2, A).normalize(); T1.copy(RIGHT).addScaledVector(Y, -RIGHT.dot(Y)).normalize(); setWorldQuat(shin, basis(T1, Y, QT)); shin.updateMatrix(); shin.matrixWorld.multiplyMatrices(thigh.matrixWorld, shin.matrix); setWorldQuat(foot, quat); return R;
}

/** Classic two-bone reach for an arm. target: world position of the wrist, pole: world direction the elbow points to. */
export function solveArm(bones, S, target, pole) {
  const a = bones[`upperarm_${S}`], b = bones[`forearm_${S}`], h = bones[`hand_${S}`], L1 = -b.position.y, L2 = -h.position.y; H.copy(a.position).applyMatrix4(a.parent.matrixWorld); D.subVectors(target, H); const d = clamp(D.length(), Math.abs(L1 - L2) + 0.01, L1 + L2 - 0.004); D.normalize();
  const cos = clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1); T1.copy(pole).addScaledVector(D, -pole.dot(D)).normalize(); KNEE.copy(H).addScaledVector(D, L1 * cos).addScaledVector(T1, L1 * Math.sqrt(1 - cos * cos)); A.copy(H).addScaledVector(D, d);
  Y.subVectors(H, KNEE).normalize(); T2.subVectors(KNEE, A).normalize(); X.crossVectors(Y, T2).normalize(); if (X.lengthSq() < 0.5) X.crossVectors(T1, D).normalize(); T1.copy(X); setWorldQuat(a, basis(T1, Y, QT)); a.updateMatrix(); a.matrixWorld.multiplyMatrices(a.parent.matrixWorld, a.matrix); Y.copy(T2); setWorldQuat(b, basis(T1, Y, QT)); b.updateMatrix(); b.matrixWorld.multiplyMatrices(a.matrixWorld, b.matrix);
}

/** Flexion of a joint, radians, forward. */
const hinge = (q) => { const a = Math.atan2(2 * (q.y * q.z + q.x * q.w), 1 - 2 * (q.x * q.x + q.z * q.z)); return a < -1.6 ? a + 2 * Math.PI : a; };
/** How far he is folded up at hips and spine: 0 standing or cruising .. 1 chest near the thighs (tuck, grab, crouch). Weight of the morph target `fold`: the clothes draped a second time, in the tuck. */
export const folded = (b) => smoothstep(1.4, 2.53, (hinge(b.thigh_L.quaternion) + hinge(b.thigh_R.quaternion)) / 2 - hinge(b.spine1.quaternion) - hinge(b.spine2.quaternion) - hinge(b.chest.quaternion));

/** Spreads the roll of the hand over the forearm so that the sleeve does not wring. Call after the hands are posed. */
export function twistForearms(bones) {
  for (const S of ['L', 'R']) { const q = bones[`hand_${S}`].quaternion, n = Math.hypot(q.y, q.w) || 1, a = 2 * Math.atan2(q.y / n, q.w / n); bones[`forearm_twist_${S}`].quaternion.setFromAxisAngle(Y.set(0, 1, 0), clamp(Math.atan2(Math.sin(a), Math.cos(a)), -1.6, 1.6) * 0.5); }
}
