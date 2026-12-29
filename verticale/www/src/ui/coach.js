/** First-run lesson: teaches by doing, inside the first descent. One gesture at a time, each line leaves as soon as the gesture is done. */
import { el, icon, text, flag } from './dom.js';
import { settings } from './settings.js';
import { storage } from '../core/storage.js';

const TXT = {
  steer: { thumb: 'Glisser le pouce à gauche, puis à droite, pour tourner', buttons: 'Appuyer sur les flèches pour tourner', tilt: 'Incliner l’appareil pour tourner', keyboard: 'Flèches gauche et droite pour tourner', gamepad: 'Stick gauche pour tourner' },
  brake: { thumb: 'Tirer le pouce vers le bas pour freiner', buttons: 'Maintenir le chasse-neige pour freiner', tilt: 'Tirer le pouce vers le bas pour freiner', keyboard: 'Flèche du bas pour freiner', gamepad: 'Gâchette gauche pour freiner' },
  tuck: { thumb: 'Pousser vers le haut : schuss, plus de vitesse', buttons: 'Maintenir la flèche du haut : schuss', tilt: 'Pousser vers le haut : schuss, plus de vitesse', keyboard: 'Flèche du haut : schuss, plus de vitesse', gamepad: 'Gâchette droite : schuss, plus de vitesse' },
  jump: { thumb: 'De l’autre côté : maintenir, puis relâcher pour sauter', buttons: 'Maintenir puis relâcher pour sauter', tilt: 'À droite : maintenir, puis relâcher pour sauter', keyboard: 'Maintenir Espace, puis relâcher pour sauter', gamepad: 'Maintenir A, puis relâcher pour sauter' },
};
const STEPS = ['steer', 'brake', 'tuck', 'jump'];
export class Coach {
  constructor(ui, root) {
    this.ui = ui; this.active = false; this.i = 0; this.gap = 0; this.acc = 0;
    this.demo = el('div.demo', { 'aria-hidden': 'true' }, el('i.track'), el('i.finger')); this.label = el('p', { role: 'status' }); this.dots = el('div.dots', { 'aria-hidden': 'true' }, STEPS.map(() => el('i')));
    this.root = el('div.coach', null, this.demo, el('div.txt', null, this.label, this.dots), el('button.skip', { 'aria-label': 'Passer la prise en main', onclick: () => this.stop(true) }, icon('close'))); root.append(this.root);
  }
  show(on) { flag(this.root, 'on', on); flag(this.ui.hudRoot, 'coached', on); }      // call-outs move below the lesson
  get needed() { return !storage.get('coached', false); }
  start() { this.active = true; this.i = 0; this.acc = 0; this.gap = 1.2; this.l = this.r = 0; this.show(false); }
  stop(done) { this.active = false; this.tipT = 0; this.show(false); if (done) storage.set('coached', true); }
  step() {
    const k = STEPS[this.i], src = this.ui.ctx.input.source, how = src === 'touch' ? settings.get('control') : src; this.how = how; text(this.label, TXT[k][how] ?? TXT[k].thumb); this.root.dataset.step = k; this.root.dataset.hand = settings.get('leftHanded') ? 'left' : 'right'; flag(this.root, 'ok', false);
    [...this.dots.children].forEach((d, i) => flag(d, 'on', i <= this.i)); this.show(true);
  }
  /** Later lesson, once: the first real jump of a player who knows the basics is answered with how to do a trick. */
  trickTip(dt, s) {
    if (this.tipT > 0) { if ((this.tipT -= dt) <= 0) this.show(false); return; } if (this.tipped ??= storage.get('trickTip', false)) return;
    if (s.airborne) { this.flight = s.airTime; if (Math.abs(s.air.yaw) + Math.abs(s.air.pitch) > 1.5) { this.tipped = true; storage.set('trickTip', true); } return; }
    if (this.flight > 0.75 && !s.crashed) { this.tipped = true; storage.set('trickTip', true); this.tipT = 5; const src = this.ui.ctx.input.source; text(this.label, src === 'keyboard' ? 'En l’air : flèches pour tourner et basculer, F pour attraper le ski' : src === 'gamepad' ? 'En l’air : stick droit pour les rotations, X, Y ou B pour un grab' : settings.get('control') === 'buttons' ? 'En l’air : flèches pour tourner, bouton de saut pour un grab' : 'En l’air : glisser le pouce pour tourner, le garder posé pour un grab'); this.root.dataset.step = 'steer'; flag(this.root, 'ok', false); [...this.dots.children].forEach((d) => flag(d, 'on', false)); this.show(true); } this.flight = 0;
  }
  update(dt, s) {
    if (!this.active && s && !this.ui.game.demo && this.ui.sel.mode !== 'school') this.trickTip(dt, s);
    if (!this.active || !s) return; const inp = this.ui.ctx.input.state, src = this.ui.ctx.input.source;
    if (this.gap > 0) { this.gap -= dt; if (this.gap <= 0) { if (this.i >= STEPS.length) return this.stop(true); this.acc = 0; this.l = this.r = 0; this.step(); } return; }
    if ((src === 'touch' ? settings.get('control') : src) !== this.how) this.step();
    const k = STEPS[this.i]; let ok = false;
    if (k === 'steer') { if (inp.steer < -0.3) this.l += dt; if (inp.steer > 0.3) this.r += dt; ok = this.l > 0.35 && this.r > 0.35; }
    else if (k === 'brake') { if (inp.brake > 0.45) this.acc += dt; ok = this.acc > 0.45; }
    else if (k === 'tuck') { if (inp.tuck > 0.45) this.acc += dt; ok = this.acc > 0.6; }
    else { if (inp.jump) this.acc += dt; else if (this.acc > 0.12) ok = true; }
    if (ok) { flag(this.root, 'ok', true); this.ui.haptic('success'); this.i++; this.gap = 1.1; setTimeout(() => { if (this.gap > 0) this.show(false); }, 650); }
  }
}
