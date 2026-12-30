/** Ski school: five short exercises on the gentlest slope of the mountain, each with one goal and immediate feedback. */
import { FreeMode } from './free.js';
import { Path } from './path.js';
import { TurnCounter } from './scoring.js';
import { career } from './career.js';
import { clamp, clamp01, DEG } from '../core/math.js';

/** check(ctx) returns the progress 0..1 of the exercise. c: {dt, s, turns, carved, landed, mem}. how: per control scheme. */
export const LESSONS = [
  { id: 'glide', title: 'Glisser', text: 'Laissez les skis prendre de la vitesse', how: { thumb: 'Gardez le pouce au centre et poussez vers le haut', buttons: 'Ne touchez à rien, les skis filent', tilt: 'Tenez l’appareil droit', keyboard: 'Flèche du haut pour vous baisser' }, done: 'Vous glissez, belle position', init: () => {},
    check: ({ s, mem }) => { mem.v = Math.max(mem.v ?? 0, s.crashed ? 0 : s.speed); return clamp01(mem.v / 7.8); } },
  { id: 'turn', title: 'Tourner', text: 'Enchaînez quatre virages', how: { thumb: 'Glissez le pouce à droite, puis à gauche', buttons: 'Appuyez à droite, puis à gauche', tilt: 'Inclinez l’appareil d’un côté, puis de l’autre', keyboard: 'Flèche droite, puis flèche gauche' }, done: 'Le rythme est là',
    check: ({ turns }) => clamp01(turns / 4) },
  { id: 'carve', title: 'Couper', text: 'Trois virages sur la carre, sans déraper', how: { thumb: 'Penchez progressivement et tenez la courbe', buttons: 'Maintenez le bouton jusqu’au bout du virage', tilt: 'Inclinez franchement et gardez l’angle', keyboard: 'Maintenez la flèche jusqu’au bout du virage' }, done: 'Deux rails dans la neige, parfait',
    check: ({ carved }) => clamp01(carved / 3) },
  { id: 'brake', title: 'Freiner', text: 'Prenez de la vitesse, puis arrêtez-vous', how: { thumb: 'Tirez le pouce vers le bas', buttons: 'Maintenez le frein', tilt: 'Maintenez l’écran appuyé', keyboard: 'Flèche du bas' }, done: 'Arrêt net',
    check: ({ s, mem }) => { if (s.speed > 6.8 && !s.crashed) mem.fast = true; if (!mem.fast) return clamp01(s.speed / 6.8) * 0.4; return s.speed < 1.2 && !s.crashed ? 1 : 0.4 + 0.55 * clamp01(1 - s.speed / 6.8); } },
  { id: 'jump', title: 'Sauter', text: 'Quittez la neige et retombez sur vos skis', how: { thumb: 'Maintenez le bouton de saut, puis relâchez', buttons: 'Maintenez le bouton de saut, puis relâchez', tilt: 'Maintenez le bouton de saut, puis relâchez', keyboard: 'Maintenez la barre d’espace, puis relâchez' }, done: 'Réception propre',
    check: ({ landed }) => (landed ? 1 : 0) },
];

export class SchoolMode extends FreeMode {
  constructor(game, opts) {
    const list = game.ctx.map.json.pistes, map = game.ctx.map; let best = null; // gentlest 700 m of the whole ski area
    for (const p of list) { const P = Path.smooth(p.points, 10), a = {}, b = {}; for (let s = 10; s < Math.max(11, P.length - 700); s += 60) { P.at(s, a); P.at(Math.min(P.length, s + 700), b); let steep = 0; for (let k = 0; k < 700; k += 50) { P.at(Math.min(P.length - 1, s + k), b); const y0 = map.height(b.x, b.z); P.at(Math.min(P.length, s + k + 50), b); steep = Math.max(steep, (y0 - map.height(b.x, b.z)) / 50); } const cost = Math.abs(steep - 0.22) + (steep < 0.1 ? 1 : 0) + ({ verte: 0, bleue: 0, rouge: 0.1, noire: 0.3 }[p.level] ?? 0.1); if (!best || cost < best.cost) best = { cost, p, s }; } }
    super(game, { ...opts, piste: best.p.id, from: best.s, traffic: false }); this.id = 'school'; this.top = best.s; this.title = 'École de ski'; this.step = clamp(opts.step ?? 0, 0, LESSONS.length - 1); this.mem = {}; this.passed = 0; this.pauseT = 1.4; this.out = { step: 0, steps: LESSONS.length, title: '', hint: '', text: '', progress: 0, done: false }; this.nTurns = 0; this.nCarved = 0;
    this.counter = new TurnCounter((t) => { this.nTurns++; if (t.carve > 0.62 && t.speed > 6) this.nCarved++; else if (this.step === 2 && t.speed > 6 && !this.out.done) this.say('Les skis dérapent : dosez l’inclinaison', 'info', 1.8); });
  }
  enter() { super.enter(); this.game.physics.configure?.({ assist: 1 }); this.game.physics.state.vel.multiplyScalar(0.3); this.msg.life = 0; this.style.near = null; this.#present(); }
  #present() { const L = LESSONS[this.step], o = this.out; o.step = this.step + 1; o.title = L.title; o.text = L.text; o.hint = L.how[this.game.controls] ?? L.how.thumb; o.progress = 0; o.done = false; this.mem = {}; this.nTurns = 0; this.nCarved = 0; this.landed = false; this.counter.reset(); this.idle = 0; this.ctx.bus.emit('lesson', { step: this.step, done: false }); }
  onLand(e) { if ((e.airTime ?? 0) > 0.25 && (e.clean ?? 1) > 0.25) this.landed = true; }
  onCrash() { this.say('Ce n’est rien, on repart', 'info', 2); this.landed = false; }
  fixedUpdate(dt, s) { super.fixedUpdate(dt, s); if (!this.over) this.counter.update(dt, s); }
  update(dt) {
    super.update(dt); if (this.over) return; const s = this.game.physics.state, o = this.out;
    if (o.done) { if ((this.pauseT -= dt) <= 0) { this.step++; if (this.step >= LESSONS.length) { this.step = LESSONS.length - 1; this.finish(this.#results(), 1); return; } this.#present(); } return; }
    const L = LESSONS[this.step], p = L.check({ dt, s, turns: this.nTurns, carved: this.nCarved, landed: this.landed, mem: this.mem }); o.progress = Math.max(L.id === 'brake' ? 0 : o.progress, p);
    if (p >= 1) { o.done = true; o.progress = 1; this.passed++; this.pauseT = 1.7; this.say(L.done, 'good', 1.7); this.ctx.bus.emit('lesson', { step: this.step, done: true }); this.game.skier?.cheer?.(); return; }
    this.idle += dt; if (this.idle > 14) { this.idle = 0; this.say(o.hint, 'info', 3.5); }
    if (this.where.s > this.length - 60) this.comeBack('On remonte pour la suite');
  }
  comeBack(text) { const g = this.game, P = {}; this.path.at(this.top, P); g.fade?.(() => { g.physics.reset(P.x, P.z, P.heading / DEG, 2); this.where.index = -1; g.rig.snap = true; }); this.say(text ?? 'On reprend sur la piste', 'info', 2.4); }
  #results() { return { scored: false, ranked: false, score: undefined, lesson: { done: this.passed, steps: LESSONS.length }, course: 'school', key: `${this.map.id}/school`, medal: null }; }
  finishNow() { this.finish({ ...this.#results(), stopped: true }, 0.05); }
  fillHud(h) { h.title = this.title; h.lesson = this.out; h.progress = undefined; h.time = undefined; h.piste = this.pisteOut; }
  static get next() { return Math.min(LESSONS.length - 1, career.profile.lessons); }
}
