/**
 * Race referee: exact gate crossing. Works on the segment skied during one physics step, so a gate is judged and timed at sub-step precision.
 * Pure logic: no three.js, no DOM (tests/modes-rules.test.mjs).
 * A gate is the opening of `width` metres centred on (x, z), its line of poles perpendicular to `heading`.
 */
import { DEG } from '../core/math.js';

export const PENALTY = 2;          // s per missed gate
export const MAX_ROW = 3, PATIENCE = 5; // misses in a row before disqualification; with the help on
/** Misses in a row that end a race for this strength of the help, and the rule in words, for the screen where the race is chosen. */
export const rowLimit = (assist = 1) => (assist >= 0.5 ? PATIENCE : MAX_ROW);
export const WORDS = { 2: 'deux', 3: 'trois', 4: 'quatre', 5: 'cinq' };
export const raceRule = (assist) => `Une porte manquée coûte ${WORDS[PENALTY]} secondes. ${WORDS[rowLimit(assist)].replace(/^./, (c) => c.toUpperCase())} portes manquées de suite, et c’est la disqualification.`;
const HIT_OUT = 0.14;              // m: a boot this far outside the pole still knocks it, and counts as a straddle (enfourchement)
const FAR = 140;                   // m: a crossing of the infinite line further than this from the gate is another part of the mountain

/** Precomputed frame: f = travel direction, r = right-hand side. */
export function prepareGate(g) {
  const a = g.heading * DEG;
  return { x: g.x, z: g.z, half: g.width / 2, fx: Math.sin(a), fz: -Math.cos(a), rx: Math.cos(a), rz: Math.sin(a), turn: g.turn ?? 0, color: g.color };
}
/** Signed distance to the gate line along the travel direction: < 0 above the gate, > 0 below. */
export const ahead = (g, x, z) => (x - g.x) * g.fx + (z - g.z) * g.fz;
/** Did the segment a -> b cross the gate line downwards? Fills out = {t 0..1, lateral m (+ right), margin m (> 0 inside)}. */
export function cross(g, ax, az, bx, bz, out) {
  const d0 = ahead(g, ax, az), d1 = ahead(g, bx, bz); if (!(d0 < 0 && d1 >= 0)) return false;
  const t = d0 / (d0 - d1), x = ax + (bx - ax) * t - g.x, z = az + (bz - az) * t - g.z;
  out.t = t; out.lateral = x * g.rx + z * g.rz; out.margin = g.half - Math.abs(out.lateral); return true;
}

/** Gate indices of the intermediate times. */
export function splitGates(n) { const k = n >= 30 ? 3 : n >= 12 ? 2 : n >= 5 ? 1 : 0; return Array.from({ length: k }, (_, i) => Math.round((n * (i + 1)) / (k + 1)) - 1); }

/**
 * Times at which a run worth `total` seconds passes the gates `list`. course.pace holds, for every gate, the share of the race time already gone
 * (in ten-thousandths), measured on the very runs that set the gold medal (tools/calibrate.mjs). null when the course has none.
 */
export function paceSplits(course, list, total) { const p = course.pace; return Array.isArray(p) && p.length === course.gates.length ? list.map((i) => (p[i] / 1e4) * total) : null; }
/** The same guessed from the distance (fraction f of the course): standing start, then a steady pace. Only for a course set on the spot, which nobody has skied. */
export function paceTime(f, total) { const lag = Math.min(0.03, 1.8 / Math.max(total, 1)); return total * (f * (1 - lag) + lag * (1 - Math.exp(-f / 0.04))); }

export class Referee {
  /** course: map.json course. Callbacks receive plain numbers; `t` is the crossing time in seconds of race time. */
  constructor(course, { onGate, onHit, onFinish } = {}) {
    this.gates = (course.gates ?? []).map(prepareGate); this.onGate = onGate ?? (() => {}); this.onHit = onHit ?? (() => {}); this.onFinish = onFinish ?? (() => {});
    const [x, z, h] = course.finish; this.finish = prepareGate({ x, z, heading: h ?? 0, width: course.finishWidth ?? 14 }); this.hit = { t: 0, lateral: 0, margin: 0 }; this.reset();
  }
  /** Misses in a row that end the race. */ maxRow = MAX_ROW;
  reset() { this.next = 0; this.passed = 0; this.missed = 0; this.row = 0; this.penalty = 0; this.finished = false; this.disqualified = false; }

  /** Judges the path a -> b skied between race times t0 and t1. `reach` = {left, right}: how far the leaning body sticks out over each side, in metres. */
  advance(ax, az, bx, bz, t0, t1, speed = 0, reachL = 0.3, reachR = 0.3) {
    if (this.finished || this.disqualified) return;
    const hit = this.hit;
    while (this.next < this.gates.length) {
      const i = this.next, g = this.gates[i];
      if (cross(g, ax, az, bx, bz, hit) && Math.abs(hit.lateral) < FAR) {
        const t = t0 + (t1 - t0) * hit.t, side = hit.lateral < 0 ? -1 : 1, ok = hit.margin >= 0, reach = side < 0 ? reachL : reachR;
        if (hit.margin > -HIT_OUT && hit.margin < reach) this.onHit(i, side, speed, t);
        this.#judge(i, ok, t, !ok && hit.margin > -HIT_OUT); if (this.disqualified) return; continue;
      }
      // Off the race line: the gate after this one was reached first, so this one was skipped.
      const h = this.gates[i + 1]; if (h && ahead(g, bx, bz) > 0 && cross(h, ax, az, bx, bz, hit) && Math.abs(hit.lateral) < FAR) { this.#judge(i, false, t0 + (t1 - t0) * hit.t, false); if (this.disqualified) return; continue; }
      break;
    }
    if (cross(this.finish, ax, az, bx, bz, hit) && Math.abs(hit.lateral) < FAR && this.#nearEnd(bx, bz)) {
      const t = t0 + (t1 - t0) * hit.t; while (this.next < this.gates.length && !this.disqualified) this.#judge(this.next, false, t, false);
      if (this.disqualified) return; this.finished = true; this.onFinish(t, hit.lateral);
    }
  }
  /** The finish only counts near the finish, not on a switchback that crosses its infinite line. */
  #nearEnd(x, z) { return this.next >= this.gates.length - 2 || Math.hypot(x - this.finish.x, z - this.finish.z) < this.finish.half + 12; }
  #judge(i, ok, t, straddle) {
    this.next = i + 1; if (ok) { this.passed++; this.row = 0; } else { this.missed++; this.row++; this.penalty += PENALTY; if (this.row >= this.maxRow) this.disqualified = true; }
    this.onGate(i, ok, t, straddle);
  }
}
