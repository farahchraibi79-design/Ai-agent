/** Trick recognition and marks. Pure logic. Angles follow the physics: yaw + = clockwise from above, pitch + = nose up (backflip), roll + = leaning right. */
import { clamp01 } from '../core/math.js';

const TAU = Math.PI * 2;
export const GRABS = { mute: 'Mute', safety: 'Safety', japan: 'Japan', tail: 'Tail', nose: 'Nose', truck: 'Truck Driver', indy: 'Indy', method: 'Method', stale: 'Stalefish', critical: 'Critical', spread: 'Écart', daffy: 'Daffy' };
const COUNT = ['', '', 'Double ', 'Triple ', 'Quadruple '];
const grabName = (g) => GRABS[g] ?? (g ? g[0].toUpperCase() + g.slice(1) : '');

/** Follows one flight: call update() each step while airborne, then finish() on landing. */
export class AirTracker {
  constructor() { this.reset(); }
  reset() { this.time = 0; this.yaw = 0; this.pitch = 0; this.roll = 0; this.grab = null; this.grabTime = 0; this.last = null; this.hold = 0; this.top = -Infinity; this.y0 = 0; }
  update(dt, s) {
    if (this.time === 0) this.y0 = s.pos.y; this.time += dt; this.yaw = s.air.yaw; this.pitch = s.air.pitch; this.roll = s.air.roll; this.top = Math.max(this.top, s.pos.y);
    if (s.grab) { this.hold = s.grab === this.last ? this.hold + dt : dt; if (this.hold > this.grabTime) { this.grabTime = this.hold; this.grab = s.grab; } } this.last = s.grab;
  }
}

/** Rounds a rotation to the closest unit, forgiving `slack` radians of under-rotation. */
const turns = (a, unit, slack) => Math.floor((Math.abs(a) + slack) / unit);

/**
 * f: {yaw, pitch, roll, grab, grabTime, time}; clean 0..1 from the landing. Returns {name, base, spin (deg), flips, cork, grab, points}.
 * points already include landing quality; 0 means a plain hop not worth a line on the screen.
 */
export function judge(f, clean = 1) {
  const spin = turns(f.yaw, Math.PI, 0.95) * 180, flips = turns(f.pitch, TAU, 1.15), tilt = Math.max(Math.abs(f.roll), flips ? 0 : Math.abs(f.pitch)), grab = f.grab && f.grabTime > 0.18 ? f.grab : null;
  const cork = spin >= 360 && (flips > 0 || tilt > 1.0); let name, base;
  if (cork) { const n = Math.max(1, flips); name = `${COUNT[n] ?? `${n}× `}Cork ${spin}`; base = spin * 1.15 + n * 260; }
  else if (flips && spin >= 180) { name = `${COUNT[flips] ?? ''}${f.pitch > 0 ? 'Backflip' : 'Frontflip'} ${spin}`; base = flips * 430 + spin * 0.9; }
  else if (flips) { name = `${COUNT[flips] ?? `${flips}× `}${f.pitch > 0 ? 'Backflip' : 'Frontflip'}`; base = flips * 400 + (flips - 1) * 250 + (f.pitch < 0 ? 40 : 0); }
  else if (spin) { name = String(spin); base = spin === 180 ? 90 : spin * 0.75 + Math.max(0, spin - 360) * 0.45; }
  else { name = ''; base = 0; }
  if (grab) { const g = grabName(grab); name = name ? `${name} ${g}` : `Saut ${g}`; base += 70 + Math.min(1.6, f.grabTime) * 90; }
  const big = Math.max(0, f.time - 0.7) * 120; if (!name) { if (f.time < 0.75) return { name: '', base: 0, spin: 0, flips: 0, cork: false, grab: null, points: 0 }; name = f.time > 2 ? 'Énorme saut' : f.time > 1.3 ? 'Grand saut' : 'Saut'; }
  base += big; return { name, base, spin, flips, cork, grab, points: Math.round((base * landing(clean)) / 5) * 5 };
}
/** Landing mark: 0.35 for a save, 1 clean, 1.25 perfect. */
export function landing(clean) { const c = clamp01(clean); return c > 0.92 ? 1.25 : 0.35 + 0.7 * c; }
export const landingWord = (clean) => (clean > 0.92 ? 'Réception parfaite' : clean > 0.7 ? 'Bonne réception' : clean > 0.4 ? 'Réception limite' : 'Réception sauvée de justesse');
