/** Plays the last run back through the live scene: same skier, tracks, powder and gates, filmed by the television cameras. */
import { clamp, damp } from '../core/math.js';

const SKIP = /^(run:|avalanche:|lesson|message|split|combo|rival|pause|phase|settings|ui:|recover)/;

export class Replay {
  constructor(game) {
    this.game = game; this.rec = game.recorder; this.duration = this.rec.duration; this.t = 0; this.last = -1; this.playing = true; this.speed = 1; this.rate = 1; this.extra = [0, 0, 0, 0, 0, 0]; this.next = 0; this.flights = []; this.end = 0; this.restarted = true;
    let up = null; for (const e of this.rec.events) { const t = e.t - this.rec.offset; if (e.type === 'takeoff') up = t; else if ((e.type === 'land' || e.type === 'crash') && up !== null) { if (t - up > 0.55) this.flights.push([up - 0.12, t + 0.12]); up = null; } }
  }
  get progress() { return this.duration ? clamp(this.t / this.duration, 0, 1) : 0; }
  get paused() { return !this.playing; }
  set paused(v) { this.playing = !v; }
  toggle() { this.playing = !this.playing; }
  seek(t) { this.t = clamp(t, 0, this.duration); this.restarted = true; this.game.rig.snap = true; }
  /** Slow motion on every real jump, eased in and out. */
  #slow() { for (const [a, b] of this.flights) if (this.t >= a && this.t <= b) return 0.36; return 1; }

  /** dt: real seconds. Returns the elapsed time of the recorded world, to update the scenery with. */
  update(dt) {
    const g = this.game, s = g.physics.state; this.rate = damp(this.rate, this.#slow(), 9, dt); let step = this.playing ? dt * this.speed * this.rate : 0;
    if (this.t + step >= this.duration) { step = Math.max(0, this.duration - this.t); this.end += this.playing ? dt : 0; if (this.end > 1.6) { this.end = 0; this.seek(0); step = 0; } }
    if (this.restarted) { this.next = 0; const from = this.t + this.rec.offset; while (this.next < this.rec.events.length && this.rec.events[this.next].t < from) this.next++; }
    this.t += step; this.rec.read(this.t, this.extra); const E = this.rec.events, now = this.t + this.rec.offset;
    while (this.next < E.length && E[this.next].t <= now) { const e = E[this.next++]; if (SKIP.test(e.type)) continue; if (e.type === 'gatehit') g.ctx.props.hitGate?.(e.payload.index, e.payload.side, e.payload.speed); g.ctx.bus.emit(e.type, { ...e.payload, replay: true }); }
    g.mode?.replayFrame?.(step, this.extra, s, this.restarted, now); this.restarted = false; return step;
  }
}
