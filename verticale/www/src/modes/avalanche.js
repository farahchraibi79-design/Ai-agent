/** The slab breaks above the skier: reach the valley before the powder front does. Rules here, pursuit in pursuit.js, picture in avalancheFx.js. */
import * as THREE from 'three';
import { Mode } from './base.js';
import { Path } from './path.js';
import { chainPistes } from './courses.js';
import { Pursuit, frontLead } from './pursuit.js';
import { AvalancheFx } from './avalancheFx.js';
import { AirTracker, judge } from './tricks.js';
import { SCORE_MEDALS } from './catalog.js';
import { clamp, clamp01, damp, smoothstep, DEG } from '../core/math.js';

const CROWN = 62, REACH = 2500, INTRO = 4.4;       // m from the skier up to the fracture, longest escape in m, s of opening shot
const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();

export class AvalancheMode extends Mode {
  constructor(game, opts) {
    super(game, opts, 'avalanche'); const list = this.map.json.pistes; this.piste = list.find((p) => p.id === opts.piste) ?? this.#steepest(list); let line = chainPistes(this.map.json, this.piste, 1500); if (new Path(line).length < 900) { this.piste = this.#steepest(list); line = chainPistes(this.map.json, this.piste, 1500); } this.path = Path.smooth(line, 5); this.title = `Avalanche, ${this.piste.name}`; this.defaultSki = 'freeride';
    this.where = { s: 0, lateral: 0, width: 0, heading: 0, dist: 0, index: 0 }; this.end = this.path.length - 14; this.top = this.#slab(); this.pursuit = new Pursuit({ start: this.top - CROWN, length: this.path.length - 90, difficulty: opts.difficulty ?? 1 }); this.fx = new AvalancheFx(this.ctx, this.path);
    this.st = { s: this.pursuit.start, v: 0, t: 0, axis: 0, danger: 0, heading: 0, playerV: 0, live: true, buried: 0 }; this.extra = [0, 0, 0, 0, 0, 0]; this.introT = 0; this.tmp = { x: 0, z: 0, heading: 0, width: 0 }; this.buried = 0; this.warnT = 0; this.air = new AirTracker(); this.bonus = 0; this.tricks = [];
  }
  /** Steepest long piste: that is where slabs break. */
  #steepest(list) { let best = list[0], bv = -1; for (const p of list) { const P = new Path(p.points), a = p.points[0], b = p.points.at(-1), g = (this.map.height(a[0], a[1]) - this.map.height(b[0], b[1])) / P.length, v = g * Math.min(1, P.length / 1500); if (v > bv) { bv = v; best = p; } } return best; }

  /** Where the slab lies: the steepest slope right above and around the start, with a fair distance left to the valley. */
  #slab() { const L = this.path.length, a = {}, b = {}, from = Math.max(100, L - REACH), to = Math.max(from, L - 1300); let best = from, bv = -1; for (let s = from; s <= to; s += 25) { this.path.at(s - 90, a); this.path.at(s + 60, b); const drop = this.map.height(a.x, a.z) - this.map.height(b.x, b.z); if (drop > bv) { bv = drop; best = s; } } return best; }

  enter() {
    super.enter(); this.ctx.props.setCourse?.(null); const P = {}; this.path.at(this.top, P); this.place(P.x, P.z, P.heading / DEG, this.opts.skipCountdown ? 7 : 0); this.ready = this.fx.init().then(() => { if (this.pre) this.prewarm(this.pre); });
    if (this.opts.skipCountdown) { this.pursuit.release(); this.pursuit.v = 9; this.pre = 2; this.go(); this.ctx.bus.emit('avalanche:start', {}); } else { this.holding = true; this.game.setPhase('countdown'); this.shot = true; if (this.opts.restarted) this.introT = 0.8; }
  }
  /** Runs the powder alone for a while (captures and replays start with a full cloud). */
  prewarm(t) { const s = this.st; for (let i = 0; i < t * 30; i++) { s.t += 1 / 30; s.playerV = 8; s.heading = this.where.heading; s.v = this.pursuit.v; s.s = this.pursuit.s; this.fx.update(1 / 30, s); } }
  exit() { super.exit(); this.fx.dispose(); this.game.fx.impact = 0; }
  onGo() { this.game.rig.setMode(this.game.cameraMode); this.shot = false; }

  update(dt) {
    super.update(dt); const g = this.game, s = g.physics.state, w = this.path.project(s.pos.x, s.pos.z, this.where.index, this.where), st = this.st, P = this.pursuit; if (w.dist > 90) this.path.project(s.pos.x, s.pos.z, -1, w);
    if (this.shot) this.#intro(dt, s, w);
    if (P.released) st.t += dt;
    if (P.released && !this.holding) { const along = Math.max(0, s.vel.x * Math.sin(w.heading) - s.vel.z * Math.cos(w.heading)); P.update(dt, w.s, along / Math.max(0.6, Math.cos(Math.atan(this.#slope(w)))), Math.max(0, frontLead(w.lateral - st.axis, st.t)) * clamp01(st.t / 6), smoothstep(0.35, 0.8, s.tuck) * (1 - smoothstep(0.5, 0.9, Math.abs(s.edge)))); } else if (P.released) { P.v = damp(P.v, 9, 0.8, dt); P.s += P.v * dt * 0.35; }
    if (this.caught) this.buried = Math.min(1, this.buried + dt * 1.6);
    st.s = P.s; st.v = P.v; st.axis = damp(st.axis, w.lateral, 0.6, dt); st.danger = P.danger; st.heading = w.heading; st.playerV = s.speed; st.live = !P.spent; st.buried = this.buried; this.fx.update(dt, st); const x = this.extra; x[0] = P.s; x[1] = P.v; x[2] = P.danger; x[3] = st.t; x[4] = this.buried; x[5] = P.spent ? 0 : 1;
    this.#feel(dt, s, P); if (this.shotEnd !== undefined) this.#outro(dt, s, w); if (this.over || this.holding) return;
    if (P.caught) this.#bury(s); else if (w.s > this.end || (P.spent && s.speed < 2)) this.#saved(); else if (w.dist > 170) { this.out = (this.out ?? 0) + dt; if (this.out > 2) this.#saved(); } else this.out = 0;
  }
  #slope(w) { const m = this.map, a = this.tmp; this.path.at(w.s, a); return (m.height(a.x, a.z) - m.height(a.x + Math.sin(a.heading) * 8, a.z - Math.cos(a.heading) * 8)) / 8; }
  /** Shaking ground, blast in the back, warnings. */
  #feel(dt, s, P) {
    const d = P.danger; this.game.fx.impact = Math.max(this.game.fx.impact * Math.exp(-4 * dt), P.released ? smoothstep(0.5, 1, d) * 0.16 + this.buried * 0.4 : 0); if (!this.holding && !this.over && !s.airborne && d > 0.7) { const k = (d - 0.7) * 3.2 * dt; s.vel.x += Math.sin(this.where.heading) * k; s.vel.z -= Math.cos(this.where.heading) * k; } // the air it pushes
    this.beat = (this.beat ?? 0) + dt; if (this.beat > 0.1 && P.released && !this.over) { this.beat = 0; this.ctx.bus.emit('avalanche:danger', { level: d, gap: P.gap }); }
    this.warnT -= dt; if (this.over || this.holding || this.warnT > 0) return; if (d > 0.86) { this.warnT = 7; this.say('Elle est sur vous, tout droit !', 'bad', 1.8); } else if (d > 0.62 && (this.lastD ?? 0) <= 0.62) { this.warnT = 6; this.say('Elle vous rattrape', 'bad', 1.8); } else if (d < 0.2 && (this.lastD ?? 0) > 0.35) { this.warnT = 8; this.say('Vous prenez de l’avance', 'good', 1.8); } this.lastD = d;
  }
  /** Opening shot: the skier waits, a crack runs across the slope above him, the slab goes. */
  #intro(dt, s, w) {
    const g = this.game, before = this.introT, t = (this.introT += dt), h = w.heading, at = (k) => before < k && t >= k; g.rig.setMode('free');
    if (at(1)) { this.pursuit.release(); this.ctx.bus.emit('avalanche:start', {}); g.fx.impact = 0.9; } if (at(2.5)) this.say('Avalanche, foncez !', 'bad', 2.4);
    const k = smoothstep(0, INTRO, t); this.#frame(s, h, 6.4 - 1.8 * k, 2.3 - 0.9 * k, 0.8 - 0.25 * k, 6 + 5 * k, Math.sin(t * 31) * 0.02 * g.fx.impact, 0.36);
    const c = this.ctx.input.state; if (!this.ctx.input.override && (c.jump || c.tuck > 0.5) && t > 1.6 && t < INTRO - 0.5) this.introT = INTRO; if (this.introT >= INTRO) this.go();
  }
  /** Low camera in front of the skier, looking up: both in the picture, the man at the bottom, the slope and the cloud above him. */
  #frame(s, h, r, side, height, sky, shake, tilt, at = null) {
    const cam = this.ctx.camera, back = 42; side *= Math.min(1, cam.aspect); if (at) A.copy(at); else { A.set(s.pos.x + Math.sin(h) * r + Math.cos(h) * side, 0, s.pos.z - Math.cos(h) * r + Math.sin(h) * side); A.y = this.map.height(A.x, A.z) + height; }
    cam.position.set(A.x + shake, A.y + shake * 1.3, A.z); B.set(s.pos.x - Math.sin(h) * back, 0, s.pos.z + Math.cos(h) * back); B.y = this.map.height(B.x, B.z) + sky; const d = Math.hypot(B.x - A.x, B.z - A.z), feet = Math.atan2(s.pos.y - A.y, Math.hypot(s.pos.x - A.x, s.pos.z - A.z));
    B.y = A.y + Math.tan(clamp(Math.atan2(B.y - A.y, d), feet + 0.14, feet + tilt)) * d; cam.fov = 50; cam.updateProjectionMatrix(); cam.lookAt(B);
  }
  #bury(s) {
    this.caught = true; this.ctx.bus.emit('avalanche:buried', {}); this.say('Enseveli', 'bad', 3); const g = this.game; if (g.physics.crash) g.physics.crash('avalanche'); else s.crashed = true; g.slowMotion?.(0.45, 2.2); this.finish(this.#results(false), 3);
  }
  #saved() { this.say('Vous êtes hors de danger', 'good', 3); this.pursuit.length = Math.min(this.pursuit.length, this.where.s - 45); this.finish(this.#results(true), 3.6); this.shotEnd = 0; }
  /** Last picture: the skier brakes, the cloud settles behind him. */
  #outro(dt, s, w) { this.shotEnd += dt; if (this.shotEnd < 0.9 || this.game.demo) return; const g = this.game, h = w.heading; if (g.rig.mode !== 'free') g.rig.setMode('free'); this.#frame(s, h, 5.2 + this.shotEnd * 0.3, 1.8, 0.7, 9, 0, 0.38); }

  fixedUpdate(dt, s) { super.fixedUpdate(dt, s); if (s.airborne) this.air.update(dt, s); }
  onLand(e) { if (this.over) return; const t = judge(this.air, e.clean ?? 1); this.air.reset(); if (t.points) { this.bonus += t.points; this.tricks.push({ name: t.name, points: t.points }); this.line(t.name, t.points); this.ctx.bus.emit('trick', { name: t.name, points: t.points }); } }
  onCrash() { this.air.reset(); if (!this.over && !this.caught) this.say('Relevez-vous, vite', 'bad', 1.8); }
  #results(survived) {
    const part = clamp01((this.where.s - this.top) / (this.end - this.top)), medals = SCORE_MEDALS.avalanche, medal = survived || part >= medals.gold ? 'gold' : part >= medals.silver ? 'silver' : part >= medals.bronze ? 'bronze' : null;
    const parts = [{ label: 'Distance', points: Math.round(this.stats.distance * 2) }, { label: 'Survie', points: Math.round(this.time * 20) }, { label: 'Figures', points: Math.round(this.bonus) }, { label: 'Vallée atteinte', points: survived ? 2000 : 0 }].filter((p) => p.points);
    return { scored: true, score: parts.reduce((n, p) => n + p.points, 0), parts, survived, medal, tricks: this.tricks.slice().sort((a, b) => b.points - a.points).slice(0, 8), course: this.piste.id, key: `${this.map.id}/avalanche-${this.piste.id}`, progress: part };
  }
  finishNow() { this.finish({ ...this.#results(false), dnf: 'Abandon' }, 0.05); }
  /** Replay: the recorded front drives the picture. extra = this.extra at that moment. */
  replayFrame(dt, x, s, restarted) { const w = this.path.project(s.pos.x, s.pos.z, -1, this.where); if (x[3] <= 0) { this.fx.group.visible = false; return; } if (restarted) this.st.axis = w.lateral; Object.assign(this.st, { s: x[0], v: x[1], danger: x[2] * 0.8, t: x[3], axis: damp(this.st.axis, w.lateral, 0.6, dt), heading: w.heading, playerV: s.speed, buried: x[4], live: x[5] > 0.5 }); if (restarted) { this.fx.clear(); for (let i = 0; i < 40; i++) this.fx.update(1 / 20, this.st); } this.fx.update(dt, this.st); this.game.fx.impact = 0; this.#flee(dt, s, w, restarted); }
  /** Replay shot no television camera could dare: racing down in front of the skier, looking back at the cloud. Alternates with the TV cameras. */
  #flee(dt, s, w, cut) {
    const g = this.game, T = 15, c = (this.shotT = (cut ? 0 : this.shotT) + dt) % T, mine = c < 8; if (!mine) { if (g.rig.mode === 'free') g.rig.setMode('tv'); return; }
    const fresh = cut || g.rig.mode !== 'free', k = c / 8, side = (Math.floor(this.shotT / T) % 2 ? -1 : 1) * (4.5 - 2.5 * k), P = this.tmp; if (fresh) g.rig.setMode('free'); this.path.at(w.s + 7 + 7 * k, P); const u = this.st.axis + side * Math.min(1, this.ctx.camera.aspect);
    C.x = P.x + Math.cos(P.heading) * u; C.z = P.z + Math.sin(P.heading) * u; const y = this.map.height(C.x, C.z) + 1.1 + 1.6 * k; C.y = fresh ? y : Math.max(y - 0.6, damp(C.y, y, 7, dt)); this.#frame(s, w.heading, 0, 0, 0, 14, 0, 0.34, C);
  }
  fillHud(h) { h.title = this.title; h.time = this.time; h.progress = clamp((this.where.s - this.top) / (this.end - this.top), 0, 1); h.danger = this.pursuit.released ? this.pursuit.danger : 0; h.gap = this.pursuit.released && !this.holding ? Math.max(0, this.pursuit.gap) : undefined; h.score = Math.round(this.stats.distance * 2 + this.time * 20 + this.bonus); }
}
