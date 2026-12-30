/**
 * Marks in the snow. Every piece of track (a segment per ski, landings, falls, pole plants, tracks of earlier skiers) is kept in a
 * ring buffer and stamped into two wrap-around height maps that follow the skier: 3 cm texels close by, 37 cm for the long view
 * back up the slope. When a map slides, only the strip that enters is wiped and repainted from the history.
 *
 * API: addSegment(a, b, width, depth, side, opt) · addMark(x, z, radius, depth) · clear()
 */
import * as THREE from 'three';
import { clamp, clamp01, lerp as mix, rng, smoothstep } from '../core/math.js';
import { smooth } from './terrain/pisteframe.js';
import { OLD_TRACKS } from '../core/mountain.js';
import { FLOATS, oldTracks } from './terrain/oldtracks.js';
import { STAMP_FRAGMENT, STAMP_VERTEX } from './terrain/track.glsl.js';

const FIXED = OLD_TRACKS, CAP = 1 << 15, CELL = 8, BATCH = 3000;
/** Share of the earlier skiers who have been here by now: the machines have just gone in the morning and before the night, fresh snow fills the tracks. */
const CROWD = { morning: 0.45, noon: 0.8, night: 0.4 }, crowd = (env) => Math.min(CROWD[env?.time] ?? 1, env?.weather === 'snow' ? 0.4 : 1);
// Pens of a skier: left ski, right ski, both together in a skid.
const F = new THREE.Vector3(), pens = () => Object.assign([0, 1, 2].map(() => ({ on: false, x: 0, z: 0, nx: 0, nz: 0, w: 0, d: 0, side: 1, skid: 0, powder: 0, seen: 0, off: 0 })), { odo: 0, first: 0, last: null }), key = (i, j) => (i + 8192) * 16384 + (j + 8192);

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
  constructor(ctx) { this.ctx = ctx; /** Frames between two paintings of the near map; core/governor may slow it down. */ this.pace = 2; }

  async init() {
    const { quality, terrain, bus, load } = this.ctx, U = terrain.trackUniforms, S = quality.tracks ?? 2048;
    this.near = new TrackMap(S, S >= 2048 ? 1 / 32 : 3 / 64, U.tTrack0, U.uTrack0, S >= 2048 ? 0.038 : 0.054); this.far = new TrackMap(1024, 0.375, U.tTrack1, U.uTrack1, 0.24); this.maps = [this.near, this.far];
    this.data = new Float32Array((FIXED + CAP) * FLOATS); this.count = 0; this.fixed = 0; this.grid = new Map();
    // Stamping scene: instanced quads, four copies each (see track.glsl.js).
    const g = new THREE.InstancedBufferGeometry(), P = [], I = []; for (let c = 0; c < 4; c++) { for (const [x, y] of [[-1, 0], [1, 0], [-1, 1], [1, 1]]) P.push(x, y, c); const o = c * 4; I.push(o, o + 1, o + 2, o + 2, o + 1, o + 3); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); this.buffer = new THREE.InstancedInterleavedBuffer(new Float32Array(BATCH * FLOATS), FLOATS, 1); this.buffer.setUsage(THREE.DynamicDrawUsage);
    ['iEnds', 'iNormals', 'iShape', 'iKind', 'iTo'].forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4))); g.instanceCount = 0; this.geometry = g;
    this.material = new THREE.ShaderMaterial({ vertexShader: STAMP_VERTEX, fragmentShader: STAMP_FRAGMENT, uniforms: { uWin: { value: new THREE.Vector4() }, uClip: { value: new THREE.Vector4() }, uCoarse: { value: 0 }, uTexel: { value: 0 } }, side: THREE.DoubleSide, depthTest: false, depthWrite: false, transparent: true,
      blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor });
    this.scene = new THREE.Scene(); const m = new THREE.Mesh(g, this.material); m.frustumCulled = false; this.scene.add(m); this.camera = new THREE.OrthographicCamera();
    this.pen = pens(); this.body = { on: false, x: 0, z: 0 }; this.surface = {};
    this.ctx.warm?.([m]); const map = await load.map; this.#others((await load.nature)?.tracks ?? oldTracks(map, FIXED)); this.fixed = this.count;
    this.off = [bus.on('land', (e) => this.#landing(e)), bus.on('pole', (e) => this.#pole(e)), bus.on('run:start', (e) => this.#course(e?.course))];
    this.ctx.beforeRender.push(this.hook = (renderer, camera) => { if (camera === this.ctx.camera) this.flush(renderer); });
  }

  // ---- Recording

  /** a, b: Vector3 previous/current contact; width metres (skidding widens it); depth 0..1; side -1|1 where snow piles up (+ = right of travel).
   *  opt: { skid 0..1, powder 0..1, metres: depth in metres instead of `depth` }. Without opt the snow under b decides. */
  addSegment(a, b, width, depth, side, opt = {}) {
    const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz); if (l < 0.02 || l > 6) return; const nx = -dz / l, nz = dx / l;
    const powder = opt.powder ?? this.#powder(b.x, b.z), skid = opt.skid ?? clamp01((width - 0.1) / 0.4), hw = Math.max(width / 2, 0.028 + 0.09 * powder), d = opt.metres ?? depth * (0.028 + 0.17 * powder);
    this.#push(a.x, a.z, b.x, b.z, nx, nz, nx, nz, hw, hw, d, d, side || 1, skid * (1 - powder), powder, 0, side || 1, skid * (1 - powder), powder, 0);
  }
  /** Round hollow with a crumbly rim. */
  addMark(x, z, radius, metres) { this.#push(x, z, x, z, 1, 0, 1, 0, radius, radius, metres, metres, (x * 7.3) % 9, 0, 0, 1, (x * 7.3) % 9, 0, 0, 0); }

  #powder(x, z) { const s = this.ctx.map.surface(x, z, this.surface); return clamp01(1 - s.piste * 1.1) * (1 - 0.7 * s.rock); }
  #push(...v) {
    const live = this.count >= this.fixed && this.fixed > 0, n = live ? this.fixed + ((this.count - this.fixed) % CAP) : this.count, o = n * FLOATS, d = this.data; if (!live && n >= FIXED) return;
    if (live && this.count - this.fixed >= CAP) this.#unlink(n);                      // the oldest track of the session makes room
    for (let i = 0; i < FLOATS; i++) d[o + i] = v[i]; this.count++;
    const k = key(Math.floor((v[0] + v[2]) / 2 / CELL), Math.floor((v[1] + v[3]) / 2 / CELL)); (this.grid.get(k) ?? this.grid.set(k, []).get(k)).push(n);
    for (const m of this.maps) if (m.contains(v[0], v[1], 2)) m.pending.push(n);
  }
  #unlink(n) { const d = this.data, o = n * FLOATS, a = this.grid.get(key(Math.floor((d[o] + d[o + 2]) / 2 / CELL), Math.floor((d[o + 1] + d[o + 3]) / 2 / CELL))), i = a?.indexOf(n) ?? -1; if (i >= 0) a.splice(i, 1); }

  /** Marks of the player and of whoever has pens() of his own: follow(pens, state) once per frame, lift(pens) when he is too far to matter. */
  pens() { return pens(); }
  follow(P, s, reach = 0.02) {
    const moved = P.last ? Math.hypot(s.pos.x - P.last.x, s.pos.z - P.last.z) : 1e9; (P.last ??= new THREE.Vector3()).copy(s.pos); if (moved > 8) for (const p of P) p.on = false;
    const v = Math.hypot(s.vel.x, s.vel.z), W = clamp01(Math.max(s.surface?.powder ?? 0, 0.85 * this.#powder(s.pos.x, s.pos.z))), ux = s.vel.x / Math.max(v, 0.1), uz = s.vel.z / Math.max(v, 0.1), nx = -uz, nz = ux;
    P.odo += moved < 8 ? moved : 0; P.step = P.odo; const go = P.odo >= clamp(v * reach, 0.1, 0.5); if (go) P.odo = 0; const turn = clamp((s.edge || 0) * 6 + (s.skid || 0) * 3, -1, 1), both = s.skis[0].contact && s.skis[1].contact && !s.airborne && !s.crashed && v > 0.25;
    // The mark is left by the tail half of the ski, so untouched snow stays in front of the boots. sin: how much the ski stands across its own way, whatever the state says of both.
    const [a, b] = s.skis.map((k, i) => {
      F.set(0, 0, 1).applyQuaternion(k.quat); const lag = 0.55 * (1 - Math.min(1, Math.abs(s.skid || 0))), sin = Math.abs(F.x * uz - F.z * ux), edge = Math.abs(k.edge ?? s.edge), load = clamp(k.load * 2 || 1, 0.25, 2.2), skid = smoothstep(0.05, 0.3, sin);
      return { pen: P[i], on: k.contact, x: k.pos.x + F.x * lag, z: k.pos.z + F.z * lag, w: (0.032 + 0.028 * Math.cos(edge) + 0.80 * sin) * (1 - W) + (0.085 + 0.75 * sin) * W, d: ((0.005 + 0.020 * Math.min(1, edge)) * (1 - skid) + (0.008 + 0.014 * (s.brake ?? 0)) * skid) * Math.sqrt(load) * (1 - W) + (0.11 + 0.07 * Math.min(1.5, load)) * W,
        side: W > 0.5 ? mix(i ? 1 : -1, -turn, Math.min(1, Math.abs(s.edge) * 6)) : -turn || (i ? 1 : -1), skid: skid * (1 - W) };
    });
    // As soon as the two marks would touch they melt into one scraped band with the snow pushed out on one side; a snowplough keeps two. No mark ever reaches into that of the other ski:
    // each piece would cover a piece of its neighbour, and their edges would lie across the band like the bars of a ladder. For the same reason the mark that is ahead is always drawn first, and the band, which lies under both, is ahead of them.
    const dx = b.x - a.x, dz = b.z - a.z, gap = Math.abs(dx * nx + dz * nz), ahead = dx * ux + dz * uz, melt = both ? smoothstep(-0.05, 0.08, a.w + b.w + 0.05 * (a.skid + b.skid) - gap) * (1 - smoothstep(0.05, 0.14, s.wedge ?? 0)) : 0, one = both ? clamp(melt, P[2].seen - 0.7 * P.step, P[2].seen + 0.7 * P.step) : 0; P.first = ahead > 0.02 ? 1 : ahead < -0.02 ? 0 : P.first;
    const wide = (a.w + b.w + gap) / 2, front = Math.abs(ahead) / 2 + 0.02; if (both) for (const m of [a, b]) m.w = Math.min(m.w, Math.max(0.045, gap / 2 - 0.012 - 0.03 * m.skid));
    const made = []; for (const m of P.first ? [b, a] : [a, b]) {
      const pen = m.pen; if (!m.on || s.airborne || s.crashed || v < 0.25) { pen.off += moved < 8 ? moved : 1; if (pen.off > 0.7 || s.crashed || v < 0.25) this.#lift(pen); continue; } pen.off = 0;      // a ski that chatters does not lift its pen
      if (!pen.on || go) made.push(m);                                                                    // both skis advance together, or their overlap would alternate
    }
    if (made.length === 2 && (one > 0 || P[2].seen > 0)) this.#draw(P[2], (a.x + b.x) / 2 + ux * front, (a.z + b.z) / 2 + uz * front, nx, nz, wide, (a.d + b.d) / 2, -Math.sign(turn) || 1, Math.max(a.skid, b.skid), W, one); else if (!both) this.#lift(P[2]);
    for (const m of made) this.#draw(m.pen, m.x, m.z, nx, nz, m.w, m.d, m.side, m.skid, W, 1 - one);
  }
  /** Moves a pen: one more piece of its mark, which begins with nothing and deepens over its first piece. seen 0..1: how much of what lies under it the mark replaces. */
  #draw(p, x, z, nx, nz, w, d, side, skid, powder, seen) {
    if (p.on && Math.max(p.seen, seen) > 0.01 && Math.hypot(x - p.x, z - p.z) < 6) this.#push(p.x, p.z, x, z, p.nx, p.nz, nx, nz, p.w, w, p.d, d, p.side, p.skid, p.powder, 0.4 * (1 - p.seen), side, skid, powder, 0.4 * (1 - seen));
    Object.assign(p, { x, z, nx, nz, w, d: p.on ? d : 0, side, skid, powder, seen, on: true });
  }
  lift(P) { for (const p of P) this.#lift(p); P.last = null; }
  /** The ski leaves the snow: the mark dies out over the length of a hand instead of ending on an edge. */
  #lift(p) { if (p.on && p.d > 0 && p.seen > 0.01) this.#push(p.x, p.z, p.x + p.nz * 0.3, p.z - p.nx * 0.3, p.nx, p.nz, p.nx, p.nz, p.w, p.w * 0.8, p.d, 0, p.side, p.skid, p.powder, 0.4 * (1 - p.seen), p.side, p.skid, p.powder, 0.4 * (1 - p.seen)); p.on = false; p.seen = 0; }

  update(dt, s) {
    if (!s) return; if (this.pen.last && Math.hypot(s.pos.x - this.pen.last.x, s.pos.z - this.pen.last.z) > 8) this.body.on = false; this.follow(this.pen, s); const v = Math.hypot(s.vel.x, s.vel.z);
    // A fallen skier ploughs a furrow.
    if (s.crashed && !s.airborne && v > 0.6) { const b = this.body, l = Math.hypot(s.pos.x - b.x, s.pos.z - b.z), P = clamp01(s.surface?.powder ?? 0), nx = -s.vel.z / v, nz = s.vel.x / v, d = 0.04 + 0.1 * P; if (b.on && l > 0.3 && l < 5) { this.#push(b.x, b.z, s.pos.x, s.pos.z, b.nx, b.nz, nx, nz, 0.3, 0.3, b.d, d, 1, 0.6 * (1 - P), P, 0, 1, 0.6 * (1 - P), P, 0); } if (!b.on || l > 0.3) Object.assign(b, { d: b.on ? d : 0, on: true, x: s.pos.x, z: s.pos.z, nx, nz }); } else this.body.on = false;
  }
  #landing({ impact = 3 } = {}) { const s = this.ctx.player; if (!s) return; const p = this.#powder(s.pos.x, s.pos.z), k = clamp01(impact / 9); for (const q of s.skis) this.addMark(q.pos.x, q.pos.z, 0.22 + 0.35 * k * (0.4 + p), (0.03 + 0.16 * p) * (0.4 + k)); }
  #pole({ side = 1 } = {}) { const s = this.ctx.player; if (!s || s.airborne) return; const c = Math.cos(s.heading), n = Math.sin(s.heading); this.addMark(s.pos.x + c * side * 0.55 + n * 0.5, s.pos.z + n * side * 0.55 - c * 0.5, 0.045, 0.05); }

  // ---- Skiers who were here before

  #others({ data, count }) {
    this.data.set(data); for (let n = 0, o = 0; n < count; n++, o += FLOATS) { const k = key(Math.floor((data[o] + data[o + 2]) / 2 / CELL), Math.floor((data[o + 1] + data[o + 3]) / 2 / CELL)), a = this.grid.get(k); if (a) a.push(n); else this.grid.set(k, [n]); } this.count = count;
  }
  /** The course as the field leaves it: the run is closed to everybody else, and one line is worn from gate to gate: a polished band where the
   *  racers turn, the thin cuts of their edges in it, loose snow thrown to the outside. Injected snow: centimetres deep, not a ploughed furrow. */
  #course(course) {
    const c = typeof course === 'string' ? this.ctx.map.json.courses.find((k) => k.id === course) : course, id = c?.gates?.length ? c.id : null; if (id === (this.course ?? null)) return;
    if (this.line) for (let k = Math.max(this.line[0], this.count - CAP); k < this.line[1]; k++) this.#unlink(this.fixed + ((k - this.fixed) % CAP));      // the line of the course before this one
    this.course = id; this.line = this.closed = null; for (const m of this.maps) { m.cx = null; m.pending.length = 0; } if (!id) return;
    const D = Math.PI / 180, r = rng(5), pts = smooth([[c.start[0], c.start[1], 0], ...c.gates.map((g) => { const a = g.heading * D, off = (g.turn ?? 1) * (g.width / 2 - 0.75); return [g.x + Math.cos(a) * off, g.z + Math.sin(a) * off, 0]; }), [c.finish[0], c.finish[1], 0]], 3), m = pts.length; this.#close(pts);
    // How hard the line turns at each point (1 = a radius of 10 m, + = to the right), smoothed so that the wear grows and dies out gradually.
    const bend = new Float32Array(m), nx = new Float32Array(m), nz = new Float32Array(m); for (let i = 0; i < m; i++) { const a = pts[Math.max(0, i - 1)], b = pts[i], e = pts[Math.min(m - 1, i + 1)], dx = e[0] - a[0], dz = e[1] - a[1], l = Math.hypot(dx, dz) || 1, p = Math.hypot(b[0] - a[0], b[1] - a[1]), q = Math.hypot(e[0] - b[0], e[1] - b[1]); nx[i] = -dz / l; nz[i] = dx / l; if (p && q) bend[i] = clamp((20 * ((b[0] - a[0]) * (e[1] - b[1]) - (b[1] - a[1]) * (e[0] - b[0]))) / (p * q * (p + q)), -1, 1); }
    const soft = bend.map((_, i) => { let a = 0, w = 0; for (let q = -3; q <= 3; q++) { const b = bend[i + q]; if (b === undefined) continue; const g = 4 - Math.abs(q); a += b * g; w += g; } return a / w; }), from = this.count;
    const run = (off, piece) => { let q = null; for (let i = 1; i < m - 1; i++) { const b = soft[i], o = off(i, b), e = [pts[i][0] + nx[i] * o, pts[i][1] + nz[i] * o, ...piece(Math.abs(b), clamp(-b * 8, -1, 1) || 0.01, i)]; if (q) this.#push(q[0], q[1], e[0], e[1], nx[i - 1], nz[i - 1], nx[i], nz[i], q[2], e[2], q[3], e[3], q[4], q[5], 0, e[6], e[4], e[5], 0, q[7]); q = e; } };
    run((i, b) => b * 0.25, (b, side, i) => [0.45 + 0.9 * b, 0.0035 + 0.014 * b, side, 0.35 + 0.65 * Math.min(1, b * 2), 3, i * 3]);
    for (let n = 0; n < 7; n++) { const o = (n - 3) * 0.17, w = 0.03 + 0.07 * r(), f = r() * 6.28, d = 0.0035 + 0.005 * r(); run((i, b) => b * 0.35 + (o + 0.16 * Math.sin(i * w + f)) * (1.25 - 0.5 * Math.abs(b)), (b, side) => [0.034, d * (0.5 + b), side, 0.1, 0, 0]); }
    this.line = [from, this.count];
  }
  /** Earlier skiers have not been here: their tracks within 14 m of the line are left out. */
  #close(pts) {
    const near = new Set(); for (const p of pts) for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) near.add(key(Math.floor(p[0] / CELL) + i, Math.floor(p[1] / CELL) + j));
    const out = (this.closed = new Uint8Array(this.fixed)); for (const k of near) for (const n of this.grid.get(k) ?? []) if (n < this.fixed) out[n] = 1;
  }

  // ---- Painting

  /** Called just before the scene is drawn. */
  flush(renderer) {
    const { focus, env } = this.ctx, share = crowd(env); this.tick = (this.tick ?? 0) + 1; if (share !== this.share) { this.share = share; for (const m of this.maps) { m.cx = null; m.pending.length = 0; } }
    for (const m of this.maps) {
      const c = m.chunk, cx = Math.round(focus.x / c) * c, cz = Math.round(focus.z / c) * c, h = m.span / 2, jobs = [], all = [cx - h, cz - h, cx + h, cz + h];
      if (m.cx === null || Math.abs(cx - m.cx) >= m.span / 2 || Math.abs(cz - m.cz) >= m.span / 2) { m.pending.length = 0; jobs.push(all); }
      else if (cx !== m.cx || cz !== m.cz) {
        if (cx > m.cx) jobs.push([m.cx + h, cz - h, cx + h, cz + h]); if (cx < m.cx) jobs.push([cx - h, cz - h, m.cx - h, cz + h]);
        if (cz > m.cz) jobs.push([cx - h, m.cz + h, cx + h, cz + h]); if (cz < m.cz) jobs.push([cx - h, cz - h, cx + h, m.cz - h]);
      }
      m.cx = cx; m.cz = cz; if (!jobs.length && (!m.pending.length || this.tick % (m === this.far ? 8 : this.pace))) continue;      // painting costs a round trip of the whole map to the memory: the marks under the skis wait for the next frame, the long view for eight
      // Marks cover each other, so a strip must be painted as the rest of the map was: everything that reaches into it, in the order in which it was made, and nothing outside of it.
      const passes = []; if (m.pending.length) { passes.push([all, m.pending, false]); m.pending = []; } for (const j of jobs) passes.push([j, this.#within(j), true]); passes.forEach(([clip, ids, wipe], i) => this.#paint(renderer, m, clip, ids, wipe, i === passes.length - 1));
    }
    for (const m of this.maps) m.uWin.value.set(focus.x, focus.z, 1 / m.span, m.span / m.size);      // the painted window reaches at least 0.468 of its span around the skier
  }
  /** Everything that touches a rectangle, oldest first. */
  #within([x0, z0, x1, z1]) {
    const R = 4.5, out = [], live = this.count - this.fixed, head = live > CAP ? live % CAP : 0, age = (n) => (n < this.fixed ? n : this.fixed + ((n - this.fixed - head + CAP) % CAP));
    for (let j = Math.floor((z0 - R) / CELL); j <= Math.floor((z1 + R) / CELL); j++) for (let i = Math.floor((x0 - R) / CELL); i <= Math.floor((x1 + R) / CELL); i++) { const a = this.grid.get(key(i, j)); if (a) for (const n of a) if (!this.closed?.[n] && !(n < this.fixed && this.data[n * FLOATS + 19] > this.share)) out.push(n); }
    return out.sort((a, b) => age(a) - age(b));
  }
  /** Paints the marks `ids` inside `clip` (x0, z0, x1, z1), wiped first if asked. */
  #paint(renderer, m, clip, ids, wipe, last) {
    const prev = renderer.getRenderTarget(), auto = renderer.autoClear, tone = renderer.toneMapping, U = this.material.uniforms, A = this.buffer.array, skip = wipe ? 1 : 0, total = skip + ids.length; U.uWin.value.set(0, 0, m.span, 0); U.uClip.value.set(...clip); U.uCoarse.value = m.coarse; U.uTexel.value = m.span / m.size; renderer.autoClear = false; renderer.toneMapping = THREE.NoToneMapping;
    renderer.setRenderTarget(m.target);
    for (let at = 0; at < total; at += BATCH) {
      const n = Math.min(BATCH, total - at); m.target.texture.generateMipmaps = last && at + n >= total;
      for (let i = 0; i < n; i++) { const o = i * FLOATS, k = at + i; if (k < skip) { A.fill(0, o, o + FLOATS); A.set(clip, o); A[o + 15] = -1; } else { const s = ids[k - skip] * FLOATS; for (let q = 0; q < FLOATS; q++) A[o + q] = this.data[s + q]; } }
      this.buffer.clearUpdateRanges(); this.buffer.addUpdateRange(0, n * FLOATS); this.buffer.needsUpdate = true; this.geometry.instanceCount = n; renderer.render(this.scene, this.camera);
    }
    renderer.setRenderTarget(prev); renderer.autoClear = auto; renderer.toneMapping = tone;
  }
  /** Fresh snow: forgets the tracks of the session (earlier skiers stay). */
  clear() { for (let n = this.fixed; n < Math.min(this.count, this.fixed + CAP); n++) this.#unlink(n); this.count = this.fixed; for (const m of this.maps) { m.cx = null; m.pending.length = 0; } this.course = this.line = this.closed = null; }

  dispose() { const { beforeRender } = this.ctx; if (this.hook) beforeRender.splice(beforeRender.indexOf(this.hook), 1); for (const f of this.off ?? []) f?.(); for (const m of this.maps ?? []) m.dispose(); this.geometry?.dispose(); this.material?.dispose(); this.grid = null; this.data = null; this.maps = []; }
}
