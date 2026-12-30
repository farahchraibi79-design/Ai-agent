/** Motion primitives of the cameras. Every step is the exact solution of the equation, so 30, 60 and 120 fps give the same path. No allocation. */
import { wrapAngle } from '../../core/math.js';

/** Critically damped spring. `x` value, `v` its rate. */
export class Spring {
  constructor(x = 0) { this.x = x; this.v = 0; this.goal = x; this.rate = 0; }
  set(x, v = 0) { this.x = this.goal = x; this.v = this.rate = v; return x; }
  /** Moves for dt seconds towards `goal` (its value at the end of the step), itself moving at `rate`. w: stiffness in rad/s, the lag is about 2 / w seconds. */
  to(goal, w, dt, rate = 0) {
    const y = this.diff(this.x, goal - rate * dt), u = this.v - rate, k = (u + w * y) * dt, e = Math.exp(-w * dt);
    this.x = goal + (y + k) * e; this.v = rate + (u - w * k) * e; return this.x;
  }
  /** Same, but measures the rate of the goal by itself: follows a steady motion without any lag and still rounds off its corners. */
  track(goal, w, dt) {
    if (dt > 2e-3) { this.rate = this.diff(goal, this.goal) / dt; this.goal = goal; } else if (dt > 0) this.goal = this.goal + this.rate * dt; // a still frame says nothing about speed
    return this.to(goal, w, dt, this.rate);
  }
  /** Displaces the value and everything it remembers, for instance when the ground reference changes. */
  shift(d) { this.x += d; this.goal += d; }
  diff(a, b) { return a - b; }
}
/** The same on a circle, radians. */
export class AngleSpring extends Spring { diff(a, b) { return wrapAngle(a - b); } }

/** Two springs in series: the acceleration is continuous too, whatever the goal does. For everything that moves the lens itself. */
export class Glide {
  constructor(x = 0) { this.a = new Spring(x); this.b = new Spring(x); }
  get x() { return this.b.x; }
  get v() { return this.b.v; }
  set(x, v = 0) { this.a.set(x, v); return this.b.set(x, v); }
  to(goal, w, dt) { return this.b.to(this.a.to(goal, w * 1.7, dt), w * 1.7, dt, this.a.v); }
  track(goal, w, dt) { return this.b.to(this.a.track(goal, w * 1.5, dt), w * 1.5, dt, this.a.v); }
  /** Adds d at once, keeping the speed. */
  shift(d) { this.a.shift(d); this.b.shift(d); }
}

/** What every operator does with its springs: on a cut they jump to their goal, otherwise they move for `dt`. */
export class Operator {
  constructor(ctx) { this.ctx = ctx; this.dt = 0; this.fresh = true; }
  go(k, goal, w) { return this.fresh ? k.set(goal) : k.to(goal, w, this.dt); }
  /** Follows a goal that keeps moving, without lag. */
  track(k, goal, w) { return this.fresh ? k.set(goal, k.v) : k.track(goal, w, this.dt); }
  get calm() { return this.ctx.game?.settings?.motion === true; }
}

/** Slow, irregular drift in [-1, 1]: the breathing of a shoulder-mounted camera. */
export const breath = (t, k) => (Math.sin(t * 1.13 + k) + Math.sin(t * 1.87 + k * 2.3) * 0.6 + Math.sin(t * 0.53 + k * 4.1) * 0.9) / 2.5;
