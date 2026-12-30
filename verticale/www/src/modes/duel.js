/** Same course, same start: against a rival on skis, or against your own best run. */
import { RaceMode } from './race.js';
import { Rival, Ghost } from './companion.js';
import { GhostStore, ghostPenalties } from './ghost.js';
import { career } from './career.js';
import { PENALTY } from './gates.js';
import { RIVALS, find } from './catalog.js';
import { Path } from './path.js';
import { Recorder } from './recorder.js';
import { clamp, DEG } from '../core/math.js';

const CELL = 4;                  // m of course per time stamp

/** When did each racer reach each stretch of the course? Gives an honest time gap at any moment. Pure logic. */
export class GapMeter {
  constructor(length) { this.n = Math.ceil(length / CELL) + 2; this.a = new Float32Array(this.n).fill(-1); this.b = new Float32Array(this.n).fill(-1); this.sa = 0; this.sb = 0; this.delta = 0; }
  static mark(row, from, to, time) { const i0 = Math.floor(Math.max(0, from) / CELL) + 1, i1 = Math.floor(Math.max(0, to) / CELL); for (let i = i0; i <= i1 && i < row.length; i++) if (row[i] < 0) row[i] = time; }
  /** Progress in metres of the player (a) and the rival (b). Returns player time - rival time: negative = the player leads. */
  update(sa, sb, time) {
    GapMeter.mark(this.a, this.sa, sa, time); GapMeter.mark(this.b, this.sb, sb, time); if (sa > this.sa) this.sa = sa; if (sb > this.sb) this.sb = sb; const k = Math.floor(Math.min(this.sa, this.sb) / CELL); if (k < 1 || k >= this.n) return this.delta;
    const ta = this.a[k], tb = this.b[k]; if (ta >= 0 && tb >= 0) this.delta = ta - tb; return this.delta;
  }
}

export class DuelMode extends RaceMode {
  constructor(game, opts) {
    const id = opts.rival ?? 'confirme', json = game.ctx.map.json, race = json.courses?.find((c) => c.id === opts.course) ?? json.courses?.find((c) => c.discipline === (opts.discipline ?? 'gs')); super(game, { ...opts, course: race?.id, discipline: opts.discipline ?? 'gs' }, 'duel');
    this.info = find(RIVALS, id) ?? RIVALS[1]; this.title = `Duel, ${this.course.name}`; this.meter = new GapMeter(this.path.length); this.pos = { delta: 0 }; this.rivalHud = { name: this.info.name }; this.rivalAt = { s: 0, lateral: 0, width: 0, heading: 0, dist: 0, index: 0 }; this.rivalTime = null; this.faults = []; this.lead = 0;
  }
  enter() {
    this.ghostRun = this.info.id === 'ghost'; if (this.ghostRun) { const store = new GhostStore(this.ctx.storage); this.data = store.get(this.key); /* what he has to beat is an official time: with its penalties */ this.official = store.time(this.key) ?? career.record(this.map.id, this.course.id)?.time ?? null; if (!this.data) { this.ghostRun = false; this.info = RIVALS[1]; this.rivalHud.name = this.info.name; this.noGhost = true; } }
    super.enter(); const P = { x: 0, z: 0, heading: 0, width: 0 }; Path.course(this.course).at(3, P);
    if (this.ghostRun) { this.other = new Ghost(this.game, this.data); this.rivalTime = this.official ?? this.other.duration; this.faults = ghostPenalties(this.data, this.course, this.rivalTime); }
    else {
      const piste = this.map.json.pistes.find((p) => p.id === this.course.piste) ?? this.map.json.pistes[0], side = 1.5, rx = Math.cos(P.heading) * side, rz = Math.sin(P.heading) * side, g = this.game.physics.state; // side by side, just below the start hut
      this.place(P.x - rx, P.z - rz, P.heading / DEG, g.speed > 0.1 ? 2 : 0); this.last.x = this.game.physics.state.pos.x; this.last.z = this.game.physics.state.pos.z;
      this.other = new Rival(this.game, this.course, piste, { skill: this.info.skill, ski: this.defaultSki, outfit: this.info.outfit }); this.other.physics.reset(P.x + rx, P.z + rz, P.heading / DEG, g.speed > 0.1 ? 2 : 0);
    }
    this.ready = this.other.init(); if (this.noGhost) this.say('Pas encore de fantôme ici : Matteo prend sa place', 'info', 4); if (this.clock && !this.ghostRun) this.other.kick = 0.42;
  }
  exit() { super.exit(); this.other?.dispose(); this.other = null; this.tape = null; }
  onGo() { super.onGo(); if (this.other && !this.ghostRun) this.other.kick = 0.42; }
  /** The rival has his own tape, dated on the clock of the main one. */
  #record(dt) { const main = this.game.recorder; if (!this.game.taping || !main) return; if (!this.tape) { this.tape = new Recorder({ hz: 30, seconds: main.cap / main.hz, extra: 0 }); this.tape.bind(this.other.state); this.tapeAt = main.clock; } this.tape.sample(dt); }
  replayFrame(dt, x, s, restarted, now) {
    const o = this.other; if (!o) return; if (this.ghostRun) { o.update(dt, Math.max(0, now - (this.goAt ?? 0))); return; }
    if (!this.tape) return; if (restarted) o.trail.on = false; this.tape.read(now - this.tapeAt - this.tape.offset); o.update(dt);
  }
  fixedUpdate(dt, s) {
    super.fixedUpdate(dt, s); if (!this.other || this.ghostRun || (!this.clock && !this.over)) return; const r = this.other, v = r.state.vel; r.wait = this.info.patience ? clamp((this.meter.delta - this.info.patience) * 0.16, 0, 0.42) : 0; r.fixedUpdate(dt); r.keepOff(s, dt); this.#record(dt);
    // The amateurs give a little and take a little; the professional does not.
    if (this.info.id !== 'expert' && !r.stopping && !this.over) { const k = clamp(this.meter.delta * 0.006, -0.012, 0.012) * -1; v.multiplyScalar(1 + k * dt * 2 * (r.state.speed > 5 ? 1 : 0)); }
  }
  update(dt) {
    super.update(dt); const o = this.other; if (!o) return; if (this.ghostRun) o.update(dt, this.time + (this.over ? this.settle : 0)); else o.update(dt); const p = o.state.pos, w = this.path.project(p.x, p.z, this.rivalAt.index, this.rivalAt); if (w.dist > 60) this.path.project(p.x, p.z, -1, w);
    if (!this.ghostRun && this.rivalTime === null && w.s >= this.path.length - 0.5) { this.rivalTime = this.time + (this.over ? this.settle : 0); o.stopping = true; if (!this.over) this.say(`${this.info.name} est arrivé`, 'bad', 2.4); }
    if (this.over || this.holding) return; let owed = this.referee.penalty; for (const t of this.faults) if (t <= this.time) owed -= PENALTY; this.pos.delta = this.meter.update(this.where.s, w.s, this.time) + owed;      // the gap as the results will count it: penalties of both included
    const lead = this.pos.delta < -0.04 ? 1 : this.pos.delta > 0.04 ? -1 : this.lead; if (lead !== this.lead) { if (this.lead) this.ctx.bus.emit('rival', { ahead: lead > 0, delta: this.pos.delta }); this.lead = lead; }
  }
  complete() {
    // The rival is still on his way when he lost: his time is his present gap added to ours.
    const mine = this.time + this.referee.penalty, his = this.rivalTime ?? this.time + Math.max(0.05, (this.path.length - this.rivalAt.s) / Math.max(6, this.other?.state.speed ?? 12)), won = mine < his; this.say(won ? 'Vous gagnez le duel' : `${this.info.name} l’emporte`, won ? 'good' : 'bad', 3);
    const gapToRival = Math.round((mine - his) * 100) / 100; if (this.ghostRun) { this.finish(this.raceResults({ won, gapToRival, rival: this.info.name, rivalTime: his, rivalXp: won ? this.info.xp : 0 })); return; } // against yourself it is a real race: record and medal count
    this.finish(this.raceResults({ won, gapToRival, rival: this.info.name, rivalTime: his, medals: null, medal: won ? this.info.medal : null, key: `${this.map.id}/duel-${this.info.id}-${this.course.id}`, rivalXp: won ? this.info.xp : 0 }));
  }
  onBeforeReward(r) { if (this.ghostRun) super.onBeforeReward(r); }
  fillHud(h, s) { super.fillHud(h, s); h.medalNext = null; h.rival = this.rivalHud; h.position = this.holding ? null : this.pos; }
}
