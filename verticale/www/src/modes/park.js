/** Snowpark: flights are everything. A run is a line of jumps; the combo links them, the landing makes the mark. */
import { Mode } from './base.js';
import { Path } from './path.js';
import { Combo } from './scoring.js';
import { AirTracker, judge, landingWord } from './tricks.js';
import { SCORE_MEDALS, find, SKI_SETS } from './catalog.js';
import { clamp, DEG } from '../core/math.js';

const LINK = 13;                 // s to reach the next jump before the combo falls

export class ParkMode extends Mode {
  constructor(game, opts) {
    super(game, opts, 'park'); const json = this.map.json, courses = json.courses ?? [];
    this.course = courses.find((c) => c.id === opts.course && c.discipline === 'park') ?? courses.find((c) => c.discipline === 'park') ?? this.#fromFeatures(json); this.title = this.course.name; this.defaultSki = 'freestyle'; this.piste = json.pistes.find((p) => p.id === this.course.piste) ?? json.pistes[0];
    const a = this.course.start, b = this.course.finish; this.path = this.course.path ?? this.#line(a, b); this.where = { s: 0, lateral: 0, width: 0, heading: 0, dist: 0, index: 0 };
    this.kickers = this.map.features.filter((f) => this.path.project(f.x, f.z).dist < 60).map((f) => ({ f, s: this.path.project(f.x, f.z).s })).sort((p, q) => p.s - q.s);
  }
  /** The part of the piste between start and finish. */
  #line(a, b) { const P = Path.smooth(this.piste.points, 5), s0 = P.project(a[0], a[1]).s, s1 = P.project(b[0], b[1]).s, o = {}, pts = [[a[0], a[1], 40]]; if (P.project(a[0], a[1]).dist > 120 || s1 < s0 + 40) return new Path([[a[0], a[1], 40], [b[0], b[1], 40]]); for (let s = s0 + 8; s < s1 - 8; s += 8) { P.at(s, o); pts.push([o.x, o.z, o.width]); } pts.push([b[0], b[1], 40]); return new Path(pts); }
  #fromFeatures(json) { // no park on this mountain: the stretch of piste that holds the jumps, or the whole first piste
    const p = json.pistes[0], P = Path.smooth(p.points, 5), on = this.map.features.map((f) => P.project(f.x, f.z)).filter((h) => h.dist < 40).map((h) => h.s), s0 = Math.max(6, Math.min(...on, 90) - 80), s1 = Math.min(P.length - 10, Math.max(...on, 900) + 120), o = {}, at = (s) => { P.at(s, o); return [o.x, o.z, o.heading / DEG]; };
    return { id: 'park', name: `Freestyle ${p.name}`, discipline: 'park', piste: p.id, start: at(s0), finish: at(s1), gates: [], generated: true };
  }
  enter() {
    super.enter(); const [x, z, h] = this.course.start; this.ctx.props.setCourse?.(this.course); this.place(x, z, h, this.opts.skipCountdown ? 3 : 0); this.air = new AirTracker(); this.combo = new Combo(); this.score = 0; this.tricks = []; this.quality = { sum: 0, n: 0 }; this.linkT = 0; this.mult = 1; this.startCountdown(3);
  }
  exit() { super.exit(); this.ctx.props?.setCourse?.(null); }
  onLand(e) {
    if (this.over) return; const t = judge(this.air, e.clean ?? 1), flight = this.air.time; this.air.reset(); if (!t.points) return; const same = this.tricks.reduce((n, k) => n + (k.name === t.name ? 1 : 0), 0), real = t.spin || t.flips || t.grab;
    this.mult = real ? Math.min(5, this.linkT > 0 ? this.mult + 1 : 1) : this.linkT > 0 ? this.mult : 1; const p = Math.round((t.points * [1, 0.55, 0.3][Math.min(2, same)] * (1 + 0.5 * (this.mult - 1))) / 5) * 5; this.score += p; this.tricks.push({ name: t.name, points: p }); this.quality.sum += e.clean ?? 1; this.quality.n++; if (real) this.linkT = LINK; this.best = Math.max(this.best ?? 1, this.mult);
    this.line(t.name, p); this.ctx.bus.emit('trick', { name: t.name, points: p, clean: e.clean, landing: landingWord(e.clean ?? 1) }); if (this.mult > 1) this.ctx.bus.emit('combo', { value: this.mult }); if (flight > 0.75) this.say(`${landingWord(e.clean ?? 1)}${same ? ', figure déjà faite' : ''}`, (e.clean ?? 1) > 0.7 ? 'good' : 'info', 1.8); if (p > 700) this.game.skier?.cheer?.();
  }
  onCrash() { if (this.over) return; const had = this.air.time > 0.3; this.air.reset(); this.linkT = 0; this.mult = 1; this.say(had ? 'Réception manquée, figure perdue' : 'Chute', 'bad', 2.2); }
  fixedUpdate(dt, s) { super.fixedUpdate(dt, s); if (this.over) return; if (s.airborne && !s.crashed) this.air.update(dt, s); else if (this.linkT > 0 && !s.airborne) { this.linkT -= dt; if (this.linkT <= 0 && this.mult > 1) { this.ctx.bus.emit('combo:end', { points: this.score }); this.mult = 1; } } }
  update(dt) {
    super.update(dt); const s = this.game.physics.state, w = this.path.project(s.pos.x, s.pos.z, this.where.index, this.where); if (w.dist > 80) this.path.project(s.pos.x, s.pos.z, -1, w); if (this.over || this.holding) return;
    if (w.s >= this.path.length - 2) this.finish(this.scoreResults(), 2.8); else if (w.dist > 110) { this.out = (this.out ?? 0) + dt; if (this.out > 4) this.finish(this.scoreResults({ dnf: 'Sortie du snowpark' }), 1.5); } else this.out = 0;
  }
  scoreResults(extra = {}) {
    const n = new Set(this.tricks.map((t) => t.name)).size, variety = n > 2 ? (n - 2) * 150 : 0, land = this.quality.n ? Math.round(((this.quality.sum / this.quality.n) * 400) / 10) * 10 : 0, raw = this.score, total = raw + variety + (this.tricks.length > 1 ? land : 0);
    return { scored: true, score: total, parts: [{ label: 'Figures', points: raw }, { label: 'Variété', points: variety }, { label: 'Qualité des réceptions', points: this.tricks.length > 1 ? land : 0 }].filter((p) => p.points), tricks: [...this.tricks].sort((a, b) => b.points - a.points).slice(0, 8), bestCombo: this.best ?? 1, course: this.course.id, medals: this.course.medals && this.course.medals.gold > this.course.medals.bronze ? this.course.medals : SCORE_MEDALS.park, ...extra };
  }
  finishNow() { this.finish(this.scoreResults({ stopped: true }), 0.05); }
  fillHud(h) { h.title = this.title; h.time = this.time; h.score = this.score; h.combo = this.mult; h.progress = clamp(this.where.s / this.path.length, 0, 1); }
}
