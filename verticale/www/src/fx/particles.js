/**
 * Snow in the air: spray from the ski edges, powder clouds, landing and crash bursts, breath, wind drift, falling snow.
 *
 * Plumes are stateless particles: the CPU writes the birth of a particle into a ring, the vertex shader solves gravity + drag
 * exactly and keeps it out of the ground with a small height patch copied from ctx.map. Before each picture #arrange() sends the
 * living ones back to front, each with the share of sunlight that the snow in front of it lets through.
 * Draw calls: plumes 1, flakes or ice crystals 0..1, ground drift 0..1. No allocation after init().
 *
 * For other modules:
 *   particles.burst(pos, kind, strength = 1, dir?)   kind: puff land crash hockey powder pole gate tree cloud avalanche
 *   particles.addSkier(state) / removeSkier(state)   spray for rivals and other skiers (same fields as the physics state)
 *   particles.clear()                                 removes everything in flight (after a teleport)
 *   particles.blast                                   { x, z, amount }: wind m/s and strength 0..1 of a blast that sweeps the ground (avalanche), added to the weather
 */
import * as THREE from 'three';
import { clamp, clamp01, damp, lerp, rng, smoothstep } from '../core/math.js';
import { shared } from '../core/textures.js';
import { WEATHER } from '../world/sky/presets.js';
import { PLUME_VERTEX, PLUME_FRAGMENT, FLAKE_VERTEX, FLAKE_FRAGMENT, DRIFT_VERTEX, DRIFT_FRAGMENT, PROBE_FRAGMENT } from './shaders.js';

const STRIDE = 16, PATCH = 128, FAR = 3600;
const PLUME = 0, CLINGS = 1, SOLID = 2, SHADOW = 3, THIN = 4, ALONE = 5;   // iD.w; what clings to the ground is never torn and has the light of that ground, a thin plume has it in part; ALONE: a plume of single puffs (breath, a shaken branch, a ridge, the burst of a fall or a landing, whose pieces fly apart)
const BUCKETS = 1024, GRID = 64, CELL = 0.24, ROOM = 0.45;        // depth sort; sunlight map of the plumes: cells across the light, m; the same number of cells over the ground, m, to know which puffs have company
const rand = rng(20260), sym = () => rand() * 2 - 1, bell = () => (rand() + rand() + rand()) * 0.6667 - 1;
const F = new THREE.Vector3(), R = new THREE.Vector3(), N = new THREE.Vector3(), P = new THREE.Vector3(), V = new THREE.Vector3(), Q = new THREE.Vector3(), C = new THREE.Color();
/** Gusts of the flow along a ski: snow leaves in jets, not in an even sheet. */
const J = Float32Array.from({ length: 256 }, () => rand()), jet = (x) => { const i = Math.floor(x), f = x - i, a = J[i & 255], b = J[(i + 1) & 255]; return a + (b - a) * f * f * (3 - 2 * f); };

const COMPANY = [0.18, 0.50, 1.1];                                // opacity of the other snow around a puff: below the first it is gone, above the second (plus the third times its own opacity) it is whole

/** Emission memory of one skier. */
class Emitter {
  constructor(state) { this.state = state; this.skis = [0, 1].map(() => ({ last: new THREE.Vector3(), on: false, core: 0, grain: 0, wisp: 0, dust: 0, lump: 0, tail: 0, wave: 0, skim: 0, flow: 0, full: 0 })); this.breath = 0; this.puff = 0; this.gust = rand() * 100; }
}

export class Particles {
  constructor(ctx) { this.ctx = ctx; this.now = 1; this.emitters = []; this.main = null; this.off = []; this.ready = false; this.blast = { x: 0, z: 0, amount: 0 }; this.arrange = (_r, camera) => this.#arrange(camera); }

  async init() {
    const { ctx } = this, { quality, scene, materials } = ctx, q = quality.particles ?? 1; this.q = q;
    const tex = (n) => shared(ctx.renderer, `fx/${n}`, { encode: 'rgb', picture: { kind: 'rgba', size: quality.tier === 'low' ? 512 : 0, urls: [`fx/${n}.webp`], flip: true } }); this.mapA = tex('snow_a'); this.mapB = tex('snow_b');

    this.patch = new Float32Array(PATCH * PATCH); this.patchTex = new THREE.DataTexture(this.patch, PATCH, PATCH, THREE.RedFormat, THREE.FloatType); this.pcx = this.pcz = NaN;
    this.n = Math.round(clamp(4600 * q, 2600, 6000)); this.head = 0; this.lastDeath = 0;
    this.data = new Float32Array(this.n * STRIDE); for (let i = 0; i < this.n; i++) { this.data[i * STRIDE + 3] = -1e4; this.data[i * STRIDE + 7] = 1; }
    const v3 = () => ({ value: new THREE.Vector3() });
    /** Uniforms shared by the three materials. */
    const U = this.u = { uMapA: { value: this.mapA }, uMapB: { value: this.mapB }, uSnowPatch: { value: this.patchTex }, uPatchC: { value: new THREE.Vector2() }, uNow: { value: 0 }, uNear: { value: 2.3 }, uPixelSize: { value: 0.002 }, uAir: v3(), uDrift: v3(), uSweep: v3(), uSwept: v3(), uFlakeVel: v3(), uCamVel: v3(),
      uSnowSun: v3(), uSnowAmb: v3(), uSnowLow: v3(), uSnowBounce: v3(), uSnowSunDir: ctx.u.uSunDir, uShutter: { value: 0.0045 }, uLocalSun: { value: 1 }, uBody: v3(), uCrystal: { value: 0 }, uPixel: { value: 0.0015 } };
    this.camVel = U.uCamVel.value; this.camLast = new THREE.Vector3().copy(ctx.camera.position);
    const material = (vertexShader, fragmentShader, key, own = {}) => materials.patch(new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: { ...U, ...own }, transparent: true, depthWrite: false, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, side: THREE.DoubleSide }), { key }); // normal blending, but the alpha of the ground stays: spray streaks with it (core/post)
    const mesh = (g, m, order) => { const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.renderOrder = order; o.visible = false; o.castShadow = o.receiveShadow = false; o.name = 'snow'; scene.add(o); return o; };

    const quad = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]);
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(quad, 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = 0;
    this.sorted = new Float32Array(this.n * STRIDE); this.buffer = new THREE.InstancedInterleavedBuffer(this.sorted, STRIDE, 1).setUsage(THREE.DynamicDrawUsage); this.range = { start: 0, count: 0 };
    this.alive = new Uint16Array(this.n); this.key = new Uint16Array(this.n); this.lit = new Float32Array(this.n); this.where = new Float32Array(this.n * 6); this.crowd = new Float32Array(GRID * GRID); this.count = new Uint32Array(BUCKETS + 1); this.sunMap = new Float32Array(GRID * GRID * 3);
    ['iA', 'iB', 'iC', 'iD'].forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    this.plume = mesh(g, material(PLUME_VERTEX, PLUME_FRAGMENT, 'snow-plume'), 20); ctx.beforeRender.push(this.arrange);

    // Falling flakes, or ice crystals on a clear cold morning.
    const weather = ctx.env.weather, snowing = (WEATHER[weather]?.snowfall ?? 0) > 0.01, crystal = !snowing && ctx.env.time === 'morning' && weather === 'clear', r = rng(7), rnd4 = (n) => { const a = new Float32Array(n * 4); for (let i = 0; i < a.length; i++) a[i] = r(); return new THREE.InstancedBufferAttribute(a, 4); };
    if (snowing || crystal) {
      const count = snowing ? Math.round(clamp(22000 * q, 9000, 26000)) : Math.round(420 * Math.max(0.6, q)), h = new THREE.InstancedBufferGeometry(), a = new Uint16Array(count * 4); for (let i = 0; i < a.length; i++) a[i] = r() * 65535;
      h.setAttribute('position', new THREE.BufferAttribute(quad, 3)); h.setIndex([0, 1, 2, 0, 2, 3]); h.setAttribute('iR', new THREE.InstancedBufferAttribute(a, 4, true)); h.instanceCount = count;
      U.uCrystal.value = crystal ? 1 : 0; this.flakeCount = count; this.flakes = mesh(h, material(FLAKE_VERTEX, FLAKE_FRAGMENT, 'snow-flake', { uAmount: this.flakeAmount = { value: 1 } }), 22);
    }
    // Snow snaking along the ground.
    const d = new THREE.InstancedBufferGeometry(), seg = 4, dp = [], di = []; for (let i = 0; i <= seg; i++) dp.push(-1 + (2 * i) / seg, -1, 0, -1 + (2 * i) / seg, 1, 0); for (let i = 0; i < seg; i++) { const a = i * 2; di.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    d.setAttribute('position', new THREE.BufferAttribute(new Float32Array(dp), 3)); d.setIndex(di); d.instanceCount = Math.round(clamp(520 * q, 200, 700)); d.setAttribute('iR', rnd4(d.instanceCount));
    this.drift = mesh(d, material(DRIFT_VERTEX, DRIFT_FRAGMENT, 'snow-drift', { uAmount: this.driftAmount = { value: 0 } }), 19);

    ctx.warm?.([this.plume, this.flakes, this.drift].filter(Boolean)); await Promise.all([ctx.load.map, ctx.load.lit, this.mapA.ready, this.mapB.ready]);
    this.shade = await this.#probe(); this.#findRidges(); this.#light(); this.lightAge = 0;
    const on = (e, f) => this.off.push(ctx.bus.on(e, f));
    on('land', (e) => this.#land(e)); on('crash', (e) => this.#crash(e)); on('pole', (e) => this.#pole(e)); on('gatehit', (e) => this.#gate(e));
    this.sunVis = 1; this.ready = true;
  }

  // ---------------------------------------------------------------- pool
  /** Writes one particle. `ago` = seconds since birth (sub-frame), `tile` = atlas cell, `k` = drag 1/s (terminal fall 9.81/k). */
  emit(x, y, z, vx, vy, vz, ago, life, s0, s1, k, stretch, tile, op, spin, kind) {
    const d = this.data, i = this.head * STRIDE;
    d[i] = x; d[i + 1] = y; d[i + 2] = z; d[i + 3] = this.now - ago; d[i + 4] = vx; d[i + 5] = vy; d[i + 6] = vz; d[i + 7] = life;
    d[i + 8] = s0; d[i + 9] = s1; d[i + 10] = k; d[i + 11] = stretch; d[i + 12] = tile + rand() * 0.998; d[i + 13] = op; d[i + 14] = spin; d[i + 15] = kind;
    this.head = (this.head + 1) % this.n; const end = this.now + life; if (end > this.lastDeath) this.lastDeath = end;
  }
  /**
   * Just before a picture: the living particles go to the GPU from the far ones to the near ones, with the share of sunlight left at their depth of the cloud.
   * That share comes from a small map of the snow in the air seen from the sun: how much, how high on average, how spread (wrapped every 15 m).
   * A second map, seen from above, tells how much other snow flies within an arm's length of each puff: one that is left alone goes out, because a puff alone looks like cotton wool.
   */
  #arrange(camera) {
    if (!this.plume?.visible || this.lastDeath <= this.now) return; const { data: d, sorted: S, alive, key, lit, where: W, count, sunMap: M, crowd: D, now } = this, air = this.u.uAir.value, e = camera.matrixWorldInverse.elements, L = this.u.uSnowSunDir.value, o = this.ctx.focus;
    this.u.uPixelSize.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(320, this.ctx.renderer.domElement.height);
    const lh = Math.hypot(L.x, L.z) || 1e-3, ax = L.z / lh, az = -L.x / lh, bx = -L.y * L.x / lh, by = lh, bz = -L.y * L.z / lh; M.fill(0); D.fill(0); count.fill(0); let n = 0;      // a, b: axes across the light
    for (let i = 0; i < this.n; i++) {
      const j = i * STRIDE, age = now - d[j + 3], life = d[j + 7]; if (age < 0 || age >= life) continue;
      const k = d[j + 10], m = Math.min(1, k * 0.25), dx = air.x * m, dy = air.y * m - 9.81 / k, dz = air.z * m, f = (1 - Math.exp(-k * age)) / k, x = d[j] + dx * age + (d[j + 4] - dx) * f, y = d[j + 1] + dy * age + (d[j + 5] - dy) * f, z = d[j + 2] + dz * age + (d[j + 6] - dz) * f;
      const depth = -(e[2] * x + e[6] * y + e[10] * z + e[14]), t = age / life, kind = d[j + 15], s1 = d[j + 9], size = d[j + 8] + (s1 - d[j + 8]) * Math.min(1, t * 2); if (depth < -size) continue;
      const c = alive[n] = i, X = x - o.x, Y = y - o.y, Z = z - o.z, q = n * 6; W[q] = (X * ax + Z * az) / CELL; W[q + 1] = (X * bx + Y * by + Z * bz) / CELL; W[q + 2] = X * L.x + Y * L.y + Z * L.z;
      key[n] = kind === SHADOW ? 0 : 1 + (((BUCKETS - 2) * 14) / (Math.max(0, depth) + 14)) | 0; count[key[n]]++;
      W[q + 3] = x / ROOM; W[q + 4] = z / ROOM; W[q + 5] = 0;
      if (kind === PLUME || kind === THIN || kind === ALONE) { // snow that this puff puts in the way of the light, shared between the four nearest cells
        const tile = d[c * STRIDE + 12] | 0, thick = d[j + 13] * (1 - t) * (tile < 4 ? 0.55 : tile < 8 || tile > 11 ? 0.26 : 0.3), r = Math.min(4, (size * size) / (CELL * CELL) * 0.45), mass = thick * r, u = W[q], v = W[q + 1], iu = Math.floor(u), iv = Math.floor(v), fu = u - iu, fv = v - iv, w = W[q + 2];
        for (let p = 0; p < 4; p++) { const g = (((iu + (p & 1)) & (GRID - 1)) + ((iv + (p >> 1)) & (GRID - 1)) * GRID) * 3, m1 = mass * (p & 1 ? fu : 1 - fu) * (p >> 1 ? fv : 1 - fv); M[g] += m1; M[g + 1] += m1 * w; M[g + 2] += m1 * w * w; }
        const here = (W[q + 5] = d[j + 13] * (1 - t)), gu = W[q + 3], gv = W[q + 4], hu = Math.floor(gu), hv = Math.floor(gv), ku = gu - hu, kv = gv - hv;
        for (let p = 0; p < 4; p++) D[((hu + (p & 1)) & (GRID - 1)) + ((hv + (p >> 1)) & (GRID - 1)) * GRID] += here * (p & 1 ? ku : 1 - ku) * (p >> 1 ? kv : 1 - kv);
      }
      n++;
    }
    let sum = 0; const few = Math.min(1, this.q) ** 0.6; for (let i = 0; i < BUCKETS; i++) { const c = count[i]; count[i] = sum; sum += c; }
    for (let k = 0; k < n; k++) {
      const q = k * 6, u = W[q], v = W[q + 1], w = W[q + 2], iu = Math.floor(u), iv = Math.floor(v), fu = u - iu, fv = v - iv; let over = 0;
      for (let p = 0; p < 4; p++) { const g = (((iu + (p & 1)) & (GRID - 1)) + ((iv + (p >> 1)) & (GRID - 1)) * GRID) * 3, m = M[g]; if (m < 1e-3) continue; const mean = M[g + 1] / m, dev = Math.sqrt(Math.max(0, M[g + 2] / m - mean * mean)) + 0.08, a = 0.5 + (mean - w) / (dev * 2.6); over += m * (a < 0 ? 0 : a > 1 ? 1 : a) * (p & 1 ? fu : 1 - fu) * (p >> 1 ? fv : 1 - fv); }
      const at = count[key[k]]++ * STRIDE, from = alive[k] * STRIDE; for (let p = 0; p < STRIDE; p++) S[at + p] = d[from + p]; S[at + 15] += Math.min(0.99, 0.20 + 0.80 * Math.exp(-1.05 * over));
      const kind = d[from + 15]; if (kind === PLUME || kind === THIN || kind === SHADOW) {
        const gu = W[q + 3], gv = W[q + 4], hu = Math.floor(gu), hv = Math.floor(gv), ku = gu - hu, kv = gv - hv; let near = 0;
        for (let p = 0; p < 4; p++) { const a = (p & 1 ? ku : 1 - ku) * (p >> 1 ? kv : 1 - kv); near += (D[((hu + (p & 1)) & (GRID - 1)) + ((hv + (p >> 1)) & (GRID - 1)) * GRID] - W[q + 5] * a) * a; }
        S[at + 13] *= smoothstep(COMPANY[0] * few, (COMPANY[1] + COMPANY[2] * S[at + 13]) * few, near);
      }
    }
    const b = this.buffer; this.plume.geometry.instanceCount = n; this.range.count = n * STRIDE; b.updateRanges.length = 0; b.updateRanges.push(this.range); b.needsUpdate = n > 0;
  }
  clear() { const d = this.data; for (let i = 0; i < this.n; i++) d[i * STRIDE + 3] = -1e4; this.lastDeath = 0; for (const e of this.emitters) for (const s of e.skis) s.on = false; }

  addSkier(state) { if (!this.emitters.some((e) => e.state === state)) this.emitters.push(new Emitter(state)); }
  removeSkier(state) { const i = this.emitters.findIndex((e) => e.state === state); if (i >= 0) this.emitters.splice(i, 1); }

  // ---------------------------------------------------------------- frame
  update(dt, state) {
    if (!this.ready) return; const { ctx, u } = this, cam = ctx.camera, wind = ctx.u.uWind.value;
    this.now += dt; if (this.now > FAR) { this.now = 1; this.clear(); }
    u.uNow.value = this.now;
    if (dt > 2e-3) { V.copy(cam.position).sub(this.camLast).divideScalar(dt); if (V.lengthSq() > 4900) V.set(0, 0, 0); this.camVel.lerp(V, 1 - Math.exp(-25 * dt)); this.camLast.copy(cam.position); }
    // Air: mean wind with slow gusts.
    const t = this.now, gust = 1 + 0.28 * Math.sin(t * 0.61) + 0.17 * Math.sin(t * 1.73 + 1), ws = wind.length(); u.uAir.value.copy(wind).multiplyScalar(gust);
    u.uDrift.value.addScaledVector(u.uAir.value, dt); u.uFlakeVel.value.copy(u.uAir.value);
    u.uPixel.value = 1.15 / Math.max(320, ctx.renderer.domElement.height);
    this.#patch(ctx.focus.x, ctx.focus.z); if ((this.lightAge -= dt) <= 0) { this.lightAge = 0.5; this.#light(); this.#others(); }

    if (dt > 1e-3) u.uLocalSun.value = damp(u.uLocalSun.value, this.#sunAt(ctx.focus), 6, dt);

    if (state) {
      u.uBody.value.copy(state.pos).addScaledVector(state.normal, 0.95);
      if (this.main?.state !== state) { if (this.main) this.emitters.splice(this.emitters.indexOf(this.main), 1); this.main = new Emitter(state); this.emitters.push(this.main); }
      if (dt > 1e-3) for (const e of this.emitters) this.#skier(e, dt, e === this.main);
    }
    if (dt > 1e-3) this.#ridges(dt, ws);
    const fall = clamp01(ctx.env.snowfall ?? (ctx.env.weather === 'snow' ? 0.8 : 0)), g = this.flakes?.geometry;
    if (g) {                                                                       // the instance count follows the snowfall, so light snow is also cheap
      const crystal = u.uCrystal.value > 0.5; g.instanceCount = crystal ? this.flakeCount : Math.round(this.flakeCount * Math.min(1, fall * 1.2)); this.flakeAmount.value = crystal ? smoothstep(9, 3, ws) : 1; this.flakes.visible = g.instanceCount > 0;
    }
    // Snow snakes: the ground wind grows with altitude and comes in gusts.
    const blow = ws * (1 + 1.1 * smoothstep(1900, 2700, ctx.focus.y)) * (0.75 + 0.75 * smoothstep(0.1, 0.9, 0.5 + 0.5 * Math.sin(t * 0.23) * Math.sin(t * 0.071 + 1)));
    const push = clamp01(this.blast.amount), sweep = u.uSweep.value.copy(u.uAir.value); sweep.x += (this.blast.x - sweep.x) * Math.min(1, push * 3); sweep.z += (this.blast.z - sweep.z) * Math.min(1, push * 3); u.uSwept.value.addScaledVector(sweep, dt);
    const dr = this.driftAmount.value = clamp01(smoothstep(3.2, 11, blow) + 0.25 * fall + push); this.drift.visible = dr > 0.02;
    this.plume.visible = this.lastDeath > this.now;
  }

  /** Finds the rival and the holiday skiers of the running mode, so that they throw snow too. */
  #others() {
    const m = this.ctx.game?.mode, rival = m?.other?.physics?.state, list = m?.traffic?.list; if (m === this.lastMode && list?.length === this.lastCount) return; this.lastMode = m; this.lastCount = list?.length;
    for (const s of this.auto ??= []) this.removeSkier(s); this.auto.length = 0;
    if (rival) this.auto.push(rival); for (const k of list ?? []) if (k.state) this.auto.push(k.state); for (const s of this.auto) this.addSkier(s);
  }

  /** Copies map heights into the toroidal patch; only rows and columns that came into range are sampled. */
  #patch(fx, fz) {
    const cx = Math.floor(fx), cz = Math.floor(fz); if (cx === this.pcx && cz === this.pcz) return;
    const { patch, ctx: { map } } = this, H = PATCH / 2, m = PATCH - 1, full = !(Math.abs(cx - this.pcx) < H && Math.abs(cz - this.pcz) < H);
    const put = (x, z) => { patch[(z & m) * PATCH + (x & m)] = map.height(x, z); };
    if (full) { for (let z = cz - H; z < cz + H; z++) for (let x = cx - H; x < cx + H; x++) put(x, z); }
    else {
      for (let x = Math.min(cx, this.pcx) + (cx > this.pcx ? H : -H), e = x + Math.abs(cx - this.pcx); x < e; x++) for (let z = cz - H; z < cz + H; z++) put(x, z);
      for (let z = Math.min(cz, this.pcz) + (cz > this.pcz ? H : -H), e = z + Math.abs(cz - this.pcz); z < e; z++) for (let x = cx - H; x < cx + H; x++) put(x, z);
    }
    this.pcx = cx; this.pcz = cz; this.patchTex.needsUpdate = true; this.u.uPatchC.value.set(cx, cz);
  }

  /** 1 when the sun clears the slope around the skier: spray stays blue on a face turned away from the light. */
  #sunAt(p) {
    if ((this.sunTick = (this.sunTick ?? 0) + 1) % 5 || this.ctx.env.night) return this.sunVis; const { map, env } = this.ctx, s = env.keyDir ?? env.sunDir, y = p.y + 1.1; let v = s.y > -0.02 ? 1 : 0;
    for (let d = 3; d < 420 && v > 0; d *= 1.55) { const c = y + s.y * d - map.height(p.x + s.x * d, p.z + s.z * d); v = Math.min(v, clamp01(0.5 + c / (0.6 + d * 0.03))); }
    return (this.sunVis = v);
  }

  /**
   * Radiance of a white card in the shade facing up, towards the sun, away from it and down, read from the environment map that lights the ground and the skier:
   * the shaded side of a plume has the colour of the snow it comes from, whatever the sky. Drawn as bytes (24 bits per value) because every GPU can read those back.
   */
  async #probe() {
    const { renderer, scene, env } = this.ctx, map = scene.environment, h = map?.image?.height; if (!h) return null; const L = env.keyDir ?? env.sunDir, side = V.set(L.x, 0.3, L.z).normalize(), size = Math.log2(h) - 2;
    const m = new THREE.ShaderMaterial({ defines: { ENVMAP_TYPE_CUBE_UV: 1, CUBEUV_TEXEL_WIDTH: 1 / (3 * Math.max(2 ** size, 112)), CUBEUV_TEXEL_HEIGHT: 1 / h, CUBEUV_MAX_MIP: `${size}.0` }, uniforms: { envMap: { value: map }, uDirs: { value: [new THREE.Vector3(0, 1, 0), side.clone(), new THREE.Vector3(-side.x, side.y, -side.z), new THREE.Vector3(0, -1, 0)] } }, vertexShader: 'void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }', fragmentShader: PROBE_FRAGMENT, depthTest: false, depthWrite: false, toneMapped: false });
    const rt = new THREE.WebGLRenderTarget(12, 1, { depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)), quad = new THREE.Mesh(g, m); quad.frustumCulled = false; const s = new THREE.Scene(); s.add(quad); const px = new Uint8Array(48);
    try {
      const into = (run) => { const old = renderer.getRenderTarget(); renderer.setRenderTarget(rt); try { return run(); } finally { renderer.setRenderTarget(old); } }; await into(() => renderer.compileAsync(s, this.ctx.camera)); into(() => renderer.render(s, this.ctx.camera)); await renderer.readRenderTargetPixelsAsync(rt, 0, 0, 12, 1, px);
      const v = (i) => (px[i * 4] + px[i * 4 + 1] / 255 + px[i * 4 + 2] / 65025) / 255 * 8, c = [0, 1, 2, 3].map((k) => new THREE.Vector3(v(k * 3), v(k * 3 + 1), v(k * 3 + 2))); return c.every((q) => q.x + q.y + q.z > 1e-4) ? c : null;
    } catch (e) { console.warn('[verticale] snow light', e?.message ?? e); return null; } finally { rt.dispose(); m.dispose(); g.dispose(); }
  }

  /** Radiance of a white card in the key light and in the shade (units of docs/ARCHITECTURE.md "Light"). */
  #light() {
    const { env, u } = this.ctx, sun = this.u.uSnowSun.value, top = this.u.uSnowAmb.value, low = this.u.uSnowLow.value, c = this.shade, moon = env.night && this.ctx.sky?.moon?.color;      // away from the lamps the moon is the light of the piste
    sun.copy(u.uSunColor.value).divideScalar(Math.PI); const Y = 0.2126 * sun.x + 0.7152 * sun.y + 0.0722 * sun.z; sun.lerp(V.set(Y, Y, Y), 0.3);                    // colour washes out after many bounces between grains
    if (c) { // the ground here, tilted as it is, white as fresh snow, with the same light from the slopes opposite as world/terrain/snow.glsl.js; slightly brighter, because a cloud is lit from all around
      const p = this.ctx.focus, L = env.keyDir ?? env.sunDir, h = Math.hypot(L.x, L.z) || 1, n = this.ctx.map.normal(p.x, p.z, N, 4), across = (n.x * L.x + n.z * L.z) / h, k = 1.12 * (0.84 + 0.60 * (n.y * 0.3 - across * h) / Math.hypot(h, 0.3)), white = env.weather !== 'clear' && !env.night;      // white: day without a sun, light from everywhere, no side of a cloud is dark
      top.copy(c[0]).add(c[3]).multiplyScalar(0.5).addScaledVector(V.copy(c[0]).sub(c[3]), 0.5 * n.y).addScaledVector(V.copy(c[1]).sub(c[2]), 0.52 * across); top.x *= 0.915 * k; top.y *= 0.935 * k; top.z *= 0.955 * k; if (moon) top.addScaledVector(V.set(moon.r, moon.g, moon.b), (1.15 * Math.max(0, n.dot(env.sunDir))) / Math.PI); low.copy(c[1]).add(c[2]).multiplyScalar(0.14).addScaledVector(top, white ? 0.78 : 0.62);
    } else { top.copy(u.uSkyColor.value); low.copy(top).multiplyScalar(0.9); }
    this.u.uSnowBounce.value.copy(sun).multiplyScalar(0.24 * clamp01((env.keyDir ?? env.sunDir).y * 1.6));
  }

  // ---------------------------------------------------------------- skier
  #skier(e, dt, main) {
    const s = e.state, { ctx, q } = this, v = s.speed, now = this.now;
    if (!main) { const far = s.pos.distanceTo(ctx.camera.position); if (far > 160) { e.skis[0].on = e.skis[1].on = false; return; } }
    const scale = q ** 0.6 * (main ? 1 : 0.45), pow = clamp01(Math.max(s.surface.powder ?? 0, 0.32 * (ctx.env.snowfall ?? 0))), hard = 1 - pow, rock = s.surface.rock ?? 0;
    const total = Math.max(0.2, (s.skis[0].load ?? 0.5) + (s.skis[1].load ?? 0.5)), g = clamp(s.load ?? 1, 0, 3);
    // Snow clumps let go irregularly: two rates of flicker on the flow.
    e.gust += dt; const flick = 0.72 + 0.38 * Math.sin(e.gust * 47 + 3 * Math.sin(e.gust * 13)) * Math.sin(e.gust * 21) + 0.22 * Math.sin(e.gust * 7.3);
    for (let i = 0; i < 2; i++) {
      const ski = s.skis[i], m = e.skis[i], down = ski.contact && !s.airborne && !(s.crashed && v < 0.5);
      const jump = m.last.distanceToSquared(ski.pos) > (v * dt * 3 + 1.5) ** 2; if (!m.on || jump) m.last.copy(ski.pos); m.on = down;
      if (!down || v < 0.6) { m.last.copy(ski.pos); m.flow = m.full = 0; continue; }
      F.set(0, 0, -1).applyQuaternion(ski.quat); R.set(1, 0, 0).applyQuaternion(s.quat); N.copy(s.normal); F.addScaledVector(N, -F.dot(N)).normalize(); R.addScaledVector(N, -R.dot(N)).normalize();
      const side = s.spraySide || 1, along = s.vel.dot(F), lat = s.vel.dot(R) * side, edge = Math.abs(ski.edge), w = clamp((ski.load ?? 0.5) / total, 0, 1) * 2;
      const slip = Math.max(0, lat), attack = slip + 0.19 * Math.abs(along) * Math.sin(Math.min(1.3, edge)) * Math.min(1.6, 0.4 + 0.6 * g);      // speed at which the ski ploughs the snow
      m.flow = damp(m.flow, clamp(Math.max(s.spray * (0.35 + 0.65 * Math.min(1, slip / 4 + edge)), smoothstep(1.2, 9, attack)) * w, 0, 1.6), 22, dt);
      // Puffs need snow by the shovelful. Below about a quarter of the full flow, and for a flow that lasts less than a few tenths of a second, there is only dust (0): a puff alone behind the ski looks like cotton wool.
      // Between the two (`full` 0..1) they are as many as they will ever need to touch each other, but small and thin; they stop later than they start, so that a plume thins out up to the ski instead of breaking off.
      const start = smoothstep(0.16, 0.50, m.flow), stop = smoothstep(0.03, 0.34, m.flow); m.full = start > m.full ? damp(m.full, start, 5.5 + 12 * smoothstep(0.5, 1, m.flow), dt) : stop < m.full ? damp(m.full, stop, 5, dt) : m.full; const full = m.full, puffs = full > 0.03, even = lerp(1, flick, smoothstep(0.3, 0.8, full)), least = main ? 0.26 : 0.42;
      const flow = m.flow * even * (1 - 0.5 * rock), thick = Math.max(flow, least), show = full * (2 - full), wide = 0.42 + 0.58 * full, throwV = 0.9 + attack * lerp(0.92, 0.7, pow), lift = Math.min(6.0, 0.60 + attack * (0.34 + 0.34 * Math.sin(Math.min(1.2, edge))) + pow * 0.8), fast = Math.min(1, 0.35 + v / 14), body = Math.min(1, 0.25 + flow), any = () => (rand() * 4) | 0, kind = () => (rand() < full ? PLUME : THIN);
      /** Snow thrown off the edge at a point of the ski (`at` m ahead of the boot): `h` 0..1 = low and heavy .. high and light. Neighbours leave in the same jet. */
      const thrown = (a, at, h, carry, f) => {
        const time = now - (1 - a) * dt, jt = lerp(0.95, 0.62 + 0.76 * jet(time * 21 + at * 2.6 + i * 57) * (0.7 + 0.6 * jet(time * 6.3 + 90 + i * 31)), full);
        P.copy(m.last).lerp(ski.pos, a).addScaledVector(F, at).addScaledVector(R, side * 0.05).addScaledVector(N, 0.03 + 0.05 * h); h *= 0.45 + 0.55 * full;
        V.copy(F).multiplyScalar(along * carry).addScaledVector(R, side * throwV * f * jt).addScaledVector(N, lift * (0.14 + 1.0 * h) * jt + 0.25 * rand()); V.x += bell() * 0.45; V.z += bell() * 0.45; V.y += bell() * 0.3;
      };

      // 0. What a ski lifts when it merely runs: a low, unbroken band of dust along the edge and the tail with single crystals in it, laid down evenly along the way at any frame rate, in the light of the snow it lies on.
      if (v > 1.5) {
        const way = m.last.distanceTo(ski.pos) * (main ? 7 : 4), press = smoothstep(0, 0.34, m.flow * (1 - 0.5 * rock)), dust = (0.05 * smoothstep(5, 18, v) + 0.30 * press) * Math.min(1, 0.4 + 0.6 * w), up = 0.12 + 0.75 * press; m.skim += way;
        while (m.skim >= 1) {
          m.skim--; const a = clamp01(1 - m.skim / way), grain = rand() < 0.45, h = rand(); P.copy(m.last).lerp(ski.pos, a).addScaledVector(F, 0.25 - 1.05 * rand()).addScaledVector(R, side * (0.04 + 0.05 * rand())).addScaledVector(N, 0.02);
          V.copy(F).multiplyScalar(along * (0.12 + 0.12 * rand())).addScaledVector(R, side * (0.15 + 0.42 * attack * (0.35 + 0.65 * rand())) * (0.4 + 0.6 * press) + sym() * 0.18).addScaledVector(N, up * (0.35 + 1.1 * h));
          this.emit(P.x, P.y, P.z, V.x, V.y, V.z, (1 - a) * dt, (0.26 + 0.24 * rand()) * (1 + 0.7 * press), 0.10 + 0.04 * press, (0.24 + 0.16 * rand()) * (1 + 0.9 * press) * (main ? 1 : 1.35), 3.4 + 2.4 * rand(), 0, grain ? 8 + ((rand() * 2) | 0) : 14, dust * (grain ? 1.5 : 1), 0, CLINGS);
          if (rand() < 0.15 + 0.75 * press) this.emit(P.x, P.y, P.z, V.x * 1.15 + sym() * 0.3, V.y * 1.5 + 0.3 * rand(), V.z * 1.15 + sym() * 0.3, (1 - a) * dt, 0.7, 0.006 + 0.010 * rand(), 0.1, 0.6 + rand(), 0, 12 + ((rand() * 2) | 0), 0.35 + 0.5 * press, sym() * 9, SOLID);
        }
      }
      // 1. The heart: snow still packed together as it leaves the edge, opaque, in its own shade.
      m.core += puffs ? dt * 290 * scale * thick * fast * (1 + 0.5 * pow) : 0; let n = Math.min(m.core | 0, 24); m.core -= n;
      while (n-- > 0) {
        const a = rand(), h = rand() * rand(); thrown(a, 0.45 - 1.25 * rand(), h, 0.10 + 0.16 * rand(), 0.35 + 0.55 * rand());
        this.emit(P.x, P.y, P.z, V.x, V.y, V.z, (1 - a) * dt, 0.34 + 0.42 * rand(), 0.12 + 0.08 * rand(), (0.34 + 0.40 * rand()) * (0.8 + 0.05 * attack) * (0.5 + 0.5 * body) * wide, 2.6 + 2.2 * rand(), 0.25, any(), (0.62 + 0.36 * rand()) * (1 - 0.35 * pow) * body * show, sym() * 1.4, kind());
      }
      // 2. The fan: grains and crumbs peeled off along the edge, drawn out into streaks.
      m.grain += puffs ? dt * 520 * scale * thick * fast * (1 - 0.6 * pow) : 0; n = Math.min(m.grain | 0, 40); m.grain -= n;
      while (n-- > 0) {
        const a = rand(), u = rand(), h = u * u; thrown(a, 0.55 - 1.35 * Math.pow(rand(), 0.8), h, (0.10 + 0.16 * rand()) * (0.5 + 0.5 * hard), 0.55 + 0.55 * h + 0.2 * bell());
        this.emit(P.x, P.y, P.z, V.x, V.y, V.z, (1 - a) * dt, 0.46 + 0.36 * rand(), 0.18 + 0.10 * rand(), (0.42 + 0.50 * rand() + 0.05 * attack) * wide, 1.1 + 1.9 * rand(), 0.9 * full * full, rand() < full ? 8 + any() : 8 + 2 * ((rand() * 2) | 0), (0.75 + 0.25 * rand()) * (1 - 0.35 * pow) * body * show, 0, kind());
      }
      // 3. Fine snow carried along, torn into veils.
      m.wisp += puffs ? dt * (130 + 30 * pow) * scale * thick : 0; n = Math.min(m.wisp | 0, 10); m.wisp -= n;
      while (n-- > 0) {
        const a = rand(), h = Math.pow(rand(), 1.5); thrown(a, 0.4 - 1.2 * rand(), h, 0.12 + 0.18 * rand(), 0.45 + 0.55 * h);
        this.emit(P.x, P.y, P.z, V.x, V.y, V.z, (1 - a) * dt, 0.6 + 0.9 * rand(), 0.22, (0.8 + 0.9 * rand()) * (1 + 0.3 * pow + 0.05 * attack) * wide, 2.4 + 2.6 * rand(), 0.7, 4 + any(), (0.24 + 0.26 * rand()) * show, sym() * 0.7, kind());
      }
      // 4. Dust that stays behind, and the shadow of the plume on the snow: light goes through a cloud of snow, so all the shadows that lie on top of each other (`layers`) take about a quarter of it away.
      const layers = Math.max(1, (36 * scale * thick * Math.min(1, v / 8)) / Math.max(1, v)), veil = 1 - Math.exp(-0.48 / layers);
      m.dust += puffs ? dt * 30 * scale * thick * Math.min(1, v / 8) : 0; n = Math.min(m.dust | 0, 4); m.dust -= n;
      while (n-- > 0) {
        const a = rand(); thrown(a, -0.5 * rand(), 0.25 + 0.5 * rand(), 0.2, 0.8 * rand());
        this.emit(P.x, P.y, P.z, V.x, V.y, V.z, (1 - a) * dt, 1.2 + 1.3 * rand(), 0.35, 1.3 + 1.1 * rand() + 0.6 * pow, 6 + 7 * rand(), 0, rand() < 0.4 ? 14 : 4 + any(), (0.13 + 0.12 * rand()) * full, sym() * 0.5, kind());
        this.emit(P.x, P.y, P.z, V.x * 1.1, V.y, V.z * 1.1, (1 - a) * dt, 0.55 + 0.4 * rand(), 0.5, 1.5 + 0.8 * rand() + 0.08 * attack, 2.6, 0, rand() < 0.4 ? any() : 4 + any(), veil * Math.min(1, flow) * show, 0, SHADOW);
      }
      // 5. Lumps and single grains on their own flight, seen one by one.
      m.lump += dt * scale * full * Math.max(0, flow - 0.12) * (150 + 14 * Math.min(8, slip * 2)) * (1 - 0.6 * pow); n = Math.min(m.lump | 0, 14); m.lump -= n;
      while (n-- > 0) {
        const a = rand(), h = Math.pow(rand(), 1.3), big = rand(); thrown(a, 0.5 * sym() - 0.2, h, 0.15 + 0.22 * rand(), 0.6 + 0.65 * rand());
        this.emit(P.x, P.y, P.z, V.x, V.y * 1.1, V.z, (1 - a) * dt, 0.9, 0.010 + (0.030 * rand() + 0.040 * big ** 9) * full, 0.1, 0.35 + 0.5 * rand(), 0, 12 + ((rand() * 2) | 0), 0.95, sym() * 9, SOLID);
      }
      // 6. Powder: bow wave on both sides of the ski, thrown high at the bottom of a turn.
      if (pow > 0.04 && v > 2) {
        const press = pow * smoothstep(2, 13, v) * (0.45 + 0.4 * g) * w * 0.8; const thin = smoothstep(0.01, 0.22, press); m.wave += dt * 640 * scale * Math.max(press, 0.10) * smoothstep(0, 0.02, press); n = Math.min(m.wave | 0, 30); m.wave -= n;
        while (n-- > 0) {
          const a = rand(), lr = rand() < 0.5 + 0.4 * flow * side ? 1 : -1, h = Math.pow(rand(), 1.4), rise = (1.1 + 0.15 * v) * (0.7 + 0.4 * g) * (0.6 + 0.8 * jet((now - (1 - a) * dt) * 13 + i * 40));
          P.copy(m.last).lerp(ski.pos, a).addScaledVector(F, 0.75 - 0.6 * rand()).addScaledVector(R, lr * 0.1).addScaledVector(N, 0.10);
          V.copy(F).multiplyScalar(along * (0.26 + 0.32 * rand())).addScaledVector(R, lr * (0.5 + 0.10 * v) * (0.4 + 1.1 * rand())).addScaledVector(N, rise * (0.3 + h)); const fine = rand(), op = Math.min(1.2, press + 0.45) * thin;
          if (fine < 0.16) this.emit(P.x, P.y, P.z, V.x, V.y, V.z, (1 - a) * dt, 0.5 + 0.6 * rand(), 0.18, 0.5 + 0.5 * rand(), 1.8 + 2 * rand(), 0.7, 8 + any(), (0.40 + 0.35 * rand()) * Math.min(1, op), 0, PLUME);
          else if (fine < 0.62) this.emit(P.x, P.y, P.z, V.x, V.y, V.z, (1 - a) * dt, 0.6 + 0.9 * rand(), 0.24, (0.75 + 0.95 * rand()) * (0.75 + 0.35 * g), 2.6 + 2.4 * rand(), 0.15, any(), (0.24 + 0.34 * rand()) * op, sym() * 1.2, PLUME);
          else this.emit(P.x, P.y, P.z, V.x, V.y, V.z, (1 - a) * dt, 0.8 + 1.2 * rand(), 0.35, (1.1 + 1.2 * rand()) * (0.8 + 0.3 * g), 3 + 3 * rand(), 0.3, 4 + any(), (0.20 + 0.20 * rand()) * op, sym(), PLUME);
          if (rand() < 0.05) this.emit(P.x, P.y, P.z, V.x, V.y, V.z, (1 - a) * dt, 0.6 + 0.4 * rand(), 0.4, 1.3 + 0.7 * rand(), 3, 0, 4 + any(), 0.13 * op, 0, SHADOW);
        }
      }
      // 7. Contrail lifted from the surface by the tails.
      m.tail += dt * scale * (v > 5 ? Math.min(70, v * 2.8) * (0.9 * pow + 0.5 * flow * full) : 0); n = Math.min(m.tail | 0, 5); m.tail -= n;
      while (n-- > 0) {
        const a = rand(); P.copy(m.last).lerp(ski.pos, a).addScaledVector(F, -0.85).addScaledVector(R, sym() * 0.08).addScaledVector(N, 0.04);
        V.copy(F).multiplyScalar(along * (0.18 + 0.2 * rand())).addScaledVector(R, sym() * 0.6).addScaledVector(N, 0.3 + rand() * (0.5 + 2.2 * pow));
        this.emit(P.x, P.y, P.z, V.x, V.y, V.z, (1 - a) * dt, (0.45 + 0.7 * rand()) * (1 + pow), 0.12 + 0.1 * pow, (0.35 + 0.45 * rand()) * (1 + 1.2 * pow), 5 + 5 * rand(), 0.2, (rand() < 0.25 + 0.3 * pow ? 0 : 4) + any(), (0.15 + 0.12 * rand()) * (0.75 + 1.1 * pow), sym() * 0.8, PLUME);
      }
      m.last.copy(ski.pos);
    }
    // Sliding body after a fall keeps ploughing the snow.
    if (s.crashed && v > 1.5) { e.puff += dt * 130 * scale * Math.min(1, v / 9); while (e.puff > 1) { e.puff--; this.#cloud(s.pos, s.normal, s.vel, 0.55, 0.2 + rand() * 0.5, 0.9, rand() < 0.3); } }
    if (main) this.#breath(e, dt, s, g);
  }

  #breath(e, dt, s, g) {
    if (s.speed > 8 || s.crashed) return;      // faster than that the wind takes it at once const effort = clamp01(s.speed / 14 + (g - 1) * 0.6); e.breath += dt / lerp(3.4, 1.7, effort); if (e.breath >= 1) e.breath -= 1;
    if (e.breath > 0.34 || rand() > dt * 34) return;                                // exhaling
    F.set(0, 0, -1).applyQuaternion(s.quat); R.set(1, 0, 0).applyQuaternion(s.quat); const high = 1.63 - 0.5 * s.tuck - 0.22 * s.flex;
    P.copy(s.pos).addScaledVector(s.normal, high).addScaledVector(F, 0.16 + 0.38 * s.tuck).addScaledVector(R, Math.sin(s.lean) * high * 0.9);
    V.copy(s.vel).multiplyScalar(0.96).addScaledVector(F, 1.3); this.emit(P.x, P.y, P.z, V.x + sym() * 0.12, V.y - 0.25, V.z + sym() * 0.12, 0, 0.5 + 0.6 * rand(), 0.06, 0.34 + 0.24 * rand(), 11, 0, rand() < 0.5 ? 14 : 4 + ((rand() * 4) | 0), 0.17 * (1 - s.speed / 8), sym() * 1.2, ALONE);
  }

  // ---------------------------------------------------------------- bursts
  /** One piece of an expanding cloud over the ground plane with normal n; push = velocity shared by the snow. */
  #cloud(pos, n, push, carry, r, k, solid) {
    const a = rand() * 6.2832, up = Math.pow(rand(), 0.7), out = Math.sqrt(1 - up * up * 0.6), c = Math.cos(a), sn = Math.sin(a), v = (1.4 + 3.4 * rand()) * k;
    const x = pos.x + c * r, z = pos.z + sn * r, y = pos.y + 0.08 - (n.x * c + n.z * sn) * r / Math.max(0.3, n.y);
    const vx = push.x * carry * (0.6 + 0.6 * rand()) + c * out * v, vz = push.z * carry * (0.6 + 0.6 * rand()) + sn * out * v, vy = push.y * carry * 0.6 + up * v * 0.95 + 0.4 - (n.x * c + n.z * sn) * v * 0.5;
    if (solid) this.emit(x, y, z, vx * 1.1, vy * 1.3, vz * 1.1, 0, 0.9 + 0.5 * rand(), 0.02 + 0.05 * rand() + 0.11 * rand() ** 6, 0.1, 0.3, 0, 12 + ((rand() * 2) | 0), 0.95, sym() * 10, SOLID);
    else {
      const any = (rand() * 4) | 0, kind = rand(), g = 0.7 + 0.45 * k;
      if (kind < 0.36) this.emit(x, y, z, vx * 1.25, vy * 1.2, vz * 1.25, 0, 0.45 + 0.55 * rand(), 0.2, (0.6 + 0.6 * rand()) * g, 1.6 + 2 * rand(), 0.8, 8 + any, 0.9, 0, ALONE);
      else if (kind < 0.70) this.emit(x, y, z, vx, vy, vz, 0, 0.45 + 0.75 * rand(), 0.22 + 0.15 * rand(), (0.6 + 0.9 * rand()) * g, 2.6 + 3 * rand(), 0.15, any, 0.30 + 0.45 * rand(), sym() * 1.2, ALONE);
      else this.emit(x, y, z, vx, vy, vz, 0, 0.9 + 1.2 * rand(), 0.35, (1.0 + 1.1 * rand()) * g, 3.5 + 3.5 * rand(), 0.2, 4 + any, 0.24 + 0.2 * rand(), sym() * 0.9, ALONE);
      if (rand() < 0.12) this.emit(x, y, z, vx, vy, vz, 0, 0.5 + 0.4 * rand(), 0.6, 1.7 + 0.9 * k, 3, 0, rand() < 0.5 ? any : 4 + any, 0.07, 0, SHADOW);
    }
  }

  burst(pos, kind = 'puff', strength = 1, dir = null) {
    if (!this.ready) return; const q = Math.max(0.4, this.q), st = clamp(strength, 0, 4); this.ctx.map.normal(pos.x, pos.z, N, 0.6); Q.copy(dir ?? V.set(0, 0, 0));
    const many = (n, r, k, carry, lumps = 0.12) => { for (let i = Math.round(n * q * Math.min(1.6, 0.35 + st * 0.65)); i > 0; i--) this.#cloud(pos, N, Q, carry, rand() * r, k * (0.6 + 0.4 * st), rand() < lumps); };
    switch (kind) {
      case 'land': many(130, 0.7, 1.0, 0.5); break;
      case 'crash': many(230, 0.8, 1.25, 0.55, 0.25); break;
      case 'hockey': many(190, 0.8, 1.1, 0.8, 0.2); break;
      case 'powder': many(160, 0.9, 1.2, 0.45, 0.04); break;
      case 'pole': // the tip breaks a hole two fingers wide: crumbs, and in fresh snow a breath of powder
        for (let i = Math.round(9 * q * st); i > 0; i--) this.emit(pos.x + sym() * 0.03, pos.y + 0.02, pos.z + sym() * 0.03, Q.x * 0.10 + sym() * 0.55, Q.y * 0.10 + 0.4 + 1.1 * rand(), Q.z * 0.10 + sym() * 0.55, 0, 0.6, 0.007 + 0.013 * rand(), 0.1, 0.5 + rand(), 0, 12 + ((rand() * 2) | 0), 0.9, sym() * 9, SOLID);
        for (let i = Math.round(4 + 6 * Math.max(0, st - 0.8)); i > 0; i--) this.emit(pos.x + sym() * 0.05, pos.y + 0.03, pos.z + sym() * 0.05, Q.x * 0.08 + sym() * 0.3, 0.2 + 0.4 * rand(), Q.z * 0.08 + sym() * 0.3, 0, 0.3 + 0.3 * rand(), 0.06, 0.20 + 0.10 * st * rand(), 4, 0, rand() < 0.5 ? 8 : 14, 0.22 * st, 0, CLINGS);
        break;
      case 'gate': for (let i = Math.round(24 * q); i > 0; i--) this.emit(pos.x + sym() * 0.06, pos.y + rand() * 1.5, pos.z + sym() * 0.06, Q.x * 0.4 + sym() * 1.4, Q.y * 0.3 + rand() * 0.8, Q.z * 0.4 + sym() * 1.4, 0, 0.4 + 0.4 * rand(), 0.08, 0.34, 3, 0.5, (rand() < 0.6 ? 8 : 4) + ((rand() * 4) | 0), 0.6, sym(), ALONE); break;
      case 'tree': for (let i = Math.round(110 * q); i > 0; i--) { const h = rand(); this.emit(pos.x + sym() * (1.5 - h), pos.y + 1 + h * 4, pos.z + sym() * (1.5 - h), sym() * 0.5, -0.4 * rand(), sym() * 0.5, 0, 1.1 + 1.5 * rand(), 0.35, 0.8 + 0.9 * rand(), 4 + 4 * rand(), 0, (rand() < 0.4 ? 8 : rand() < 0.4 ? 0 : 4) + ((rand() * 4) | 0), 0.45, sym() * 0.6, ALONE); } break;
      case 'cloud': case 'avalanche': {                                              // one lobe of a large powder front; call it repeatedly along the front
        const big = kind === 'cloud' ? 1 : 2.6; for (let i = Math.round(9 * q * Math.max(0.5, st)); i > 0; i--) { const s = big * (1.5 + 2.0 * rand());
          this.emit(pos.x + sym() * s * 0.6, pos.y + s * 0.25 * rand(), pos.z + sym() * s * 0.6, Q.x * (0.55 + 0.5 * rand()) + sym() * 2 * big, Q.y * 0.5 + (0.6 + 2.0 * rand()) * big, Q.z * (0.55 + 0.5 * rand()) + sym() * 2 * big, 0, 2.2 + 2.2 * rand(), s * 0.55, s * 1.9, 0.9 + 0.9 * rand(), 0, (rand() < 0.7 ? 0 : 4) + ((rand() * 4) | 0), 0.7 + 0.25 * rand(), sym() * 0.5, ALONE); }
        break;
      }
      default: many(40, 0.25, 0.7, 0.2, 0.1);
    }
  }
  #land({ impact = 3, clean = 1 } = {}) {
    const s = this.main?.state; if (!s) return; const pow = s.surface.powder ?? 0, k = clamp((impact - 0.6) / 6, 0, 1.6); if (k <= 0) return;
    this.burst(s.pos, 'land', k * (0.8 + 0.8 * pow) + (1 - clean) * 0.3, s.vel); if (pow > 0.35) this.burst(s.pos, 'powder', k, s.vel);
  }
  #crash({ speed = 10 } = {}) { const s = this.main?.state; if (s) { const k = clamp(speed / 14, 0.4, 2); this.burst(s.pos, 'crash', k, s.vel); this.burst(s.pos, 'powder', k, s.vel); } }
  #pole({ side = 1 } = {}) {
    const s = this.main?.state; if (!s || s.airborne) return; F.set(0, 0, -1).applyQuaternion(s.quat); R.set(1, 0, 0).applyQuaternion(s.quat);
    Q.copy(s.pos).addScaledVector(F, 0.75).addScaledVector(R, side * 0.55); Q.y = this.ctx.map.height(Q.x, Q.z); this.burst(P.copy(Q), 'pole', 0.7 + (s.surface.powder ?? 0) * 0.6, s.vel);
  }
  #gate({ side = 1, speed = 10 } = {}) { const s = this.main?.state; if (s) { R.set(1, 0, 0).applyQuaternion(s.quat); P.copy(s.pos).addScaledVector(R, side * 0.5); this.burst(P, 'gate', speed / 15, s.vel); } }

  // ---------------------------------------------------------------- blowing ridges
  /** Crests of the skiable map that stand clear of their surroundings: banners of snow fly from them when it blows. */
  #findRidges() {
    const { map } = this.ctx, b = map.bounds, out = [], step = 28, r = 55, treeline = 2150;
    for (let z = b.z0 + 80; z < b.z1 - 80; z += step) for (let x = b.x0 + 80; x < b.x1 - 80; x += step) {
      const h = map.ground(x, z); if (h < treeline) continue; let best = 1e9;      // smallest drop over opposite pairs: a crest drops on both sides of at least one axis
      let crest = 0; for (let k = 0; k < 4; k++) { const c = Math.cos(k * 0.7854) * r, s = Math.sin(k * 0.7854) * r, d = Math.min(h - map.ground(x + c, z + s), h - map.ground(x - c, z - s)); if (d > crest) crest = d; if (d < best) best = d; }
      if (crest > 9) out.push({ x, z, y: h, crest });
    }
    out.sort((a, c) => c.crest - a.crest); this.ridgePoints = out.slice(0, 90); this.ridgeAcc = 0;
  }
  #ridges(dt, ws) {
    const pts = this.ridgePoints; if (!pts.length || ws < 4) return; const cam = this.ctx.camera.position, air = this.u.uAir.value;
    this.ridgeAcc += dt * 14 * smoothstep(4, 14, ws) * Math.min(1, this.q + 0.3);
    while (this.ridgeAcc > 1) {
      this.ridgeAcc--; const p = pts[(rand() * pts.length) | 0], d = Math.hypot(p.x - cam.x, p.z - cam.z); if (d < 220 || d > 1600) continue;
      this.emit(p.x + sym() * 10, p.y + 0.5, p.z + sym() * 10, air.x * 1.2 + sym() * 2, 1 + 2 * rand(), air.z * 1.2 + sym() * 2, 0, 3.5 + 2.5 * rand(), 4, 14 + 14 * rand(), 5, 0.35, 4 + ((rand() * 4) | 0), 0.10, sym() * 0.12, ALONE);
    }
  }

  dispose() {
    for (const f of this.off) f(); this.off.length = 0; this.ready = false; this.emitters.length = 0; this.main = null;
    const b = this.ctx.beforeRender, i = b.indexOf(this.arrange); if (i >= 0) b.splice(i, 1);
    for (const m of [this.plume, this.flakes, this.drift]) if (m) { this.ctx.scene.remove(m); m.geometry.dispose(); m.material.dispose(); }
    this.plume = this.flakes = this.drift = null; this.patchTex?.dispose();
  }
}
