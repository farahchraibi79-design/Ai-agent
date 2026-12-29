/**
 * Snow in the air: spray from the ski edges, powder clouds, landing and crash bursts, breath, wind drift, falling snow.
 *
 * Plumes are stateless GPU particles: the CPU only writes the birth of a particle into a ring buffer, the vertex shader
 * solves gravity + drag exactly and keeps it out of the ground with a small height patch copied from ctx.map.
 * Draw calls: plumes 1, flakes or ice crystals 0..1, ground drift 0..1. No allocation after init().
 *
 * For other modules:
 *   particles.burst(pos, kind, strength = 1, dir?)   kind: puff land crash hockey powder pole gate tree cloud avalanche
 *   particles.addSkier(state) / removeSkier(state)   spray for rivals and other skiers (same fields as the physics state)
 *   particles.clear()                                 removes everything in flight (after a teleport)
 */
import * as THREE from 'three';
import { clamp, clamp01, damp, lerp, rng, smoothstep } from '../core/math.js';
import { PLUME_VERTEX, PLUME_FRAGMENT, FLAKE_VERTEX, FLAKE_FRAGMENT, DRIFT_VERTEX, DRIFT_FRAGMENT } from './shaders.js';

const STRIDE = 16, PATCH = 128, FAR = 3600;
const BASE = new URL('../../assets/fx/', import.meta.url).href;
const PLUME = 0, CLING = 1, SOLID = 2, SHADOW = 3;               // iD.w: kind + 0..0.95 share of sunlight lost inside the plume
const rand = rng(20260), sym = () => rand() * 2 - 1, bell = () => (rand() + rand() + rand()) * 0.6667 - 1;
const F = new THREE.Vector3(), R = new THREE.Vector3(), N = new THREE.Vector3(), P = new THREE.Vector3(), V = new THREE.Vector3(), Q = new THREE.Vector3(), C = new THREE.Color();
const SURF = { piste: 0, mogul: 0, rock: 0 };

/** Emission memory of one skier. */
class Emitter {
  constructor(state) { this.state = state; this.skis = [0, 1].map(() => ({ last: new THREE.Vector3(), on: false, grain: 0, wisp: 0, dust: 0, tail: 0, wave: 0, flow: 0 })); this.breath = 0; this.puff = 0; this.gust = rand() * 100; }
}

export class Particles {
  constructor(ctx) { this.ctx = ctx; this.now = 1; this.emitters = []; this.main = null; this.off = []; this.ready = false; }

  async init() {
    const { ctx } = this, { quality, scene, materials } = ctx, q = quality.particles ?? 1; this.q = q;
    const load = new THREE.TextureLoader(), tex = (n) => load.loadAsync(BASE + n).then((t) => { t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t; }).catch((e) => { console.warn('particles', n, e?.message); const t = new THREE.DataTexture(new Uint8Array([200, 200, 40, 255]), 1, 1); t.needsUpdate = true; return t; });
    [this.mapA, this.mapB] = await Promise.all([tex('snow_a.webp'), tex('snow_b.webp')]);

    this.patch = new Float32Array(PATCH * PATCH); this.patchTex = new THREE.DataTexture(this.patch, PATCH, PATCH, THREE.RedFormat, THREE.FloatType); this.pcx = this.pcz = NaN;
    this.n = Math.round(clamp(3000 * q, 900, 4500)); this.head = 0; this.pending = 0; this.backlog = 0; this.lastDeath = 0;
    this.data = new Float32Array(this.n * STRIDE); for (let i = 0; i < this.n; i++) { this.data[i * STRIDE + 3] = -1e4; this.data[i * STRIDE + 7] = 1; }
    const v3 = () => ({ value: new THREE.Vector3() });
    /** Uniforms shared by the three materials. */
    const U = this.u = { uMapA: { value: this.mapA }, uMapB: { value: this.mapB }, uSnowPatch: { value: this.patchTex }, uPatchC: { value: new THREE.Vector2() }, uNow: { value: 0 }, uNear: { value: 2.3 }, uAir: v3(), uDrift: v3(), uFlakeVel: v3(), uCamVel: v3(),
      uSnowSun: v3(), uSnowAmb: v3(), uSnowBounce: v3(), uSnowSunDir: ctx.u.uSunDir, uShutter: { value: 0.0105 }, uLocalSun: { value: 1 }, uFlat: { value: 0 }, uBody: v3(), uCrystal: { value: 0 }, uSheets: { value: 0 }, uPixel: { value: 0.0015 } };
    this.camVel = U.uCamVel.value; this.camLast = new THREE.Vector3().copy(ctx.camera.position);
    const material = (vertexShader, fragmentShader, key, own = {}) => materials.patch(new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: { ...U, ...own }, transparent: true, depthWrite: false, premultipliedAlpha: true, blending: THREE.NormalBlending, side: THREE.DoubleSide }), { key });
    const mesh = (g, m, order) => { const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.renderOrder = order; o.visible = false; o.castShadow = o.receiveShadow = false; o.name = 'snow'; scene.add(o); return o; };

    const quad = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]);
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(quad, 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = this.n;
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, STRIDE, 1).setUsage(THREE.DynamicDrawUsage);
    ['iA', 'iB', 'iC', 'iD'].forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    this.ranges = [{ start: 0, count: 0 }, { start: 0, count: 0 }];
    this.plume = mesh(g, material(PLUME_VERTEX, PLUME_FRAGMENT, 'snow-plume'), 20);

    // Falling flakes, or ice crystals on a clear cold morning.
    const weather = ctx.env.weather, snowing = weather === 'snow' || (ctx.env.snowfall ?? 0) > 0.01, crystal = !snowing && ctx.env.time === 'morning' && weather === 'clear', r = rng(7), rnd4 = (n) => { const a = new Float32Array(n * 4); for (let i = 0; i < a.length; i++) a[i] = r(); return new THREE.InstancedBufferAttribute(a, 4); };
    if (snowing || crystal) {
      const sheets = snowing ? Math.round(520 * q) : 0, count = snowing ? sheets + Math.round(clamp(4200 * q, 1600, 5200)) : Math.round(520 * Math.max(0.6, q)), h = new THREE.InstancedBufferGeometry();
      h.setAttribute('position', new THREE.BufferAttribute(quad, 3)); h.setIndex([0, 1, 2, 0, 2, 3]); h.setAttribute('iR', rnd4(count)); h.instanceCount = count;
      U.uCrystal.value = crystal ? 1 : 0; U.uSheets.value = this.sheets = sheets; this.flakeCount = count; this.flakes = mesh(h, material(FLAKE_VERTEX, FLAKE_FRAGMENT, 'snow-flake', { uAmount: this.flakeAmount = { value: 1 } }), 22);
    }
    // Snow snaking along the ground.
    const d = new THREE.InstancedBufferGeometry(), seg = 4, dp = [], di = []; for (let i = 0; i <= seg; i++) dp.push(-1 + (2 * i) / seg, -1, 0, -1 + (2 * i) / seg, 1, 0); for (let i = 0; i < seg; i++) { const a = i * 2; di.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    d.setAttribute('position', new THREE.BufferAttribute(new Float32Array(dp), 3)); d.setIndex(di); d.instanceCount = Math.round(clamp(520 * q, 200, 700)); d.setAttribute('iR', rnd4(d.instanceCount));
    this.drift = mesh(d, material(DRIFT_VERTEX, DRIFT_FRAGMENT, 'snow-drift', { uAmount: this.driftAmount = { value: 0 } }), 19);

    this.#findRidges(); this.#light(); this.lightAge = 0;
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
    this.head = (this.head + 1) % this.n; this.pending++; const end = this.now + life; if (end > this.lastDeath) this.lastDeath = end;
  }
  /** Uploads only what was born since the last upload (three empties updateRanges when it has sent them). */
  #flush() {
    if (!this.pending) return; const b = this.buffer, [r0, r1] = this.ranges, n = this.n, todo = (this.backlog = (b.updateRanges.length ? this.backlog : 0) + this.pending); this.pending = 0; b.updateRanges.length = 0;
    if (todo >= n) { r0.start = 0; r0.count = n * STRIDE; b.updateRanges.push(r0); }
    else { const s = (this.head - todo + n) % n, e = s + todo; r0.start = s * STRIDE; r0.count = (Math.min(e, n) - s) * STRIDE; b.updateRanges.push(r0); if (e > n) { r1.start = 0; r1.count = (e - n) * STRIDE; b.updateRanges.push(r1); } }
    b.needsUpdate = true;
  }
  clear() { const d = this.data; for (let i = 0; i < this.n; i++) d[i * STRIDE + 3] = -1e4; this.pending = this.n; this.lastDeath = 0; for (const e of this.emitters) for (const s of e.skis) s.on = false; }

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
    const D = u.uDrift.value; D.addScaledVector(u.uAir.value, dt); u.uFlakeVel.value.copy(u.uAir.value);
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
      const crystal = u.uCrystal.value > 0.5, sheets = Math.round(this.sheets * Math.min(1, fall * 1.2)); u.uSheets.value = sheets;
      g.instanceCount = crystal ? this.flakeCount : sheets + Math.round((this.flakeCount - this.sheets) * Math.min(1, fall * 1.2)); this.flakeAmount.value = crystal ? smoothstep(9, 3, ws) : 1; this.flakes.visible = g.instanceCount > 0;
    }
    // Snow snakes: the ground wind grows with altitude and comes in gusts.
    const blow = ws * (1 + 1.1 * smoothstep(1900, 2700, ctx.focus.y)) * (0.75 + 0.75 * smoothstep(0.1, 0.9, 0.5 + 0.5 * Math.sin(t * 0.23) * Math.sin(t * 0.071 + 1)));
    const dr = this.driftAmount.value = clamp01(smoothstep(3.2, 11, blow) + 0.25 * fall); this.drift.visible = dr > 0.02;
    this.plume.visible = this.lastDeath > this.now; this.#flush();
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

  /** Radiance of a white card in the key light and in the shade (units of docs/ARCHITECTURE.md "Light"). */
  #light() {
    const { env, u } = this.ctx, sun = this.u.uSnowSun.value, amb = this.u.uSnowAmb.value;
    sun.copy(u.uSunColor.value).divideScalar(Math.PI); if (u.uSkyColor) amb.copy(u.uSkyColor.value); else amb.copy(u.uFogColor.value).multiplyScalar(0.5);
    const Y = 0.2126 * sun.x + 0.7152 * sun.y + 0.0722 * sun.z; sun.lerp(V.set(Y, Y, Y), 0.3);                    // colour washes out after many bounces between grains
    // A cloud is lit from every side: the sky above, and the sunny part of the snowfields around and below (same estimate as world/sky.js).
    this.u.uFlat.value = env.weather === 'clear' ? 0 : 1; const lit = env.weather === 'clear' ? Math.max(0.2, env.sunDir.y) * (env.night ? 0.5 : 0.34) : 0; amb.multiplyScalar(0.62 * 1.86).addScaledVector(sun, 0.62 * 0.86 * lit);
    this.u.uSnowBounce.value.copy(sun).multiplyScalar(0.14 * clamp01((env.keyDir ?? env.sunDir).y * 1.6));
  }

  // ---------------------------------------------------------------- skier
  #skier(e, dt, main) {
    const s = e.state, { ctx, q } = this, v = s.speed, now = this.now;
    if (!main) { const far = s.pos.distanceTo(ctx.camera.position); if (far > 160) { e.skis[0].on = e.skis[1].on = false; return; } }
    const scale = q * (main ? 1 : 0.45), pow = clamp01(Math.max(s.surface.powder ?? 0, 0.32 * (ctx.env.snowfall ?? 0))), hard = 1 - pow, rock = s.surface.rock ?? 0;
    const total = Math.max(0.2, (s.skis[0].load ?? 0.5) + (s.skis[1].load ?? 0.5)), g = clamp(s.load ?? 1, 0, 3);
    // Snow clumps let go irregularly: two rates of flicker on the flow.
    e.gust += dt; const flick = 0.72 + 0.38 * Math.sin(e.gust * 47 + 3 * Math.sin(e.gust * 13)) * Math.sin(e.gust * 21) + 0.22 * Math.sin(e.gust * 7.3);
    for (let i = 0; i < 2; i++) {
      const ski = s.skis[i], m = e.skis[i], down = ski.contact && !s.airborne && !(s.crashed && v < 0.5);
      const jump = m.last.distanceToSquared(ski.pos) > (v * dt * 3 + 1.5) ** 2; if (!m.on || jump) m.last.copy(ski.pos); m.on = down;
      if (!down || v < 0.6) { m.last.copy(ski.pos); m.flow = 0; continue; }
      F.set(0, 0, -1).applyQuaternion(ski.quat); R.set(1, 0, 0).applyQuaternion(s.quat); N.copy(s.normal); F.addScaledVector(N, -F.dot(N)).normalize(); R.addScaledVector(N, -R.dot(N)).normalize();
      const side = s.spraySide || 1, along = s.vel.dot(F), lat = s.vel.dot(R) * side, edge = Math.abs(ski.edge), w = clamp((ski.load ?? 0.5) / total, 0, 1) * 2;
      const slip = Math.max(0, lat), attack = slip + 0.19 * Math.abs(along) * Math.sin(Math.min(1.3, edge)) * Math.min(1.6, 0.4 + 0.6 * g);      // speed at which the ski ploughs the snow
      m.flow = damp(m.flow, clamp(Math.max(s.spray * (0.35 + 0.65 * Math.min(1, slip / 4 + edge)), smoothstep(1.2, 9, attack)) * w, 0, 1.6), 22, dt);
      const flow = m.flow * flick * (1 - 0.5 * rock), throwV = 0.9 + attack * lerp(0.92, 0.7, pow), lift = Math.min(6.4, 0.60 + attack * (0.36 + 0.36 * Math.sin(Math.min(1.2, edge))) + pow * 0.8);

      const dark = 0.50 * Math.min(1, flow);

      // 1. Sheet: grains peeled off along the edge, a fan that stays continuous because neighbours leave together.
      m.grain += dt * 620 * scale * flow * Math.min(1, 0.35 + v / 14); let n = Math.min(m.grain | 0, 40); m.grain -= n;
      while (n-- > 0) {
        const a = rand(), u = rand(), h = u * u, at = 0.62 - 1.35 * Math.pow(rand(), 0.8), f = 0.55 + 0.6 * h + 0.18 * bell(), wob = Math.sin(at * 9 + now * 31) * 0.12;
        P.copy(m.last).lerp(ski.pos, a).addScaledVector(F, at).addScaledVector(R, side * 0.04).addScaledVector(N, 0.03);
        V.copy(F).multiplyScalar(along * (0.10 + 0.14 * rand()) * (0.5 + 0.5 * hard)).addScaledVector(R, side * throwV * f * (1 + wob)).addScaledVector(N, lift * (0.18 + 1.05 * h) * (1 + wob) + 0.25 * rand());
        V.x += bell() * 0.35; V.z += bell() * 0.35;
        this.emit(P.x, P.y, P.z, V.x, V.y, V.z, (1 - a) * dt, 0.42 + 0.5 * rand(), 0.10 + 0.10 * rand(), 0.42 + 0.55 * rand() + 0.05 * attack, 1.5 + 2.2 * rand(), 1.0, 8 + ((rand() * 4) | 0), 0.55 + 0.4 * rand(), 0, PLUME + dark * (1 - h) * (0.6 + 0.4 * rand()));
      }
      // 2. Fine snow carried in the sheet, torn into veils.
      m.wisp += dt * (190 + 30 * pow) * scale * flow; n = Math.min(m.wisp | 0, 16); m.wisp -= n;
      while (n-- > 0) {
        const a = rand(), h = Math.pow(rand(), 1.6), at = 0.5 - 1.2 * rand();
        P.copy(m.last).lerp(ski.pos, a).addScaledVector(F, at).addScaledVector(R, side * 0.08).addScaledVector(N, 0.06);
        V.copy(F).multiplyScalar(along * (0.12 + 0.18 * rand())).addScaledVector(R, side * throwV * (0.45 + 0.55 * h)).addScaledVector(N, lift * (0.15 + 0.95 * h));
        this.emit(P.x, P.y, P.z, V.x + sym() * 0.3, V.y, V.z + sym() * 0.3, (1 - a) * dt, 0.6 + 0.8 * rand(), 0.16, (0.7 + 0.8 * rand()) * (1 + 0.5 * pow + 0.05 * attack), 2.4 + 2.6 * rand(), 0.8, (rand() < pow * 0.6 ? 0 : 4) + ((rand() * 4) | 0), (0.22 + 0.22 * rand()) * (0.8 + 0.1 * pow), sym() * 0.7, PLUME + dark * (1 - 0.8 * h));
      }
      // 3. Dust that hangs behind and glitters.
      m.dust += dt * 46 * scale * flow * Math.min(1, v / 8); n = Math.min(m.dust | 0, 5); m.dust -= n;
      while (n-- > 0) {
        const a = rand(); P.copy(m.last).lerp(ski.pos, a).addScaledVector(F, -0.5 * rand()).addScaledVector(R, side * 0.3 * rand()).addScaledVector(N, 0.15);
        V.copy(F).multiplyScalar(along * 0.2).addScaledVector(R, side * throwV * 0.8 * rand()).addScaledVector(N, lift * (0.35 + 0.5 * rand()));
        this.emit(P.x, P.y, P.z, V.x, V.y, V.z, (1 - a) * dt, 1.4 + 1.6 * rand(), 0.35, 1.7 + 1.5 * rand() + pow, 7 + 9 * rand(), 0, rand() < 0.3 ? 14 : 4 + ((rand() * 4) | 0), 0.10 + 0.10 * rand(), sym() * 0.4, PLUME + dark * 0.4 * rand());
        this.emit(P.x, P.y, P.z, V.x * 1.2, V.y, V.z * 1.2, (1 - a) * dt, 0.75 + 0.5 * rand(), 0.6, 2.0 + rand() + 0.08 * attack, 3, 0, rand() < 0.5 ? 14 : 4 + ((rand() * 4) | 0), 0.24 * Math.min(1, flow), 0, SHADOW);
      }
      // 4. Lumps broken off the surface when the ski is thrown sideways.
      if (flow > 0.3 && rand() < dt * 60 * scale * (flow - 0.35) * (0.4 + slip * 0.12)) {
        P.copy(ski.pos).addScaledVector(F, 0.4 * sym()).addScaledVector(N, 0.05); V.copy(F).multiplyScalar(along * 0.35).addScaledVector(R, side * throwV * (0.5 + 0.6 * rand())).addScaledVector(N, lift * (0.5 + 0.7 * rand()));
        this.emit(P.x, P.y, P.z, V.x, V.y, V.z, 0, 0.9, 0.035 + 0.07 * rand() * rand(), 0.1, 0.35, 0, 12 + ((rand() * 2) | 0), 0.95, sym() * 9, SOLID);
      }
      // 5. Powder: bow wave on both sides of the ski, thrown high at the bottom of a turn, and a rooster tail behind.
      if (pow > 0.04 && v > 2) {
        const press = pow * smoothstep(2, 13, v) * (0.45 + 0.4 * g) * w * 0.8; m.wave += dt * 150 * scale * press; n = Math.min(m.wave | 0, 12); m.wave -= n;
        while (n-- > 0) {
          const a = rand(), lr = rand() < 0.5 + 0.4 * flow * side ? 1 : -1, h = Math.pow(rand(), 1.4), rise = (1.1 + 0.15 * v) * (0.7 + 0.4 * g);
          P.copy(m.last).lerp(ski.pos, a).addScaledVector(F, 0.75 - 0.5 * rand()).addScaledVector(R, lr * 0.1).addScaledVector(N, 0.12);
          V.copy(F).multiplyScalar(along * (0.30 + 0.32 * rand())).addScaledVector(R, lr * (0.5 + 0.10 * v) * (0.5 + rand())).addScaledVector(N, rise * (0.35 + h));
          const fine = rand(); if (fine < 0.45) this.emit(P.x, P.y, P.z, V.x, V.y, V.z, (1 - a) * dt, 0.6 + 0.5 * rand(), 0.16, 0.8 + 0.6 * rand(), 2 + 2 * rand(), 0.8, 8 + ((rand() * 4) | 0), 0.8, 0, PLUME);
          else this.emit(P.x, P.y, P.z, V.x, V.y, V.z, (1 - a) * dt, 0.7 + 0.9 * rand(), 0.22, (1.0 + 0.9 * rand()) * (0.8 + 0.35 * g), 2.6 + 2.4 * rand(), 0, (fine < 0.72 ? 0 : 4) + ((rand() * 4) | 0), (0.24 + 0.24 * rand()) * Math.min(1.2, press + 0.25), sym(), PLUME + 0.36 * (1 - h) * Math.min(1, press + 0.3));
        }
      }
      // 6. Contrail lifted from the surface by the tails.
      m.tail += dt * scale * (v > 5 ? Math.min(56, v * 2.2) * (0.35 + 0.9 * pow + 0.25 * flow) : 0); n = Math.min(m.tail | 0, 4); m.tail -= n;
      while (n-- > 0) {
        const a = rand(); P.copy(m.last).lerp(ski.pos, a).addScaledVector(F, -0.85).addScaledVector(R, sym() * 0.06).addScaledVector(N, 0.05);
        V.copy(F).multiplyScalar(along * (0.18 + 0.2 * rand())).addScaledVector(R, sym() * 0.5).addScaledVector(N, 0.35 + rand() * (0.5 + 2.2 * pow));
        this.emit(P.x, P.y, P.z, V.x, V.y, V.z, (1 - a) * dt, (0.5 + 0.8 * rand()) * (1 + pow), 0.10 + 0.1 * pow, (0.4 + 0.5 * rand()) * (1 + 1.4 * pow), 5 + 5 * rand(), 0, (pow > 0.3 && rand() < 0.4 ? 0 : 4) + ((rand() * 4) | 0), (0.11 + 0.08 * rand()) * (0.75 + 1.1 * pow), sym() * 0.8, PLUME);
      }
      m.last.copy(ski.pos);
    }
    // Sliding body after a fall keeps ploughing the snow.
    if (s.crashed && v > 1.5) { e.puff += dt * 60 * scale * Math.min(1, v / 9); while (e.puff > 1) { e.puff--; this.#cloud(s.pos, s.normal, s.vel, 0.55, 0.2 + rand() * 0.4, 1, rand() < 0.35); } }
    if (main) this.#breath(e, dt, s, g);
  }

  #breath(e, dt, s, g) {
    if (s.speed > 15 || s.crashed) return; const effort = clamp01(s.speed / 14 + (g - 1) * 0.6); e.breath += dt / lerp(3.4, 1.7, effort); if (e.breath >= 1) e.breath -= 1;
    if (e.breath > 0.34 || rand() > dt * 34) return;                                // exhaling
    F.set(0, 0, -1).applyQuaternion(s.quat); R.set(1, 0, 0).applyQuaternion(s.quat); const high = 1.63 - 0.5 * s.tuck - 0.22 * s.flex;
    P.copy(s.pos).addScaledVector(s.normal, high).addScaledVector(F, 0.16 + 0.38 * s.tuck).addScaledVector(R, Math.sin(s.lean) * high * 0.9);
    V.copy(s.vel).multiplyScalar(0.96).addScaledVector(F, 1.3); this.emit(P.x, P.y, P.z, V.x + sym() * 0.12, V.y - 0.25, V.z + sym() * 0.12, 0, 0.7 + 0.8 * rand(), 0.05, 0.42 + 0.3 * rand(), 11, 0, 14, 0.24 * (1 - s.speed / 16), sym() * 0.6, PLUME);
  }

  // ---------------------------------------------------------------- bursts
  /** One piece of an expanding cloud over the ground plane with normal n; push = velocity shared by the snow. */
  #cloud(pos, n, push, carry, r, k, solid) {
    const a = rand() * 6.2832, up = Math.pow(rand(), 0.7), out = Math.sqrt(1 - up * up * 0.6), c = Math.cos(a), sn = Math.sin(a), v = (1.4 + 3.4 * rand()) * k;
    const x = pos.x + c * r, z = pos.z + sn * r, y = pos.y + 0.08 - (n.x * c + n.z * sn) * r / Math.max(0.3, n.y);
    const vx = push.x * carry * (0.6 + 0.6 * rand()) + c * out * v, vz = push.z * carry * (0.6 + 0.6 * rand()) + sn * out * v, vy = push.y * carry * 0.6 + up * v * 0.95 + 0.4 - (n.x * c + n.z * sn) * v * 0.5;
    if (solid) this.emit(x, y, z, vx * 1.1, vy * 1.25, vz * 1.1, 0, 0.9 + 0.5 * rand(), 0.05 + 0.10 * rand() * rand(), 0.1, 0.3, 0, 12 + ((rand() * 2) | 0), 0.95, sym() * 10, SOLID);
    else if (rand() < 0.38) this.emit(x, y, z, vx * 1.2, vy * 1.2, vz * 1.2, 0, 0.5 + 0.5 * rand(), 0.2, 1.0 + 0.7 * rand(), 1.8 + 2 * rand(), 0.9, 8 + ((rand() * 4) | 0), 0.85, 0, PLUME);
    else {
      this.emit(x, y, z, vx, vy, vz, 0, 0.9 + 1.3 * rand(), 0.35 + 0.25 * rand(), (1.3 + 1.3 * rand()) * (0.7 + 0.45 * k), 2.6 + 3 * rand(), 0, (rand() < 0.62 ? 0 : 4) + ((rand() * 4) | 0), 0.30 + 0.28 * rand(), sym() * 0.9, PLUME + 0.6 * (1 - up));
      if (rand() < 0.12) this.emit(x, y, z, vx, vy, vz, 0, 0.8 + 0.8 * rand(), 0.7, 2.4 + 1.4 * k, 3, 0, 14, 0.36, 0, SHADOW);
    }
  }

  burst(pos, kind = 'puff', strength = 1, dir = null) {
    if (!this.ready) return; const q = Math.max(0.4, this.q), st = clamp(strength, 0, 4); this.ctx.map.normal(pos.x, pos.z, N, 0.6); Q.copy(dir ?? V.set(0, 0, 0));
    const many = (n, r, k, carry, lumps = 0.12) => { for (let i = Math.round(n * q * Math.min(1.6, 0.35 + st * 0.65)); i > 0; i--) this.#cloud(pos, N, Q, carry, rand() * r, k * (0.6 + 0.4 * st), rand() < lumps); };
    switch (kind) {
      case 'land': many(60, 0.7, 1.0, 0.5); break;
      case 'crash': many(110, 0.8, 1.25, 0.55, 0.2); break;
      case 'hockey': many(90, 0.8, 1.1, 0.8, 0.1); break;
      case 'powder': many(80, 0.9, 1.2, 0.45, 0.02); break;
      case 'pole': many(6, 0.05, 0.42, 0.05, 0.25); break;
      case 'gate': for (let i = Math.round(12 * q); i > 0; i--) this.emit(pos.x + sym() * 0.06, pos.y + rand() * 1.5, pos.z + sym() * 0.06, Q.x * 0.4 + sym() * 1.4, Q.y * 0.3 + rand() * 0.8, Q.z * 0.4 + sym() * 1.4, 0, 0.4 + 0.5 * rand(), 0.08, 0.45, 3, 0.6, (rand() < 0.6 ? 8 : 4) + ((rand() * 4) | 0), 0.6, sym(), PLUME); break;
      case 'tree': for (let i = Math.round(46 * q); i > 0; i--) { const h = rand(); this.emit(pos.x + sym() * (1.5 - h), pos.y + 1 + h * 4, pos.z + sym() * (1.5 - h), sym() * 0.5, -0.4 * rand(), sym() * 0.5, 0, 1.4 + 1.6 * rand(), 0.4, 1.5 + rand(), 4 + 4 * rand(), 0, (rand() < 0.35 ? 8 : 4) + ((rand() * 4) | 0), 0.4, sym() * 0.4, PLUME); } break;
      case 'cloud': case 'avalanche': {                                              // one lobe of a large powder front; call it repeatedly along the front
        const big = kind === 'cloud' ? 1 : 2.6; for (let i = Math.round(5 * q * Math.max(0.5, st)); i > 0; i--) { const s = big * (2.2 + 2.6 * rand());
          this.emit(pos.x + sym() * s * 0.6, pos.y + s * 0.25 * rand(), pos.z + sym() * s * 0.6, Q.x * (0.55 + 0.5 * rand()) + sym() * 2 * big, Q.y * 0.5 + (0.6 + 2.0 * rand()) * big, Q.z * (0.55 + 0.5 * rand()) + sym() * 2 * big, 0, 2.2 + 2.2 * rand(), s * 0.55, s * 1.9, 0.9 + 0.9 * rand(), 0, (rand() * 4) | 0, 0.75 + 0.2 * rand(), sym() * 0.35, PLUME + 0.55 * rand()); }
        break;
      }
      default: many(22, 0.25, 0.7, 0.2, 0.05);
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
      this.emit(p.x + sym() * 10, p.y + 0.5, p.z + sym() * 10, air.x * 1.2 + sym() * 2, 1 + 2 * rand(), air.z * 1.2 + sym() * 2, 0, 3.5 + 2.5 * rand(), 4, 14 + 14 * rand(), 5, 0.35, 4 + ((rand() * 4) | 0), 0.10, sym() * 0.12, PLUME);
    }
  }

  dispose() {
    for (const f of this.off) f(); this.off.length = 0; this.ready = false; this.emitters.length = 0; this.main = null;
    for (const m of [this.plume, this.flakes, this.drift]) if (m) { this.ctx.scene.remove(m); m.geometry.dispose(); m.material.dispose(); }
    this.plume = this.flakes = this.drift = null; this.mapA?.dispose(); this.mapB?.dispose(); this.patchTex?.dispose();
  }
}
