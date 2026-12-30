/** What he is busy with: in the start gate, pushing on his poles, about to touch a gate, in the air, celebrating. Clocks and weights only; the layers turn them into poses. */
import { clamp, clamp01, smoothstep } from '../../../core/math.js';
import { Spring } from './springs.js';

const REACH = 0.36;                                                              // s before the contact at which he starts to raise his arm

export class Gestures {
  constructor(ctx, lite) {
    this.ctx = ctx; this.lite = lite; /** Weights 0..1 written here. */ this.airW = 0; this.gateW = 0; this.pushW = 0; /** Weights written by the layers. */ this.plant = new Float64Array(2); this.standing = 0; this.goggles = 0; this.grab = null; this.grabW = 0;
    this.air = 0; this.hut = 0; this.go = 9; this.push = new Spring(); this.pushPhase = 0; this.pushCycle = 0; /** A new pair of holes is due. */ this.stroke = false; this.party = null; this.past = null;
    /** Pole of a gate within reach, or null: w weight, arm 0|1, lat lateral position (m, + right of the centre of mass), time to contact (s). */ this.gate = null; this.near = { w: 0, v: 0, on: false, arm: 0, slalom: true, x: 0, z: 0, side: 1, lat: 0, time: 9 };
    this.eye = { fx: 0, fz: 0, x: 0, z: 0, v: 1, side: 1, foot: 0, best: 9, px: 0, pz: 0 }; this.see = (o) => this.#look(o);
  }
  /** kind: 'gold' | 'silver' | 'bronze' | 'record' | 'cheer'. The date is kept for the replay. */
  celebrate(kind) { if (kind === 'cheer' && this.party) return; const g = this.ctx.game; this.party = { t: 0, kind }; if (kind !== 'cheer') this.past = g?.recorder ? { at: g.recorder.clock, kind } : null; }

  update(dt, S, s) {
    const ramp = (S.mode === 1 ? dt / 0.14 : -dt / 0.12); this.air = S.cut ? +(S.mode === 1) : clamp01(this.air + ramp); this.airW = smoothstep(0, 1, this.air); this.#start(dt, S, s); this.#party(dt, S, s); this.#gates(dt, S);
  }
  #start(dt, S, s) {
    const c = this.ctx.game?.mode?.course, inside = S.mode === 0 && !s.distance && S.speed < 0.3 && c?.gates?.length > 0 && c.start && Math.hypot(c.start[0] - s.pos.x, c.start[1] - s.pos.z) < 5; this.course = c;
    this.go = inside ? 0 : this.go + dt; this.hut = S.cut ? +Boolean(inside) : clamp01(this.hut + (inside ? dt / 0.5 : -dt / 0.22)); this.gateW = smoothstep(0, 1, this.hut);
    // the physics gives the rhythm of the poles; the first push out of the hut has its own when no thumb asks for one
    const push = S.mode ? 0 : (s.push ?? 0) * smoothstep(0.8, 1.5, S.sinceUp), off = !inside && this.go < 1.05 && S.mode === 0; let p = Math.min(0.999, this.pushPhase + dt * 1.1); if (push > 0.03) p = s.pushPhase ?? 0; else if (off) p = this.go < 0.6 ? this.go / 1.2 : 0.5 + (this.go - 0.6) / 0.9;
    if (p < this.pushPhase - 0.4) { this.pushCycle++; this.stroke = true; } this.pushPhase = p; this.pushW = S.cut ? this.push.set(push) : clamp01(this.push.to(Math.max(Math.min(1, push * 1.25), off ? 1 - smoothstep(0.8, 1.05, this.go) : 0), 11, dt));
  }
  #party(dt, S, s) {
    const film = this.lite ? null : this.ctx.game?.replay; if (film && this.past) { const t = film.t + (film.rec?.offset ?? 0) - this.past.at; if (t < 0) this.party = null; else if (!this.party) this.party = { t, kind: this.past.kind }; } else if (this.past && !s.distance) this.past = null;
    const p = this.party; if (!p) return; p.t += dt; if (p.t > (p.kind === 'cheer' ? 2.2 : 13) || S.mode === 2 || (S.cut && !film)) this.party = null;
  }

  /** Chooses the pole that comes, once, then follows it until it is behind. The feet go round it, the body passes over: it may be on either side of the chest. */
  #gates(dt, S) {
    const g = this.near, e = this.eye, c = this.course, h = S.heading + S.travel; let want = 0; this.gate = null;
    if (!this.lite && !S.mode && c?.gates?.length > 0 && S.speed > 5 && this.ctx.obstacles?.query) {
      e.fx = Math.sin(h); e.fz = -Math.cos(h); e.x = S.com.x; e.z = S.com.z; e.v = S.speed;
      if (g.w < 0.01) {
        g.on = false; if (Math.abs(S.lean) > 0.12) { e.side = S.lean < 0 ? -1 : 1; e.foot = ((S.feet.z - e.z) * e.fx - (S.feet.x - e.x) * e.fz) * e.side; e.best = 9; this.ctx.obstacles.query(e.x + e.fx * e.v * 0.18, e.z + e.fz * e.v * 0.18, e.v * 0.2 + 1, this.see); }
        if (e.best < 8 && Math.abs(S.lean) > 0.12) { g.on = true; g.hit = false; g.slalom = c.discipline === 'sl'; g.x = e.px; g.z = e.pz; g.side = e.side; g.arm = (g.side > 0) === g.slalom ? 0 : 1; }      // slalom: outside hand; giant: inside shoulder
      }
      if (g.on) { const dx = g.x - e.x, dz = g.z - e.z, t = (dx * e.fx + dz * e.fz) / e.v; g.lat = dz * e.fx - dx * e.fz; g.time = t; want = smoothstep(REACH - 0.02, 0.12, t) * smoothstep(-0.12, -0.03, t) * smoothstep(g.slalom ? 0.75 : 0.95, g.slalom ? 0.4 : 0.65, g.lat * g.side) * smoothstep(5, 8, e.v); }
    }
    g.v = S.cut ? 0 : clamp01(g.v + clamp(want - g.v, -dt / 0.24, dt / 0.19)); g.w = g.v * g.v * (3 - 2 * g.v); if (g.w > 0) this.gate = g;
  }
  #look(o) { if (o.kind !== 'gate') return; const e = this.eye, dx = o.x - e.x, dz = o.z - e.z, t = (dx * e.fx + dz * e.fz) / e.v, lat = (dz * e.fx - dx * e.fz) * e.side; if (t > 0.05 && t < REACH && lat > e.foot - 0.12 && lat < 1 && t < e.best) { e.best = t; e.px = o.x; e.pz = o.z; } }
}
