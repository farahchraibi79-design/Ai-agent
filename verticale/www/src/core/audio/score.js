/** Adaptive music. Menu theme, four synchronised run layers that follow the intensity of the descent, closing stings. */
import { Fader } from './engine.js';
import { clamp01, damp, smoothstep } from '../math.js';

const RUN = ['run_pulse', 'run_drums', 'run_strings', 'run_brass'];

export class Score {
  constructor(eng) { this.eng = eng; this.on = new Map(); this.want = null; this.heat = 0; this.air = 0; this.level = 1; this.held = 0; this.after = null; }

  /** 'menu' | 'run' | null. fade in seconds */
  async set(name, { level = 1, fade = 1.6, delay = 0 } = {}) {
    this.level = level; if (this.want === name) return; this.want = name; const eng = this.eng, ticket = (this.ticket = (this.ticket ?? 0) + 1); eng.cancel(this.after);
    if (name !== 'run') this.#stop(RUN, fade); if (name !== 'menu') this.#stop(['menu'], fade); if (!name) return; if (name === 'run') this.heat = 0;
    if (delay) await new Promise((ok) => { this.after = eng.after(delay, ok); });
    const list = name === 'run' ? RUN : ['menu']; const all = await Promise.all([eng.infoReady, ...list.map((n) => eng.load('music_' + n))]); if (ticket !== this.ticket || all.some((b) => !b)) return; this.#start(list, fade);
  }
  #start(list, fade) {
    const { eng, eng: { ac, info } } = this, t = ac.currentTime + 0.06;
    for (const n of list) { // same start for every layer, same codec delay: they stay in step
      const b = eng.ready('music_' + n), g = ac.createGain(), s = ac.createBufferSource(); if (!b || this.on.has(n)) continue; s.buffer = b; s.loop = true; s.loopStart = info.loopStart; s.loopEnd = info.loopStart + info.music[n].length;
      s.connect(g).connect(eng.music); s.start(t, info.loopStart); const f = new Fader(g.gain, 0, 0.004); if (n === 'menu') f.to(1, t, fade / 3); this.on.set(n, { s, g, f });
    }
  }
  #stop(list, fade) {
    const { eng } = this, now = eng.now; for (const n of list) { const v = this.on.get(n); if (!v) continue; this.on.delete(n); v.g.gain.cancelScheduledValues(now); v.g.gain.setTargetAtTime(0, now, fade / 4); try { v.s.stop(now + fade * 1.6); } catch { /* already */ } v.s.onended = () => { v.g.disconnect(); if (!this.on.has(n)) eng.drop('music_' + n); }; }
  }
  /** Closing sting over everything. */
  async sting(name) { const eng = this.eng, b = await eng.load('music_' + name); if (!b) return 0; const s = eng.ac.createBufferSource(), g = eng.ac.createGain(); s.buffer = b; g.gain.value = 0.9; s.connect(g).connect(eng.music); s.start(); s.onended = () => { g.disconnect(); eng.drop('music_' + name); }; return b.duration; }

  /** heat 0..1 = how hard the run is right now; airborne: seconds in flight; hold: waiting in the start gate */
  update(dt, now, { heat = 0, airborne = 0, hold = false, muffle = 0 } = {}) {
    this.heat = damp(this.heat, clamp01(heat), heat > this.heat ? 0.55 : 0.28, dt); const h = this.heat, fly = smoothstep(0.35, 0.8, airborne); this.fly = damp(this.fly ?? 0, fly, fly > (this.fly ?? 0) ? 5 : 12, dt); const f = this.fly, L = this.on;
    // In the air the score holds its breath: drums out, everything veiled. It comes back with the landing.
    L.get('run_pulse')?.f.to(hold ? 0.55 : 0.80 + 0.15 * h, now, 0.4); L.get('run_drums')?.f.to(hold ? 0 : 0.95 * smoothstep(0.20, 0.42, h) * (1 - 0.92 * f), now, f > 0.3 ? 0.08 : 0.25);
    L.get('run_strings')?.f.to(hold ? 0.10 : 0.12 + 0.75 * smoothstep(0.36, 0.66, h), now, 0.5); L.get('run_brass')?.f.to(hold ? 0 : 0.95 * smoothstep(0.62, 0.86, h), now, 0.7);
    const tone = hold ? 750 : this.want === 'run' ? 1500 + 18000 * smoothstep(0.05, 0.4, h) : 20000; this.eng.f.musicTone.to(Math.max(260, Math.min(tone, 20000 - 19300 * f) * (1 - muffle) + 320 * muffle), now, f > 0.3 || muffle > 0.3 ? 0.09 : 0.3);
  }
}
