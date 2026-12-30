/** Ski school: five short exercises on the gentlest slope of the mountain, each with one goal and immediate feedback. What is learnt is kept at once (career.learn). */
import { FreeMode } from './free.js';
import { TurnCounter } from './scoring.js';
import { career } from './career.js';
import { how } from './howto.js';
import { lessonSlope } from './courses.js';
import { LESSON_IDS } from './catalog.js';
import { clamp, clamp01 } from '../core/math.js';

const CLEAN = 0.62, EASY = 0.4, STUCK = 40;      // carve asked of a clean turn, the least that is ever asked, s without progress before « passer » is offered
/** check(ctx) returns the progress 0..1 of the exercise. c: {dt, s, turns, carved, landed, mem}. gesture: its line in howto.js. */
export const LESSONS = [
  { id: 'glide', gesture: 'glide', title: 'Glisser', text: 'Laissez les skis prendre de la vitesse', done: 'Vous glissez, belle position',
    check: ({ s, mem }) => { mem.v = Math.max(mem.v ?? 0, s.crashed ? 0 : s.speed); return clamp01(mem.v / 7.8); } },
  { id: 'turn', gesture: 'steer', title: 'Tourner', text: 'Enchaînez quatre virages', done: 'Le rythme est là', check: ({ turns }) => clamp01(turns / 4) },
  { id: 'carve', gesture: 'carve', title: 'Couper', text: 'Trois virages sur la carre, sans déraper', done: 'Deux rails dans la neige, parfait', check: ({ carved }) => clamp01(carved / 3) },
  { id: 'brake', gesture: 'brake', title: 'Freiner', text: 'Prenez de la vitesse, puis arrêtez-vous', done: 'Arrêt net',
    check: ({ s, mem }) => { if (s.speed > 6.8 && !s.crashed) mem.fast = true; if (!mem.fast) return clamp01(s.speed / 6.8) * 0.4; return s.speed < 1.2 && !s.crashed ? 1 : 0.4 + 0.55 * clamp01(1 - s.speed / 6.8); } },
  { id: 'jump', gesture: 'jump', title: 'Sauter', text: 'Quittez la neige et retombez sur vos skis', done: 'Réception propre', check: ({ landed }) => (landed ? 1 : 0) },
];

export class SchoolMode extends FreeMode {
  constructor(game, opts) {
    const best = lessonSlope(game.ctx.map); super(game, { ...opts, piste: best.p.id, from: best.s, traffic: false }); this.id = 'school'; this.top = best.s; this.title = 'École de ski';
    // The first exercise he has not passed yet, or the one he was at when he starts again. When all five are learnt, a full revision.
    const known = new Set(career.lessons), left = LESSON_IDS.map((_, i) => i).filter((i) => !known.has(LESSON_IDS[i])); this.todo = left.length ? left : LESSONS.map((_, i) => i);
    this.step = opts.step === undefined ? this.todo[0] : clamp(opts.step, 0, LESSONS.length - 1); this.mem = {}; this.passed = 0; this.skipped = 0; this.pauseT = 1.4; this.nTurns = 0; this.nCarved = 0; this.failed = 0;
    this.out = { id: '', step: 0, steps: LESSONS.length, title: '', hint: '', text: '', progress: 0, done: false, /** he makes no progress: the interface offers to skip */ stuck: false };
    this.counter = new TurnCounter((t) => { this.nTurns++; if (t.speed <= 6 || this.step !== 2 || this.out.done) return; if (t.carve > Math.max(EASY, CLEAN - 0.025 * this.failed)) this.nCarved++; else if (++this.failed % 3 === 1) this.say('Les skis dérapent : dosez l’inclinaison', 'info', 1.8); });      // each try that fails asks a little less of the next
  }
  enter() { super.enter(); this.game.physics.configure?.({ assist: 1 }); this.game.physics.state.vel.multiplyScalar(0.3); this.msg.life = 0; this.style.near = null; this.#present(); }
  #hint() { const s = this.game.settings; return how(LESSONS[this.step].gesture, { scheme: this.game.controls, left: s.leftHanded, invert: s.invert }); }
  #present() {
    const L = LESSONS[this.step], o = this.out; o.id = L.id; o.step = this.step + 1; o.title = L.title; o.text = L.text; o.hint = this.#hint(); o.progress = 0; o.done = false; o.stuck = false; this.mem = {}; this.nTurns = this.nCarved = this.failed = 0; this.landed = false; this.counter.reset(); this.idle = 0; this.best = 0; this.stuckT = 0;
    if (this.game.lastRun) this.game.lastRun.step = this.step; this.opts.step = this.step;      // « Recommencer » takes this exercise again
    this.ctx.bus.emit('lesson', { step: this.step, done: false });
  }
  /** The next exercise still to do after this one, or the end of the lesson. */
  #next() { const n = this.todo.find((i) => i > this.step); if (n === undefined) { this.finish(this.#results(), 1); return; } this.step = n; this.#present(); }
  /** Leaves this exercise for later. */
  skip() { if (this.over || this.out.done) return; this.skipped++; this.#next(); }
  onLand(e) { if ((e.airTime ?? 0) > 0.25 && (e.clean ?? 1) > 0.25) this.landed = true; }
  onCrash() { this.say('Ce n’est rien, on repart', 'info', 2); this.landed = false; }
  fixedUpdate(dt, s) { super.fixedUpdate(dt, s); if (!this.over) this.counter.update(dt, s); }
  update(dt) {
    super.update(dt); if (this.over) return; const s = this.game.physics.state, o = this.out;
    if (o.done) { if ((this.pauseT -= dt) <= 0) this.#next(); return; }
    const L = LESSONS[this.step], p = L.check({ dt, s, turns: this.nTurns, carved: this.nCarved, landed: this.landed, mem: this.mem }); o.progress = Math.max(L.id === 'brake' ? 0 : o.progress, p); o.hint = this.#hint();      // he may pick up a gamepad half-way
    if (p >= 1) { o.done = true; o.stuck = false; o.progress = 1; this.passed++; career.learn(L.id); this.pauseT = 1.7; this.say(L.done, 'good', 1.7); this.ctx.bus.emit('lesson', { step: this.step, done: true }); this.game.skier?.cheer?.(); return; }
    if (p > this.best + 0.02) { this.best = p; this.stuckT = 0; } else if ((this.stuckT += dt) > STUCK) o.stuck = true;
    this.idle += dt; if (this.idle > 14) { this.idle = 0; this.say(o.hint, 'info', 3.5); }
    if (this.where.s > this.length - 60) this.comeBack('On remonte pour la suite');
  }
  /** « 4 virages enchaînés, +23 »: nothing is scored here. */
  line() {}
  comeBack(text) { this.goBack(this.top, 2, text ?? 'On reprend sur la piste'); }
  #results() { return { scored: false, ranked: false, score: undefined, lesson: { done: career.lessons.length, steps: LESSONS.length, now: this.passed }, course: 'school', name: this.title, key: `${this.map.id}/school`, medal: null }; }
  finishNow() { this.finish({ ...this.#results(), stopped: true }, 0.05); }
  fillHud(h) { h.title = this.title; h.lesson = this.out; h.progress = undefined; h.time = undefined; h.piste = this.pisteOut; }
}
