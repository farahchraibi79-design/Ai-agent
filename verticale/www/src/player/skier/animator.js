/**
 * The skier's nervous system. Every picture: Sense reads the physics, Gestures knows what he is busy with, Ground / Air / Fall say what each part of
 * the body wants (channels.js), critically damped springs turn wishes into movement, then Body, the head and Hands solve the skeleton from the skis up.
 *   new Animator(skier).update(dt, state) ; celebrate(kind), cheer() ; first = true forgets the past (teleports are noticed by themselves)
 * lod 1 runs the same mind without gates, sway and contacts, and coasts between two poses when nobody can see the difference. No allocation per picture.
 */
import * as THREE from 'three';
import { clamp, clamp01, lerp, smoothstep } from '../../core/math.js';
import { Bank, SpringQ } from './anim/springs.js';
import { ARM, F, D, CU, PY, TP, TY, TR, GY, GP, SKI, SZ, COUNT, RATE } from './anim/channels.js';
import { Sense } from './anim/sense.js';
import { Gestures } from './anim/gestures.js';
import { Ground } from './anim/ground.js';
import { Air } from './anim/air.js';
import { Fall } from './anim/fall.js';
import { Rig } from './anim/rig.js';
import { Body } from './anim/body.js';
import { Hands } from './anim/hands.js';

const G = new THREE.Vector3(), Q = new THREE.Quaternion(), P = new THREE.Quaternion(), E = new THREE.Euler(), FAR = 90 * 90, COAST = 1 / 24, FORWARD = 0.28;                            // m: in first person the skis run a little ahead, so that he sees their tips

export class Animator {
  constructor(skier) {
    this.skier = skier; this.lite = skier.lod > 0; const ctx = skier.ctx; this.sense = new Sense(ctx); this.rig = new Rig(skier); this.bank = new Bank(COUNT); this.bank.w.set(RATE); this.busy = new Gestures(ctx, this.lite); this.ground = new Ground(); this.air = new Air();
    this.fall = new Fall(this.rig, ctx); this.body = new Body(this.rig, this.bank, this.fall); this.hands = new Hands(this.rig, this.bank, this.body, this.fall, this.lite); this.gaze = new SpringQ(); this.frame = new THREE.Quaternion(); this.breath = 0; this.wait = 0; this.at = new THREE.Vector3(); this.first = true; /** Lag of hem, hood and backpack behind the chest (m, world), read by skier.js. */ this.sway = new THREE.Vector3(); this.swayV = new THREE.Vector3(); this.chest = new THREE.Vector3(); this.chestV = new THREE.Vector3(); this.seen = new THREE.Vector3(1e9, 0, 0);
  }
  celebrate(kind = 'gold') { this.busy.celebrate(String(kind)); }
  cheer() { this.busy.celebrate('cheer'); }

  update(dt, s) {
    if (this.first) { this.sense.fresh = true; this.first = false; this.wait = 0; } else if (!(dt > 0)) return; else if (this.lite && this.#coast(dt, s)) return; dt = clamp(dt + this.wait, 0, 0.1); this.wait = 0; this.at.copy(s.pos);
    const S = this.sense; S.update(dt, s, this.lite); for (let n = S.cut ? 4 : 1; n > 0; n--) this.#pose(dt, S, s);
  }
  /** Far from the camera 24 poses a second are plenty: in between the whole man just glides along. */
  #coast(dt, s) {
    const f = this.skier.ctx.focus; if (!f || (s.pos.x - f.x) ** 2 + (s.pos.z - f.z) ** 2 < FAR || this.wait + dt > COAST) return false; this.wait += dt; G.subVectors(s.pos, this.at); this.at.copy(s.pos); if (G.lengthSq() > 9) return false; const { bones, skis } = this.skier; bones.pelvis.position.add(G); skis[0].position.add(G); skis[1].position.add(G); return true;
  }

  #pose(dt, S, s) {
    const { bank, rig, busy, fall, body, hands } = this, { t, x, k } = bank; rig.cut = S.cut; rig.dt = dt; rig.moved.copy(this.frame).invert().premultiply(S.q); if (rig.moved.w < 0.97 || body.w > 0.5) rig.moved.identity(); this.frame.copy(S.q);
    fall.update(dt, S, s, S.cut ? null : body); busy.update(dt, S, s); t.fill(0); k.fill(1); this.ground.apply(t, k, S, s, busy); this.air.apply(t, k, S, s, busy); if (busy.party) this.ground.celebrate(t, k, S, busy.party); this.#life(dt, t, S);
    if (hands.lens.w > 0 && !S.mode) for (const g of SKI) t[g + SZ] -= FORWARD * hands.lens.w; x[TY] -= S.dHeading; x[PY] -= S.dHeading * 0.7; bank.step(dt, S.cut); x[TY] = clamp(x[TY], -1.35, 1.35); x[PY] = clamp(clamp(x[PY], x[TY] - 0.72, x[TY] + 0.72), -0.75, 0.75);      // the chest does not follow a pivot of the skis by itself
    body.skis(dt, S, s); body.trunk(dt, S, busy); this.#head(dt, S, s); if (!this.lite) this.#eyes(dt, S); for (let i = 0; i < 2; i++) hands.update(i, dt, S, s, busy); for (let i = 0; i < 2; i++) rig.leg(i, body.skiPos[i], body.skiQuat[i]); body.weigh(dt, S); rig.write(); for (let i = 0; i < 2; i++) this.#board(this.skier.skis[i], i); if (!this.lite) this.#hang(dt, S.cut);
  }
  /** Camera on the goggles: tells the hands where the lens is, moved along with him since the last picture. */
  #eyes(dt, S) {
    const L = this.hands.lens, cam = this.skier.ctx.camera, on = this.skier.inside && cam && cam.position.distanceToSquared(this.seen) < 2.5; L.w = on ? (S.cut || !(L.w > 0) ? 1 : Math.min(1, L.w + dt * 3)) : 0; if (on) { L.pos.subVectors(cam.position, this.seen).add(S.com); L.q.copy(cam.quaternion); L.y = Math.tan((cam.fov * Math.PI) / 360); L.x = L.y * cam.aspect; } this.seen.copy(S.com);
  }
  /** What hangs from the shoulders is pulled along by a soft spring. */
  #hang(dt, cut) {
    const c = this.rig.chest, x = this.sway, v = this.swayV; if (cut) { x.set(0, 0, 0); v.set(0, 0, 0); this.chestV.set(0, 0, 0); this.chest.copy(c); this.loose = false; return; } G.subVectors(c, this.chest).multiplyScalar(1 / dt); this.chest.copy(c);
    if (this.loose) v.addScaledVector(G, -0.3).addScaledVector(this.chestV, 0.3); this.loose = true; this.chestV.copy(G); const n = Math.max(1, Math.ceil(dt * 90)), h = dt / n; for (let i = 0; i < n; i++) { v.addScaledVector(x, -170 * h).multiplyScalar(Math.max(0, 1 - 10 * h)); x.addScaledVector(v, h); } const l = x.length(); if (l > 0.02) x.multiplyScalar((0.02 + 0.010 * Math.tanh((l - 0.02) / 0.010)) / l);
  }
  #board(g, i) { const { fall, body } = this, f = fall.free[i]; g.position.copy(body.skiPos[i]); g.quaternion.copy(body.skiQuat[i]); if (fall.on && f.on) { const k = 1 - f.show; g.position.lerp(f.pos, k); g.quaternion.slerp(f.q, k); } }

  /** Breathing and small corrections: a body is never frozen. */
  #life(dt, t, S) {
    const effort = clamp01(S.fast / 18 + (S.load - 1) * 0.3 + (this.busy.party ? 0.8 : 0)), live = smoothstep(1, 7, S.speed), T = S.t; this.breath = (this.breath + dt * lerp(0.26, 0.62, effort)) % 1; const b = Math.sin(this.breath * 2 * Math.PI) * (0.7 + effort);
    t[TP] += 0.010 * live * Math.sin(T * 1.7) - b * 0.010; t[TR] += 0.010 * live * Math.sin(T * 2.3 + 1); for (let i = 0; i < 2; i++) { const a = ARM[i], q = i * 1.9; t[a + CU] += b * 0.014; t[a + F] += 0.012 * live * Math.sin(T * 2.9 + q); t[a + D] += 0.014 * live * Math.sin(T * 3.7 + q * 2); }
  }

  /** Eyes on the line ahead, into the turn before the skis; in the air on the landing. Neck and spine follow with a lag. */
  #head(dt, S, s) {
    const x = this.bank.x, go = smoothstep(0.8, 3, Math.sqrt(s.vel.x * s.vel.x + s.vel.z * s.vel.z)), next = S.next < 0.35 ? -Math.sign(S.lean) * 0.16 * (1 - S.next / 0.35) : 0, h = S.heading + S.travel * go + (S.mode ? 0 : clamp(S.look.x * 0.46 + next, -0.62, 0.62)) + x[GY]; let dip = clamp(S.pitch.x - 0.10 - 0.05 * (1 - go), -0.8, 0.3) + x[GP]; if (S.mode === 1 && S.landIn > 0) dip = lerp(dip, -0.55, smoothstep(0.9, 0.25, S.landIn));
    G.set(Math.sin(h) * Math.cos(dip), Math.sin(dip), -Math.cos(h) * Math.cos(dip)).applyQuaternion(P.copy(S.q).invert()); let yaw = Math.atan2(G.x, -G.z), up = Math.asin(clamp(G.y, -1, 1)); const spin = Math.abs(S.yawRate) > 1.5 ? Math.sign(S.yawRate) : 0;
    if (spin && yaw * spin < -0.95) yaw = spin * 1.25; if (Math.abs(S.flipRate) > 1.5 && Math.abs(yaw) > 1.4) { yaw = 0; up = S.flipRate > 0 ? 0.9 : -0.5; }      // looks for the landing over the leading shoulder; tips his head back in a backflip
    P.setFromEuler(E.set(clamp(up, -1.1, 1), -clamp(yaw, x[TY] - 1.15, x[TY] + 1.15), S.mode ? 0 : -S.lean * 0.16, 'YXZ')); if (S.cut) this.gaze.set(P); else this.gaze.to(P, 9.5, dt); Q.copy(S.q).multiply(this.gaze.q); if (this.body.w > 0) Q.slerp(this.fall.qHead, this.body.w); this.rig.look(Q);
  }
}
