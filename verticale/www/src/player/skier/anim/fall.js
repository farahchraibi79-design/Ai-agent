/**
 * Falls. A light ragdoll (17 points, sticks, some muscle tone) lives around the centre of mass of the physics and is dragged into its tumble; it
 * digs into the real snow, a ski may come off, then he gathers his legs, sits up, squats on his skis and stands. Positions are relative to the centre of mass.
 */
import * as THREE from 'three';
import { clamp, lerp, smoothstep, wrapAngle, DEG } from '../../../core/math.js';
import { log, exp } from './springs.js';

const V = () => new THREE.Vector3(), Qn = () => new THREE.Quaternion(), two = (f) => [f(), f()], A = V(), B = V(), C = V(), X = V(), Y = V(), Z = V(), N = V(), Q = Qn(), P = Qn(), M = new THREE.Matrix4(), E = new THREE.Euler();
const HL = 0, SL = 2, HEAD = 4, EL = 5, WL = 7, KL = 9, AL = 11, TIP = 13, TAIL = 15, COUNT = 17, STEP = 1 / 120;                                                              // + 1 = the same on the right
const HEAVY = [0.35, 0.35, 0.35, 0.35, 0.7, 1.4, 1.4, 1.8, 1.8, 0.8, 0.8, 0.9, 0.9, 0.8, 0.8, 0.8, 0.8];                                                        // inverse masses
const THICK = [0.135, 0.135, 0.12, 0.12, 0.165, 0.065, 0.065, 0.055, 0.055, 0.08, 0.08, 0.10, 0.10, 0.012, 0.012, 0.012, 0.012];                               // radius on the snow
const RUB = [0.10, 0.10, 0.12, 0.12, 0.10, 0.3, 0.3, 0.42, 0.42, 0.18, 0.18, 0.12, 0.12, 0.16, 0.16, 0.22, 0.22];                                             // how well each part grips the snow
/** Where a frightened body puts itself, in the frame of the trunk: arms out, knees half bent. */
const TONE = [[-0.109, -0.12, 0], [0.109, -0.12, 0], [-0.202, 0.35, 0.02], [0.202, 0.35, 0.02], [0, 0.61, -0.04], [-0.36, 0.20, -0.08], [0.36, 0.20, -0.08], [-0.46, 0.26, -0.30], [0.46, 0.26, -0.30], [-0.15, -0.44, -0.30], [0.15, -0.44, -0.30], [-0.17, -0.82, -0.02], [0.17, -0.82, -0.02]];

/** Orientation from an x and a y axis that need not be square (y is kept). */
function box(x, y, out) { Z.crossVectors(x, y).normalize(); Y.copy(y).normalize(); X.crossVectors(Y, Z).normalize(); Z.crossVectors(X, Y); M.makeBasis(X, Y, Z); return out.setFromRotationMatrix(M); }
/** Rotation left over from the living pose: shrinks by e, then turns q. */
function thaw(q, v, e) { v.multiplyScalar(e); if (v.lengthSq() > 1e-8) q.premultiply(exp(v, Q)); }
const pose = () => ({ pel: V(), qPel: Qn(), qChest: Qn(), qHead: Qn(), wrist: two(V), hint: two(V), skiPos: two(V), skiQuat: two(Qn) });

export class Fall {
  constructor(rig, ctx) {
    this.rig = rig; this.ctx = ctx; const f = () => Array.from({ length: COUNT }, V); /** Points: now, a step ago, as drawn; speeds. */ this.p = f(); this.a = f(); this.r = f(); this.o = f(); this.v = f(); this.clock = 0; this.on = false; this.w = 0; this.wSki = 0; this.t = 0; this.last = V(); this.acc = V(); this.base = V(); this.prev = V(); this.carrier = V(); this.lagQ = V(); this.headQ = Qn(); this.goal = Qn(); this.qUp = Qn(); this.heading = 0; this.lost = [0, 0];
    /** What the rig is asked for: pel qPel qChest qHead wrist hint skiPos skiQuat. */ Object.assign(this, pose()); this.free = two(() => ({ on: false, show: 0, pos: V(), vel: V(), q: Qn(), w: V() }));
    this.fix = { pel: V(), chest: V(), head: V(), ski: two(V) }; /** Where he was when he began to get up, where he is going; then where he was when the physics put him back on his skis. */ this.kept = pose(); this.now = pose(); this.up = 0; this.sit = 0;
    const s = []; const add = (a, b, l, k = 1, min = 0) => s.push({ a, b, l, k, min }); add(0, 1, 0.218); add(2, 3, 0.404); for (const i of [0, 1]) { add(HL + i, SL + i, 0.480, 0.8); add(HL + i, SL + 1 - i, 0.565, 0.45); add(HEAD, SL + i, 0.330); add(HEAD, HL + i, 0.720, 0.25); add(SL + i, EL + i, rig.A1); add(EL + i, WL + i, rig.A2); add(SL + i, WL + i, 0.24, 1, 1); add(HL + i, KL + i, rig.L1); add(KL + i, AL + i, rig.L2); add(HL + i, AL + i, 0.36, 1, 1); add(HL + 1 - i, KL + i, 0.30, 0.6, 1); add(WL + i, HL + i, 0.20, 0.6, 1); add(WL + i, HEAD, 0.20, 0.6, 1); }
    add(KL, KL + 1, 0.17, 0.7, 1); add(AL, AL + 1, 0.15, 0.9, 1); add(TIP, TIP + 1, 0.10, 0.7, 1); add(TAIL, TAIL + 1, 0.10, 0.7, 1); this.sticks = s; this.length = 0; this.boards(1.77);
  }
  /** Sticks of the skis: they belong to the shins. */
  boards(L) {
    if (L === this.length) return; this.length = L; const s = this.sticks.filter((q) => !q.ski), f = L * 0.52, b = L * 0.42, d = Math.hypot; this.f = f; this.b = b;
    for (const i of [0, 1]) for (const [a, c, l, k] of [[AL + i, TIP + i, d(0.146, f + 0.07), 1], [AL + i, TAIL + i, d(0.156, b - 0.07), 1], [TIP + i, TAIL + i, f + b, 1], [KL + i, TIP + i, d(0.587, f - 0.073), 0.55], [KL + i, TAIL + i, d(0.597, b + 0.073), 0.55]]) s.push({ a, b: c, l, k, min: 0, ski: i + 1 }); this.sticks = s;
  }

  /** Takes over from the living pose, at any moment of a fall. */
  begin(S, s, live) {
    const r = this.rig, p = this.p, com = this.prev; this.on = true; this.up = 0; this.seen = false; this.t = 0; this.boards(s.ski?.length ?? 1.77); const set = (i, x) => p[i].copy(x).sub(com); if (S.cut || !live) { for (let i = 0; i < 13; i++) p[i].fromArray(TONE[i]).applyQuaternion(s.quat); }
    else for (const i of [0, 1]) { set(HL + i, r.hip[i]); set(SL + i, r.shoulder[i]); set(EL + i, r.elbow[i]); set(WL + i, r.wrist[i]); set(KL + i, r.knee[i]); set(AL + i, r.ankle[i]); }
    if (!S.cut && live) p[HEAD].copy(r.head).add(A.set(0, 0.06, 0).applyQuaternion(r.qHead)).sub(com); for (const i of [0, 1]) { const q = S.cut || !live ? s.quat : live.skiQuat[i]; p[TIP + i].copy(p[AL + i]).add(A.set(0, -0.146, -this.f - 0.07).applyQuaternion(q)); p[TAIL + i].copy(p[AL + i]).add(A.set(0, -0.156, this.b - 0.07).applyQuaternion(q)); this.free[i].on = false; this.free[i].show = 0; }
    const seed = Math.abs(Math.sin((s.distance ?? 0) * 12.9898 + s.pos.x * 78.233) * 43758.5453) % 1, speed = s.speed ?? 10, hard = smoothstep(9, 20, speed) + (s.crashKind === 'landing' ? 0.25 : 0); this.lost[0] = seed * 0.9 + 0.1 < hard ? 0.28 + 0.4 * seed : 0; this.lost[1] = (seed * 7.3) % 1 < hard - 0.35 ? 0.2 + 0.5 * ((seed * 3.1) % 1) : 0; this.seed = seed;
    for (const v of this.v) v.set(0, 0, 0); for (let i = 0; i < COUNT; i++) if (i === HEAD || i === WL || i === WL + 1 || i === SL || i === SL + 1) this.v[i].copy(S.F).multiplyScalar(Math.min(2.2, speed * 0.12)); this.acc.set(0, 0, 0); this.last.copy(s.velCom ?? s.vel); const v = s.velCom ?? s.vel; this.heading = Math.hypot(v.x, v.z) > 2 ? Math.atan2(v.x, -v.z) : s.heading; this.side = p[HL].y < p[HL + 1].y ? -1 : 1;
    // the turn of the physics is taken from where he is, not from upright
    this.clock = 0; for (let i = 0; i < COUNT; i++) { this.a[i].copy(p[i]); this.r[i].copy(p[i]); } this.#read(); if (S.cut || !live) { this.fix.pel.set(0, 0, 0); this.fix.chest.set(0, 0, 0); this.fix.head.set(0, 0, 0); for (const f of this.fix.ski) f.set(0, 0, 0); } else { const d = (q, now, out) => log(P.copy(now).invert().premultiply(q), out); d(live.qHips, this.qPel, this.fix.pel); d(r.qChest, this.qChest, this.fix.chest); d(r.qHead, this.qChest, this.fix.head); for (const i of [0, 1]) d(live.skiQuat[i], this.skiQuat[i], this.fix.ski[i]); }
    log(P.copy(s.quat).invert().premultiply(this.qChest), this.lagQ); if (S.cut) this.lagQ.set(0, 0, 0); this.headQ.copy(S.cut || !live ? this.qChest : r.qHead);
  }

  /** Points -> orientations. */
  #read() {
    const p = this.r; A.addVectors(p[0], p[1]).multiplyScalar(0.5); B.addVectors(p[2], p[3]).multiplyScalar(0.5); this.pel.copy(A); N.subVectors(B, A); C.subVectors(p[3], p[2]); box(C, N, this.qChest);
    N.normalize(); B.addVectors(p[KL], p[KL + 1]).multiplyScalar(0.5); B.subVectors(A, B).multiplyScalar(1.1); N.add(B); if (N.lengthSq() < 0.05) N.set(0, 1, 0).applyQuaternion(this.qChest); C.subVectors(p[1], p[0]); box(C, N, this.qPel);
    for (const i of [0, 1]) { this.wrist[i].copy(p[WL + i]); this.hint[i].addVectors(p[SL + i], p[WL + i]).multiplyScalar(-0.5).add(p[EL + i]); if (this.hint[i].lengthSq() < 1e-4) this.hint[i].set(i ? 0.5 : -0.5, -0.5, 0.5).applyQuaternion(this.qChest); this.#shoe(i, this.skiPos[i], this.skiQuat[i]); }
  }
  /** The boot holds the shin: the ski follows it, with the forward lean a cuff allows. */
  #shoe(i, pos, q) { const p = this.r; A.subVectors(p[TIP + i], p[TAIL + i]).normalize(); B.subVectors(p[KL + i], p[AL + i]).normalize(); const s = clamp(Math.asin(clamp(A.dot(B), -1, 1)), 0.09, 0.62); A.addScaledVector(B, -A.dot(B)); if (A.lengthSq() < 1e-6) A.set(0, 0, -1); A.normalize();
    C.subVectors(p[KL + i], p[HL + i]).addScaledVector(B, -C.dot(B)); const l = C.length(); if (l > 0.08) { C.multiplyScalar(1 / l); const a = Math.acos(clamp(A.dot(C), -1, 1)), over = (a - 0.55) * smoothstep(0.08, 0.2, l); if (over > 0) { N.crossVectors(A, C).normalize(); A.applyAxisAngle(N, over); const o = this.p, g = o[AL + i]; o[TIP + i].lerp(N.copy(g).addScaledVector(A, this.f).addScaledVector(B, -0.14), 0.15); o[TAIL + i].lerp(N.copy(g).addScaledVector(A, -this.b).addScaledVector(B, -0.14), 0.15); } }   // toes point where the knee does
    Y.copy(B).multiplyScalar(Math.cos(s)).addScaledVector(A, -Math.sin(s)); Z.copy(A).multiplyScalar(-Math.cos(s)).addScaledVector(B, -Math.sin(s)); X.crossVectors(Y, Z); M.makeBasis(X, Y, Z); q.setFromRotationMatrix(M); pos.set(0, -0.166, -0.07).applyQuaternion(q).add(p[AL + i]); }

  #step(h, S, s, height, drive, tone, calm) {
    const { p, v, o, sticks, acc } = this, c = this.base, vc = this.carrier; for (let i = 0; i < COUNT; i++) { o[i].copy(p[i]); v[i].addScaledVector(acc, h).multiplyScalar(1 - h * lerp(0.9, 7, calm)); if (i < 13 && tone > 0) { A.fromArray(TONE[i]).applyQuaternion(this.qChest).sub(p[i]); v[i].addScaledVector(A, tone * h); } p[i].addScaledVector(v[i], h); }
    if (calm > 0.25 && Z.set(0, 0, -1).applyQuaternion(this.qChest).y < -0.1) { const a = this.side > 0 ? 1 : 0, f = 85 * calm * h; v[HL + a].y += f; v[SL + a].y += f; p[HL + a].y += f * h; p[SL + a].y += f * h; }   // nobody stays with his nose in the snow: he rolls onto his side
    if (drive > 0) for (let i = 0; i < 5; i++) { A.fromArray(TONE[i]).applyQuaternion(this.goal); p[i].lerp(A, drive); }
    for (let n = 0; n < 5; n++) {
      for (const k of sticks) { if (k.ski && this.free[k.ski - 1].on) continue; const a = p[k.a], b = p[k.b]; A.subVectors(b, a); const d = A.length() || 1e-6; if (k.min && d >= k.l) continue; const wa = HEAVY[k.a], wb = HEAVY[k.b], f = ((d - k.l) / d / (wa + wb)) * k.k; a.addScaledVector(A, f * wa); b.addScaledVector(A, -f * wb); }
      for (let i = 0; i < COUNT; i++) { if (i >= TIP && this.free[(i - TIP) & 1].on) continue; const q = p[i], g = height ? height(c.x + q.x, c.z + q.z) : S.feet.y, low = g + THICK[i] - c.y - q.y; if (low <= 0) continue; q.y += low; if (n === 4) { const f = RUB[i] * Math.min(1, 0.35 + low * 30); q.x -= (vc.x * h + q.x - o[i].x) * f; q.z -= (vc.z * h + q.z - o[i].z) * f; } }
    }
    A.set(0, 0, 0); let m = 0; for (let i = 0; i < 13; i++) { const w = 1 / HEAVY[i]; A.addScaledVector(p[i], w); m += w; } A.multiplyScalar(0.12 / m); for (let i = 0; i < COUNT; i++) { p[i].sub(A); v[i].subVectors(p[i], o[i]).multiplyScalar(1 / h); const l = v[i].length(); if (l > 14) v[i].multiplyScalar(14 / l); }
  }

  /** Returns true while the fall has something to say; the weights are `w` and `wSki`. */
  update(dt, S, s, live) {
    const mode = S.mode; this.prev.copy(this.base); this.base.copy(s.com ?? s.pos); if (S.cut) this.prev.copy(this.base); if (mode !== 2 && !this.on) return false; this.carrier = s.velCom ?? s.vel;
    if (mode === 2 && (!this.on || S.cut || this.up === 9)) this.begin(S, s, live); else if (mode !== 2 && S.cut) { this.on = false; this.w = this.wSki = 0; return false; }
    if (mode === 2) this.#tumble(dt, S, s); else this.#stand(dt, S, s); return this.on;
  }
  #tumble(dt, S, s) {
    this.w = this.wSki = 1; this.t += dt; const age = Math.max(this.t, s.crashTime ?? 0), speed = this.carrier.length(), calm = smoothstep(0.5, 2.6, age + 3 / (speed + 1)), k = 1 / Math.max(dt, 1e-3); A.subVectors(this.carrier, this.last).multiplyScalar(-k); A.y -= 9.81; const l = A.length(); if (l > 48) A.multiplyScalar(48 / l); this.acc.lerp(A, 1 - Math.exp(-40 * dt)); this.last.copy(this.carrier);
    const rolls = (s.crashTime ?? 0) > 0 || this.t < 0.1; exp(B.copy(this.lagQ).multiplyScalar(Math.exp(-3.2 * this.t)), P); this.goal.copy(s.quat).premultiply(P); const drive = rolls ? 0.16 * smoothstep(0, 0.16, this.t) * (1 - 0.93 * calm) : 0, tone = lerp(46, 5, smoothstep(0.1, 1.6, age));
    if (!this.seen) { // always the same small step, drawn between two of them: slow motion shows the same fall
      this.clock += dt; while (this.clock >= STEP) { for (let i = 0; i < COUNT; i++) this.a[i].copy(this.p[i]); this.#step(STEP, S, s, S.height, drive, tone, calm); this.clock -= STEP; } const u = this.clock / STEP; for (let i = 0; i < COUNT; i++) this.r[i].lerpVectors(this.a[i], this.p[i], u); this.#read(); this.#melt(dt); this.#release(dt, S, s);
    }
    if (s.rise > 0 || S.rest > 0.10) this.#gather(dt, S, s);
  }
  /** The living pose melts into the ragdoll. */
  #melt(dt) {
    const f = this.fix, e = Math.exp(-7 * dt); thaw(this.qPel, f.pel, e); thaw(this.qChest, f.chest, e); thaw(this.skiQuat[0], f.ski[0], e); thaw(this.skiQuat[1], f.ski[1], e);
    const h = this.headQ, k = 1 - Math.exp(-15 * dt); h.slerp(this.qChest, k); this.qHead.copy(h);
  }
  /** A binding opens: the ski flies off, skids and waits near him. */
  #release(dt, S, s) {
    for (const i of [0, 1]) {
      const f = this.free[i]; if (!f.on) { if (this.lost[i] > 0 && this.t > this.lost[i] && s.crashTime < 3) { f.on = true; f.pos.copy(this.skiPos[i]).add(this.base); f.vel.copy(this.carrier).multiplyScalar(0.92); f.vel.y += 1.2 + this.seed; f.q.copy(this.skiQuat[i]); f.w.set(1.5 - 5 * this.seed, (i ? 4 : -4) * (0.6 + this.seed), 2 - 3 * this.seed); } else continue; }
      const p = f.pos, v = f.vel, n = Math.max(1, Math.ceil(dt * 90)), h = dt / n; for (let j = 0; j < n; j++) {
        v.y -= 9.81 * h; A.subVectors(this.base, p); A.y = 0; const d = A.length(), far = Math.max(0, d - 0.55); if (this.t - this.lost[i] > 0.35) { v.addScaledVector(A, (far / d) * 9 * h); v.x += (this.carrier.x - v.x) * Math.min(1, 4 * far * h); v.z += (this.carrier.z - v.z) * Math.min(1, 4 * far * h); } p.addScaledVector(v, h); const g = (S.height ? S.height(p.x, p.z) : S.feet.y) + 0.012;
        if (f.w.lengthSq() > 1e-6) f.q.premultiply(exp(A.copy(f.w).multiplyScalar(h), Q)); if (p.y < g) { p.y = g; const m = this.ctx?.map; if (m) m.normal(p.x, p.z, N, 0.5); else N.copy(S.U); const vn = v.dot(N); if (vn < 0) v.addScaledVector(N, -1.25 * vn); const sp = v.length(), drag = 4.2 * h; v.multiplyScalar(sp > drag ? 1 - drag / sp : 0); Y.set(0, 1, 0).applyQuaternion(f.q); if (Y.dot(N) < 0) Y.negate(); A.crossVectors(Y, N); f.w.multiplyScalar(Math.max(0, 1 - 5 * h)); f.q.premultiply(exp(A.multiplyScalar(Math.min(1, 16 * h)), Q)).normalize(); }
      }
    }
  }

  /** Predicts where the physics will put him back on his skis (crash.js: standUp) and gathers the body there: sits, squats. */
  #gather(dt, S, s) {
    const K = this.kept, R = this.now; if (!this.seen) { this.seen = true; this.up = 0; K.pel.copy(this.pel); K.qPel.copy(this.qPel); K.qChest.copy(this.qChest); K.qHead.copy(this.qHead); for (const i of [0, 1]) { K.wrist[i].copy(this.wrist[i]); K.hint[i].copy(this.hint[i]).normalize(); K.skiPos[i].copy(this.skiPos[i]); K.skiQuat[i].copy(this.skiQuat[i]); if (this.free[i].on) { K.skiPos[i].copy(this.skiPos[i]); } }
      N.copy(S.U); this.ctx?.map?.normal(this.base.x, this.base.z, N, 2); let h = s.rise > 0 ? s.riseTo : this.heading; if (!(s.rise > 0) && Math.hypot(N.x, N.z) > 0.05) { const down = Math.atan2(N.x, -N.z); h = down + clamp(wrapAngle(h - down), -0.75, 0.75); } this.ctx?.map?.normal(this.base.x, this.base.z, N, 0.6); A.set(Math.sin(h), 0, -Math.cos(h)); A.addScaledVector(N, -A.dot(N)).normalize(); X.crossVectors(A, N); M.makeBasis(X, N, A.negate()); this.qUp.setFromRotationMatrix(M); this.ground = (S.height ? S.height(this.base.x, this.base.z) : S.feet.y); }
    this.ground = S.height ? S.height(this.base.x, this.base.z) : S.feet.y; this.up = s.rise > 0 ? Math.max(this.up, s.rise) : Math.min(1.05, this.up + dt); this.#target(R, this.up, this.side); const u = this.up, floor = this.ground - this.base.y;
    const go = smoothstep(0, 0.42, u), late = smoothstep(0.12, 0.62, u); this.#place(this.pel, K.pel, R.pel, go, 0.02, floor); this.#swing(this.qPel, K.qPel, R.qPel, go); this.#swing(this.qChest, K.qChest, R.qChest, go); this.#swing(this.qHead, K.qHead, R.qHead, go);
    for (const i of [0, 1]) { const w = i === (this.side > 0 ? 1 : 0) ? smoothstep(0, 0.36, u) : smoothstep(0.1, 0.5, u); this.#place(this.wrist[i], K.wrist[i], R.wrist[i], w, 0.05, floor); A.copy(R.hint[i]).applyQuaternion(this.qUp); this.hint[i].lerpVectors(K.hint[i], A, w); const q = i ? late : smoothstep(0.04, 0.5, u); this.#place(this.skiPos[i], K.skiPos[i], R.skiPos[i], q, 0.12, floor); this.#swing(this.skiQuat[i], K.skiQuat[i], R.skiQuat[i], q); const f = this.free[i]; if (f.on) f.show = smoothstep(0.25, 0.72, u); }
    const r = this.rig; for (let n = 0; n < 3; n++) for (const i of [0, 1]) { const h = r.hip[i].copy(r.ot[i]).applyQuaternion(this.qPel).add(this.pel), gap = r.bend(i, this.skiPos[i], this.skiQuat[i]); C.subVectors(h, r.knee[i]).normalize(); this.skiPos[i].addScaledVector(C, gap * 0.8); const q = this.skiPos[i], g = (S.height ? S.height(this.base.x + q.x, this.base.z + q.z) : S.feet.y) - this.base.y, low = lerp(Math.max(0, g - q.y), g + 0.004 - q.y, smoothstep(0.55, 0.9, u)); q.y += low; this.pel.y += Math.max(0, low) * 0.5; const e = r.knee[i], deep = (S.height ? S.height(this.base.x + e.x, this.base.z + e.z) : S.feet.y) - this.base.y + 0.08 - e.y; if (deep > 0) { q.y += deep * 0.5 * (1 - smoothstep(0.55, 0.9, u)); this.pel.y += deep * 0.7; } }   // legs keep their length on the way, knees stay above the snow
  }
  #place(out, from, to, w, lift, floor) { A.copy(to).applyQuaternion(this.qUp); A.y += floor; out.lerpVectors(from, A, w); out.y += lift * Math.sin(w * Math.PI); }
  #swing(out, from, to, w) { P.copy(this.qUp).multiply(to); out.copy(from).slerp(P, w); }

  /** Key poses in the frame of the coming stance: origin on the snow between the boots, u = 0..1 s. */
  #target(R, u, side) {
    const squat = smoothstep(0.42, 0.98, u), sit = 1 - squat, a = side > 0 ? 1 : 0; R.pel.set(0.13 * side * sit, lerp(0.20, 0.50, squat), lerp(0.50, 0.27, squat)); R.qPel.setFromEuler(E.set(-lerp(2, 34, squat) * DEG, side * lerp(14, 4, squat) * DEG, -side * 8 * sit * DEG, 'YZX')); R.qChest.setFromEuler(E.set(-lerp(26, 62, squat) * DEG, side * lerp(-8, 0, squat) * DEG, -side * 10 * sit * DEG, 'YZX')); R.qHead.setFromEuler(E.set(-lerp(12, 22, squat) * DEG, 0, 0));
    for (const i of [0, 1]) { const m = i ? 1 : -1, prop = i === a; if (prop) R.wrist[i].set(m * lerp(0.50, 0.42, squat), lerp(0.10, 0.34, smoothstep(0.5, 1, squat)), lerp(0.58, 0.04, squat)); else R.wrist[i].set(m * lerp(0.24, 0.34, squat), lerp(0.42, 0.46, squat), lerp(0.02, -0.22, squat)); R.hint[i].set(m * 0.7, prop ? 0.1 : -0.5, 0.5); R.skiPos[i].set(m * 0.17, 0.004, 0); R.skiQuat[i].identity(); }
  }
  /** On his skis again: the squat unfolds into the living pose. */
  #stand(dt, S, s) {
    if (this.up !== 9) { this.up = 9; this.after = 0; const inv = P.copy(S.q).invert(), K = this.kept; K.pel.copy(this.pel).add(this.prev).sub(S.feet).applyQuaternion(inv); K.qPel.copy(this.qPel).premultiply(inv); K.qChest.copy(this.qChest).premultiply(inv); K.qHead.copy(this.qHead).premultiply(inv); for (const i of [0, 1]) { K.wrist[i].copy(this.wrist[i]).add(this.prev).sub(S.feet).applyQuaternion(inv); K.hint[i].copy(this.hint[i]).applyQuaternion(inv); K.skiPos[i].copy(this.skiPos[i]).add(this.prev).sub(S.feet).applyQuaternion(inv); K.skiQuat[i].copy(this.skiQuat[i]).premultiply(inv); this.free[i].on = false; } }
    this.after += dt; const u = this.after, K = this.kept; this.w = 1 - smoothstep(0.0, 0.75, u); this.wSki = 1 - smoothstep(0, 0.22, u); if (u > 0.76) { this.on = false; this.w = this.wSki = 0; return; }
    this.#put(S, this.pel, K.pel); this.#rot(S, this.qPel, K.qPel); this.#rot(S, this.qChest, K.qChest); this.#rot(S, this.qHead, K.qHead); for (const i of [0, 1]) { this.#put(S, this.wrist[i], K.wrist[i]); this.hint[i].copy(K.hint[i]).applyQuaternion(S.q); this.#put(S, this.skiPos[i], K.skiPos[i]); this.#rot(S, this.skiQuat[i], K.skiQuat[i]); }
  }
  #put(S, out, from) { out.copy(from).applyQuaternion(S.q).add(S.feet).sub(this.base); }
  #rot(S, out, from) { out.copy(from).premultiply(S.q); }
}
