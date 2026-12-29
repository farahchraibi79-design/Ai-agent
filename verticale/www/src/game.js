/**
 * Orchestrator: owns the context, the world's lifetime, runs, replay, menu backdrop, pause and the frame loop.
 * The rules live in modes/. The API used by the interface is described in docs/GAME.md.
 */
import * as THREE from 'three';
import { Bus } from './core/bus.js';
import { loadMap, Obstacles } from './core/map.js';
import { Materials } from './core/materials.js';
import { Post } from './core/post.js';
import { Input } from './core/input.js';
import { Audio } from './core/audio.js';
import { native } from './core/native.js';
import { storage } from './core/storage.js';
import { pickQuality, TIERS } from './core/quality.js';
import { lightUniforms } from './world/sky/uniforms.js';
import { Sky } from './world/sky.js';
import { Terrain } from './world/terrain.js';
import { Tracks } from './world/tracks.js';
import { Vegetation } from './world/vegetation.js';
import { Rocks } from './world/rocks.js';
import { Props } from './world/props.js';
import { Particles } from './fx/particles.js';
import { SkierPhysics } from './player/physics.js';
import { Skier } from './player/skier.js';
import { CameraRig } from './player/cameraRig.js';
import { createAutopilot } from './player/autopilot.js';
import { createMode } from './modes/index.js';
import { Governor } from './modes/governor.js';
import { Recorder } from './modes/recorder.js';
import { Replay } from './modes/replay.js';
import { clamp, damp } from './core/math.js';

const STEP = 1 / 120;
const SETTINGS = { control: 'thumb', assist: 0.6, camera: 'chase', quality: 'auto', motion: false };

export class Game {
  constructor(canvas, params) {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 1, 0.1, 90000);
    const V = (x = 0, y = 0, z = 0) => ({ value: new THREE.Vector3(x, y, z) });
    const u = { uTime: { value: 0 }, uFocus: V(), uWind: V(2, 0, 1), ...lightUniforms() };
    this.ctx = { game: this, params, renderer, scene, camera, u, storage, native, bus: new Bus(), quality: pickQuality(params), materials: new Materials(u),
      env: { time: 'noon', weather: 'clear', sunDir: new THREE.Vector3(0, 1, 0) }, focus: new THREE.Vector3(), input: new Input(), map: null };
    this.ctx.audio = new Audio(this.ctx); this.ctx.post = new Post(this.ctx); this.rig = new CameraRig(this.ctx);
    this.systems = []; this.mode = null; this.world = null; this.phase = 'menu'; this.demo = false; this.paused = false; this.asleep = false; this.timeScale = 1; this.last = 0; this.dirty = true;
    this.fx = { speed: 0, impact: 0, focus: null, fade: 0 }; this.settings = { ...SETTINGS, ...storage.get('settings', null) }; this.cut = null; this.slow = null; this.replay = null; this.lastRun = null; this.loading = null; this.ticket = 0;
    this.recorder = new Recorder({ hz: 40, seconds: 240, extra: 6 }); this.canReplay = false; this.governor = new Governor(); this.#wire(); addEventListener('resize', () => this.resize()); addEventListener('orientationchange', () => setTimeout(() => this.resize(), 250)); this.resize();
  }

  // ---- events of the outside world ----
  #wire() {
    const { bus, renderer } = this.ctx, away = () => { bus.emit('app:background', {}); this.pause(true); this.asleep = true; }, back = () => { this.asleep = false; this.last = 0; this.governor.settle(); };
    document.addEventListener('visibilitychange', () => (document.hidden ? away() : back())); addEventListener('native:pause', away); addEventListener('native:resume', back); addEventListener('pagehide', away); addEventListener('pageshow', back);
    addEventListener('native:power', ({ detail }) => this.#power(detail)); if (native.power) this.#power(native.power);
    bus.on('settings', ({ key, value }) => { this.settings = { ...this.settings, [key]: value }; if (key === 'quality') this.setQuality(value); if (key === 'assist') this.physics?.configure?.({ assist: value }); if (key === 'camera' && this.phase === 'run') this.rig.setMode(value); });
    // Everything worth seeing again goes on the tape.
    for (const type of ['takeoff', 'land', 'crash', 'gatehit', 'trick', 'near', 'turn', 'pole', 'gate']) bus.on(type, (p = {}) => { if (!p.replay && this.taping) this.recorder.event(type, p); });
    renderer.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; this.pause(true); }); renderer.domElement.addEventListener('webglcontextrestored', () => { this.lost = false; this.dirty = true; this.resize(true); });
  }
  #power(p) { this.hot = p?.thermal === 'serious' || p?.thermal === 'critical'; this.governor.target = p?.lowPower || this.hot ? 1 / 30 : 1 / 60; if (this.hot && this.governor.level < 2) { this.governor.level = 2; this.resize(true); } }
  get cameraMode() { return this.modeCamera ?? this.settings.camera ?? 'chase'; }
  get controls() { return this.ctx.input.source === 'keyboard' ? 'keyboard' : this.settings.control; }
  setPhase(phase) { if (phase === this.phase) return; const prev = this.phase; this.phase = phase; this.ctx.bus.emit('phase', { phase, prev }); }

  // ---- picture size and quality ----
  resize(force = false) {
    const w = Math.max(1, innerWidth), h = Math.max(1, innerHeight), { renderer, camera, quality, post } = this.ctx, k = this.settings.quality === 'auto' ? this.governor.scale : 1, dpr = Math.min(devicePixelRatio || 1, quality.maxDpr) * quality.scale, size = `${w}|${h}|${dpr}`;
    if (force || this.size !== size) { this.size = size; renderer.setPixelRatio(dpr); renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
    post.setSize(w, h, dpr * k); this.dirty = true;       // the governor only scales the 3D picture; the canvas keeps its size, so a change never blinks
  }
  /** 'auto' or a tier name. Resolution and post effects change at once, geometry density with the next mountain. */
  setQuality(name) { this.settings = { ...this.settings, quality: name }; Object.assign(this.ctx.quality, TIERS[name] ?? pickQuality(new URLSearchParams())); this.governor.level = 0; this.governor.blocked = false; this.governor.settle(); this.resize(true); this.ctx.bus.emit('quality', { tier: this.ctx.quality.tier }); }

  // ---- mountains ----
  /** Loads a mountain (or reuses the current one) with a time of day and weather. */
  async loadWorld(id, { time = 'noon', weather = 'clear' } = {}, onProgress = () => {}) {
    const w = this.world; if (w && w.id === id && w.time === time && w.weather === weather) { onProgress(1); return; }
    const ticket = ++this.ticket; if (this.loading) await this.loading.catch(() => {}); if (ticket !== this.ticket) return; this.loading = this.#load(id, time, weather, onProgress); try { await this.loading; } finally { this.loading = null; }
  }
  async #load(id, time, weather, onProgress) {
    this.unloadWorld(); const ctx = this.ctx; Object.assign(ctx.env, { time, weather });
    ctx.map = await loadMap(id, (p) => onProgress(p * 0.6)); ctx.obstacles = new Obstacles();
    const make = { sky: Sky, terrain: Terrain, tracks: Tracks, vegetation: Vegetation, rocks: Rocks, props: Props, particles: Particles }, total = Object.keys(make).length + 1; let n = 0;
    for (const [k, C] of Object.entries(make)) { ctx[k] = new C(ctx); this.systems.push(ctx[k]); await ctx[k].init(); onProgress(0.6 + (0.38 * ++n) / total); }
    this.quiet = new Bus(); this.physics = new SkierPhysics(ctx.map, ctx.obstacles, ctx.bus); ctx.player = this.physics.state;
    this.skier = new Skier(ctx, { outfit: storage.get('outfit', 0) }); await this.skier.init(); this.world = { id, time, weather };
    // The menu backdrop makes snow fly and leaves tracks, but it neither vibrates nor counts: its events carry replay: true.
    const emit = this.quiet.emit.bind(this.quiet); this.quiet.emit = (type, p) => { emit(type, p); ctx.bus.emit(type, { ...p, replay: true }); };
    this.governor.settle(); onProgress(1);
  }
  unloadWorld() {
    this.stopReplay(true); this.mode?.exit(); this.mode = null; this.demo = false; this.lastRun = null; this.canReplay = false; this.taping = false; this.skier?.dispose(); this.skier = null; this.physics = null; this.ctx.player = null; this.world = null;
    for (const s of this.systems.reverse()) try { s.dispose(); } catch (e) { console.error(e); } this.systems = []; this.ctx.map = null; this.ctx.renderer.renderLists.dispose();
  }

  // ---- runs ----
  /** opts: { mode, map?, time?, weather?, course?, piste?, skis?, rival?, autopilot?, camera?, skipCountdown? }. Synchronous unless another mountain must be loaded. */
  startRun(opts = {}) {
    const w = this.world, t = { time: opts.time ?? w?.time ?? 'afternoon', weather: opts.weather ?? w?.weather ?? 'clear' }; if (!w || (opts.map && opts.map !== w.id) || t.time !== w.time || t.weather !== w.weather) return this.loadWorld(opts.map ?? w?.id ?? 'chamonix', t).then(() => this.startRun(opts));
    const m = this.#begin(opts); return Promise.resolve(m.ready).then(() => m); // `ready`: late assets of the mode; the run itself has already started
  }
  #begin(opts) {
    const { ctx } = this; this.stopReplay(true); this.mode?.exit(); ctx.input.override = null; this.demo = Boolean(opts.demo); this.physics.bus = this.demo ? this.quiet : ctx.bus; this.paused = false; this.slow = null; this.fx.impact = 0; this.fx.focus = null; if (this.cut) this.cut.fn = null; /* a cut planned by the previous run dies with it */ this.modeCamera = opts.camera && opts.camera !== this.settings.camera && opts.autopilot ? opts.camera : null;
    this.phase = this.demo ? 'menu' : 'run'; const mode = (this.mode = createMode(this, opts)); this.rig.setMode(this.demo ? 'tv' : opts.camera ?? this.cameraMode);
    if (!this.demo) { native.setPlaying?.(true); ctx.bus.emit('run:start', { mode: mode.id, course: mode.course?.id ?? null, piste: mode.piste?.id ?? null, name: mode.title, map: this.world.id }); } mode.enter(); this.skier.setVisible?.(true); this.skier.setSkis?.(this.physics.state.ski?.id ?? mode.defaultSki);
    if (opts.autopilot) this.drive(opts); this.lastRun = this.demo ? null : { ...opts, map: this.world.id }; this.canReplay = false; this.taping = !this.demo; if (this.taping) this.recorder.bind(this.physics.state);
    this.governor.settle(); return mode;
  }
  /** Lets the autopilot ski the current run. */
  drive({ skill = this.demo ? 0.8 : 1, piste } = {}) {
    const m = this.mode, json = this.ctx.map.json, id = m.piste?.id ?? m.course?.piste ?? piste, style = m.id === 'park' ? 'park' : m.course?.gates?.length ? 'race' : 'free'; this.pilot = { skill, piste };
    this.ctx.input.override = createAutopilot(() => this.physics.state, style === 'race' ? m.course : style === 'park' ? m.course : null, json.pistes.find((p) => p.id === id) ?? json.pistes[0], { skill, map: this.ctx.map, style, seed: 3 });
  }
  restart() { const o = this.lastRun; if (o) return this.startRun({ ...o, restarted: true }); }
  finishNow() { this.mode?.finishNow?.(); }
  onRunEnd(r) { if (r.newRecord && native.isApp) native.submitScore(`${r.map}.${r.key.split('/')[1]}`, r.scored ? r.score : r.total * 100); this.canReplay = this.recorder.n > 60; this.taping = false; native.setPlaying?.(false); }
  quitToMenu() { native.setPlaying?.(false); this.taping = false; this.attract(); }

  /** Menu backdrop: the mountain lives, the skier free-skis, television cameras follow. */
  attract(mapId) {
    if (mapId && mapId !== this.world?.id) return this.loadWorld(mapId, this.world ?? {}).then(() => this.attract()); if (!this.world) return Promise.resolve(); if (this.demo && this.mode && !this.replay) { this.paused = false; return Promise.resolve(); }
    const list = this.ctx.map.json.pistes, p = list[Math.floor(Math.random() * list.length)]; let L = 0; for (let i = 1; i < p.points.length; i++) L += Math.hypot(p.points[i][0] - p.points[i - 1][0], p.points[i][1] - p.points[i - 1][1]);
    this.#begin({ mode: 'free', piste: p.id, autopilot: true, demo: true, camera: 'tv', from: L * (0.05 + 0.4 * Math.random()) }); this.mode.onDemoEnd = () => this.transition(() => { this.demo = false; this.attract(); }); this.ctx.bus.emit('attract', { on: true }); return Promise.resolve();
  }

  // ---- pause, replay, photo ----
  pause(auto = false) { if (this.paused || (this.phase !== 'run' && this.phase !== 'countdown')) return; this.paused = true; this.ctx.bus.emit('pause', { on: true, auto }); }
  resume() { if (!this.paused) return; this.paused = false; this.last = 0; this.governor.settle(2); this.ctx.bus.emit('pause', { on: false }); }
  startReplay() {
    if (!this.canReplay || this.replay || !this.physics) return false; const m = this.mode; this.before = this.phase; this.replay = new Replay(this); this.setPhase('replay'); this.paused = false; if (m?.course) this.ctx.props.setCourse?.(m.course); this.skier.setVisible?.(true); this.rig.setMode('tv'); this.ctx.bus.emit('replay', { on: true }); native.keepAwake?.(true); return true;
  }
  stopReplay(silent = false) { if (!this.replay) return; const r = this.replay; r.t = r.duration; this.recorder.read(r.duration, r.extra); this.replay = null; this.fx.impact = 0; if (silent) this.phase = this.before ?? 'finished'; else { this.setPhase(this.before ?? 'finished'); this.rig.setMode('orbit'); } this.ctx.bus.emit('replay', { on: false }); native.keepAwake?.(false); }
  setReplaySpeed(v) { if (this.replay) this.replay.speed = v; }
  startPhoto() { if (!this.physics || this.phase === 'photo') return; this.photoFrom = { phase: this.phase, rig: this.rig.mode, paused: this.paused }; this.setPhase('photo'); this.paused = false; this.rig.setMode('orbit'); }
  stopPhoto() { const p = this.photoFrom; if (!p) return; this.photoFrom = null; this.setPhase(p.phase); this.paused = p.paused; this.rig.setMode(p.rig); }
  /** Current frame as a PNG or JPEG blob. */
  capturePhoto(type = 'image/jpeg', q = 0.94) { this.render(1 / 60); return new Promise((ok) => { try { this.ctx.renderer.domElement.toBlob(ok, type, q); } catch { ok(null); } }); }

  // ---- time ----
  /** Dips to black, runs fn, comes back. */
  transition(fn) { if (this.cut) { this.cut.fn?.(); this.cut = null; } this.cut = { t: 0, fn }; }
  fade(fn) { this.transition(fn); }
  slowMotion(scale, seconds) { if (!this.settings.motion) this.slow = { scale, t: seconds }; }
  #effects(dt) {
    const c = this.cut; if (c) { c.t += dt; this.fx.fade = c.t < 0.22 ? c.t / 0.22 : clamp(1 - (c.t - 0.3) / 0.4, 0, 1); if (c.t >= 0.22 && c.fn) { const f = c.fn; c.fn = null; this.fx.fade = 1; f(); } if (c.t > 0.75) { this.cut = null; this.fx.fade = 0; } }
    if (this.slow && (this.slow.t -= dt) <= 0) this.slow = null; this.warp = damp(this.warp ?? 1, this.slow?.scale ?? 1, 8, dt);
  }

  /** Advances the game by dt seconds and updates every system once. The physics runs at ~120 Hz in whole sub-steps of the frame, so motion never stutters against the display. */
  simulate(dt) {
    this.#effects(dt); const { input, u } = this.ctx, p = this.physics, m = this.mode;
    if (this.replay) dt = this.replay.update(dt); else if (this.phase === 'photo') dt = 0;
    else if (p && m && dt > 0) { // the very first frame lasts 0 s
      dt *= this.warp; const auto = input.override && !m.holding, cmd = auto ? input.state : input.update(dt); // a pilot thinks at the rate of the physics, a thumb at the rate of the screen
      if (!m.holding) { const n = Math.max(1, Math.round(dt / STEP)), h = dt / n; for (let i = 0; i < n; i++) { if (auto) input.update(h); p.step(h, cmd); m.fixedUpdate(h, p.state); if (this.taping) this.recorder.sample(h, m.extra); if (this.mode !== m) return; } }
      else if (this.taping && m.countdown < 1.2 && !m.shot) this.recorder.sample(dt, m.extra); m.update(dt); if (this.mode !== m) return;
    }
    u.uTime.value += dt; const s = p?.state;
    if (s) { this.ctx.focus.copy(s.pos); u.uFocus.value.copy(s.pos); this.skier.update(dt, s); this.rig.update(this.phase === 'photo' ? this.frame ?? 1 / 60 : dt, s); this.fx.speed = this.replay || this.demo ? 0 : Math.min(1, s.speed / 40); }
    for (const sys of this.systems) try { sys.update(dt, s); } catch (e) { this.#trip(e); } // scenery that fails must not stop the skier
    try { this.ctx.audio.update(dt, s); } catch (e) { this.#trip(e); }
  }
  render(dt = 0) { this.ctx.post.render(this.ctx.scene, this.ctx.camera, dt, this.fx); }
  loop = (now) => {
    requestAnimationFrame(this.loop); const real = this.last ? (now - this.last) / 1000 : 0; this.last = now; if (this.asleep || document.hidden || this.lost || this.loading) return;
    let dt = Math.min(0.05, real); const k = Math.round(dt * 120); if (k && Math.abs(dt * 120 - k) < 0.2) dt = k / 120; this.frame = dt; // timestamps jitter by a millisecond, the display does not
    try { if (!this.paused) this.simulate(dt * this.timeScale); this.ui?.update(dt); if (!this.paused || this.ui?.stage?.on || this.dirty) { this.render(dt); this.dirty = false; } } catch (e) { this.#trip(e); }
    if (!this.paused && this.settings.quality === 'auto' && this.world && !this.loading && this.governor.sample(real, this.phase !== 'run' || !this.physics?.state.airborne)) this.resize();
  };
  /** One bad frame must not kill the game; the same fault again and again is reported once. */
  #trip(e) { const k = String(e?.message); this.faults ??= new Map(); const n = (this.faults.get(k) ?? 0) + 1; this.faults.set(k, n); if (n === 1 || n === 100) console.error(e); }
}
