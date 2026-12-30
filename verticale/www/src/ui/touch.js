/**
 * Touch controls, written into ctx.input.touch.
 *  thumb   : one relative joystick wherever the steering thumb lands; the other thumb holds and releases to jump, then swipes tricks in the air.
 *  buttons : on-screen arrows and pads, with sliding from one to the next without lifting.
 *  tilt    : steering comes from the device, thumbs keep brake / tuck / jump.
 * A single thumb is enough: a horizontal drag that starts on the jump side becomes the joystick.
 */
import { el, icon, flag, text } from './dom.js';
import { settings } from './settings.js';
import { clamp, clamp01, damp, smoothstep } from '../core/math.js';
import { storage } from '../core/storage.js';

const GRAB_BY_STICK = (x, y) => (Math.abs(x) < 0.35 && Math.abs(y) < 0.35 ? 'safety' : Math.abs(x) > Math.abs(y) ? (x < 0 ? 'mute' : 'japan') : y < 0 ? 'nose' : 'tail');
/** Steering response: soft around the centre, full lock at the rim. */
export function curve(x, dead = 0.06) { const a = Math.min(1, Math.abs(x)), k = a < dead ? 0 : (a - dead) / (1 - dead); return Math.sign(x) * (0.38 * k + 0.62 * k * k); }
export const radiusFor = (sensitivity) => 86 - 44 * sensitivity;           // px of thumb travel to full lock

export class Touch {
  constructor(ui, root) {
    this.ui = ui; this.input = ui.ctx.input; this.on = false; this.scheme = 'thumb'; this.pts = new Map(); this.stick = null; this.act = null;
    this.sx = 0; this.sy = 0; this.spin = 0; this.flip = 0; this.air = false; this.load = 0; this.moved = 0; this.learned = storage.get('learned', { steer: 0, jump: 0 });
    this.root = root; this.build();
    root.addEventListener('pointerdown', (e) => this.down(e)); root.addEventListener('pointermove', (e) => this.move(e));
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) root.addEventListener(t, (e) => this.up(e));
    // iOS: without these a long press selects text or opens the magnifier, and a fast double tap zooms.
    for (const t of ['touchstart', 'touchmove', 'touchend', 'gesturestart', 'dblclick']) root.addEventListener(t, (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    addEventListener('blur', () => this.reset()); this.input.reader = this;
  }
  build() {
    this.knob = el('i.knob'); this.ring = el('div.stick', null, el('i.v.up', null, icon('tuck')), el('i.v.down', null, icon('brake')), this.knob);
    this.fill = el('i.fill'); this.jumpRing = el('div.jump', null, this.fill, this.jumpIcon = el('span.gl', null, icon('jump')), this.jumpAir = el('span.gl.air', null, icon('rotate')));
    // Resting labels of the two zones. Each leaves once its own gesture has been made, and comes back when a lesson asks for it.
    this.hintL = el('div.ghost.steer', { 'aria-hidden': 'true' }, el('i.ring', null, icon('left'), icon('right')), el('span', null, 'Tourner')); this.hintV = el('div.ghost.steer.pace', { 'aria-hidden': 'true' }, el('i.ring', null, icon('tuck'), icon('brake')), el('span', null, 'Freiner')); this.hintR = el('div.ghost.pop', { 'aria-hidden': 'true' }, el('i.ring', null, icon('jump')), el('span', null, 'Sauter'));
    const b = (name, ic, label) => { const n = el(`div.tb.${name}`, { role: 'button', 'aria-label': label }, icon(ic)); n.dataset.b = name; return n; };
    this.btn = { left: b('left', 'left', 'Tourner à gauche'), right: b('right', 'right', 'Tourner à droite'), tuck: b('tuck', 'tuck', 'Schuss'), brake: b('brake', 'brake', 'Freiner'), jump: b('jumpb', 'jump', 'Sauter') }; this.btn.jump.dataset.b = 'jump'; this.held = {}; this.rects = null;
    this.root.append(this.ring, this.jumpRing, this.hintL, this.hintV, this.hintR, this.btnL = el('div.btns.l', null, this.btn.left, this.btn.right), this.btnR = el('div.btns.r', null, this.btn.tuck, this.btn.brake, this.btn.jump));
    addEventListener('resize', () => { this.rects = null; });
  }
  show(on) {
    this.on = on; flag(this.root, 'on', on); this.reset(); if (!on) return;
    this.scheme = settings.get('control'); this.root.dataset.scheme = this.scheme; this.root.dataset.hand = settings.get('leftHanded') ? 'left' : 'right'; this.rects = null; this.R = radiusFor(settings.get('sensitivity'));
    const coached = this.learned.steer >= 3; flag(this.root, 'known', coached); this.done('steered', false); this.done('jumped', false); this.used = false;
  }
  /** A gesture has been made ('steered', 'jumped'): its label may go. */
  done(what, on = true) { flag(this.root, what, on); }
  /** The gesture a lesson is asking for: its zone lights up, whatever the player has done before. */
  ask(step) { const zone = step === 'jump' ? 'jump' : ['steer', 'turn', 'carve', 'brake', 'tuck'].includes(step) ? 'steer' : ''; if (zone !== this.asked) { this.asked = zone; this.root.dataset.ask = zone; } }
  reset() { this.pts.clear(); this.stick = this.act = null; this.sx = this.sy = this.spin = this.flip = 0; this.load = 0; this.held = {}; flag(this.ring, 'on', false); flag(this.jumpRing, 'on', false); const t = this.input.touch; t.active = false; t.steer = t.tuck = t.brake = t.spin = t.flip = 0; t.jump = false; t.grab = null; if (this.btn) for (const k in this.btn) flag(this.btn[k], 'on', false); }

  isStickSide(x) { const w = innerWidth, split = innerWidth > innerHeight ? 0.5 : 0.58, left = settings.get('leftHanded') ? x > w * (1 - split) : x < w * split; return left; }
  down(e) {
    if (!this.on) return; if (e.pointerType === 'mouse' && e.button !== 0) return; this.input.setSource('touch');
    try { this.root.setPointerCapture(e.pointerId); } catch { /* synthetic events */ }
    for (const k of ['stick', 'act']) if (this[k] && (this[k].id === e.pointerId || this.pts.get(this[k].id) !== this[k])) this[k] = null;      // a finger whose end was never reported must not keep the controls
    const p = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, t: 0, still: 0, role: null, spent: false, jumping: false }; this.pts.set(p.id, p);
    if (this.scheme === 'buttons') { p.role = 'btn'; this.hit(p); return; }
    if (!this.stick && this.isStickSide(p.x) && !(this.air && this.pts.size === 1)) this.grabStick(p);
    else if (!this.act) { p.role = 'act'; this.act = p; this.place(this.jumpRing, p.x, p.y); flag(this.jumpRing, 'on', true); }
  }
  grabStick(p) { p.role = 'stick'; this.stick = p; p.x0 = p.x; p.y0 = p.y; this.place(this.ring, p.x, p.y); flag(this.ring, 'on', true); }
  move(e) {
    const p = this.pts.get(e.pointerId); if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; if (dx * dx + dy * dy > 6) p.still = 0;
    if (p.role === 'btn') this.hit(p);
  }
  up(e) {
    const p = this.pts.get(e.pointerId); if (!p) return; this.pts.delete(p.id);
    if (p === this.stick) { this.stick = null; flag(this.ring, 'on', false); }
    if (p === this.act) { this.act = null; flag(this.jumpRing, 'on', false); if (!this.air && !p.spent && !p.jumping && p.t < 0.12) this.tap = 0.09; }   // a quick tap is still a small hop
    if (p.role === 'btn') this.hit(null);
  }
  /** Which on-screen button is under each finger (fingers may slide from one to another). */
  hit() {
    this.rects ??= Object.entries(this.btn).map(([k, n]) => { const r = n.getBoundingClientRect(); return [k, r.left - 10, r.top - 10, r.right + 10, r.bottom + 10]; });
    const h = {}; for (const q of this.pts.values()) for (const [k, a, b, c, d] of this.rects) if (q.x >= a && q.x <= c && q.y >= b && q.y <= d) { h[k] = true; break; }
    for (const k in this.btn) { if (h[k] && !this.held[k]) this.ui.haptic('selection'); flag(this.btn[k], 'on', Boolean(h[k])); } this.held = h;
  }
  place(n, x, y) { n.style.transform = `translate3d(${x}px,${y}px,0)`; }

  /**
   * Read by Input.update() right before the physics, so a thumb acts on the very next picture. `air` = state of the last step.
   * Quick moves pass almost untouched, the tremor of a resting thumb is smoothed away.
   */
  sample(dt) {
    const t = this.input.touch; if (!this.on) return; const air = this.input.airborne;
    if (air !== this.air) { this.air = air; if (this.act) { if (air) { this.act.x0 = this.act.x; this.act.y0 = this.act.y; this.act.still = 0; } else if (!this.stick && !this.act.jumping) { const p = this.act; this.act = null; this.grabStick(p); } else this.act.spent = true; } }
    for (const p of this.pts.values()) { p.t += dt; p.still += dt; }
    if (this.scheme === 'buttons') return this.updateButtons(dt, t, air);
    // Joystick with a leash: the base follows a thumb that goes past the rim, so reversing the turn is immediate. Each axis has its own, so a full turn may be braked.
    const s = this.stick, R = this.R; let tx = 0, ty = 0;
    if (s) { const max = R * 1.12, dx = clamp(s.x - s.x0, -max, max), dy = clamp(s.y - s.y0, -max, max); s.x0 = s.x - dx; s.y0 = s.y - dy; tx = dx / R; ty = dy / R; }
    const steer = this.scheme === 'tilt' ? 0 : curve(tx); this.sx = damp(this.sx, steer, s ? 26 + 150 * Math.min(1, Math.abs(steer - this.sx)) : 14, dt); if (!s && Math.abs(this.sx) < 0.004) this.sx = 0;
    if (settings.get('invert')) ty = -ty; const pull = Math.atan2(Math.abs(ty), Math.abs(tx)), meant = smoothstep(0.3, 0.6, pull);     // the direction of the thumb tells a push from a slip: a hard turn never brakes by accident, a diagonal pull does both
    t.steer = this.sx; t.tuck = damp(t.tuck, smoothstep(0.36, 0.84, -ty) * meant, 16, dt); t.brake = damp(t.brake, smoothstep(0.32, 0.84, ty) * meant, 22, dt);
    this.action(dt, t, air); t.active = this.pts.size > 0;
  }
  /** What is drawn under the thumbs; once per picture, after the simulation. */
  update(dt) {
    if (!this.on) return; flag(this.root, 'air', this.air); flag(this.ring, 'on', Boolean(this.stick) && this.scheme !== 'buttons'); flag(this.jumpRing, 'on', Boolean(this.act)); const s = this.stick;
    if (s) { this.place(this.ring, s.x0, s.y0); this.knob.style.transform = `translate3d(${(s.x - s.x0).toFixed(1)}px,${(s.y - s.y0).toFixed(1)}px,0)`; if (s.t > 0.6) { this.used = true; this.done('steered'); } }
    if (this.act?.jumping || this.tap > 0) { this.used = true; this.done('jumped'); }
    if (this.act && !this.air) this.fill.style.transform = `scale(${this.load.toFixed(3)})`;
  }
  action(dt, t, air) {
    const p = this.act; if (this.tap > 0) { this.tap -= dt; t.jump = true; } else t.jump = false;
    if (!p) { t.grab = null; this.load = 0; this.spin = damp(this.spin, 0, air ? 1.6 : 20, dt); this.flip = damp(this.flip, 0, air ? 1.6 : 20, dt); t.spin = air ? this.spin : 0; t.flip = air ? this.flip : 0; return; }
    const dx = p.x - p.x0, dy = p.y - p.y0;
    if (air) {
      this.swipe(dx, dy); t.spin = this.spin; t.flip = this.flip; t.grab = p.still > 0.18 ? (t.grab ?? GRAB_BY_STICK(this.sx, this.stick ? (this.stick.y - this.stick.y0) / this.R : 0)) : null; return;
    }
    t.spin = t.flip = 0; t.grab = null; if (p.spent) return;
    if (!p.jumping && !this.stick && Math.abs(dx) > 16 && Math.abs(dx) > Math.abs(dy)) { this.act = null; flag(this.jumpRing, 'on', false); this.grabStick(p); p.x0 = p.x - dx * 0.6; return; }
    if (p.t > 0.1 && (Math.hypot(dx, dy) < 14 || p.jumping || this.stick)) { p.jumping = true; t.jump = true; const before = this.load; this.load = clamp01(this.load + dt / 0.4); this.swipe(dx, dy); t.spin = this.spin; t.flip = this.flip;      // pulled aside while loaded, it winds up a spin: hold, flick, let go
      if (before < 1 && this.load === 1) this.ui.haptic('light', 0.5); }
  }
  /** Travel of the trick thumb -> spin and flip; a stroke is one or the other unless it is really diagonal. */
  swipe(dx, dy) { const k = 1 / (this.R * 0.95); this.spin = clamp(curve(dx * k, 0.16) * 1.25, -1, 1); this.flip = clamp(curve(dy * k, 0.16) * 1.25, -1, 1); if (Math.abs(this.spin) > 2 * Math.abs(this.flip)) this.flip = 0; else if (Math.abs(this.flip) > 2 * Math.abs(this.spin)) this.spin = 0; }
  updateButtons(dt, t, air) {
    const h = this.held, x = (h.right ? 1 : 0) - (h.left ? 1 : 0), y = (h.brake ? 1 : 0) - (h.tuck ? 1 : 0); if (x * this.sx < 0) this.sx *= 0.35; this.sx = damp(this.sx, x, x ? 3.6 + 3 * settings.get('sensitivity') : 9, dt); if (!x && Math.abs(this.sx) < 0.01) this.sx = 0;
    t.steer = this.sx; t.tuck = !air && h.tuck ? 1 : 0; t.brake = !air && h.brake ? 1 : 0; t.jump = !air && Boolean(h.jump); t.spin = air ? x : 0; t.flip = air ? y : 0; t.grab = air && h.jump ? (t.grab ?? 'safety') : null; t.active = this.pts.size > 0;
    if (!this.used && this.pts.size) { this.used = true; }
  }
  /** One more run done with these controls: after three, the resting hints stay hidden. */
  countRun() { if (this.used) { this.learned = { ...this.learned, steer: this.learned.steer + 1 }; storage.set('learned', this.learned); } }
}
