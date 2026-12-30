/** Free skiing: any piste or none, marks for style, other people on the slope. Also the base of the menu backdrop. */
import { Mode } from './base.js';
import { Path } from './path.js';
import { StyleScorer } from './scoring.js';
import { Traffic } from './companion.js';
import { freeMedals } from './catalog.js';
import { freeLength, joined } from './courses.js';
import { clamp, DEG } from '../core/math.js';

export const LEVELS = { verte: 'Piste verte', bleue: 'Piste bleue', rouge: 'Piste rouge', noire: 'Piste noire' };

export class FreeMode extends Mode {
  constructor(game, opts) {
    super(game, opts, 'free'); const list = this.map.json.pistes, c = opts.course && this.map.json.courses?.find((e) => e.id === opts.course && e.discipline === 'free'); this.route = c || null; // a named itinerary: its own start, finish and medals
    this.piste = list.find((p) => p.id === (opts.piste ?? c?.piste)) ?? list[0]; this.path = Path.smooth(this.piste.points, 5); this.title = this.piste.name; this.defaultSki = 'allmountain';
    this.where = { s: 0, lateral: 0, width: 0, heading: 0, dist: 0, index: 0 }; this.pisteOut = { name: this.piste.name, level: this.piste.level, on: true }; this.others = list.length > 1 ? list.map((p) => ({ p, path: new Path(p.points) })) : null; this.t = 0;
    this.length = this.path.length; this.first = this.piste; this.planned = freeLength(this.map.json, this.piste); if (c) { this.title = c.name; this.course = c; const a = this.path.project(c.start[0], c.start[1]).s, b = this.path.project(c.finish[0], c.finish[1]).s; if (b > a + 100) { this.opts = { ...opts, from: Math.max(6, a) }; this.length = Math.min(this.length, b + 12); } }
    if (opts.to > (opts.from ?? 0)) { this.length = Math.min(this.length, opts.to); this.others = null; } // the menu film cuts where the light is lost, whatever joins there
  }
  enter() {
    super.enter(); const g = this.game, P = { x: 0, z: 0, heading: 0, width: 0 }; this.path.at(this.opts.from ?? 6, P); this.place(P.x, P.z, P.heading / DEG, this.opts.skipCountdown || g.demo ? 5 : 6.5);    // already gliding: the first gesture must turn him at once
   
    this.style = new StyleScorer(this.ctx.obstacles, { say: (n, p) => this.line(n, p), emit: (t, p) => this.ctx.bus.emit(t, p), height: (x, z) => this.map.height(x, z) });
    if (this.opts.traffic !== false) { this.traffic = new Traffic(g, this.path, { count: g.demo ? 3 : 5, seed: (Math.random() * 1e6) | 0 }); this.ready = this.traffic.init(); }
    this.countdown = 0; this.go(); this.kick = 0; if (!g.demo && this.id === 'free') this.say(`${this.title}, ${LEVELS[this.piste.level]?.toLowerCase() ?? 'hors-piste'}`, 'info', 3.2);
  }
  exit() { super.exit(); this.traffic?.dispose(); this.traffic = null; }
  onLand(e) { if (!this.over) { const t = this.style.land(e); if (t && this.game.skier?.cheer && (e.clean ?? 0) > 0.8 && t.points > 400) this.game.skier.cheer(); } }
  onCrash() { if (!this.over) { this.style.crash(); this.say('Chute, enchaînement perdu', 'bad', 2); } }

  fixedUpdate(dt, s) { super.fixedUpdate(dt, s); if (!this.over && this.clock) this.style.update(dt, s); }
  update(dt) {
    super.update(dt); const s = this.game.physics.state, w = this.path.project(s.pos.x, s.pos.z, this.where.index, this.where); if (w.dist > 90) this.path.project(s.pos.x, s.pos.z, -1, w); this.traffic?.update(dt, w.s);
    if (this.over) return; this.pisteOut.on = s.surface.piste > 0.4; if ((this.t += dt) > 0.7) { this.t = 0; this.#where(s); }
    if (w.s > this.length - 12 && !this.#continues(s)) this.finish(this.scoreResults(), this.game.demo ? 0.2 : 2.6); // bottom station
    else if (!this.over) this.edge(dt, s);
  }
  /** At the bottom of a piste that joins another one, the descent goes on. */
  #continues(s) {
    if (this.route || !this.others) return false; const n = joined(this.others, this.piste, s.pos.x, s.pos.z); if (!n) return false; this.#enterPiste(n.p, s); return true;
  }
  /** Which piste is this? Follows the skier when he changes run. */
  #where(s) { if (!this.others) return; const cur = this.others.find((o) => o.p === this.piste); if (cur && cur.path.project(s.pos.x, s.pos.z).dist < 45) return; let best = null, bd = 32; for (const o of this.others) { const d = o.path.project(s.pos.x, s.pos.z).dist; if (d < bd) { bd = d; best = o; } } if (best && best !== cur) this.#enterPiste(best.p, s); }
  #enterPiste(p, s) { this.piste = p; this.path = Path.smooth(p.points, 5); this.length = this.path.length; this.path.project(s.pos.x, s.pos.z, -1, this.where); this.title = p.name; this.pisteOut.name = p.name; this.pisteOut.level = p.level; if (this.traffic) { this.traffic.path = this.path; for (const k of this.traffic.list) k.s = -1e4; } this.say(`${p.name}, ${LEVELS[p.level]?.toLowerCase() ?? ''}`, 'info', 2.6); }
  /** The mapped area has an end: warn, then bring the skier back to the piste. */
  edge(dt, s) {
    const b = this.map.bounds, d = Math.min(s.pos.x - b.x0, b.x1 - s.pos.x, s.pos.z - b.z0, b.z1 - s.pos.z); if (d < 170 && d >= 60 && !this.warned) { this.warned = true; this.say('Fin du domaine, faites demi-tour', 'bad', 3); } if (d > 220) this.warned = false; if (d < 60) this.comeBack();
    this.still = s.speed < 0.5 && !s.crashed ? (this.still ?? 0) + dt : 0; if (this.still > 9) { this.still = 0; this.comeBack('Retour sur la piste'); }
  }
  comeBack(text = 'Retour dans le domaine') { const s = this.game.physics.state, w = this.path.project(s.pos.x, s.pos.z, -1, this.where); this.goBack(clamp(w.s, 5, this.length - 60), 4, text); }
  /** Puts the skier back on the piste behind a cut. Only once: the reason to come back stays true until the cut has run. */
  goBack(at, speed, text) {
    if (this.returning) return; this.returning = true; const g = this.game, P = { x: 0, z: 0, heading: 0, width: 0 }; this.path.at(at, P); this.say(text, 'info', 2.4);
    g.fade?.(() => { this.returning = false; g.physics.reset(P.x, P.z, P.heading / DEG, speed); this.where.index = -1; this.ctx.particles?.clear?.(); g.rig.snap = true; });
  }

  scoreResults(extra = {}) { const S = this.style; return { scored: true, score: Math.round(S.score), parts: S.breakdown(), tricks: [...S.tricks].sort((a, b) => b.points - a.points).slice(0, 8), medals: this.route?.medals ?? freeMedals(this.planned), turns: S.count, bestCombo: S.combo.best, course: this.route?.id ?? this.first.id, name: this.route?.name ?? this.first.name, key: this.route ? `${this.map.id}/${this.route.id}` : `${this.map.id}/free-${this.first.id}`, ...extra }; }
  finishNow() { this.finish(this.scoreResults({ stopped: true }), 0.05); }
  /** The others keep skiing during a replay; they are not the same people, nobody will notice. */
  replayFrame(dt, x, s, restarted) { if (this.traffic) this.traffic.update(dt, this.path.project(s.pos.x, s.pos.z, restarted ? -1 : this.where.index, this.where).s); }
  fillHud(h) { const S = this.style; h.title = this.title; h.time = undefined; h.score = Math.round(S.score); h.combo = S.combo.value; h.turns = S.turns.linked; h.piste = this.pisteOut; h.progress = clamp(this.where.s / this.length, 0, 1); }
}
