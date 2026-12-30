/** Arms, hands and poles: a loose arm with inertia, gestures that must reach something real (ski edge, goggles, gate, hole in the snow), then the pole the fist holds. */
import * as THREE from 'three';
import { clamp, clamp01, lerp, smoothstep } from '../../../core/math.js';
import { ARM, TY, F, D, O, EO, ED, EB, PB, PO } from './channels.js';
import { Melt, Spring } from './springs.js';
import { POLE, soft } from './rig.js';
import { Poles } from './poles.js';

const V = () => new THREE.Vector3(), two = (f) => [f(), f()], A = V(), B = V(), G = V(), W = V(), OFF = V(), HINT = V(), SEG = V(), HIT = V(), UP = new THREE.Vector3(0, 1, 0), Q = new THREE.Quaternion(), E = new THREE.Euler();
/** Reasons to have the tip in the snow, and where the hole is: ahead of the boots, to the side (m). */
const HUT = 1, PUSH = 2, TURN = 3, STAND = 4, AHEAD = [0, 0.80, 0.20, 0.62, 0.22], ASIDE = [0, 0.31, 0.40, 0.55, 0.44], TOUCH = 0.55;            // s: length of the pole gesture in the physics
/** Where the wrists may be in the picture of the goggles, 0 centre .. 1 edge, how far from the lens (m), and how far from the shoulder: elbows stay bent. Then the direction of the pole seen from the lens: outwards rather than back under the
 * sleeve, where nobody would see that the fist holds something; nearly level in a tall picture, which it leaves at once. */
const VIEW = { x0: 0.34, x1: 0.76, y0: -0.80, y1: -0.52, z0: 0.34, z1: 0.52, reach: 0.475, out: 0.92, down: -0.33, back: 0.20 };

export class Hands {
  constructor(rig, bank, body, fall, lite) {
    this.rig = rig; this.bank = bank; this.body = body; this.fall = fall; this.lite = lite; this.poles = new Poles(rig); this.want = two(V); this.palm = two(V); this.last = two(V); this.sag = two(V); this.sagV = two(V); this.shove = two(() => new Melt());
    this.reason = [0, 0]; this.ready = new Float64Array(2); /** How firmly each tip is in the snow. */ this.contact = new Float64Array(2); this.grip = two(() => new Spring()); this.side = 0;
    /** First person: where the lens is (world), its orientation, tangents of half its field of view, weight. Filled by the animator. */ this.lens = { pos: V(), q: new THREE.Quaternion(), x: 1, y: 1, w: 0, tuck: 0 };
  }
  update(i, dt, S, s, busy) {
    const { rig, body, fall, poles } = this, x = this.bank.x, a = ARM[i], m = i ? 1 : -1, sh = rig.shoulder[i], w = this.want[i], height = S.height, fw = body.w; if (!this.lite) this.#sway(i, dt, S, busy.gate);
    w.set(m * x[a + O], -x[a + D], -x[a + F]).applyQuaternion(body.qArm).add(sh).add(this.sag[i]); HINT.set(m * x[a + EO], -x[a + ED], x[a + EB]).applyQuaternion(body.qArm);
    if (S.fast > 22 && !S.mode) { const z = ((S.fast - 22) / 14) * 0.0032, t = S.t; w.x += z * Math.sin(t * 83 + i); w.y += z * 1.4 * Math.sin(t * 97 + i * 2); w.z += z * Math.sin(t * 71 + i * 3); }       // the wind shakes fists at 100 km/h
    if (fw > 0) { w.lerp(A.addVectors(fall.wrist[i], fall.base), fw); HINT.lerp(A.copy(fall.hint[i]).normalize(), fw); if (height) { const e = rig.elbow[i], low = height(e.x, e.z) + 0.09 - e.y; if (low > 0) HINT.addScaledVector(UP, low * 9 * fw); } }
    if (!this.lite) { W.copy(w); this.#clear(i, w, S); w.sub(W); const o = this.shove[i]; if (S.cut) { o.clear(); o.p.copy(w); } else o.to(w, 34, dt); w.copy(W).add(o.p); }
    // ---- gestures that have an address
    if (busy.grabW > 0 && busy.grab?.hand === i) { const g = busy.grab, k = g.ski; A.set((k ? 1 : -1) * g.at[0], 0.030, g.at[1]).applyQuaternion(body.skiQuat[k]).add(body.skiPos[k]); A.addScaledVector(B.subVectors(sh, A).normalize(), 0.085); w.lerp(A, busy.grabW); }
    if (busy.goggles > 0 && i) w.lerp(A.set(0.085, 0.015, -0.20).applyQuaternion(rig.qHead).add(rig.head), busy.goggles);
    const g = busy.gate; if (g?.slalom && g.arm === i) { A.subVectors(sh, S.com); const l = 0.34 * Math.tanh((g.lat - A.dot(S.R)) / 0.34); w.lerp(A.copy(sh).addScaledVector(S.F, 0.45 - 0.15 * smoothstep(0.03, -0.09, g.time)).addScaledVector(S.R, l).addScaledVector(S.U, 0.02), g.w); }
    if (this.lens.w > 0 && !S.mode) { this.lens.tuck = S.fast > 6 ? s.tuck ?? 0 : 0; this.#inView(i, w, this.lens.w * (1 - busy.grabW) * (1 - (i ? busy.goggles : 0))); } this.#plant(i, dt, S, s, w, busy); if (height) { const low = height(w.x, w.z) + 0.10 - w.y; if (low > 0) w.y += low; } rig.arm(i, w, HINT, fw > 0.9 ? Math.min(1, fall.hint[i].length() / 0.1) : -1);

    // ---- the pole
    const palm = this.palm[i], see = this.lens.w * (1 - this.contact[i]) * (S.mode ? 0 : 1), back = x[a + PB] * (1 - 0.34 * see), out = x[a + PO] + 0.62 * see, tip = this.contact[i]; if (S.cut) palm.copy(rig.wrist[i]); else palm.subVectors(rig.wrist[i], this.last[i]).add(rig.palm[i]); this.last[i].copy(rig.wrist[i]);
    G.set(m * Math.sin(out) * Math.sin(back), -Math.cos(back), Math.cos(out) * Math.sin(back)).applyQuaternion(Q.setFromEuler(E.set(0, -x[TY] * 0.6, 0)).premultiply(S.q)); if (see > 0) { const L = this.lens, tall = smoothstep(1, 0.55, L.x / L.y); G.normalize().lerp(A.set(m * VIEW.out, lerp(VIEW.down, -0.10, tall), VIEW.back * (1 - tall)).applyQuaternion(L.q), see * (1 - 0.8 * L.tuck)); } if (fw > 0) G.lerp(A.copy(poles.dir[i]).multiplyScalar(0.7).addScaledVector(UP, -0.5), fw); G.normalize();
    if (S.cut) poles.cut(i, G, palm); else poles.swing(i, G, 12.5 * this.bank.k[a + PB] * (1 - 0.6 * fw), palm, dt); poles.hold[i] = tip; poles.plant(i, palm, dt, S.cut); poles.avoid(i, palm, height, S.mode ? UP : S.U, S.R, !this.lite && tip < 0.5); rig.grasp(i, poles.dir[i], fw, tip, height);
  }

  /** He sees his own hands: a wrist that would leave the lower corners of the picture, or hang in front of the line, is led back there, one on each side of his skis. Its own movement stays, compressed. */
  #inView(i, w, k) {
    const L = this.lens, m = i ? 1 : -1, tuck = L.tuck; if (k <= 0) return; Q.copy(L.q).invert(); let on = 0; for (let j = 0; j < 2; j++) { A.set(0, 0.05, -0.92).applyQuaternion(this.body.skiQuat[j]).add(this.body.skiPos[j]).sub(L.pos).applyQuaternion(Q); on += (0.5 * m * A.x) / (Math.max(0.3, -A.z) * L.x); }
    const x0 = lerp(Math.max(VIEW.x0, Math.min(on + 0.30, 0.56)), VIEW.x0 * 0.5, tuck); A.subVectors(w, L.pos).applyQuaternion(Q); const far = Math.max(0.25, -A.z), z = soft(-A.z, VIEW.z0, VIEW.z1, 0.06), x = soft((m * A.x) / (far * L.x), x0, VIEW.x1, 0.12), y = soft(A.y / (far * L.y), VIEW.y0, VIEW.y1, 0.12);
    A.set(m * x * z * L.x, y * z * L.y, -z).applyQuaternion(L.q).add(L.pos).sub(this.rig.shoulder[i]); const l = A.length(); A.multiplyScalar(soft(l, 0.24, VIEW.reach, 0.05) / Math.max(l, 1e-4)).add(this.rig.shoulder[i]); w.lerp(A, k);
    HINT.lerp(A.set(m * 0.22, -1, 0.12).applyQuaternion(L.q), 0.92 * k);      // elbows low: the sleeve comes up from below the picture instead of lying across it
  }
  /** Weight of the arm on a loose spring: sinks in a compression, swings back when he accelerates, recoils from a gate. */
  #sway(i, dt, S, gate) {
    const g = this.sag[i], v = this.sagV[i]; if (S.cut) { g.set(0, 0, 0); v.set(0, 0, 0); return; } if (S.landed) v.addScaledVector(S.U, -0.3 * S.impact); if (gate && gate.arm === i && !gate.hit && gate.time < 0.01) { gate.hit = true; v.addScaledVector(S.F, -1.1).addScaledVector(S.R, -0.7 * gate.side); }
    const n = Math.max(1, Math.ceil(dt * 100)), h = dt / n, up = -clamp(S.load - 1, -1, 2.2) * 4.2, back = -S.push * 0.35; for (let j = 0; j < n; j++) { v.addScaledVector(g, -170 * h).multiplyScalar(Math.max(0, 1 - 11 * h)).addScaledVector(S.U, up * h).addScaledVector(S.F, back * h); g.addScaledVector(v, h); }
  }
  /** Keeps a wrist outside the trunk and the thighs. */
  #clear(i, w, S) { const r = this.rig, m = i ? 1 : -1; A.set(0, 0.2, 0).applyQuaternion(r.qChest).add(r.chest); push(w, r.pel, A, 0.215, S.R, m); push(w, r.hip[i], r.knee[i], 0.135, S.R, m); push(w, r.hip[1 - i], r.knee[1 - i], 0.135, S.R, -m); }

  #ground(S, p) { p.y = (S.height ? S.height(p.x, p.z) : S.feet.y) - 0.03; return p; }
  /** Puts a tip in the snow for as long as there is a reason to, and keeps the hand at a pole's length of the hole. */
  #plant(i, dt, S, s, w, busy) {
    const m = i ? 1 : -1, hole = this.poles.anchor[i], side = s.pole?.side ?? 0, age = side === m ? (s.pole.phase ?? 0) * TOUCH : 9, was = this.reason[i]; let why = 0, want = 0;
    if (S.mode === 0) {
      if (busy.gateW > 0.02 && busy.go === 0) { why = HUT; want = 1; } else if ((busy.pushW > 0.12 || busy.go < 0.3) && busy.pushPhase < 0.47) { why = PUSH; want = 1; } else if ((side === m && busy.plant[i] > 0.01) || (was === TURN && this.contact[i] > 0.02)) { why = TURN; want = age < 0.30 ? this.ready[i] : 0; } else if (busy.standing > 0.02 && !(i && busy.goggles > 0.02)) { why = STAND; want = smoothstep(0, 0.6, busy.standing); }
    }
    if (side !== m) this.ready[i] = smoothstep(0.35, 0.75, busy.plant[i]);          // a touch needs a hand that is already on its way
    const next = why && (why !== was || (why === PUSH && busy.stroke && busy.pushPhase < 0.3) || (why === TURN && this.side !== side && side === m));
    if (next && !(why === PUSH && was === HUT)) { // a new hole; the first push uses those of the start hut
      hole.copy(S.feet); if (why === TURN) hole.copy(s.pos).addScaledVector(s.vel, -age); hole.addScaledVector(S.F, AHEAD[why] + (why === PUSH ? 0.05 * S.speed : 0)).addScaledVector(S.R, m * ASIDE[why]);
      if (why === TURN && !S.cut) { A.copy(this.poles.dir[i]).multiplyScalar(POLE).add(this.palm[i]).sub(hole); A.y = 0; const l = A.length(); if (l > 0.02) hole.addScaledVector(A, Math.min(1, 0.30 / l)); } this.#ground(S, hole);      // where the tip already is, give or take
    }
    if (i) { busy.stroke = false; this.side = side; } if (why) this.reason[i] = why; else if (this.contact[i] < 0.01) this.reason[i] = 0;
    if (why === HUT || why === STAND) { A.copy(S.feet).addScaledVector(S.F, AHEAD[why]).addScaledVector(S.R, m * ASIDE[why]); hole.lerp(this.#ground(S, A), S.cut ? 1 : 1 - Math.exp(-4 * dt)); }
    OFF.subVectors(this.rig.palm[i], this.rig.wrist[i]); if (S.cut) OFF.set(0, 0, 0);
    if (want > 0) {
      B.subVectors(w, hole).add(OFF); let l = B.length(); if (l < POLE - 0.04 && why !== TURN) { // hand too low for this hole: the tip slides away
        if (why === PUSH) A.copy(S.F); else { A.copy(B).addScaledVector(S.U, -B.dot(S.U)); if (A.lengthSq() < 0.01) A.copy(S.R).multiplyScalar(-m * 0.1); A.normalize(); } this.#ground(S, hole.addScaledVector(A, l - POLE + 0.04)); B.subVectors(w, hole).add(OFF); l = B.length(); }
      want *= 1 - smoothstep(0.62, 0.86, B.dot(S.F) / Math.max(0.3, l)); if (l > POLE + 0.25) want = 0;              // the body has gone by: let go
    }
    const g = this.grip[i], c = (this.contact[i] = S.cut ? g.set(want) : clamp01(g.to(want, want > g.x ? 42 : 24, dt))); if (c < 0.002) return; B.subVectors(w, hole).add(OFF); const l = B.length(), L = POLE - 0.01; w.addScaledVector(B, clamp((L - l) / l, -0.24, 0.24) * c * smoothstep(0.24, 0.04, l - L));
  }
}
/** Pushes the point w out of the capsule a-b of radius R; when it is on the axis, towards `right` * m. */
function push(w, a, b, R, right, m) { SEG.subVectors(b, a); const t = clamp(HIT.subVectors(w, a).dot(SEG) / SEG.lengthSq(), 0, 1), d = HIT.addScaledVector(SEG, -t).length(); if (d >= R) return; if (d < 1e-3) HIT.copy(right).multiplyScalar(m); else HIT.multiplyScalar(1 / d); w.addScaledVector(HIT, R - d); }
