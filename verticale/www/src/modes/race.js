/** Timed races: slalom, giant slalom, downhill. */
import { Mode } from './base.js';
import { Referee, splitGates, paceTime, PENALTY, MAX_ROW, PATIENCE } from './gates.js';
import { Path } from './path.js';
import { pickCourse } from './courses.js';
import { career, medalFor } from './career.js';
import { DISCIPLINES } from './catalog.js';
import { GhostRecorder, GhostStore } from './ghost.js';
import { clamp, wrapAngle } from '../core/math.js';

export const ghosts = (storage) => new GhostStore(storage);
const REACH = 0.3;                       // m: shoulder and arm over the skis when upright

export class RaceMode extends Mode {
  constructor(game, opts, id) {
    super(game, opts, id); const c = (this.course = pickCourse(this.map.json, { course: opts.course, discipline: opts.discipline ?? (DISCIPLINES[id]?.gate ? id : undefined), piste: opts.piste })); if (!c) throw new Error('Aucun tracé sur cette montagne');
    this.discipline = c.discipline; if (id === 'race') this.id = DISCIPLINES[c.discipline]?.gate ? c.discipline : 'gs'; this.title = c.name; this.defaultSki = DISCIPLINES[c.discipline]?.skis; this.path = Path.course(c, this.map.json.pistes?.find((p) => p.id === c.piste)); let at = -1; this.gateS = c.gates.map((g) => { const h = this.path.project(g.x, g.z, at); at = h.index; return h.s; }); this.where = { s: 0, lateral: 0, width: 0, heading: 0, dist: 0, index: 0 };
    this.pisteWidth = 26; this.key = `${this.map.id}/${c.id}`; this.recorder = new GhostRecorder(); this.splitAt = splitGates(c.gates.length); this.marks = this.splitAt.map((i) => this.gateS[i] / this.path.length); this.splits = [];
    this.referee = new Referee(c, { onGate: (i, ok, t, straddle) => this.#gate(i, ok, t, straddle), onHit: (i, side, v) => this.#hit(i, side, v), onFinish: (t) => this.#line(t) }); this.referee.maxRow = (game.settings?.assist ?? 1) >= 0.5 ? PATIENCE : MAX_ROW;
  }
  enter() {
    super.enter(); const [x, z, h] = this.course.start; this.ctx.props.setCourse?.(this.course); this.place(x, z, h, this.opts.skipCountdown ? 2 : 0); this.last = { x, z };
    // Splits are compared with the best run; without one, with the pace of the next medal.
    const rec = career.record(this.map.id, this.course.id), m = this.course.medals, L = this.path.length;
    this.reference = rec?.splits?.length === this.splitAt.length ? { label: 'record', at: rec.splits } : { label: 'or', at: this.splitAt.map((i) => paceTime(this.gateS[i] / L, m?.gold ?? L / 16)) };
    const have = m && rec?.time ? medalFor(rec.time, m) : null, medal = have === 'gold' ? null : have === 'silver' ? 'gold' : have === 'bronze' ? 'silver' : 'bronze'; this.target = m && medal ? { medal, target: m[medal] } : null;
    this.startCountdown();
  }
  exit() { super.exit(); this.ctx.props?.setCourse?.(null); }
  way() { const R = this.referee; return { path: this.path, gates: R.gates, next: () => R.next, keep: 0 }; }
  onGo() { this.ctx.props.openGate?.(); }
  onCrash() { if (!this.over) this.say('Chute', 'bad', 1.8); }

  fixedUpdate(dt, s) {
    const t0 = this.time; super.fixedUpdate(dt, s); if (this.over || !this.clock) { this.last.x = s.pos.x; this.last.z = s.pos.z; return; }
    this.recorder.sample(t0, s); this.sub = t0; const lean = Math.sin(s.lean) * 0.62, L = this.last;
    this.referee.advance(L.x, L.z, s.pos.x, s.pos.z, t0, this.time, s.speed, REACH + Math.max(0, -lean), REACH + Math.max(0, lean)); L.x = s.pos.x; L.z = s.pos.z;
  }
  update(dt) {
    super.update(dt); if (this.over || this.holding) return; const s = this.game.physics.state, w = this.path.project(s.pos.x, s.pos.z, this.where.index, this.where); if (w.dist > 60) this.path.project(s.pos.x, s.pos.z, -1, w);
    this.#course(dt, s, w);
  }
  /** Off the course or heading the wrong way. */
  #course(dt, s, w) {
    const back = s.speed > 3 && !s.airborne && !s.crashed && Math.abs(wrapAngle(Math.atan2(s.vel.x, -s.vel.z) - w.heading)) > 2; this.backT = back ? (this.backT ?? 0) + dt : 0; this.h.wrongWay = this.backT > 1.2; if (this.h.wrongWay && this.backT - dt <= 1.2) this.say('Mauvais sens', 'bad', 2.2);
    const out = w.dist > this.pisteWidth + 14; this.outT = out ? (this.outT ?? 0) + dt : 0; if (out && this.outT > 1 && this.outT - dt <= 1) this.say('Revenez vers les portes', 'bad', 3);
    if (this.outT > 12 || w.dist > 180) this.#abandon('Sortie de piste');
    const g = this.referee.gates[this.referee.next]; if (g) { const d = (s.pos.x - g.x) * g.fx + (s.pos.z - g.z) * g.fz; this.gateDistance = -d; }
  }
  #gate(i, ok, t, straddle) {
    const n = this.splitAt.indexOf(i); let split = null; const pen = this.referee.penalty;
    if (n >= 0) { const total = t + pen, delta = total - this.reference.at[n]; split = { index: n, label: `Inter ${n + 1}`, time: total, delta }; this.splits.push(split); this.showSplit(delta, this.reference.label); this.ctx.bus.emit('split', { index: n, delta, label: this.reference.label, time: total }); }
    this.ctx.bus.emit('gate', { index: i, ok, split, missed: this.referee.missed }); this.ctx.props.passGate?.(i, ok);
    if (!ok) { if (this.referee.disqualified) this.#abandon(this.referee.maxRow === MAX_ROW ? 'Trois portes manquées' : 'Cinq portes manquées'); else this.say(`${straddle ? 'Porte enfourchée' : 'Porte manquée'}, +${PENALTY} s`, 'bad', 2.2); }
  }
  #hit(i, side, speed) { this.ctx.props.hitGate?.(i, side, speed); this.ctx.bus.emit('gatehit', { index: i, side, speed }); }
  #line(t) { this.time = t; this.complete(); }
  #abandon(reason) { if (this.over) return; this.say(reason === 'Sortie de piste' ? 'Vous êtes trop loin du tracé' : 'Disqualifié', 'bad', 3); this.finish(this.raceResults({ dnf: reason }), 2); }
  /** Overridden by the duel. */
  complete() { this.finish(this.raceResults({})); }
  raceResults(extra) {
    const R = this.referee, total = this.time + R.penalty;
    return { race: true, course: this.course.id, discipline: this.discipline, time: this.time, penalty: R.penalty, total, missed: R.missed, gates: R.gates.length, medals: this.course.medals ?? null, splits: this.splits.map((s) => ({ label: s.label, time: s.time, delta: s.delta, reference: this.reference.label })), ghostKey: this.key, ...extra };
  }
  onBeforeReward(r) { // keep the ghost only when it is the new best
    if (r.dnf || r.ranked === false || (r.record && r.total >= r.record)) return; const store = ghosts(this.ctx.storage), text = this.recorder.encode(); queueMicrotask(() => store.put(this.key, text, r.total));
  }
  fillHud(h, s) {
    const R = this.referee; h.title = this.title; h.time = this.time; h.penalty = R.penalty; h.total = this.time + R.penalty; h.gates = R.gates.length; h.gate = R.next; h.missed = R.missed; h.progress = this.over && !this.results?.dnf ? 1 : clamp(this.where.s / this.path.length, 0, 1); h.medalNext = this.target;
  }
}
