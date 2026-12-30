/**
 * How fast the avalanche runs. Pure logic. The pursuer has its own weight (limited acceleration) and its own will:
 *  - it wants to stay at a certain distance, which shrinks as the descent goes on;
 *  - every twenty seconds or so it surges and comes within a few metres: the moment to stop turning and point the skis down.
 *    The first surge is a warning, each of the next three comes closer: whoever goes on turning is caught, whoever dives into a tuck gets away;
 *  - it reads the skier's pace of the last seconds, so nobody is punished for being slow, only for slowing down: a fall costs about forty metres,
 *    harmless with a lead, fatal during a surge;
 *  - below a minimum speed that rises with time it catches anyone.
 */
import { clamp, smoothstep } from '../core/math.js';

const FIRST = 13, EVERY = 19, HOLD = 0.45;        // s before the first surge, s between two, share of the period it lasts

export class Pursuit {
  /** start: arc length of the crown (above the skier); length: arc length at which it dies in the valley. */
  constructor({ start = -60, length = 2000, difficulty = 1 } = {}) { this.start = start; this.length = length; this.difficulty = difficulty; this.reset(); }
  reset() { this.s = this.start; this.v = 0; this.t = 0; this.gap = Infinity; this.danger = 0; this.pace = 8; this.surge = 0; this.released = false; this.caught = false; this.spent = false; }
  release() { this.released = true; }
  /** playerS: arc length of the skier; speed: his speed down the slope in m/s; lead: how much further the front reaches at his place across the slope;
   *  effort 0..1: he is flat out, straight and in a tuck: then it brushes his skis but does not take him. */
  update(dt, playerS, speed, lead = 0, effort = 0) {
    this.gap = playerS - this.s - lead; if (!this.released) { this.danger = 0; return this; } this.t += dt; const t = this.t, D = this.difficulty;
    this.pace += (speed - this.pace) * (1 - Math.exp(-dt / 2.6)); const ph = t < FIRST ? 1 : ((t - FIRST) / EVERY) % 1; this.surge = ph < HOLD ? Math.sin((ph / HOLD) * Math.PI) ** 0.7 : 0;
    const calm = 62 - 20 * smoothstep(20, 110, t) * D, close = 2.7 * Math.min(3, Math.floor(Math.max(0, t - FIRST) / EVERY)) * D, near = 8.5 - close + Math.max(0, close - 2) * effort, want = calm + (near - calm) * this.surge, floor = (6.4 + 4.6 * smoothstep(10, 130, t)) * D, roof = 24 + 18 * smoothstep(0, 60, t);
    let v = clamp(this.pace + clamp((this.gap - want) * 0.3, -6, 8.5), floor, roof); v = Math.min(v, 9 + t * 1.6);                      // it needs time to gather speed
    const out = 1 - smoothstep(this.length - 160, this.length + 40, this.s); v *= out; if (out < 0.03) this.spent = true;
    this.v += clamp(v - this.v, -7 * dt, 5.5 * dt); this.s += this.v * dt; this.gap = playerS - this.s - lead;
    const d = 1 - smoothstep(4, 78, this.gap); this.danger += (d - this.danger) * (1 - Math.exp(-dt * 4)); if (this.gap < 0.6 && !this.spent) this.caught = true; return this;
  }
}

/**
 * The front is not a line: two lobes of powder run ahead on either side of the skier, which is what he sees in the corner of his eyes when it gets close.
 * Metres of lead over the middle of the front, at `u` metres to the side of the axis and time `t`. The axis follows the skier slowly, so
 * swerving hard towards a lobe brings it closer. Shared by the rules and the picture.
 */
export function frontLead(u, t) {
  const a = Math.abs(u); return 50 * smoothstep(12, 33, a) - 78 * smoothstep(48, 112, a) + 2.6 * Math.sin(u * 0.13 + t * 0.55) + 1.8 * Math.sin(u * 0.29 - t * 0.83 + 1.7);
}
