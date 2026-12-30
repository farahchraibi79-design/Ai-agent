/**
 * Critically damped springs integrated exactly: the same curve at 20, 60 or 240 pictures a second, never unstable, no allocation.
 * `cut` = true puts everything on its target (first picture, teleport).
 */
import * as THREE from 'three';

/** Bank of n scalar springs: `t` targets, `w` stiffness (rad/s), `x` values, `v` speeds. */
export class Bank {
  constructor(n) { this.n = n; this.x = new Float64Array(n); this.v = new Float64Array(n); this.t = new Float64Array(n); this.w = new Float64Array(n).fill(10); this.k = new Float64Array(n).fill(1); }
  /** `k` multiplies the stiffness for this step (quick gestures). */
  step(dt, cut) {
    const { n, x, v, t, w, k } = this; if (cut) { for (let i = 0; i < n; i++) { x[i] = t[i]; v[i] = 0; } return; }
    for (let i = 0; i < n; i++) { const o = w[i] * k[i], y = x[i] - t[i], j = v[i] + o * y, e = Math.exp(-o * dt); x[i] = t[i] + (y + j * dt) * e; v[i] = (v[i] - o * j * dt) * e; }
  }
}
/** One scalar. `to` follows with a lag; `track` also knows the speed of its target and has none on a ramp. */
export class Spring {
  constructor(x = 0) { this.x = x; this.v = 0; this.p = x; }
  set(x) { this.x = this.p = x; this.v = 0; return x; }
  to(t, w, dt) { const y = this.x - t, j = this.v + w * y, e = Math.exp(-w * dt); this.x = t + (y + j * dt) * e; this.v = (this.v - w * j * dt) * e; this.p = t; return this.x; }
  /** Tells `track` that the target has jumped by j, not moved: returns j when it did (faster than `max`), and x jumps with it. */
  leap(t, dt, max) { const j = t - this.p; if (Math.abs(j) <= max * dt + 0.01) return 0; this.p += j; this.x += j; return j; }
  track(t, w, dt) { if (dt <= 0) return this.x; const u = (t - this.p) / dt, y = this.x - this.p, v = this.v - u, j = v + w * y, e = Math.exp(-w * dt); this.x = t + (y + j * dt) * e; this.v = u + (v - w * j * dt) * e; this.p = t; return this.x; }
}
/** Leftover of a jump of the target (vector): `add` the step, it melts away without a corner. */
export class Melt {
  constructor() { this.p = new THREE.Vector3(); this.v = new THREE.Vector3(); }
  clear() { this.p.set(0, 0, 0); this.v.set(0, 0, 0); }
  /** Follows a vector instead of melting. */
  to(t, w, dt) { this.p.sub(t); this.step(w, dt); return this.p.add(t); }
  step(w, dt) { const e = Math.exp(-w * dt), { p, v } = this; for (let i = 0; i < 3; i++) { const y = p.getComponent(i), j = v.getComponent(i) + w * y; p.setComponent(i, (y + j * dt) * e); v.setComponent(i, (v.getComponent(i) - w * j * dt) * e); } return p; }
}

/** Rotation vector of q (shortest way), and back. */
export function log(q, out) { const s = q.w < 0 ? -1 : 1, n = Math.sqrt(q.x * q.x + q.y * q.y + q.z * q.z), k = n < 1e-7 ? 2 * s : (2 * Math.atan2(n, q.w * s) * s) / n; return out.set(q.x * k, q.y * k, q.z * k); }
export function exp(v, out) { const a = v.length(), k = a < 1e-7 ? 0.5 : Math.sin(a / 2) / a; return out.set(v.x * k, v.y * k, v.z * k, Math.cos(a / 2)); }

const Q = new THREE.Quaternion(), Y = new THREE.Vector3(), J = new THREE.Vector3();
/** Orientation spring. */
export class SpringQ {
  constructor() { this.q = new THREE.Quaternion(); this.v = new THREE.Vector3(); }
  set(q) { this.q.copy(q); this.v.set(0, 0, 0); return this.q; }
  to(t, w, dt) { log(Q.copy(t).invert().premultiply(this.q), Y); const e = Math.exp(-w * dt); J.copy(this.v).addScaledVector(Y, w); Y.addScaledVector(J, dt).multiplyScalar(e); this.v.addScaledVector(J, -w * dt).multiplyScalar(e); this.q.copy(t).premultiply(exp(Y, Q)).normalize(); return this.q; }
}
