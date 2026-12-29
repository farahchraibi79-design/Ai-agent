/** Where the run goes next: the race line or the piste under the skier, read from the current mode. Tells the cameras what to look at. */
import { clamp, headingOf, smoothstep, wrapAngle } from '../../core/math.js';

export class Line {
  constructor(ctx) { this.ctx = ctx; this.path = null; this.hit = { s: 0, lateral: 0, width: 0, heading: 0, dist: 0, index: 0 }; this.p = { x: 0, z: 0, heading: 0, width: 0 }; /** compass angle towards the line ahead */ this.heading = 0; /** 0..1 how much the skier is really following it */ this.trust = 0; this.race = false; }
  reset() { this.path = null; }
  /** Finds the skier on the line. Cheap: searches around the last position. */
  locate(x, z) {
    const m = this.ctx.game?.mode, path = m?.path; if (!path?.project) { this.path = null; this.trust = 0; return false; }
    const fresh = path !== this.path; this.path = path; this.race = Boolean(m.course?.gates?.length); path.project(x, z, fresh ? -1 : this.hit.index, this.hit); if (!fresh && this.hit.dist > 40) path.project(x, z, -1, this.hit); return true;
  }
  /** Reads the direction of the line for a skier at (x, z) moving along the compass angle `course` at v m/s. */
  read(x, z, course, v) {
    this.trust = 0; if (!this.locate(x, z)) return this; const { path, hit, p } = this, L = clamp(5 + v * 1.15, 12, 42); let ax = 0, az = 0;
    for (let k = 1; k <= 3; k++) { path.at(Math.min(path.length + 30, hit.s + L * k * 0.5), p); ax += p.x; az += p.z; }
    this.heading = headingOf(ax / 3 - x, az / 3 - z); const off = Math.abs(wrapAngle(this.heading - course));
    this.trust = (1 - smoothstep(12, 45, hit.dist - hit.width * 0.4)) * (1 - smoothstep(0.75, 1.5, off)) * (1 - smoothstep(-25, 5, hit.s - path.length)); return this;
  }
}
