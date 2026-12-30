/** Two ski poles: rods with inertia held by a fist, planted in the snow when asked, kept out of the snow and of the legs. */
import * as THREE from 'three';
import { clamp } from '../../../core/math.js';
import { POLE } from './rig.js';

const V = () => new THREE.Vector3(), A = V(), B = V(), D = V(), N = V(), P1 = V(), P2 = V();
const STEP = 1 / 110, DAMP = 0.62;

/** Closest points of the segments p1-q1 and p2-q2: returns the distance, `s` and `t` (0..1) in out, the vector from 2 to 1 in N. */
export function closest(p1, d1, p2, d2, out) {
  const rx = p1.x - p2.x, ry = p1.y - p2.y, rz = p1.z - p2.z, a = d1.dot(d1), e = d2.dot(d2), f = d2.x * rx + d2.y * ry + d2.z * rz, c = d1.x * rx + d1.y * ry + d1.z * rz, b = d1.dot(d2), den = a * e - b * b; let s = den > 1e-9 ? clamp((b * f - c * e) / den, 0, 1) : 0, t = (b * s + f) / e;
  if (t < 0) { t = 0; s = clamp(-c / a, 0, 1); } else if (t > 1) { t = 1; s = clamp((b - c) / a, 0, 1); } out.s = s; out.t = t; N.set(rx + d1.x * s - d2.x * t, ry + d1.y * s - d2.y * t, rz + d1.z * s - d2.z * t); return N.length();
}
const hit = { s: 0, t: 0 };

export class Poles {
  constructor(rig) { this.rig = rig; this.dir = [V(), V()]; this.vel = [V(), V()]; this.last = [V(), V()]; this.lastV = [V(), V()]; this.acc = [V(), V()]; /** Planted tip: point in the snow and how firmly, 0..1. */ this.anchor = [V(), V()]; this.hold = new Float64Array(2); }
  cut(i, d, palm) { this.dir[i].copy(d); this.vel[i].set(0, 0, 0); this.last[i].copy(palm); this.lastV[i].set(0, 0, 0); this.acc[i].set(0, 0, 0); this.hold[i] = 0; }
  /** Swings the rod towards `goal` (unit) with the stiffness w of the wrist; palm: where the fist is now. */
  swing(i, goal, w, palm, dt) {
    const d = this.dir[i], v = this.vel[i], k = 1 / Math.max(dt, 1e-4); A.subVectors(palm, this.last[i]).multiplyScalar(k); this.last[i].copy(palm); B.subVectors(A, this.lastV[i]).multiplyScalar(k); this.lastV[i].copy(A); const m = B.length(); if (m > 30) B.multiplyScalar(30 / m); this.acc[i].lerp(B, 1 - Math.exp(-22 * dt));
    const n = Math.max(1, Math.ceil(dt / STEP)), h = dt / n; for (let j = 0; j < n; j++) { // torque of the fist + inertia of the rod (its middle wants to stay behind)
      A.copy(goal).addScaledVector(d, -goal.dot(d)); const s = Math.acos(clamp(goal.dot(d), -1, 1)), l = A.length(); A.multiplyScalar(l > 1e-5 ? (s / l) * w * w : 0).addScaledVector(this.acc[i], -0.42); A.addScaledVector(d, -A.dot(d)).addScaledVector(v, -2 * DAMP * w); v.addScaledVector(A, h); v.addScaledVector(d, -v.dot(d)); d.addScaledVector(v, h).normalize();
    }
  }
  /** A planted pole points at its hole, whatever the hand does; it keeps that swing when it lets go. */
  plant(i, palm, dt, cut) { const w = this.hold[i]; if (w <= 0.001) return; A.subVectors(this.anchor[i], palm).normalize(); B.copy(this.dir[i]); this.dir[i].lerp(A, w).normalize(); if (!cut && dt > 0) { B.subVectors(this.dir[i], B).multiplyScalar(1 / dt); const l = B.length(); if (l > 9) B.multiplyScalar(9 / l); this.vel[i].lerp(B, w); } }
  /** Tip above the snow, shaft outside the legs. */
  avoid(i, palm, height, up, right, legs) {
    const d = this.dir[i], v = this.vel[i], k = i ? 1 : -1;
    if (legs) for (let pass = 0; pass < 2; pass++) for (let j = 0; j < 2; j++) for (let part = 0; part < 2; part++) {
      const r = this.rig, a = part ? r.knee[j] : r.hip[j], b = part ? r.ankle[j] : r.knee[j], R = part ? 0.105 : 0.125; P1.copy(palm); D.copy(d).multiplyScalar(POLE); P2.subVectors(b, a); let g = closest(P1, D, a, P2, hit); if (g >= R || hit.s < 0.08) continue;
      const out = N.dot(right) * k; if (g < 1e-4 || out < 0) { N.copy(right).multiplyScalar(k); g = out < 0 ? -g * 0.5 : 0; } else N.multiplyScalar(1 / g); d.addScaledVector(N, Math.min(0.5, (R - g) / (hit.s * POLE))).normalize(); const vn = v.dot(N); if (vn < 0) v.addScaledVector(N, -vn);
    }
    if (height && this.hold[i] < 0.5) for (let pass = 0; pass < 3; pass++) { // too steep for the height of the hand: lay it down along its own direction
      const x = palm.x + d.x * POLE, z = palm.z + d.z * POLE, low = height(x, z) + 0.02 - palm.y - d.y * POLE; if (low <= 0.001) break; const dip = Math.max(-0.9, d.dot(up) + low / POLE); A.copy(d).addScaledVector(up, -d.dot(up)).addScaledVector(right, k * 0.05); if (A.lengthSq() < 1e-6) A.copy(right).multiplyScalar(k); A.normalize();
      const c = Math.min(0.9, dip); d.copy(A).multiplyScalar(Math.sqrt(1 - c * c)).addScaledVector(up, c); const vn = v.dot(up); if (vn < 0) v.addScaledVector(up, -vn);
    }
  }
}
