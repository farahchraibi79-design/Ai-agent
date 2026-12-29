/**
 * Marks in the snow. Every piece of track (a segment per ski, landings, falls, pole plants, tracks of earlier skiers) is kept in a
 * ring buffer and stamped into two wrap-around height maps that follow the skier: 3 cm texels close by, 37 cm for the long view
 * back up the slope. When a map slides, only the strip that enters is wiped and repainted from the history.
 *
 * API: addSegment(a, b, width, depth, side, opt) · addMark(x, z, radius, depth) · clear()
 */
import * as THREE from 'three';
import { clamp, clamp01, rng, smoothstep } from '../core/math.js';
import { smooth } from './terrain/pisteframe.js';
import { STAMP_FRAGMENT, STAMP_VERTEX } from './terrain/track.glsl.js';

const FLOATS = 16, CAP = 1 << 15, FIXED = 40000, CELL = 8, BATCH = 3000;
const F = new THREE.Vector3(), key = (i, j) => (i + 8192) * 16384 + (j + 8192);

/** One wrap-around map: size texels of `texel` metres, sliding by whole chunks (1/16 of the window). */
class TrackMap {
  constructor(size, texel, uTex, uWin, coarse) {
    this.size = size; this.span = size * texel; this.chunk = this.span / 16; this.uTex = uTex; this.uWin = uWin; this.coarse = coarse; this.cx = this.cz = null; this.pending = [];
    this.target = new THREE.WebGLRenderTarget(size, size, { format: THREE.RGFormat, type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, anisotropy: 4 });
    uTex.value = this.target.texture; uWin.value.set(1e7, 1e7, 1 / this.span, texel);
  }
  contains(x, z, m) { return this.cx !== null && Math.abs(x - this.cx) < this.span / 2 + m && Math.abs(z - this.cz) < this.span / 2 + m; }
  dispose() { this.target.dispose(); this.uTex.value = null; this.uWin.value.set(1e7, 1e7, 1, 1); }
}

export class Tracks {
  constructor(ctx) { this.ctx = ctx; }

  async init() {
    const { quality, terrain, bus, map } = this.ctx, U = terrain.trackUniforms, S = quality.tracks ?? 2048;
    this.near = new TrackMap(S, S >= 2048 ? 1 / 32 : 3 / 64, U.tTrack0, U.uTrack0, S >= 2048 ? 0.038 : 0.054); this.far = new TrackMap(1024, 0.375, U.tTrack1, U.uTrack1, 0.24); this.maps = [this.near, this.far];
    this.data = new Float32Array((FIXED + CAP) * FLOATS); this.count = 0; this.fixed = 0; this.grid = new Map();
    // Stamping scene: instanced quads, four copies each (see track.glsl.js).
    const g = new THREE.InstancedBufferGeometry(), P = [], I = []; for (let c = 0; c < 4; c++) { for (const [x, y] of [[-1, 0], [1, 0], [-1, 1], [1, 1]]) P.push(x, y, c); const o = c * 4; I.push(o, o + 1, o + 2, o + 2, o + 1, o + 3); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); this.buffer = new THREE.InstancedInterleavedBuffer(new Float32Array(BATCH * FLOATS), FLOATS, 1); this.buffer.setUsage(THREE.DynamicDrawUsage);
    ['iEnds', 'iNormals', 'iShape', 'iKind'].forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4))); g.instanceCount = 0; this.geometry = g;
    this.material = new THREE.ShaderMaterial({ vertexShader: STAMP_VERTEX, fragmentShader: STAMP_FRAGMENT, uniforms: { uWin: { value: new THREE.Vector4() }, uCoarse: { value: 0 }, uTexel: { value: 0 } }, side: THREE.DoubleSide, depthTest: false, depthWrite: false, transparent: true,
      blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor });
    this.scene = new THREE.Scene(); const m = new THREE.Mesh(g, this.material); m.frustumCulled = false; this.scene.add(m); this.camera = new THREE.OrthographicCamera();
    this.pens = [0, 1].map(() => ({ on: false, p: new THREE.Vector3(), n: [0, 0], w: 0, d: 0 })); this.body = { on: false, x: 0, z: 0 }; this.surface = {};
    this.#others(map); this.fixed = this.count;
    this.off = [bus.on('land', (e) => this.#landing(e)), bus.on('pole', (e) => this.#pole(e)), bus.on('run:start', (e) => this.#course(e?.course))];
    const scene = this.ctx.scene, previous = scene.onBeforeRender; this.previous = previous; scene.onBeforeRender = (...a) => { previous.apply(scene, a); if (a[2] === this.ctx.camera) this.flush(a[0]); };
  }

  // ---- Recording

  /** a, b: Vector3 previous/current contact; width metres (skidding widens it); depth 0..1; side -1|1 where snow piles up (+ = right of travel).
   *  opt: { skid 0..1, powder 0..1, metres: depth in metres instead of `depth` }. Without opt the snow under b decides. */
  addSegment(a, b, width, depth, side, opt = {}) {
    const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz); if (l < 0.02 || l > 6) return; const nx = -dz / l, nz = dx / l;
    const powder = opt.powder ?? this.#powder(b.x, b.z), skid = opt.skid ?? clamp01((width - 0.1) / 0.4), hw = Math.max(width / 2, 0.028 + 0.09 * powder), d = opt.metres ?? depth * (0.028 + 0.17 * powder);
    this.#push(a.x, a.z, b.x, b.z, nx, nz, nx, nz, hw, hw, d, d, side || 1, skid * (1 - powder), powder, 0);
  }
  /** Round hollow with a crumbly rim. */
  addMark(x, z, radius, metres) { this.#push(x, z, x, z, 1, 0, 1, 0, radius, radius, metres, metres, (x * 7.3) % 9, 0, 0, 1); }

  #powder(x, z) { const s = this.ctx.map.surface(x, z, this.surface); return clamp01(1 - s.piste * 1.1) * (1 - 0.7 * s.rock); }
  #push(...v) {
    const live = this.count >= this.fixed && this.fixed > 0, n = live ? this.fixed + ((this.count - this.fixed) % CAP) : this.count, o = n * FLOATS, d = this.data; if (!live && n >= FIXED) return;
    if (live && this.count - this.fixed >= CAP) this.#unlink(n);                      // the oldest track of the session makes room
    for (let i = 0; i < FLOATS; i++) d[o + i] = v[i]; this.count++;
    const k = key(Math.floor((v[0] + v[2]) / 2 / CELL), Math.floor((v[1] + v[3]) / 2 / CELL)); (this.grid.get(k) ?? this.grid.set(k, []).get(k)).push(n);
    for (const m of this.maps) if (m.contains(v[0], v[1], 2)) m.pending.push(n);
  }
  #unlink(n) { const d = this.data, o = n * FLOATS, a = this.grid.get(key(Math.floor((d[o] + d[o + 2]) / 2 / CELL), Math.floor((d[o + 1] + d[o + 3]) / 2 / CELL))), i = a?.indexOf(n) ?? -1; if (i >= 0) a.splice(i, 1); }

  update(dt, s) {
    if (!s) return; const moved = this.last ? Math.hypot(s.pos.x - this.last.x, s.pos.z - this.last.z) : 1e9; if (moved > 8) { for (const p of this.pens) p.on = false; this.body.on = false; } (this.last ??= new THREE.Vector3()).copy(s.pos);
    const v = Math.hypot(s.vel.x, s.vel.z), powder = Math.max(s.surface?.powder ?? 0, 0.85 * this.#powder(s.pos.x, s.pos.z));
    // The ski that is ahead draws first, so that where the two marks overlap the same one always ends on top.
    const A = s.skis[0].pos, B = s.skis[1].pos, lead = ((B.x - A.x) * s.vel.x + (B.z - A.z) * s.vel.z) / Math.max(v, 0.1), first = (this.first = lead > 0.09 ? 1 : lead < -0.09 ? 0 : this.first ?? 0), step = clamp(v * 0.02, 0.1, 0.45); this.odo = (this.odo ?? 0) + v * dt; const go = this.odo >= step; if (go) this.odo = 0;
    for (let q = 0; q < 2; q++) {
      const i = q ^ first, k = s.skis[i], pen = this.pens[i]; if (!k.contact || s.airborne || s.crashed || v < 0.25) { this.#lift(pen); continue; }
      // The mark is left by the tail half of the ski, so untouched snow stays in front of the boots.
      F.set(0, 0, 1).applyQuaternion(k.quat); const lag = 0.55 * (1 - Math.min(1, Math.abs(s.skid))), x = k.pos.x + F.x * lag, z = k.pos.z + F.z * lag;
      const dx = x - pen.p.x, dz = z - pen.p.z, l = Math.hypot(dx, dz); if (pen.on && !go) continue;      // both skis advance together, or their overlap would alternate
      const ux = s.vel.x / v, uz = s.vel.z / v, sin = Math.abs(F.x * uz - F.z * ux), edge = Math.abs(k.edge ?? s.edge), load = clamp(k.load * 2 || 1, 0.25, 2.2), skid = smoothstep(0.05, 0.3, sin), P = clamp01(powder);
      const w = (0.032 + 0.028 * Math.cos(edge) + 0.80 * sin) * (1 - P) + (0.085 + 0.75 * sin) * P, d = ((0.007 + 0.030 * Math.min(1, edge)) * (1 - skid) + (0.012 + 0.02 * s.brake) * skid) * Math.sqrt(load) * (1 - P) + (0.11 + 0.07 * Math.min(1.5, load)) * P;
      const side = (s.edge || s.skid) ? (s.edge > 0 ? -1 : 1) : i ? 1 : -1, nx = -uz, nz = ux;
      if (pen.on && l < 6) this.#push(pen.p.x, pen.p.z, x, z, pen.n[0], pen.n[1], nx, nz, pen.w, w, pen.d, d, P > 0.5 && Math.abs(s.edge) < 0.12 ? (i ? 1 : -1) : side, skid * (1 - P), P, 0);
      pen.on = true; pen.p.set(x, 0, z); pen.n[0] = nx; pen.n[1] = nz; pen.w = w; pen.d = d;
    }
    // A fallen skier ploughs a furrow.
    if (s.crashed && !s.airborne && v > 0.6) { const b = this.body, l = Math.hypot(s.pos.x - b.x, s.pos.z - b.z); if (b.on && l > 0.3 && l < 5) this.#push(b.x, b.z, s.pos.x, s.pos.z, -s.vel.z / v, s.vel.x / v, -s.vel.z / v, s.vel.x / v, 0.3, 0.3, 0.04 + 0.1 * powder, 0.04 + 0.1 * powder, l > 0.5 ? 1 : -1, 0.6 * (1 - powder), powder, 0); if (!b.on || l > 0.3) { b.on = true; b.x = s.pos.x; b.z = s.pos.z; } } else this.body.on = false;
  }
  #lift(pen) { pen.on = false; pen.d = 0; pen.w = 0.03; }
  #landing({ impact = 3 } = {}) { const s = this.ctx.player; if (!s) return; const p = this.#powder(s.pos.x, s.pos.z), k = clamp01(impact / 9); for (const q of s.skis) this.addMark(q.pos.x, q.pos.z, 0.22 + 0.35 * k * (0.4 + p), (0.03 + 0.16 * p) * (0.4 + k)); }
  #pole({ side = 1 } = {}) { const s = this.ctx.player; if (!s || s.airborne) return; const c = Math.cos(s.heading), n = Math.sin(s.heading); this.addMark(s.pos.x + c * side * 0.55 + n * 0.5, s.pos.z + n * side * 0.55 - c * 0.5, 0.045, 0.05); }

  // ---- Skiers who were here before

  #others(map) {
    const r = rng(map.id.length * 7919 + 17), line = (pts, off, amp, wave, phase, gain, stop) => {
      const cut = (0.013 + 0.012 * r()) * gain; let s = 0, q = null; for (let i = 0; i < pts.length - 1; i++) {
        const [ax, az, w] = pts[i], dx = pts[i + 1][0] - ax, dz = pts[i + 1][1] - az, l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l; s += l;
        const a = (s / wave) * 6.283 + phase + Math.sin(s * 0.013 + phase) * 1.4, y = clamp(off * w, -w, w) + amp * Math.sin(a), turn = Math.cos(a), x = ax + nx * y, z = az + nz * y;
        if (q && !stop(x, z)) { const ex = x - q[0], ez = z - q[1], el = Math.hypot(ex, ez) || 1, mx = -ez / el, mz = ex / el, P = this.#powder(x, z), sk = smoothstep(0.72, 0.1, Math.abs(turn)) * 0.5 * (1 - P) * gain, hw = 0.032 + 0.05 * P + 0.05 * sk, d = cut + 0.13 * P; if (el < 6) this.#push(q[0], q[1], x, z, q[2], q[3], mx, mz, q[4], hw, q[5], d, Math.sin(a) > 0 ? 1 : -1, sk, P, 2); q = [x, z, mx, mz, hw, d]; } else q = [x, z, nx, nz, 0.03, 0];
      } };
    const pistes = map.json.pistes ?? [], total = pistes.reduce((n, p) => n + p.points.length, 0) || 1, S = {}, wall = (x, z) => map.surface(x, z, S).rock > 0.3 || map.nearWeight(x, z) < 1;
    for (const p of pistes) {
      const pts = smooth(p.points, 1.5), share = Math.max(2, Math.round((FIXED * 0.72 * p.points.length / total) / pts.length));
      for (let n = 0; n < Math.min(9, share); n++) { const wave = 17 + r() * 38, tight = (wave * wave) / 330; line(pts, (r() - 0.5) * 0.62, tight * (0.35 + 0.65 * r()), wave, r() * 6.28, 0.5 + 0.5 * r(), wall); }
      for (let n = 0; n < 2; n++) { const side = n ? 1 : -1, from = Math.floor(r() * pts.length * 0.5), part = pts.slice(from, from + Math.floor(100 + r() * 220)); line(part, side * (0.68 + 0.22 * r()), 0.9 + r() * 0.8, 15 + r() * 6, r() * 6.28, 1, wall); }   // powder beside the run
    }
  }
  /** Racing line worn by the field: from gate to gate, close to the turning pole. */
  #course(course) {
    const c = typeof course === 'string' ? this.ctx.map.json.courses.find((k) => k.id === course) : course; if (!c?.gates?.length || this.course === c.id) return; this.course = c.id; const D = Math.PI / 180, r = rng(5);
    const base = c.gates.map((g) => { const a = g.heading * D, off = (g.turn ?? 1) * (g.width / 2 - 0.75); return [g.x + Math.cos(a) * off, g.z + Math.sin(a) * off, g.turn ?? 1]; }), pts = smooth([[c.start[0], c.start[1], 0], ...base, [c.finish[0], c.finish[1], 0]], 1.6);
    // How hard the line turns at each point, smoothed so that the rut deepens and dies out gradually.
    const m = pts.length, bend = new Float32Array(m), side = new Float32Array(m); for (let i = 1; i < m - 1; i++) { const [ax, az] = pts[i - 1], [bx, bz] = pts[i], [cx, cz] = pts[i + 1], l = Math.hypot(cx - ax, cz - az) || 1, k = ((bx - ax) * (cz - bz) - (bz - az) * (cx - bx)) / l; bend[i] = Math.min(1, Math.abs(k) / 0.12); side[i] = k > 0 ? -1 : 1; }
    const soft = bend.map((_, i) => { let a = 0, w = 0; for (let q = -6; q <= 6; q++) { const b = bend[i + q]; if (b === undefined) continue; const g = 7 - Math.abs(q); a += b * g; w += g; } return a / w; });
    for (let n = 0; n < 3; n++) { const o = (n - 1) * 0.42 + (r() - 0.5) * 0.25; let q = null; for (let i = 1; i < m - 1; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i], [cx, cz] = pts[i + 1], l = Math.hypot(cx - ax, cz - az) || 1, nx = -(cz - az) / l, nz = (cx - ax) / l, b = soft[i], w = 0.2 + 0.5 * b, d = 0.004 + 0.042 * b * (1 - 0.25 * n), e = [bx + nx * o, bz + nz * o, nx, nz, w, d];
      if (q && l < 9) this.#push(q[0], q[1], e[0], e[1], q[2], q[3], nx, nz, q[4], w, q[5], d, side[i], 0.9, 0, 0); q = e; } }
  }

  // ---- Painting

  /** Called just before the scene is drawn. */
  flush(renderer) {
    const { focus } = this.ctx; this.tick = (this.tick ?? 0) + 1; for (const m of this.maps) {
      const c = m.chunk, cx = Math.round(focus.x / c) * c, cz = Math.round(focus.z / c) * c, h = m.span / 2, jobs = [];
      if (m.cx === null || Math.abs(cx - m.cx) >= m.span / 2 || Math.abs(cz - m.cz) >= m.span / 2) { m.pending.length = 0; jobs.push([cx - h, cz - h, cx + h, cz + h]); }
      else if (cx !== m.cx || cz !== m.cz) {
        if (cx > m.cx) jobs.push([m.cx + h, cz - h, cx + h, cz + h]); if (cx < m.cx) jobs.push([cx - h, cz - h, m.cx - h, cz + h]);
        if (cz > m.cz) jobs.push([cx - h, m.cz + h, cx + h, cz + h]); if (cz < m.cz) jobs.push([cx - h, cz - h, cx + h, m.cz - h]);
      }
      m.cx = cx; m.cz = cz; if (!jobs.length && (!m.pending.length || (m === this.far && this.tick % 8))) continue;      // the long view can wait a few frames
      const list = []; for (const [x0, z0, x1, z1] of jobs) { // wiped, then repainted with everything that overlaps
        list.push([x0, z0, x1, z1]); for (let j = Math.floor(z0 / CELL); j <= Math.floor((z1 - 0.01) / CELL); j++) for (let i = Math.floor(x0 / CELL); i <= Math.floor((x1 - 0.01) / CELL); i++) { const a = this.grid.get(key(i, j)); if (a) for (const n of a) list.push(n); }
      }
      const rects = list.filter((q) => typeof q !== 'number'), ids = list.filter((q) => typeof q === 'number').concat(m.pending); m.pending = []; this.#paint(renderer, m, rects, ids);
    }
    for (const m of this.maps) m.uWin.value.set(focus.x, focus.z, 1 / m.span, m.span / m.size);      // the painted window reaches at least 0.468 of its span around the skier
  }
  #paint(renderer, m, rects, ids) {
    const prev = renderer.getRenderTarget(), auto = renderer.autoClear, tone = renderer.toneMapping, U = this.material.uniforms, A = this.buffer.array, total = rects.length + ids.length; U.uWin.value.set(0, 0, m.span, 0); U.uCoarse.value = m.coarse; U.uTexel.value = m.span / m.size; renderer.autoClear = false; renderer.toneMapping = THREE.NoToneMapping;
    renderer.setRenderTarget(m.target);
    for (let at = 0; at < total; at += BATCH) {
      const n = Math.min(BATCH, total - at); m.target.texture.generateMipmaps = at + n >= total;
      for (let i = 0; i < n; i++) { const o = i * FLOATS, k = at + i; if (k < rects.length) { A.fill(0, o, o + FLOATS); A.set(rects[k], o); A[o + 15] = -1; } else { const s = ids[k - rects.length] * FLOATS; for (let q = 0; q < FLOATS; q++) A[o + q] = this.data[s + q]; } }
      this.buffer.clearUpdateRanges(); this.buffer.addUpdateRange(0, n * FLOATS); this.buffer.needsUpdate = true; this.geometry.instanceCount = n; renderer.render(this.scene, this.camera);
    }
    renderer.setRenderTarget(prev); renderer.autoClear = auto; renderer.toneMapping = tone;
  }
  /** Fresh snow: forgets the tracks of the session (earlier skiers stay). */
  clear() { for (let n = this.fixed; n < Math.min(this.count, this.fixed + CAP); n++) this.#unlink(n); this.count = this.fixed; for (const m of this.maps) { m.cx = null; m.pending.length = 0; } this.course = null; }

  dispose() { if (this.previous) this.ctx.scene.onBeforeRender = this.previous; for (const f of this.off ?? []) f?.(); for (const m of this.maps ?? []) m.dispose(); this.geometry?.dispose(); this.material?.dispose(); this.grid = null; this.data = null; this.maps = []; }
}
