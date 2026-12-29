/**
 * What the skier hears, from the physics state: wind around the helmet, snow under the skis (its own voice for groomed snow, ice, powder and
 * slush), the edge cutting, the skid, corduroy ridges, cloth, breath; then the places: forest, lifts, finish crowd, avalanche.
 * Gains are linear on loops baked at about -20 dBFS RMS.
 */
import { Layer, hear } from './engine.js';
import { clamp, clamp01, damp, lerp, smoothstep } from '../math.js';

const H = { d: 0, pan: 0, shade: 1, cut: 0 };

export class Mixer {
  constructor(eng, ctx) {
    this.eng = eng; this.ctx = ctx; const w = eng.world, L = (n, o) => new Layer(eng, n, w, o);
    this.l = {
      windLow: L('wind_low', { spread: 0.85, rate: 16000 }), windHigh: L('wind_high', { spread: 0.9 }), piste: L('glide_piste', { spread: 0.45 }), powder: L('glide_powder', { spread: 0.6, rate: 22050 }), ice: L('glide_ice', { spread: 0.4 }), slush: L('glide_slush', { spread: 0.5, rate: 22050 }),
      carve: L('carve', { spread: 0.3 }), scrape: L('scrape', { spread: 0.4 }), chatter: L('chatter', { spread: 0.25, copies: 1 }), ribs: L('ribs', { copies: 1, rate: 22050 }), flutter: L('flutter', { spread: 0.8, rate: 22050 }),
      trees: L('trees', { spread: 0.95, rate: 22050 }), lift: L('lift', { copies: 1, rate: 22050 }), crowd: L('crowd', { spread: 0.7, rate: 22050 }), rumble: L('rumble', { spread: 0.6, rate: 16000 }), roar: L('roar', { spread: 0.9, rate: 22050 }),
    };
    this.contact = 0; this.edge = 0; this.slip = 0; this.g = 1; this.slowG = 1; this.near = 0; this.effort = 0; this.breath = 0; this.inhale = false; this.danger = 0; this.dangerTo = 0; this.t = 0; this.scan = 0; this.bird = 4; this.bell = 0; this.thump = 0; this.view = 1; this.shiver = 0;
  }
  load() { return Promise.all(Object.values(this.l).map((l) => l.load())); }
  silence(now) { for (const k in this.l) this.l[k].set(0, 1, 0, now, 0.2); }

  /** dt: real seconds since the last call; s: physics state or null; warp: 1 = real time, below = slow motion; calm: menu backdrop. */
  update(dt, s, { now, warp = 1, calm = false, night = false } = {}) {
    const { l, ctx } = this, env = ctx.env ?? {}, cam = ctx.camera; this.t += dt; const slow = 0.45 + 0.55 * warp, W = env.wind ?? ctx.u?.uWind?.value, ws = W ? Math.hypot(W.x, W.z) : 2, gust = 1 + 0.35 * Math.sin(this.t * 0.37) * Math.sin(this.t * 0.151 + 1) + 0.15 * Math.sin(this.t * 1.1);
    if (!s) { this.silence(now); return; }
    // Where are the ears? On his head, or behind a television camera.
    const e = cam.matrixWorld.elements, far = Math.hypot(e[12] - s.pos.x, e[13] - s.pos.y - 1, e[14] - s.pos.z), helmet = clamp01(1.5 - far / 14); this.view = damp(this.view, helmet, 6, dt); const own = 1 / (1 + Math.max(0, far - 7) * 0.09), dull = far > 9 ? Math.exp(-(far - 9) / 90) : 1;
    hear(cam, s.pos.x, s.pos.y, s.pos.z, H); const pan = H.pan * (1 - this.view);

    // ---- skis ----
    const v = s.speed, sf = s.surface, snow = ctx.game?.physics?.snow, p = clamp01(sf.powder ?? 0), rock = clamp01(sf.rock ?? 0), slush = clamp01(snow?.slush ?? 0) * (1 - p), ice = clamp01(sf.ice ?? 0), piste = clamp01(sf.piste ?? 1), touching = s.airborne || (s.crashed && v < 0.4) ? 0 : 1;
    this.contact = damp(this.contact, touching, touching > this.contact ? 40 : 28, dt); this.g = damp(this.g, clamp(s.load ?? 1, 0, 3.2), 16, dt); this.slowG = damp(this.slowG, clamp(s.load ?? 1, 0, 3.2), 2.5, dt);
    this.edge = damp(this.edge, smoothstep(0.10, 0.80, Math.abs(s.edge)), 14, dt); this.slip = damp(this.slip, Math.min(22, v * Math.abs(Math.sin(s.skid ?? 0)) + v * 0.7 * Math.sin(Math.abs(s.wedge ?? 0))), 13, dt);
    const K = this.contact * own * (s.crashed ? 0.6 : 1), E = this.edge, slip = this.slip, g = this.g, base = K * Math.min(1.3, (v / 21) ** 0.85) * (0.5 + 0.5 * Math.min(1.2, g)), x = v / 25, D = (c) => c * dull * slow, grit = 1 + 0.10 * Math.sin(this.t * 2.3) * Math.sin(this.t * 0.9);
    const hard = (1 - p) * (1 - slush), carved = K * (1 - p) * E * Math.min(1.35, (v / 19) ** 0.9) * (0.35 + 0.42 * g) * (1 - 0.55 * smoothstep(1.5, 7, slip)), skid = K * smoothstep(0.7, 8.5, slip) * (0.45 + 0.5 * Math.min(1.6, g));
    l.piste.set(base * hard * (1 - 0.75 * ice) * (1 - 0.5 * E) * 0.50 * grit, (0.72 + 0.42 * Math.min(1.4, x)) * slow, D(1500 + 5200 * Math.min(1.2, x)), now, 0.07, pan);
    l.ice.set(base * ice * hard * 0.62, (0.80 + 0.32 * x) * slow, D(3500 + 6000 * x), now, 0.05, pan);
    l.powder.set(base * p * (0.95 + 0.55 * E * Math.min(1.8, g) + 0.35 * s.spray), (0.74 + 0.30 * x + 0.12 * E * g) * slow, D(650 + 1500 * x + 1500 * E * Math.min(1.5, g)), now, 0.09, pan);
    l.slush.set(base * slush * 0.85, (0.8 + 0.3 * x) * slow, D(2400 + 2500 * x), now, 0.07, pan);
    l.carve.set(carved * (0.95 + 0.25 * ice), (0.80 + 0.20 * Math.min(1.5, x) + 0.09 * g + 0.10 * ice) * slow, D(2300 + 4200 * Math.min(1.3, x) + 2600 * ice + 900 * g), now, 0.045, clamp(pan - 0.35 * Math.sign(s.edge) * E * this.view, -1, 1));
    l.scrape.set(skid * lerp(0.95, 0.42, p) + K * rock * Math.min(1, v / 10) * 0.7, (0.72 + 0.035 * slip + 0.12 * ice) * slow, D(lerp(1900 + 480 * slip + 2500 * ice + 2500 * rock, 1100 + 160 * slip, p)), now, 0.045, pan);
    const biting = Math.max(ice, 0.22 * hard, rock), shake = K * biting * (smoothstep(0.4, 3, slip) * 0.8 + 0.35 * E) * smoothstep(7, 19, v) * smoothstep(0.9, 2.0, g); l.chatter.set(shake * 0.85, (0.80 + 0.30 * x + 0.10 * Math.sin(this.t * 5.1)) * slow, D(2600 + 4000 * ice), now, 0.04, pan);
    const across = slip + v * Math.abs(s.curve ?? 0) * 1.2; l.ribs.set(K * piste * hard * (1 - ice) * smoothstep(0.35, 1.4, across) * (1 - smoothstep(4, 9, across)) * 0.24 * (0.6 + 0.4 * Math.sin(this.t * 3.7) * Math.sin(this.t * 1.3)), clamp(across / 2, 0.55, 2.1) * slow, D(3200), now, 0.05, pan);

    // Bumps: the legs swallow them, the ears hear the skis slap.
    if ((this.thump -= dt) < 0 && touching && g - this.slowG > 0.55 && v > 5) { this.thump = 0.22; this.eng.shot(this.eng.variant('land', 3), this.eng.world, { gain: clamp((g - this.slowG) * 0.20, 0, 0.32) * own, rate: 1.15 + Math.random() * 0.25, cut: 2600, pan }); }

    // ---- air ----
    const dx = s.vel.x - (W?.x ?? 0), dy = s.vel.y, dz = s.vel.z - (W?.z ?? 0), u = Math.sqrt(dx * dx + dy * dy + dz * dz), a = u / 30, k = this.view, side = u > 1 ? clamp((dx * e[0] + dz * e[2]) / u, -1, 1) : 0, tuck = s.tuck ?? 0, fly = s.airborne ? lerp(0.62, 1.25, smoothstep(0.15, 1.3, s.airTime ?? 0)) : 1;   // the hush of a take-off, then the fall
    const breeze = (0.045 + 0.030 * ws * gust) * (1 + 0.4 * smoothstep(1600, 2800, s.pos.y));
    l.windLow.set(Math.min(1.5, 0.95 * a ** 1.75 * fly) * k * gust ** 0.5 + breeze, (0.76 + 0.34 * Math.min(1.5, a)) * slow, (320 + 1500 * Math.min(1.4, a) * k) * slow, now, 0.12, 0.45 * side * k);
    l.windHigh.set(Math.min(1.1, 0.62 * a ** 2.5 * fly * (1 - 0.30 * tuck)) * k + 0.30 * breeze * smoothstep(3, 9, ws * gust), (0.80 + 0.26 * Math.min(1.6, a) + 0.05 * tuck) * slow, (900 + 6800 * Math.min(1.3, a)) * slow, now, 0.10, 0.6 * side * k);
    l.flutter.set(0.46 * smoothstep(9, 31, u) * (1 - 0.5 * tuck) * (0.35 + 0.65 * k) * own * fly, (0.70 + 0.42 * Math.min(1.5, a)) * slow, (900 + 2600 * a) * slow, now, 0.12, -0.3 * side * k);
    this.#breathe(dt, s, v, g, own * (calm ? 0 : k) * warp);

    // ---- places ----
    if ((this.scan -= dt) <= 0) { this.scan = 0.4; this.#survey(s, e); } this.near = damp(this.near, this.trees ?? 0, 1.2, dt);
    l.trees.set(this.near * (0.07 + 0.030 * ws * gust + 0.10 * smoothstep(3, 18, v)), 0.92 * slow, (1600 + 1200 * gust) * slow, now, 0.3);
    if (this.lifts) { hear(cam, this.lx, this.ly, this.lz, H); l.lift.set(0.85 * this.lk / (1 + (H.d / 13) ** 2) * (night ? 0.8 : 1), 1, Math.min(4200, H.cut), now, 0.15, H.pan); } else l.lift.set(0, 1, 0, now);
    this.#finish(dt, now, slow, cam); this.#avalanche(dt, now, slow);
    if ((this.bird -= dt) < 0) this.#wildlife(v, night, env);
  }

  #breathe(dt, s, v, g, level) {
    const work = clamp01((g - 1) * 0.55 + v / 60 + (s.push ?? 0) * 0.8 + (s.crouch ?? 0) * 0.3 + 0.25 * this.edge); this.effort = damp(this.effort, work, work > this.effort ? 0.16 : 0.05, dt);
    if (s.crashed || level < 0.05) return; if ((this.breath -= dt) > 0) return; const f = this.effort, hold = s.airborne || this.g > 2.1; if (hold) { this.breath = 0.15; this.held = true; return; }
    this.inhale = !this.inhale; const loud = (0.05 + 0.26 * f) * level * (1 - 0.35 * smoothstep(18, 34, v)) * (this.held && !this.inhale ? 1.6 : 1); if (!this.inhale) this.held = false;
    this.eng.shot(this.eng.variant(this.inhale ? 'in' : 'out', 3), this.eng.world, { gain: loud, rate: lerp(0.88, 1.18, f) + Math.random() * 0.08, cut: 3200 + 2500 * f }); this.breath = this.inhale ? lerp(1.15, 0.50, f) : lerp(2.1, 0.62, f);
  }

  /** Slow look around: how much forest, which lift is closest. */
  #survey(s, e) {
    const { map, obstacles } = this.ctx; if (!map) return; let n = 0; obstacles?.query?.(s.pos.x, s.pos.z, 26, (o) => { if (o.kind === 'tree') n++; }); this.trees = clamp01(n / 9);
    const lifts = map.json?.lifts; this.lifts = 0; let best = 0; if (lifts) for (const L of lifts) {
      if (!L.from || !L.to) continue; const [ax, az] = L.from, [bx, bz] = L.to, dx = bx - ax, dz = bz - az, t = clamp01(((e[12] - ax) * dx + (e[14] - az) * dz) / (dx * dx + dz * dz || 1));
      for (const [q, k, up] of [[0, 1, 4], [1, 1, 4], [t, 0.3, 11]]) { const x = ax + dx * q, z = az + dz * q, d = Math.hypot(x - e[12], z - e[14]), score = k / (1 + (d / 13) ** 2); if (score > best) { best = score; this.lx = x; this.lz = z; this.ly = map.height(x, z) + up; this.lk = k; this.lifts = 1; } }
    }
    if (best < 0.002) this.lifts = 0;
    const m = this.ctx.game?.mode, f = m?.course?.finish; this.fin = Boolean(f && m.id !== 'free' && m.id !== 'park'); if (this.fin) { this.fx = f[0]; this.fz = f[1]; this.fy = map.height(f[0], f[1]) + 1.5; this.crowdK = m.id === 'school' || m.id === 'avalanche' ? 0 : 1; }
  }

  #finish(dt, now, slow, cam) {
    if (!this.fin || !this.crowdK) { this.l.crowd.set(0, 1, 0, now); return; }
    hear(cam, this.fx, this.fy, this.fz, H); const near = 1 / (1 + (H.d / 42) ** 1.8), heat = this.cheer = damp(this.cheer ?? 0, 0, 0.35, dt); if (H.d > 420) { this.l.crowd.set(0, 1, 0, now); return; }
    this.l.crowd.set(near * (0.34 + 0.36 * smoothstep(160, 30, H.d) + 0.5 * heat), (1 + 0.05 * heat) * slow, Math.min(7000, H.cut), now, 0.2, H.pan);
    if ((this.bell -= dt) < 0) { // every bell is somebody: own place, own hand
      this.bell = -Math.log(1 - Math.random() * 0.98) * lerp(0.55, 0.13, clamp01(near * 1.5 + heat)); const i = Math.floor(Math.random() * 5); if (near > 0.02) this.eng.shot(`bell${i}`, this.eng.world, { gain: near * (0.10 + 0.20 * Math.random()) * (1 + heat), rate: 0.94 + Math.random() * 0.1, pan: clamp(H.pan + (Math.random() - 0.5) * 1.3 * near, -1, 1), cut: Math.min(9000, H.cut * 1.6), echo: 0.10 });
    }
  }

  #avalanche(dt, now, slow) {
    const d = this.danger = damp(this.danger, this.dangerTo, this.dangerTo > this.danger ? 3 : 1.2, dt), sway = 0.12 * Math.sin(this.t * 0.7); if (d < 0.004) { this.l.rumble.set(0, 1, 0, now); this.l.roar.set(0, 1, 0, now); return; }
    this.l.rumble.set(0.30 * smoothstep(0, 0.12, d) + 0.85 * smoothstep(0.08, 0.75, d), (0.86 + 0.22 * d) * slow, 140 + 420 * d, now, 0.2, sway); this.l.roar.set(1.05 * smoothstep(0.22, 1, d) ** 1.5, (0.78 + 0.34 * d) * slow, (260 + 5200 * d * d) * slow, now, 0.12, -sway);
  }

  #wildlife(v, night, env) {
    const eng = this.eng, quiet = clamp01(1.15 - v / 22) * (env.weather === 'clear' || !env.weather ? 1 : 0.25); this.bird = 5 + Math.random() * 14; if (quiet < 0.05) return; const pan = Math.random() * 1.8 - 0.9;
    if (night) { if (this.near > 0.25) eng.shot('owl', eng.world, { gain: 0.16 * quiet, pan, cut: 1500, echo: 0.3, rate: 0.95 + Math.random() * 0.08 }); return; }
    const high = this.near < 0.15, name = high ? 'bird1' : ['bird0', 'bird2', 'bird3', 'bird0'][Math.floor(Math.random() * 4)]; if (high && Math.random() < 0.45) return; eng.shot(name, eng.world, { gain: (high ? 0.10 : 0.07 + 0.10 * Math.random()) * quiet, pan, rate: 0.94 + Math.random() * 0.14, cut: 7000, echo: high ? 0.25 : 0.1 });
  }
}
