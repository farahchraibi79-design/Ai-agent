/** First-run lesson: teaches by doing, inside the first descent. One gesture at a time, each line leaves as soon as the gesture is done. */
import { el, icon, text, flag } from './dom.js';
import { settings } from './settings.js';
import { storage } from '../core/storage.js';
import { how } from '../modes/howto.js';

const STEPS = ['steer', 'brake', 'tuck', 'jump'];
export class Coach {
  constructor(ui, root) {
    this.ui = ui; this.active = false; this.i = 0; this.gap = 0; this.acc = 0;
    this.demo = el('div.demo', { 'aria-hidden': 'true' }, el('i.track'), el('i.finger')); this.label = el('p', { role: 'status' }); this.dots = el('div.dots', { 'aria-hidden': 'true' }, STEPS.map(() => el('i')));
    this.root = el('div.coach', null, this.demo, el('div.txt', null, this.label, this.dots), el('button.skip', { 'aria-label': 'Passer la prise en main', onclick: () => this.stop(true) }, icon('close'))); root.append(this.root);
  }
  scheme() { const src = this.ui.ctx.input.source; return src === 'touch' ? settings.get('control') : src; }
  say(gesture, scheme = this.scheme()) { return how(gesture, { scheme, left: settings.get('leftHanded'), invert: settings.get('invert') }); }
  show(on) { flag(this.root, 'on', on); flag(this.ui.hudRoot, 'coached', on); }      // call-outs move below the lesson
  /** The little thumb that shows the move; only for moves a thumb makes. */
  picture(k, scheme = this.scheme()) { const swap = settings.get('invert') ? { brake: 'tuck', tuck: 'brake' }[k] : null; this.root.dataset.step = swap ?? k; flag(this.demo, 'off', !(scheme === 'thumb' || (scheme === 'tilt' && k !== 'steer'))); }
  /** Gesture asked for right now, or null: the touch layer lights its zone up. */
  get asks() { return this.active && this.gap <= 0 ? STEPS[this.i] ?? null : null; }
  get needed() { return !storage.get('coached', false); }
  start() { this.active = true; this.i = 0; this.acc = 0; this.gap = 1.2; this.l = this.r = 0; this.show(false); }
  stop(done) { this.active = false; this.tipT = 0; this.show(false); if (done) storage.set('coached', true); }
  step() {
    const k = STEPS[this.i], scheme = this.scheme(); this.how = scheme; text(this.label, this.say(k, scheme)); this.picture(k, scheme); flag(this.root, 'ok', false);
    [...this.dots.children].forEach((d, i) => flag(d, 'on', i <= this.i)); this.show(true);
  }
  /** Later lesson, once: the first real jump of a player who knows the basics is answered with how to do a trick. */
  trickTip(dt, s) {
    if (this.tipT > 0) { if ((this.tipT -= dt) <= 0) this.show(false); return; } if (this.tipped ??= storage.get('trickTip', false)) return;
    if (s.airborne) { this.flight = s.airTime; if (Math.abs(s.air.yaw) + Math.abs(s.air.pitch) > 1.5) { this.tipped = true; storage.set('trickTip', true); } return; }
    if (this.flight > 0.75 && !s.crashed) { this.tipped = true; storage.set('trickTip', true); this.tipT = 5; text(this.label, this.say('trick')); this.picture('steer'); flag(this.root, 'ok', false); [...this.dots.children].forEach((d) => flag(d, 'on', false)); this.show(true); } this.flight = 0;
  }
  update(dt, s) {
    if (!this.active && s && !this.ui.game.demo && this.ui.sel.mode !== 'school') this.trickTip(dt, s);
    if (!this.active || !s) return; const inp = this.ui.ctx.input.state;
    if (this.gap > 0) { this.gap -= dt; if (this.gap <= 0) { if (this.i >= STEPS.length) return this.stop(true); this.acc = 0; this.l = this.r = 0; this.step(); } return; }
    if (this.scheme() !== this.how) this.step();
    const k = STEPS[this.i]; let ok = false;
    if (k === 'steer') { if (inp.steer < -0.3) this.l += dt; if (inp.steer > 0.3) this.r += dt; ok = this.l > 0.35 && this.r > 0.35; }
    else if (k === 'brake') { if (inp.brake > 0.45) this.acc += dt; ok = this.acc > 0.45; }
    else if (k === 'tuck') { if (inp.tuck > 0.45) this.acc += dt; ok = this.acc > 0.6; }
    else { if (inp.jump) this.acc += dt; else if (this.acc > 0.12) ok = true; }
    if (ok) { flag(this.root, 'ok', true); this.ui.haptic('success'); this.i++; this.gap = 1.1; setTimeout(() => { if (this.gap > 0) this.show(false); }, 650); }
  }
}
