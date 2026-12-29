/** Orchestrator: owns the context, the world's lifetime, the fixed-step simulation and the frame loop. */
import * as THREE from 'three';
import { Bus } from './core/bus.js';
import { loadMap, Obstacles } from './core/map.js';
import { Materials } from './core/materials.js';
import { Post } from './core/post.js';
import { Input } from './core/input.js';
import { Audio } from './core/audio.js';
import { native } from './core/native.js';
import { storage } from './core/storage.js';
import { pickQuality } from './core/quality.js';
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

const STEP = 1 / 120;

export class Game {
  constructor(canvas, params) {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 1, 0.1, 90000);
    const V = (x = 0, y = 0, z = 0) => ({ value: new THREE.Vector3(x, y, z) });
    const u = { uTime: { value: 0 }, uSunDir: V(0, 1, 0), uSunColor: V(1, 1, 1), uFogColor: V(), uFogDensity: { value: 0 }, uFocus: V(), uWind: V(2, 0, 1) };
    this.ctx = { game: this, params, renderer, scene, camera, u, storage, native, bus: new Bus(), quality: pickQuality(params), materials: new Materials(u),
      env: { time: 'noon', weather: 'clear', sunDir: new THREE.Vector3(0, 1, 0) }, focus: new THREE.Vector3(), input: new Input(), map: null };
    this.ctx.audio = new Audio(this.ctx); this.ctx.post = new Post(this.ctx); this.rig = new CameraRig(this.ctx);
    this.systems = []; this.mode = null; this.paused = false; this.timeScale = 1; this.acc = 0; this.last = 0; this.fx = { speed: 0, impact: 0, focus: null, fade: 0 };
    addEventListener('resize', () => this.resize()); this.resize();
  }
  resize() {
    const w = innerWidth, h = innerHeight, { renderer, camera, quality, post } = this.ctx, dpr = Math.min(devicePixelRatio, quality.maxDpr) * quality.scale;
    renderer.setPixelRatio(dpr); renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); post.setSize(w, h, dpr);
  }
  /** Loads a mountain (or reuses it) with a time of day and weather. */
  async loadWorld(id, { time = 'noon', weather = 'clear' } = {}, onProgress = () => {}) {
    this.unloadWorld(); const ctx = this.ctx; Object.assign(ctx.env, { time, weather });
    ctx.map = await loadMap(id, (p) => onProgress(p * 0.6)); ctx.obstacles = new Obstacles();
    const make = { sky: Sky, terrain: Terrain, tracks: Tracks, vegetation: Vegetation, rocks: Rocks, props: Props, particles: Particles }; let n = 0, total = Object.keys(make).length + 1;
    for (const [k, C] of Object.entries(make)) { ctx[k] = new C(ctx); await ctx[k].init(); this.systems.push(ctx[k]); onProgress(0.6 + (0.4 * ++n) / total); }
    this.physics = new SkierPhysics(ctx.map, ctx.obstacles, ctx.bus); ctx.player = this.physics.state;
    this.skier = new Skier(ctx, { outfit: storage.get('outfit', 0) }); await this.skier.init(); onProgress(1);
  }
  unloadWorld() {
    this.mode?.exit(); this.mode = null; this.skier?.dispose(); this.skier = null; this.physics = null;
    for (const s of this.systems.reverse()) s.dispose(); this.systems = []; this.ctx.map = null;
  }
  /** opts: { mode, course, piste, autopilot } */
  startRun(opts) {
    this.mode?.exit(); this.ctx.input.override = null; this.mode = createMode(this, opts); this.mode.enter(); this.rig.setMode(opts.camera ?? 'chase'); this.acc = 0;
    if (opts.autopilot) { const m = this.ctx.map.json; this.ctx.input.override = createAutopilot(() => this.physics.state, this.mode.course, m.pistes.find((p) => p.id === (this.mode.course?.piste ?? opts.piste)) ?? m.pistes[0]); }
  }
  /** Advances the simulation by dt seconds of game time (fixed 120 Hz inside) and updates every system once. */
  simulate(dt) {
    const { input, u } = this.ctx; const cmd = input.update(dt);
    if (this.physics && this.mode) { this.acc += dt; while (this.acc >= STEP) { this.physics.step(STEP, cmd); this.mode.fixedUpdate(STEP, this.physics.state); this.acc -= STEP; } this.mode.update(dt); }
    u.uTime.value += dt; const s = this.physics?.state;
    if (s) { this.ctx.focus.copy(s.pos); u.uFocus.value.copy(s.pos); this.skier.update(dt, s); this.rig.update(dt, s); this.fx.speed = Math.min(1, s.speed / 40); }
    for (const sys of this.systems) sys.update(dt, s); this.ctx.audio.update(dt, s);
  }
  render(dt = 0) { this.ctx.post.render(this.ctx.scene, this.ctx.camera, dt, this.fx); }
  loop = (now) => {
    requestAnimationFrame(this.loop); const dt = Math.min(0.05, (now - this.last) / 1000 || 0); this.last = now;
    if (document.hidden) return; if (!this.paused) this.simulate(dt * this.timeScale); this.ui?.update(dt); this.render(dt);
  };
}
