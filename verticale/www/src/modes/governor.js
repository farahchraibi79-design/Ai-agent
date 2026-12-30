/**
 * Frame-time governor: picks the render scale that holds the frame rate. Pure logic, fed with real frame durations.
 * Few, spaced steps (a change costs a reallocation), wide hysteresis, silence during the first seconds, and it gives up quickly when a lower
 * resolution does not help, which means the frame rate is capped by something else (Low Power Mode, 30 Hz display, CPU).
 */
export const LEVELS = [1, 0.88, 0.77, 0.67, 0.58];
/** What else changes with the level: only things that need no new shader program or pipeline (a change of MSAA would rebuild them all and stall).
 *  shafts: light rays; trackPace: frames between two paintings of the near ski tracks; farShadows: frames between two refreshes of the widest cascade. */
export const THRIFT = [{ shafts: true, trackPace: 2, farShadows: 6 }, { shafts: true, trackPace: 2, farShadows: 8 }, { shafts: false, trackPace: 3, farShadows: 12 }, { shafts: false, trackPace: 4, farShadows: 16 }, { shafts: false, trackPace: 4, farShadows: 24 }];
const WINDOW = 1.5, GRACE = 5;

export class Governor {
  constructor({ target = 1 / 60 } = {}) { this.target = target; this.level = 0; this.floor = LEVELS.length - 1; this.settle(); this.ups = 0; this.before = 0; this.blocked = false; }
  /** Restart the grace period: run start, world loaded, resize, resume. */
  settle(grace = GRACE) { this.quiet = grace; this.t = 0; this.n = 0; this.slow = 0; this.good = 0; this.judging = false; }
  get scale() { return LEVELS[this.level]; }
  get thrift() { return THRIFT[this.level]; }
  /** dt: seconds between two frames. calm: false forbids a change now (in the air, for instance). Returns true when the scale has changed. */
  sample(dt, calm = true) {
    if (dt > 0.25) return false; if (this.quiet > 0) { this.quiet -= dt; return false; }
    this.t += dt; this.n++; if (dt > this.target * 1.45) this.slow++; if (this.t < WINDOW) return false;
    const mean = this.t / this.n, slow = this.slow / this.n; this.t = 0; this.n = 0; this.slow = 0;
    if (this.judging) { // did the last step down help?
      this.judging = false; if (mean > this.before * 0.95) { this.failed = (this.failed ?? 0) + 1; if (this.failed >= 2) { this.level = Math.max(0, this.level - 2); this.blocked = true; this.quiet = GRACE; return true; } } else this.failed = 0;
    }
    if (this.blocked) return false;
    if (mean > this.target * 1.12 || slow > 0.22) { this.good = 0; if (this.level < this.floor && calm) { this.before = mean; this.level += mean > this.target * 1.6 && this.level + 2 <= this.floor ? 2 : 1; this.judging = true; this.quiet = 0.7; return true; } return false; }
    // Room to spare can only be guessed on a display locked to vsync: try one step up after a long clean stretch, less and less often.
    if (slow < 0.02) this.good += WINDOW; else this.good = 0;
    if (this.level > 0 && calm && this.good > 14 * 2 ** this.ups) { this.good = 0; this.ups = Math.min(5, this.ups + 1); this.level--; this.quiet = 0.7; return true; }
    return false;
  }
}
