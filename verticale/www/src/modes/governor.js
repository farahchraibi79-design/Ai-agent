/**
 * Frame-time governor: picks the render scale that holds the frame rate. Pure logic, fed with real frame durations.
 * Few, spaced steps (a change costs a reallocation), wide hysteresis, silence during the first seconds. When a lower resolution does not help, the frame rate is
 * capped by something else (Low Power Mode, a frame nobody has touched yet, the processor): the level goes back to where it was, and the measured rate
 * becomes the target for as long as it lasts.
 */
export const LEVELS = [1, 0.88, 0.77, 0.67, 0.58];
/** What else changes with the level: only things that need no new shader program or pipeline (a change of MSAA would rebuild them all and stall).
 *  shafts: light rays; trackPace: frames between two paintings of the near ski tracks; farShadows: frames between two refreshes of the widest cascade. */
export const THRIFT = [{ shafts: true, trackPace: 2, farShadows: 6 }, { shafts: true, trackPace: 2, farShadows: 8 }, { shafts: false, trackPace: 3, farShadows: 12 }, { shafts: false, trackPace: 4, farShadows: 16 }, { shafts: false, trackPace: 4, farShadows: 24 }];
const WINDOW = 1.5, GRACE = 5;

export class Governor {
  constructor({ target = 1 / 60 } = {}) { this.target = target; this.level = 0; /** Lowest level allowed: 2 while the phone is hot. */ this.least = 0; this.floor = LEVELS.length - 1; this.ups = 0; this.cap = 0; this.from = -1; this.failed = 0; /** Seconds in a row at full quality without a slow frame. */ this.clean = 0; this.settle(); }
  /** Restart the grace period: run start, world loaded, resize, resume. */
  settle(grace = GRACE) { this.quiet = grace; this.t = 0; this.n = 0; this.slow = 0; this.good = 0; this.#judge(false); }
  /** Forgets what was found out about the display. */
  reset() { this.level = this.least; this.cap = 0; this.ups = 0; this.clean = 0; this.settle(); }
  get scale() { return LEVELS[this.level]; }
  get thrift() { return THRIFT[this.level]; }
  /** Frame time that nothing can shorten at the moment. */
  get goal() { return Math.max(this.target, this.cap); }
  /** Hot phone, memory warning: at least this level until told otherwise. Returns true when the scale has changed. */
  hold(level) { this.least = level; if (this.level >= level) return false; this.level = level; this.settle(); return true; }
  #judge(on) { if (on && !this.judging && this.from < 0) this.from = this.level; if (!on) { if (this.judging) this.level = Math.max(this.least, this.from); this.from = -1; this.failed = 0; } this.judging = on; }
  /** dt: seconds between two frames. calm: false forbids a change now (in the air, for instance). Returns true when the scale has changed. */
  sample(dt, calm = true) {
    if (dt > 0.25) return false; if (this.quiet > 0) { this.quiet -= dt; return false; }
    this.t += dt; this.n++; if (dt > this.goal * 1.45) this.slow++; if (this.t < WINDOW) return false;
    const mean = this.t / this.n, slow = this.slow / this.n; this.t = 0; this.n = 0; this.slow = 0; if (this.cap && mean < this.cap * 0.8) { this.cap = 0; this.good = 0; return false; }      // the cap is gone
    if (this.judging) { // did the last step down help?
      if (mean < this.before * 0.95) { this.judging = false; this.from = -1; this.failed = 0; }
      else if (++this.failed >= 2 || this.level >= this.floor) { this.level = Math.max(this.least, this.from); this.cap = mean; this.judging = false; this.from = -1; this.failed = 0; this.quiet = 1; return true; }
    }
    const goal = this.goal; this.clean = this.level === 0 && !this.cap && mean < this.target * 1.05 && slow < 0.02 ? this.clean + WINDOW : 0;
    if (mean > goal * 1.12 || slow > 0.22) { this.good = 0; if (this.level < this.floor && calm) { this.before = mean; this.#judge(true); this.level += mean > goal * 1.6 && this.level + 2 <= this.floor ? 2 : 1; this.quiet = 0.7; return true; } return false; }
    // Room to spare can only be guessed on a display locked to vsync: try one step up after a long clean stretch, less and less often.
    if (slow < 0.02) this.good += WINDOW; else this.good = 0;
    if (this.level > this.least && calm && this.good > 14 * 2 ** this.ups) { this.good = 0; this.ups = Math.min(5, this.ups + 1); this.level--; this.quiet = 0.7; return true; }
    return false;
  }
}
