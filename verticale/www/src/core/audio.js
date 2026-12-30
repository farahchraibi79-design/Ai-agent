/**
 * Sound of the game. Everything is generated for it (tools/audio): baked loops and one-shots mixed live from the physics, and an adaptive score.
 *
 *   audio.unlock()                  from a user gesture (also done by itself on the first touch, click or key)
 *   audio.play(name, { gain, rate, pan, delay, at:{x,y,z}, medal })
 *        tap select focus back open close toggle shutter error | beep go horn split_good split_bad miss | medal(medal) unlock levelup record
 *        trick combo | pole land pop crash gate thud whoosh bell cheer ooh crack
 *   audio.setScene('menu' | 'run' | 'results' | 'silent')
 *   audio.setDanger(0..1)           avalanche: far rumble -> roar on your heels (also driven by the bus event 'avalanche:danger')
 *   audio.setExternalMusic(on)      the player listens to his own music: ours stays silent
 *   audio.duck(amount, seconds)     lowers the music for a moment
 * Race events, menus, pause and settings are picked up from the bus; nobody has to call play() for those.
 */
import { Engine, prefetch } from './audio/engine.js';
import { Mixer } from './audio/mixer.js';
import { Score } from './audio/score.js';
import { hear, BASE } from './audio/engine.js';
import { clamp, clamp01, damp, smoothstep } from './math.js';
import { storage } from './storage.js';

/** name -> [variants or name, gain, options]. Interface sounds go to the ui bus and ignore slow motion and pause. */
const UI = {
  tap: ['tap', 0.55], focus: ['tap', 0.30, { rate: 1.25 }], toggle: ['tap', 0.6, { rate: 0.85 }], select: ['select', 0.55], start: ['select', 0.7], back: ['back', 0.5], error: ['back', 0.6, { rate: 0.8 }], open: ['open', 0.5], close: ['close', 0.5], shutter: ['shutter', 0.7], count: ['tap', 0.35, { rate: 1.6 }], tick: ['tap', 0.25, { rate: 1.8 }],
  beep: ['beep', 0.34, { echo: 0.25 }], go: ['go', 0.38, { echo: 0.35 }], split_good: ['split_good', 0.55], split_bad: ['split_bad', 0.5], miss: ['miss', 0.6], bronze: ['bronze', 0.6], silver: ['silver', 0.62], gold: ['gold', 0.68], record: ['gold', 0.6, { rate: 1.122 }], unlock: ['unlock', 0.6], levelup: ['unlock', 0.65, { rate: 0.891 }], challenge: ['unlock', 0.5, { rate: 1.122 }], trick: ['trick', 0.5], combo: ['combo', 0.4], lesson: ['unlock', 0.5], good: ['split_good', 0.45], bad: ['split_bad', 0.45],
};
const WORLD = { pole: [4, 0.32], land: [3, 0.9], landp: [2, 0.95], pop: [2, 0.55], crash: [2, 1.0], gate: [4, 0.8], whoosh: [3, 0.5], bell: [5, 0.3], cheer: [2, 0.42], thud: [0, 1.0], horn: [0, 0.36], crack: [0, 1.0], ooh: [0, 0.4], owl: [0, 0.2] };
const AT = { d: 0, pan: 0, shade: 1, cut: 0 };

export class Audio {
  constructor(ctx, { context } = {}) {
    this.ctx = ctx; this.scene = null; this.engine = null; this.wanted = null; this.hidden = false; this.paused = false; this.outside = false; this.warp = 1; this.muffle = 0; this.idle = 0; this.lastTime = 0; this.acc = 0; this.ducked = 0; this.linked = 0; this.off = [];
    this.vol = { sound: 0.8, music: 0.5, ...storage.get('settings', null) }; this.offline = Boolean(context); const shot = ctx.params?.has?.('shot') && !context, AC = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    this.dead = !context && (shot || !AC || !globalThis.document); if (this.dead) return; this.AC = AC; this.#listen(); if (context) { this.#build(context); return; }
    this.info = fetch(`${BASE}audio.json`).then((r) => r.json()).catch(() => null); this.bytes = new Map(); setTimeout(() => prefetch(['shots', 'music_menu'], this.bytes), 1200);   // ready before the first touch
    const first = () => this.unlock().catch(() => {}); for (const e of ['pointerup', 'touchend', 'click', 'keydown']) addEventListener(e, first, { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => this.#sleep(document.hidden)); addEventListener('pagehide', () => this.#sleep(true)); addEventListener('pageshow', () => this.#sleep(document.hidden));
    addEventListener('native:pause', () => this.#sleep(true)); addEventListener('native:resume', () => this.#sleep(false)); setInterval(() => this.#watch(), 250);
  }

  // ---- life cycle ----
  /** Safe to call at every gesture: creates the context the first time, wakes it up after an interruption later. */
  async unlock() {
    if (this.dead) return; if (!this.engine) { let ac; try { ac = new this.AC({ latencyHint: 'interactive' }); } catch { try { ac = new this.AC(); } catch { this.dead = true; return; } } this.#build(ac); }
    const { ac } = this.engine; if (ac.state !== 'running' && !this.hidden && ac.resume) { try { const b = ac.createBuffer(1, 1, 22050), s = ac.createBufferSource(); s.buffer = b; s.connect(ac.destination); s.start(0); } catch { /* old Safari */ } await ac.resume(); }
  }
  #build(ac) {
    this.engine = new Engine(ac, this.bytes); this.mixer = new Mixer(this.engine, this.ctx); this.score = new Score(this.engine); this.#volumes(); this.loading = this.#load(); if (this.wanted) { const s = this.wanted; this.scene = null; this.setScene(s); }
  }
  async #load() {
    const eng = this.engine, info = await (this.info ?? fetch(`${BASE}audio.json`).then((r) => r.json())); if (!info) return; eng.setInfo(info);
    await eng.loadShots(); this.loaded = true; eng.prefetch(['music_menu', ...Object.keys(info.loops)]); await this.mixer.load(); if (!this.offline) eng.prefetch(['music_run_pulse', 'music_run_drums', 'music_run_strings', 'music_run_brass', 'music_win', 'music_end']);
  }
  #sleep(on) { this.hidden = on; const ac = this.engine?.ac; if (!ac?.suspend) return; if (on) ac.suspend().catch(() => {}); else ac.resume().catch(() => {}); }
  /** The game loop stops while the game is paused or loading: fade the mountain out by ourselves. */
  #watch() { const e = this.engine; if (!e || this.hidden) return; e.tick(); if (e.ac.state !== 'running' && ++this.idle % 8 === 0) e.ac.resume?.().catch(() => {}); if (performance.now() - this.lastTime > 260) { e.f.world.to(0, e.now, 0.12); this.score.update(0.25, e.now, { heat: 0.3, muffle: this.paused ? 0.6 : 0 }); this.#duck(0.25); } }
  #volumes() { const e = this.engine; if (!e) return; const s = clamp01(this.vol.sound ?? 0.8), m = this.outside ? 0 : clamp01(this.vol.music ?? 0.5); e.f.sfx.to((s / 0.8) ** 1.5 * (1 - 0.22 * Math.min(1, m * 2)), e.now, 0.05); e.f.music.to(0.52 * (m / 0.5) ** 1.5, e.now, 0.08); }

  // ---- public ----
  /** Memory warning: decoded music that is not playing goes; its compressed bytes stay. */
  trim() { const e = this.engine; if (e) for (const n of [...e.buffers.keys()]) if (n.startsWith('music_') && !this.score.on.has(n.slice(6))) e.drop(n); }
  setExternalMusic(on) { this.outside = Boolean(on); this.#volumes(); }
  setDanger(level) { this.linked = 0; if (this.mixer) this.mixer.dangerTo = clamp01(level); }
  duck(amount = 0.5, seconds = 0.4) { this.ducked = Math.max(this.ducked, amount); this.duckHold = Math.max(this.duckHold ?? 0, seconds); }
  setScene(name) {
    this.wanted = name; if (this.dead || !this.engine || this.scene === name) return; this.scene = name; const m = this.ctx.game?.mode?.id, calm = m === 'free' || m === 'school';
    if (name === 'menu') this.score.set('menu', { fade: 2.5 }); else if (name === 'run') this.score.set(m === 'school' ? 'menu' : 'run', { level: calm ? 0.8 : 1, fade: 1.5 });
    else if (name === 'results') this.score.set('menu', { level: 0.7, fade: 4, delay: Math.max(0, (this.stingEnds ?? 0) - this.engine.now - 2.2) }); else this.score.set(null, { fade: 1 });
  }
  play(name, o = {}) {
    if (!this.loaded || this.hidden || !name) return; const e = this.engine; if (name === 'medal') name = UI[o.medal] ? o.medal : 'unlock';
    const u = UI[name]; if (u) { e.shot(u[0], e.ui, { ...u[2], ...o, gain: u[1] * (o.gain ?? 1), rate: (u[2]?.rate ?? 1) * (o.rate ?? 1) }); return; }
    const w = WORLD[name]; if (!w) return; let gain = w[1] * (o.gain ?? 1), pan = o.pan ?? 0, cut = o.cut ?? 0; if (o.at) { hear(this.ctx.camera, o.at.x, o.at.y, o.at.z, AT); gain /= 1 + (AT.d / (o.reach ?? 14)) ** 1.5; pan = AT.pan; cut = Math.min(cut || 2e4, AT.cut); }
    const slow = 0.45 + 0.55 * this.warp; e.shot(w[0] ? e.variant(name, w[0]) : name, e.world, { ...o, gain, pan, cut: slow < 0.9 ? Math.min(cut || 2e4, 5000 * slow) : cut, rate: (o.rate ?? 0.95 + Math.random() * 0.1) * slow });
  }

  // ---- events ----
  #listen() {
    const on = (type, f) => this.off.push(this.ctx.bus.on(type, (p) => f(p ?? {}))), P = () => this.ctx.player, dist = () => { const s = P(), c = this.ctx.camera?.position; return s && c ? 1 / (1 + Math.max(0, s.pos.distanceTo(c) - 7) * 0.09) : 1; };
    on('settings', ({ all }) => { Object.assign(this.vol, all); this.#volumes(); });
    on('phase', ({ phase }) => { if (phase === 'replay') this.setScene('run'); });
    on('attract', ({ on: a }) => { if (a) this.setScene('menu'); }); on('run:start', () => { this.scene = this.scene === 'run' ? null : this.scene; if (this.mixer) { this.mixer.dangerTo = 0; this.mixer.danger = 0; this.mixer.effort = 0; } this.buried = false; this.setScene('run'); });
    on('replay', ({ on: r }) => { if (!r && this.ctx.game?.phase === 'finished') this.setScene('results'); }); on('pause', ({ on: p }) => { this.paused = p; if (p) this.play('open', { gain: 0.6 }); else this.play('close', { gain: 0.6 }); });
    on('run:countdown', () => { this.play('beep'); this.duck(0.35, 0.25); }); on('run:go', () => { this.play('go'); this.play('gate', { gain: 0.35, rate: 1.4 }); this.duck(0.35, 0.5); });
    on('split', ({ delta }) => { if (delta === null || delta === undefined || !Number.isFinite(delta)) this.play('tick'); else this.play(delta <= 0 ? 'split_good' : 'split_bad'); });
    on('gate', ({ ok, replay }) => { if (replay) return; if (ok === false) this.play('miss'); else if ((P()?.speed ?? 0) > 9) this.play('whoosh', { gain: 0.10 + 0.012 * Math.min(25, P().speed), rate: 1.1 + Math.random() * 0.2, pan: Math.random() * 1.2 - 0.6 }); });
    on('gatehit', ({ side = 1, speed = 12 }) => { this.play('gate', { gain: (0.45 + 0.035 * Math.min(18, speed)) * dist(), pan: 0.5 * side, echo: 0.12 }); });
    on('pole', ({ side = 1, replay }) => { const s = P(), w = s?.surface?.powder ?? 0; if (!s || s.airborne) return; this.play('pole', { gain: (0.55 + 0.35 * Math.random()) * dist() * (1 - 0.6 * w) * (1 - 0.4 * smoothstep(12, 28, s.speed)) * (replay ? 0.8 : 1), pan: 0.45 * side, cut: 9000 - 6500 * w }); });
    on('takeoff', ({ speed = 10 }) => this.play('pop', { gain: (0.35 + 0.02 * Math.min(25, speed)) * dist(), cut: 6000 - 3800 * (P()?.surface?.powder ?? 0) }));
    on('land', ({ impact = 3, clean = 1, airTime = 0.5 }) => {
      const s = P(), w = s?.surface?.powder ?? 0, k = clamp01((impact - 0.4) / 6.5), d = dist(); if (k <= 0) return;
      if (w < 0.8) this.play('land', { gain: (0.22 + 0.95 * k) * (1 - 0.6 * w) * d, rate: 1.12 - 0.24 * k + Math.random() * 0.06, cut: 1600 + 7500 * k + 1500 * (1 - clean) }); if (w > 0.2) this.play('landp', { gain: (0.25 + 0.9 * k) * w * d, rate: 1.1 - 0.2 * k });
      if (airTime > 0.7) this.engine?.shot(this.engine.variant('out', 3), this.engine.world, { gain: 0.30 * d, rate: 0.86, delay: 0.05, cut: 3000 }); if (k > 0.35) this.duck(0.4 * k, 0.15);
    });
    on('crash', ({ speed = 10, cause }) => { const d = dist(); this.play('crash', { gain: clamp(0.4 + speed / 28, 0.4, 1.15) * d, rate: 1.08 - Math.min(0.2, speed / 150) }); if (cause === 'tree' || cause === 'obstacle' || cause === 'building' || cause === 'rock' || cause === 'post') this.play('thud', { gain: clamp(speed / 16, 0.4, 1.1) * d }); this.duck(0.75, 1.2); if (this.mixer?.fin && this.mixer.l.crowd.level > 0.05) this.play('ooh', { delay: 0.35 }); });
    on('trick', ({ points = 0, replay }) => { if (!replay) this.play('trick', { gain: clamp(0.6 + points / 2500, 0.6, 1.2) }); }); on('combo', ({ value = 1 }) => { this.play('combo', { rate: 2 ** (Math.min(12, [0, 2, 4, 7, 9, 12][Math.min(5, Math.floor(value))] ?? 0) / 12), gain: 0.8 }); });
    on('near', ({ side = 0, distance = 1, speed = 12, kind }) => this.play('whoosh', { gain: clamp((1.4 - 0.4 * distance) * speed / 22, 0.15, 1.1), rate: kind === 'tree' ? 0.85 : 1.05, pan: side ? 0.7 * side : Math.random() * 1.4 - 0.7 }));
    on('lesson', ({ done }) => { if (done) this.play('lesson'); }); on('rival', ({ ahead }) => this.play(ahead ? 'good' : 'bad', { gain: 0.6 }));
    on('avalanche:start', () => { this.play('crack', { echo: 0.5 }); if (this.mixer) this.mixer.dangerTo = 0.18; }); on('avalanche:danger', ({ level }) => { if (this.mixer) this.mixer.dangerTo = clamp01(level); }); on('avalanche:buried', () => { this.buried = true; if (this.mixer) this.mixer.dangerTo = 0.5; });
    on('run:finish', ({ medal, newRecord, dnf, mode }) => {
      if (!this.engine) return; const race = this.mixer?.crowdK && this.mixer?.fin; if (dnf) { this.score.set(null, { fade: 1.6 }); return; } if (race) { this.play('horn', { echo: 0.8, gain: 0.9 }); this.play('cheer', { delay: 0.25, gain: medal || newRecord ? 1.1 : 0.6 }); if (medal) this.play('cheer', { delay: 1.7, gain: 0.8 }); this.mixer.cheer = medal || newRecord ? 1 : 0.5; }
      this.score.set(null, { fade: 0.9 }); const big = medal || newRecord; this.stingEnds = this.engine.now + (big ? 7.4 : 6.2); this.engine.after(race ? 0.7 : 0.15, () => this.score.sting(big ? 'win' : 'end'));
    });
    on('run:end', ({ reward }) => { if (reward?.unlocked?.length) this.play('unlock', { delay: 2.2 }); else if (reward?.levelUp) this.play('levelup', { delay: 2.2 }); if (this.mixer) this.mixer.dangerTo = 0; this.buried = false; });
  }

  // ---- frame ----
  #duck(dt) { if ((this.duckHold = (this.duckHold ?? 0) - dt) < 0) { this.duckHold = 0; this.ducked = damp(this.ducked, 0, 2.2, dt); } const e = this.engine; e.f.duck.to(this.score.level * (1 - 0.75 * this.ducked), e.now, 0.05); }
  /** dt: game time of the frame (slowed down in slow motion, 0 in photo mode); state: physics state */
  update(dt, state) {
    const e = this.engine; if (!e) return; const now = e.now, wall = this.offline ? now * 1000 : performance.now(), real = clamp((wall - this.lastTime) / 1000, 0, 0.25); this.lastTime = wall; this.acc += real; this.game = (this.game ?? 0) + dt; if (this.acc < 0.028) return;   // 30 updates a second are plenty
    e.tick(); const step = this.acc; let w = clamp(this.game / step, 0, 1); if (w > 0.85) w = 1; this.acc = 0; this.game = 0; this.warp = damp(this.warp, w, 7, step);
    const g = this.ctx.game, phase = g?.phase ?? 'run', demo = Boolean(g?.demo) || this.scene === 'menu', hold = phase === 'countdown', s = state ?? null, frozen = this.warp < 0.06 ? 1 : 0; this.muffle = damp(this.muffle, this.buried ? 1 : 0, 3, step);
    const level = this.scene === 'silent' ? 0 : frozen ? 0.12 : this.scene === 'results' ? 0.34 : demo ? 0.42 : phase === 'replay' ? 0.85 : 1; e.f.world.to(level, now, 0.15); const tone = (this.warp > 0.95 ? 20000 : 1100 + 9500 * this.warp) * (1 - this.muffle) + 240 * this.muffle; e.f.worldTone.to(Math.min(20000, tone), now, 0.08);
    this.mixer.update(step, s, { now, warp: this.warp, calm: demo, night: this.ctx.env?.time === 'night' }); this.#duck(step);
    const v = s?.speed ?? 0, id = g?.mode?.id, ease = id === 'free' ? 0.72 : id === 'school' ? 0.4 : 1, last = smoothstep(0.75, 0.97, g?.mode?.h?.progress ?? 0) * 0.18, heat = Math.max(clamp01(v / (id === 'dh' ? 34 : id === 'sl' ? 17 : 24)) * ease + last + 0.12 * (s?.spray ?? 0) * ease, id === 'avalanche' ? 0.45 + 0.55 * this.mixer.danger : 0);
    this.score.update(step, now, { heat: s?.crashed ? 0.15 : heat, airborne: s?.airborne && !demo ? s.airTime : 0, hold, muffle: this.muffle * 0.9 });
  }
}
