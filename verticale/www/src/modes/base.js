/**
 * Common ground of every mode: run statistics, countdown with the skier held, HUD object, messages, finish run-out and results.
 * A mode is driven by game.js: enter(), fixedUpdate(dt, state) after each physics step, update(dt) once per frame, exit().
 * While `holding` is true the physics is not stepped (start hut).
 */
import { career, medalFor } from './career.js';
import { SKI_SETS, find } from './catalog.js';
import { TurnCounter } from './scoring.js';
import { clamp, damp } from '../core/math.js';

/** What a run was made of. Fed at every physics step. */
export class RunStats {
  constructor() { this.reset(); }
  reset() { this.time = 0; this.distance = 0; this.drop = 0; this.top = 0; this.g = 1; this.maxG = 1; this.air = 0; this.bestAir = 0; this.flight = 0; this.crashes = 0; this.landed = 9; this.y = null; }
  update(dt, s) {
    this.time += dt; if (this.y !== null && s.pos.y < this.y) this.drop += this.y - s.pos.y; this.y = s.pos.y; this.distance += s.speed * dt; if (!s.crashed && s.speed > this.top) this.top = s.speed;
    if (s.airborne) { this.air += dt; this.flight += dt; this.landed = 0; if (this.flight > this.bestAir) this.bestAir = this.flight; } else { this.flight = 0; this.landed += dt; }
    this.g = damp(this.g, this.landed > 0.35 && !s.crashed ? s.load : 1, 8, dt); if (this.g > this.maxG) this.maxG = this.g;     // sustained load in a turn, not the shock of a landing
  }
}

export class Mode {
  constructor(game, opts, id) {
    this.game = game; this.ctx = game.ctx; this.map = game.ctx.map; this.opts = opts; this.id = id; this.stats = new RunStats(); this.off = [];
    this.countdown = 0; this.holding = false; this.over = false; this.time = 0; this.clock = false; this.extra = null; this.settle = 0; this.course = null; this.piste = null; this.goAt = null;
    /** Turns of the run, whatever the mode: the challenges and the results count them. Modes that mark style count their own. */ this.turnCount = 0; this.bends = new TurnCounter(() => { this.turnCount++; });
    this.h = { time: undefined, countdown: undefined, speed: 0, altitude: 0, progress: undefined, gate: undefined, gates: undefined, missed: undefined, penalty: undefined, total: undefined, split: null, position: null, score: undefined, combo: undefined,
      trick: null, message: null, danger: undefined, gap: undefined, distance: undefined, phase: 'run', title: '', medalNext: null, rival: null, piste: null, turns: undefined, air: null, lesson: null, wrongWay: false };
    this.msg = { text: '', kind: 'info', t: 0, life: 0 }; this.trk = { name: '', points: 0, t: 0, life: 0 }; this.spl = { delta: 0, label: '', t: 0, life: 0 }; this.airOut = { height: 0, time: 0 }; this.timers = [this.msg, this.trk, this.spl];
  }

  // ---- life cycle (subclasses extend) ----
  enter() {
    const bus = this.ctx.bus, on = (type, fn) => this.off.push(bus.on(type, (p = {}) => { if (!p.replay && this.game.phase !== 'replay' && this.game.phase !== 'photo') fn.call(this, p); }));
    on('land', this.onLand); on('crash', (e) => { if (!this.over) this.stats.crashes++; this.onCrash(e); }); on('recover', this.onRecover); on('takeoff', this.onTakeoff); this.on = on;
  }
  exit() { for (const f of this.off) f(); this.off.length = 0; this.game.physics.way = null; if (this.over && !this.game.demo) this.ctx.input.override = null; }
  onLand() {} onCrash() {} onRecover() {} onTakeoff() {}

  /** Snow under the skis: what the time of day and the weather made of it. Race courses are prepared, so they vary less. */
  snow() {
    const { time, weather } = this.ctx.env, s = { morning: { ice: 0.3, slush: 0 }, noon: { ice: 0, slush: 0.12 }, afternoon: { ice: 0, slush: 0.22 }, sunset: { ice: 0.2, slush: 0 }, night: { ice: 0.4, slush: 0 } }[time] ?? { ice: 0, slush: 0 }, k = this.course?.gates?.length ? 0.35 : 1;
    return { ice: s.ice * k * (weather === 'snow' ? 0.3 : 1), slush: s.slush * k * (weather === 'snow' ? 0 : 1), fresh: weather === 'snow' ? 0.6 * k : 0 };
  }
  /** Places the skier and equips him. */
  place(x, z, heading, speed = 0) { const g = this.game, set = find(SKI_SETS, this.opts.skis), ski = set?.ski ?? this.defaultSki ?? 'allmountain'; g.physics.configure?.({ ski, assist: g.settings.assist, snow: this.snow() }); g.physics.reset(x, z, heading, speed); g.physics.way = this.way(); this.skis = set?.id ?? ski; }
  /** What the help of the physics may know (physics/help.js): the piste here, the gates in a race. `keep` 0..1 = how much the piste holds him. */
  way() { const m = this; return { get path() { return m.path; }, gates: null, next: null, keep: 1 }; }

  /** Holds the skier for n seconds, then calls onGo(). */
  startCountdown(n = this.opts.restarted ? 2 : 3) {                                                // shorter when he tries again
    if (this.opts.skipCountdown || n <= 0) { this.countdown = 0; this.go(); return; }
    this.count = n; this.countdown = n + 0.7; this.beep = n + 1; this.holding = true; this.ready = null; this.game.setPhase('countdown');
  }
  go() { this.holding = false; this.clock = true; this.kick = 0.42; if (!this.game.demo) { this.game.setPhase('run'); this.ctx.bus.emit('run:go', {}); } this.onGo?.(); }

  /** Common per-step work. Subclasses call super.fixedUpdate first. */
  fixedUpdate(dt, s) {
    if (this.kick > 0) { const k = Math.min(dt, this.kick) * 6.2 * (this.boost ?? 1); this.kick -= dt; s.vel.x += Math.sin(s.heading) * k; s.vel.z -= Math.cos(s.heading) * k; } // push out of the hut
    if (this.clock && !this.over) { this.goAt ??= this.game.recorder?.clock ?? 0; this.time += dt; this.stats.update(dt, s); if (!this.style) this.bends.update(dt, s); }
  }
  update(dt) {
    if (this.holding) this.#hold(dt); for (const e of this.timers) if (e.life > 0) { e.t += dt; if (e.t > e.life) e.life = 0; }
    if (this.over) this.#runOut(dt);
  }
  #hold(dt) {
    const s = this.game.physics.state, before = this.countdown; this.countdown -= dt; s.vel.set(0, 0, 0); s.speed = 0;
    if (Math.ceil(this.countdown) < this.beep && this.countdown > 0) { this.beep = Math.ceil(this.countdown); this.ctx.bus.emit('run:countdown', { n: this.beep }); }
    s.flex = damp(s.flex, 0.28 + 0.34 * clamp(1.4 - this.countdown, 0, 1), 7, dt);  // sinks onto his poles for the last beep
    const c = this.ctx.input.state, press = !this.ctx.input.override && (c.jump || c.tuck > 0.5); if (press && !this.pressed && this.countdown < 1.2) this.ready = this.countdown; this.pressed = press; // a well-timed push is rewarded
    if (this.countdown <= 0 && before > 0) { this.countdown = 0; const perfect = this.ready !== null && this.ready < 0.3; this.boost = perfect ? 1.45 : 1; if (perfect) this.say('Départ parfait', 'good', 1.6); this.go(); }
  }

  // ---- HUD ----
  say(text, kind = 'info', life = 2.6) { const m = this.msg; m.text = text; m.kind = kind; m.t = 0; m.life = life; this.ctx.bus.emit('message', { text, kind }); }
  line(name, points) { const t = this.trk; t.name = name; t.points = Math.round(points); t.t = 0; t.life = 2.4; }
  showSplit(delta, label) { const s = this.spl; s.delta = delta; s.label = label; s.t = 0; s.life = 4; }
  hud() {
    const h = this.h, s = this.game.physics?.state; if (!s) return h; h.phase = this.game.phase; h.countdown = this.holding && this.countdown > 0 && this.countdown <= this.count ? Math.ceil(this.countdown) : undefined;
    h.speed = s.speed * 3.6; h.altitude = s.pos.y; h.distance = this.stats.distance; h.message = this.msg.life > 0 ? this.msg : null; h.trick = this.trk.life > 0 ? this.trk : null; h.split = this.spl.life > 0 ? this.spl : null;
    if (s.airborne && s.airTime > 0.25) { this.airOut.height = s.pos.y - this.map.height(s.pos.x, s.pos.z); this.airOut.time = s.airTime; h.air = this.airOut; } else h.air = null; this.fillHud?.(h, s);
    if (this.game.replay && h.time !== undefined) h.time = this.tapeTime(); return h;
  }
  /** Race clock at the moment shown by the replay: the timing board runs again, from 0 at the start. */
  tapeTime() { const g = this.game; return clamp(g.replay.t + g.recorder.offset - (this.goAt ?? 0), 0, this.time); }

  // ---- end of the run ----
  /** The skier brakes by himself, then the results are shown. extra: fields merged into the results. */
  finish(extra = {}, delay = 2.6) {
    if (this.over) return; this.over = true; this.clock = false; this.holding = false; this.kick = 0; this.countdown = 0; this.settle = 0; this.delay = delay; const r = (this.results = this.makeResults(extra));
    if (this.game.demo) return;
    if (!r.dnf || r.keepRecord) this.onBeforeReward?.(r); r.reward = career.finish(r); r.newRecord = Boolean(r.reward?.newRecord);
    this.game.setPhase('finished'); this.ctx.bus.emit('run:finish', { time: r.time, medal: r.medal, newRecord: r.newRecord, dnf: r.dnf, mode: r.mode }); if (!r.dnf && (r.medal || r.newRecord || r.won)) this.game.skier?.celebrate?.(r.medal ?? 'record');
    this.ctx.input.override = (dt, i) => this.brake(dt, i);
  }
  /** Autopilot of the run-out: straight line, then a long hockey stop. */
  brake(dt, i) { const s = this.game.physics.state, t = this.settle; i.tuck = 0; i.jump = false; i.spin = i.flip = 0; i.grab = null; i.brake = t < 0.25 ? 0 : Math.min(1, (t - 0.25) * 2.5); i.steer = damp(i.steer, s.speed > 3 && t > 0.6 ? (this.stopSide ??= s.edge < 0 ? -1 : 1) * 0.55 : 0, 3, dt); }
  #runOut(dt) {
    const before = this.settle; this.settle += dt; const s = this.game.physics.state; if (this.settle > 1.1) s.speed < 0.6 && s.vel.multiplyScalar(Math.exp(-6 * dt));
    if (before < 1.5 && this.settle >= 1.5 && this.shotEnd === undefined && !this.caught && !this.game.demo) this.game.rig.setMode('orbit'); // the winner turns round for the cameras
    if (before < this.delay && this.settle >= this.delay) { if (this.game.demo) { this.onDemoEnd?.(); return; } this.ctx.bus.emit('run:end', this.results); this.game.onRunEnd(this.results); }
  }
  makeResults(extra) {
    const t = this.stats, v = (x) => Math.round(x * 36) / 10, json = this.map.json;
    const r = { mode: this.id, map: this.map.id, course: this.course?.id ?? this.piste?.id ?? this.id, name: this.title ?? '', mountain: json.name, time: this.time, penalty: 0, total: this.time, splits: [], record: null, medal: null, medals: null, scored: false, score: undefined, tricks: [],
      topSpeed: v(t.top), avgSpeed: t.time > 0 ? v(t.distance / t.time) : 0, distance: Math.round(t.distance), drop: Math.round(t.drop), maxG: Math.round(t.maxG * 10) / 10, airTime: Math.round(t.air * 100) / 100, bestAir: Math.round(t.bestAir * 100) / 100, missed: 0, crashed: t.crashes > 0, crashes: t.crashes, dnf: null, skis: this.skis, race: false, turns: this.turnCount, ...extra };
    r.key ??= `${r.map}/${r.course}`; const old = career.profile.records[r.key]; r.record = old ? (r.scored ? old.score : old.time) ?? null : null;
    if (r.medals && !r.dnf) r.medal = medalFor(r.scored ? r.score : r.total, r.medals, r.scored); return r;
  }
  /** Ends an endless run from the pause menu. */
  finishNow() { this.finish({}, 0.05); }
}
