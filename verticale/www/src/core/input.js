/**
 * Unified controls. Sources: keyboard and gamepad are read here; ui/touch.js writes to `touch`, the tilt reader writes to `tilt`.
 * The last source used wins the on-screen hints (`source`). `override(dt, state)` lets the autopilot drive.
 * In the air the same thumbs do tricks: `airborne` is set every frame by the UI.
 */
import { clamp, clamp01, damp } from './math.js';

const DEAD = 0.14;
const axis = (v) => { const a = Math.abs(v); return a < DEAD ? 0 : Math.sign(v) * ((a - DEAD) / (1 - DEAD)) ** 1.35; };
const GRAB_KEYS = { KeyF: 'safety', KeyG: 'mute', KeyH: 'japan', KeyJ: 'tail', KeyK: 'nose' }, GRAB_PAD = { 2: 'mute', 3: 'japan', 1: 'tail', 4: 'safety', 5: 'nose' };
const TYPING = (e) => e.target?.matches?.('input:not([type=range]),textarea,select');
export class Input {
  constructor() {
    this.state = { steer: 0, tuck: 0, brake: 0, jump: false, spin: 0, flip: 0, grab: null, /** a thumb rests on the screen */ hand: false };
    this.touch = { active: false, steer: 0, tuck: 0, brake: 0, jump: false, spin: 0, flip: 0, grab: null };
    this.tilt = { active: false, steer: 0 };
    this.keys = new Set(); this.override = null; this.airborne = false; this.enabled = true;
    this.source = 'touch'; this.onSource = null;   // (source) => void
    this.onMenu = null;                            // (action, from) => void : up down left right ok back pause restart camera
    this.pad = { id: null, steer: 0, tuck: 0, brake: 0, jump: false, spin: 0, flip: 0, grab: null, was: new Array(20).fill(false), dir: null, repeat: 0 };
    this.key = 0;                                  // smoothed keyboard steering
    /** Whoever turns fingers into `touch` (ui/touch.js): sample(dt) is called right before it is used. */ this.reader = null;
    addEventListener('keydown', (e) => { if (TYPING(e) || e.metaKey || e.ctrlKey) return; this.keys.add(e.code); if (this.playing && /^(Arrow|Space)/.test(e.code)) e.preventDefault(); this.setSource('keyboard'); });
    addEventListener('keyup', (e) => this.keys.delete(e.code)); addEventListener('blur', () => this.release()); addEventListener('contextmenu', (e) => { if (this.playing) e.preventDefault(); });
  }
  /** True while a run is on screen: arrow keys then belong to the skier, not to the page. */
  playing = false;
  setSource(s) { if (this.source !== s) { this.source = s; this.onSource?.(s); } }
  release() { this.keys.clear(); Object.assign(this.touch, { active: false, steer: 0, tuck: 0, brake: 0, jump: false, spin: 0, flip: 0, grab: null }); }
  has(a, b) { return this.keys.has(a) || this.keys.has(b); }

  update(dt) {
    this.reader?.sample(dt); const s = this.state, t = this.touch, p = this.pad;
    if (this.override) { this.override(dt, s); return s; }
    if (!this.enabled) { s.steer = damp(s.steer, 0, 8, dt); s.tuck = s.brake = s.spin = s.flip = 0; s.jump = s.hand = false; s.grab = null; return s; }
    const kx = (this.has('ArrowRight', 'KeyD') ? 1 : 0) - (this.has('ArrowLeft', 'KeyA') ? 1 : 0), ky = (this.has('ArrowUp', 'KeyW') ? 1 : 0) - (this.has('ArrowDown', 'KeyS') ? 1 : 0);
    const k = this.keys, air = this.airborne;
    // A key is all or nothing: ramp it so that a tap is a small correction and a hold a full turn.
    if (kx && kx * this.key < 0) this.key = 0; this.key = damp(this.key, kx, kx ? 4.2 : 9, dt); if (!kx && Math.abs(this.key) < 0.01) this.key = 0;
    s.steer = clamp(this.key + p.steer + t.steer + (this.tilt.active ? this.tilt.steer : 0), -1, 1);
    s.tuck = clamp01(Math.max(!air && ky > 0 ? 1 : 0, t.tuck, p.tuck)); s.brake = clamp01(Math.max(!air && ky < 0 ? 1 : 0, t.brake, p.brake));
    s.jump = k.has('Space') || t.jump || p.jump; s.hand = t.active;
    s.spin = clamp((air ? kx : 0) + t.spin + p.spin, -1, 1); s.flip = clamp((air ? -ky : 0) + t.flip + p.flip, -1, 1);   // + = nose up (backflip): pull back
    let grab = t.grab ?? p.grab; if (!grab && air) for (const code in GRAB_KEYS) if (k.has(code)) grab = GRAB_KEYS[code]; s.grab = air ? grab : null;
    return s;
  }

  /** Reads the gamepad once per frame, also while paused, and turns its buttons into menu actions. */
  poll(dt) {
    const p = this.pad; let g = null; try { const list = navigator.getGamepads?.() ?? []; for (let i = 0; i < list.length; i++) if (list[i]?.connected && list[i].mapping === 'standard') { g = list[i]; break; } } catch { /* blocked by a permissions policy */ }
    if (!g) { if (p.id !== null) { p.id = null; p.steer = p.tuck = p.brake = p.spin = p.flip = 0; p.jump = false; p.grab = null; } return; }
    p.id = g.index; const b = g.buttons, on = (i) => Boolean(b[i]?.pressed), v = (i) => b[i]?.value ?? 0, x = axis(g.axes[0] ?? 0), y = g.axes[1] ?? 0, rx = axis(g.axes[2] ?? 0), ry = axis(g.axes[3] ?? 0);
    p.steer = clamp(x + (on(15) ? 1 : 0) - (on(14) ? 1 : 0), -1, 1); p.tuck = Math.max(v(7), on(12) ? 1 : 0); p.brake = Math.max(v(6), on(13) ? 1 : 0); p.jump = on(0); p.spin = rx; p.flip = ry;
    p.grab = null; if (this.airborne) for (const i in GRAB_PAD) if (on(i)) p.grab = GRAB_PAD[i];
    let any = Math.abs(x) + Math.abs(rx) + Math.abs(ry) > 0.4; for (let i = 0; i < 17; i++) { const now = on(i); if (now) any = true; if (now && !p.was[i]) this.#press(i); p.was[i] = now; } if (any) this.setSource('gamepad');
    const dir = Math.abs(y) > 0.6 ? (y < 0 ? 'up' : 'down') : Math.abs(x) > 0.55 ? (x < 0 ? 'left' : 'right') : on(12) ? 'up' : on(13) ? 'down' : on(14) ? 'left' : on(15) ? 'right' : null;
    if (dir !== p.dir) { p.dir = dir; p.repeat = 0.42; if (dir) this.onMenu?.(dir, 'gamepad'); } else if (dir && (p.repeat -= dt) < 0) { p.repeat = 0.13; this.onMenu?.(dir, 'gamepad'); }
  }
  #press(i) { const a = { 0: 'ok', 1: 'back', 9: 'pause', 8: 'restart', 3: 'camera' }[i]; if (a) this.onMenu?.(a, 'gamepad'); }
}

/** Tilt steering. The sensor, its permission dialog and its response curve live in core/native.js (app and browser alike); this only feeds `input.tilt`. */
export class TiltReader {
  constructor(input, native) { this.input = input; this.native = native; this.range = 24; this.on = false; }
  get supported() { return typeof this.native?.startTilt === 'function' && this.native.tiltSupported !== false; }
  /** Must be called from a tap: Safari asks the player. Resolves to 'ok' | 'denied' | 'none'. */
  async start() {
    if (this.on) return 'ok'; if (!this.supported) return 'none'; this.native.onTilt = (v) => { this.input.tilt.steer = clamp(Number(v) || 0, -1, 1); };
    let ok = false; try { ok = await this.native.startTilt({ range: this.range }); } catch { /* refused */ } if (!ok) return 'denied'; this.on = true; this.input.tilt.active = true; return 'ok';
  }
  /** New sensitivity while active. */
  async refresh() { if (this.on) try { await this.native.startTilt({ range: this.range }); } catch { /* keep the old range */ } }
  stop() { if (!this.on) return; this.native.stopTilt?.(); this.on = false; this.input.tilt.active = false; this.input.tilt.steer = 0; }
  calibrate() { if (this.on) this.native.calibrateTilt?.(); }
}
