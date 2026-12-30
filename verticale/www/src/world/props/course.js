/** Everything a race adds to the mountain: gates, dye, start house, finish area, crowd, course crew, displays. */
import * as THREE from 'three';
import { DEG, clamp, headingOf, rng } from '../../core/math.js';
import { Gates } from './gates.js';
import { PrintBuilder, setGlyphs } from './prints.js';
import { DyeBuilder, NetBuilder, curvature, resample, rightOf, runs, smooth } from './ribbons.js';
import { centreLine, matrixAt } from './resort.js';
import { CHEER } from './materials.js';
import { Settled } from '../nature/settle.js';

const M = new THREE.Matrix4(), CREW = '#d8a514', OFFICIAL = '#b01628', surf = {};
const FANS = ['p_clap', 'p_cheer', 'p_flag', 'p_bell', 'p_stand', 'p_photo', 'p_cheer', 'p_clap', 'p_flag', 'p_bell'];

export class Course {
  /** yard: see resort.js; mats: { print, net, dye }. */
  constructor(yard, course, mats) {
    this.yard = yard; this.ctx = yard.ctx; this.course = course; this.mats = mats; this.group = new THREE.Group(); this.solid = []; this.folk = []; this.obs = []; this.feathers = []; this.flags = []; this.pegs = []; this.wandAngle = 0; this.wandGoal = 0; this.wandV = 0; this.cheer = 0.3; this.clockText = '';
    const { map } = yard, prints = (this.prints = new PrintBuilder(yard.atlas)), dye = new DyeBuilder(map), nets = new NetBuilder(map), { prints: saved, settled } = yard; yard.prints = prints; this.settled = yard.settled = new Settled(yard.ctx);
    this.race = course.discipline !== 'park' && course.discipline !== 'free'; this.fan = this.ctx.quality.tier === 'low' ? 0.4 : this.ctx.quality.tier === 'medium' ? 0.7 : 1;
    const track = [course.start, ...course.gates.map((g) => [g.x, g.z]), course.finish].map((p) => [p[0], p[1]]); this.line = smooth(resample(track, 3), 3);
    if (course.gates.length) { this.gates = new Gates(this.ctx, yard.atlas, mats.prints, course, this.group); this.#paint(dye); this.#edges(nets); }
    if (this.race) this.#start(); this.#finish(dye, nets); this.#people(nets); yard.prints = saved; yard.settled = settled;
    this.print = prints.build(mats.print); for (const m of [this.print, dye.build(mats.dye), nets.build(mats.net)]) if (m) this.group.add(m);
    for (const p of [...this.pegs, ...this.feathers]) this.settled.add(p[0], p[1], p[2], { r: 0.34, core: 0.03, heap: 0.045 }); this.settled.build(this.group, mats.settled);
    this.nets = nets; nets.collide(this.ctx.obstacles, this.obs); this.boards = nets.posts;
  }
  #put(name, x, y, z, h, opt) { const p = this.yard.put(name, x, y, z, h, opt); if (p.it) this.solid.push(p.it); return p; }
  #person(name, x, z, h, opt) { const p = this.yard.person(name, x, this.yard.ground(x, z) - 0.03, z, h, opt); if (p) this.folk.push(p); return p; }

  /** Blue edges of the race line and a mark at the foot of every pole. */
  #paint(dye) {
    const { course, line } = this, sl = course.discipline === 'sl', soft = smooth(line, sl ? 7 : 11), room = soft.map(() => (sl ? 3.6 : 4.6)), out = sl ? 1.6 : 3.2;
    for (const g of course.gates) { let k = 0, d = 1e9; soft.forEach((p, i) => { const e = (p[0] - g.x) ** 2 + (p[1] - g.z) ** 2; if (e < d) { d = e; k = i; } }); const need = Math.sqrt(d) + g.width / 2 + out; for (let i = Math.max(0, k - 9); i < Math.min(room.length, k + 10); i++) room[i] = Math.max(room[i], need - Math.abs(i - k) * 0.12); }
    const end = this.race ? (course.finishWidth ?? 14) / 2 : 6; for (let i = 0; i < 16; i++) { const k = room.length - 1 - i; if (k > 0) room[k] = end + (room[k] - end) * Math.max(0, (i - 6) / 10); }
    const wide = smooth(room.map((r) => [r, 0]), 4); for (const s of [-1, 1]) { const pts = soft.map((p, i) => { const [nx, nz] = rightOf(soft, i), r = wide[i][0]; return [p[0] + nx * s * r, p[1] + nz * s * r]; }).slice(4, -1); dye.line(smooth(pts, 2), sl ? 0.26 : 0.42, '#1f62c8', sl ? null : (u) => u % 31 < 29.4, sl); }
    for (const p of this.gates.poles) for (const o of sl ? [0] : [-0.375, 0.375]) this.settled.add(p.x + p.c * o, p.y, p.z + p.s * o, { r: 0.30, core: 0.03, heap: 0.035 });
    for (const p of this.gates.poles) { dye.spot(p.x, p.z, sl ? 0.3 : 0.34); if (!sl) dye.spot(p.x + p.c * 0.37, p.z + p.s * 0.37, 0.3); }
  }
  /** B-nets on the outside of the bends, two rows deep for the downhill. */
  #edges(nets) {
    const { line, course, yard } = this, dh = course.discipline === 'dh', sl = course.discipline === 'sl', L = smooth(resample(line, 2), 9), piste = yard.map.json.pistes?.find((p) => p.id === course.piste), C = piste ? centreLine(piste, 4) : null, half = (x, z) => { if (!C) return 18; let b = C[0], d = 1e9; for (const c of C) { const e = (c[0] - x) ** 2 + (c[1] - z) ** 2; if (e < d) { d = e; b = c; } } return b[2]; };
    const free = (x, z) => { for (const g of course.gates) if ((g.x - x) ** 2 + (g.z - z) ** 2 < 49) return false; for (let i = 0; i < L.length; i += 3) if ((L[i][0] - x) ** 2 + (L[i][1] - z) ** 2 < 42) return false; return true; };
    for (const s of [-1, 1]) for (let row = 0; row < (dh ? 2 : 1); row++) {
      const pos = [], on = L.map((p, i) => { const [nx, nz] = rightOf(L, i), d = Math.min(sl ? 10 : dh ? 17 : 13.5, half(...p) + 1.6) + row * 1.6, x = p[0] + nx * s * d, z = p[1] + nz * s * d; pos.push([x, z]); if (i < 14 || i > L.length - 26) return false; return -curvature(L, i, 7) * s > (sl ? 0.014 : dh ? 0.0038 : 0.0075) && yard.trees(x, z, 0.7) === 0 && free(x, z); });
      for (const [a, b] of runs(on, 7, 9)) nets.add(pos.slice(Math.max(0, a - 4 + row), b + 7).filter((p) => free(...p)), { color: row ? '#d6182c' : '#e23a16', post: 1 });
    }
  }
  #start() {
    const { yard, course } = this, [x, z, deg] = course.start, h = deg * DEG, y = yard.ground(x, z), L = (r, b) => yard.local(x, z, h, r, b);
    const p = this.#put('starthut', x, y - 0.02, z, h, { near: 60, far: 900 }); this.hut = p; this.open = yard.batch.add('startopen', p.matrix, { near: 60, far: 60 }); this.solid.push(this.open); yard.batch.hide(this.open); this.wandAt = p.matrix.clone(); const { prints } = this; this.wand = yard.batch.add('wand', this.#wandMatrix(), { near: 60, far: 70 }); this.solid.push(this.wand);
    const roof = new PrintBuilder(yard.atlas); for (const a of p.anchors.sign) roof.anchor(p.matrix, a, 'start', { back: 'c:red' }); this.roofSign = roof.build(this.mats.print); this.group.add(this.roofSign); this.clockAt = p.anchors.clock.map((a) => this.#display(p.matrix, a, 4)); if (yard.dim) for (const a of p.at('glow')) this.lamp = a;
    for (const s of [-1, 1]) for (const b of [0, 0.8, 1.6, 2.4, 3.2]) this.obs.push(yard.post(...L(s * 2, b), 0.2, 3));
    for (const s of [-1, 1]) for (let k = 0; k < 3; k++) { // padded boards along both sides, following the slope of the ramp
      const A = L(s * 1.86, 3.55 - k * 1.2), B = L(s * 1.86, 3.55 - (k + 1) * 1.2), O = L(s * 1.95, 3.55 - k * 1.2), Q = L(s * 1.95, 3.55 - (k + 1) * 1.2), q = (a, b, up, id, span) => { const ya = yard.ground(...a), yb = yard.ground(...b); prints.quad([[a[0], ya - 0.1, a[1]], [b[0], yb - 0.1, b[1]], [b[0], yb + up, b[1]], [a[0], ya + up, a[1]]], id, null, 0, span); }, sp = [k / 3, (k + 1) / 3], rs = [1 - sp[1], 1 - sp[0]];
      if (s < 0) { q(A, B, 0.88, 'hut', sp); q(Q, O, 0.88, 'hut', rs); } else { q(B, A, 0.88, 'hut', rs); q(O, Q, 0.88, 'hut', sp); } const ya = yard.ground(...A) + 0.88, yb = yard.ground(...B) + 0.88; prints.quad([[A[0], ya, A[1]], [B[0], yb, B[1]], [Q[0], yb, Q[1]], [O[0], ya, O[1]]], 'c:white'); }
    { let r = 0; for (const s of [-1, 1]) r = Math.max(r, yard.ground(...L(s * 1.5, 3.4)) - y); this.rise = r; }
    { // the snow in the house: heaped against its posts and boards, trodden by the crew and by those who wait their turn
      const add = (r, b, o) => { const [u, v] = L(r, b); this.settled.add(u, yard.ground(u, v), v, o); }, along = Math.atan2(-Math.cos(h), Math.sin(h)); for (const s of [-1, 1]) { for (const b of [0, 1.6, 3.2]) add(s * 2, b, { r: 0.85, core: 0.13, heap: 0.09, lumps: 0.016 }); add(s * 0.43, -0.42, { r: 0.45, core: 0.055, heap: 0.05, lumps: 0.012 }); add(s * 1.9, 1.75, { r: 0.75, core: 0.06, heap: 0.09, lumps: 0.014, long: 3.0, yaw: along }); }
      add(1.66, -0.12, { r: 0.45, core: 0.05, heap: 0.05 }); add(1.15, 0.9, { r: 1.2, core: 0, heap: 0, shade: 0, prints: 0.035, lumps: 0.01 }); add(-1.15, 1.2, { r: 1.2, core: 0, heap: 0, shade: 0, prints: 0.035, lumps: 0.01 }); add(1.4, 6.3, { r: 2.8, core: 0, heap: 0, shade: 0, prints: 0.03, lumps: 0.01 });
    }
    const st = p.at('starter')[0], co = p.at('coach')[0]; this.starter = this.#person('p_starter', st[0], st[2], h - 0.95, { color: OFFICIAL, speed: 1.1, near: 16 }); this.#person('p_stand', co[0], co[2], h + 0.9, { color: '#17355f', speed: 0.8, near: 16 });
    for (const [r, b, a] of [[-0.7, 5.6, 0.1], [0.9, 7.1, -0.15], [-0.5, 8.7, 0.2]]) this.#person('p_skier', ...L(r + 2.9, b), h + a, { speed: 0.8 });
    for (const s of [-1, 1]) { const [fx, fz] = L(s * 4.4, 0.6); this.feathers.push([fx, yard.ground(fx, fz), fz, h + Math.PI, s > 0 ? 0 : 1]); }
  }
  #finish(dye, nets) {
    const { yard, course } = this, { map } = yard, [x, z, deg] = course.finish, h = deg * DEG, y = yard.ground(x, z), W = (course.finishWidth ?? 14) / 2, L = (r, f) => yard.local(x, z, h, r, -f), G = (q) => yard.ground(...q);
    const piste = map.json.pistes?.find((p) => p.id === course.piste); let room = 60; if (piste) { const e = piste.points[piste.points.length - 1]; room = (e[0] - x) * Math.sin(h) - (e[1] - z) * Math.cos(h); } const len = (this.len = clamp(room - 3, 34, course.discipline === 'dh' ? 105 : 72));
    if (this.race) {
      const p = this.#put('finish', x, Math.max(y, G(L(-8, 0)) - 0.4, G(L(8, 0)) - 0.4), z, h + Math.PI, { near: 80, far: 1500 }); const lit = { emit: yard.night ? 0.5 : 0.1 }; yard.prints.anchor(p.matrix, p.anchors.banner[0], 'finish', lit); yard.prints.anchor(p.matrix, p.anchors.banner[1], 'finishBack', { emit: yard.night ? 0.2 : 0.06 }); for (const a of p.anchors.pad) yard.prints.anchor(p.matrix, a, 'pad');
      for (const s of [-1, 1]) { const q = L(s * 8, 0); this.obs.push(yard.post(...q, 0.62, 6)); const c = L(s * (W + 0.35), 0); this.#put('cell', c[0], G(c), c[1], h + (s > 0 ? -1 : 1) * Math.PI / 2, { near: 25, far: 130 }); }
      dye.line([L(-W, 0), L(W, 0)], 1.0, '#d0142c'); dye.line([L(-W, 1.5), L(W, 1.5)], 0.3, '#1f62c8'); dye.line([L(-W, -1.5), L(W, -1.5)], 0.3, '#1f62c8');
      const bx = L(-20.5, 27), b = this.#put('board', bx[0], G(bx), bx[1], h + Math.PI + 0.55, { near: 60, far: 700 }); yard.prints.anchor(b.matrix, b.anchors.title[0], 'title', { back: 'c:navy' }); this.boardAt = this.#display(b.matrix, b.anchors.screen[0], 8); this.boardPos = bx; this.obs.push(yard.post(...bx, 1.6, 4));
      const tx = L(13.5, -9), t = this.#put('tower', tx[0], G(tx), tx[1], h + Math.PI + 0.35, { near: 45, far: 600 }); t.anchors.side.forEach((a, i) => yard.prints.anchor(t.matrix, a, `ad${i}`, { both: true })); const c = t.at('stand')[0], f = yard.person('p_photo', c[0], c[1], c[2], c[3], { color: '#22252b', speed: 0.5 }); this.folk.push(f); this.obs.push(yard.post(...tx, 1.4, 3.4));
      for (const [r, f2, i] of [[-24, 9, 0], [-24, 15.5, 1], [24, 12, 2]]) { const q = L(r, f2); if (yard.trees(...q, 3) || Math.abs(G(q) - y) > 9) continue; const e = this.#put('tent', q[0], Math.min(G(q), G(L(r - 2, f2)), G(L(r + 2, f2))) + 0.1, q[1], h + (r < 0 ? 1 : -1) * Math.PI / 2, { near: 40, far: 700, color: new THREE.Color(['#ffffff', '#d23446', '#ffffff'][i]) }); this.obs.push(...yard.block(...q, h, 5, 5, 'building', 3)); yard.prints.anchor(e.matrix, e.anchors.sign[0], 'title'); for (const a of e.at('stand')) this.#person('p_stand', a[0], a[2], a[3], { speed: 0.6 }); }
    }
    // Run-out: a corral of advertising boards with a rounded end, soft to hit.
    const side = (s) => [[s * 9.6, -15], [s * 9.6, 1], [s * 12.6, 10], [s * 15, 24], [s * 15.4, len - 16], [s * 12.5, len - 6], [s * 7, len]], loop = resample([...side(-1), ...side(1).reverse()].map(([r, f]) => L(r, f)), 2.4); this.fence = loop; this.turnOut = -1; // the loop runs with the corral on its right-hand side, outside is on the left
    loop.forEach((p, i) => {
      const q = loop[i + 1], yy = G(p); this.pegs.push([p[0], yy, p[1]]); if (!q) return; const y2 = G(q), id = `ad${Math.floor(i / 2) % 4}`, half = i % 2, span = half ? [0.5, 1] : [0, 0.5], in0 = [p[0], yy + 0.06, p[1]], in1 = [q[0], y2 + 0.06, q[1]], t0 = [p[0], yy + 1.02, p[1]], t1 = [q[0], y2 + 1.02, q[1]];
      yard.prints.quad([in0, in1, t1, t0], id, null, 0, span); { const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, ox = -(q[1] - p[1]) / l * 0.03 * this.turnOut, oz = (q[0] - p[0]) / l * 0.03 * this.turnOut, o = (v) => [v[0] + ox, v[1], v[2] + oz]; yard.prints.quad([o(in1), o(in0), o(t0), o(t1)], id, null, 0, [1 - span[1], 1 - span[0]]); } for (const t of [0, 0.5]) this.obs.push(this.ctx.obstacles.add({ x: p[0] + (q[0] - p[0]) * t, z: p[1] + (q[1] - p[1]) * t, r: 0.4, top: 1.05, kind: 'net' }));
    });
    const nation = yard.nation; for (const s of [-1, 1]) [5, 11, 17].forEach((f, i) => { const q = L(s * 19.5, f); if (yard.trees(...q, 1)) return; const p = this.#put('flagpole', q[0], G(q), q[1], h, { near: 40, far: 800 }), a = p.at('flag')[0]; this.flags.push([a[0], a[1], a[2], this.#down(h), ['flag:game', `flag:${nation}`, 'flag:game'][i]]); this.obs.push(yard.post(...q, 0.08, 6)); });
    for (const s of [-1, 1]) { const q = L(s * 10.6, -13.5); this.feathers.push([q[0], G(q), q[1], h + Math.PI, s > 0 ? 0 : 1]); }
  }
  /** Flags stream with the wind. */
  #down() { const w = this.ctx.u.uWind.value; return headingOf(w.x, w.z) - Math.PI / 2; }
  #people(nets) {
    const { yard, course, line } = this, { map } = yard, seed = rng(course.id.length * 31 + Math.round(course.finish[0])), [x, z, deg] = course.finish, h = deg * DEG, L = (r, f) => yard.local(x, z, h, r, -f);
    // Finish: two or three packed rows behind the boards
    const n = Math.round((this.race ? 150 : 70) * this.fan), F = this.fence, N = F.length; let put = 0; for (let k = 0; put < n && k < n * 9; k++) {
      const i = Math.floor(3 + seed() * (N - 7)), bias = Math.min(i, N - i) / N; if (seed() < bias * 1.9) continue; const p = F[i], q = F[i + 1], t = seed(), dx = q[0] - p[0], dz = q[1] - p[1], l = Math.hypot(dx, dz) || 1, ox = dz / l, oz = -dx / l, d = 0.75 + Math.floor(seed() * 2.7) * 0.8 + seed() * 0.25, X = p[0] + dx * t + ox * -d * this.#out(F, i, ox, oz), Z = p[1] + dz * t + oz * -d * this.#out(F, i, ox, oz);
      if (yard.trees(X, Z, 0.5) || (this.boardPos && Math.hypot(X - this.boardPos[0], Z - this.boardPos[1]) < 3.4) || this.folk.some((f) => (f.x - X) ** 2 + (f.z - Z) ** 2 < 0.36)) continue; const c = L(0, 6 + seed() * 14); this.#person(FANS[Math.floor(seed() * FANS.length)], X, Z, headingOf(c[0] - X, c[1] - Z) + (seed() - 0.5) * 0.5, { speed: 2 + seed() * 3, far: 330 }); put++;
    }
    // Along the course: crew with rakes near the gates, small groups of supporters behind the nets
    const gates = course.gates, step = course.discipline === 'sl' ? 9 : 5; for (let i = 3; i < gates.length - 2; i += step) { const g = gates[i], a = g.heading * DEG, s = -(g.turn || 1), r = s * (g.width / 2 + (course.discipline === 'dh' ? 9 : 6) + seed() * 2), X = g.x + Math.cos(a) * r, Z = g.z + Math.sin(a) * r; if (yard.trees(X, Z, 1) || this.#near(X, Z) < 4.5) continue; this.#person(i % (2 * step) === 3 ? 'p_rake' : 'p_stand', X, Z, a - s * 1.9, { color: CREW, speed: 1.6 }); this.obs.push(yard.post(X, Z, 0.3, 1.8, 'person')); }
    const spots = nets.points; for (let k = 0, m = Math.round(7 * this.fan); k < m && spots.length > 20; k++) {
      const i = Math.floor((spots.length - 4) * (k + 0.3 + seed() * 0.4) / m), p = spots[i], q = spots[i + 1]; if (Math.hypot(q[0] - p[0], q[1] - p[1]) > 4) continue; let best = 1e9, c = line[0]; for (const e of line) { const d = (e[0] - p[0]) ** 2 + (e[1] - p[1]) ** 2; if (d < best) { best = d; c = e; } } const l = Math.sqrt(best) || 1, ox = (p[0] - c[0]) / l, oz = (p[1] - c[1]) / l;
      for (let j = 0, m2 = 3 + Math.floor(seed() * 5); j < m2; j++) { const X = p[0] + ox * (3.2 + seed() * 1.8) - oz * (j - m2 / 2) * 0.95, Z = p[1] + oz * (3.2 + seed() * 1.8) + ox * (j - m2 / 2) * 0.95; if (yard.trees(X, Z, 0.7) || this.#near(X, Z) < 8 || map.normal(X, Z, new THREE.Vector3(), 1).y < 0.8) continue; this.#person(FANS[Math.floor(seed() * FANS.length)], X, Z, headingOf(-ox, -oz) + (seed() - 0.5) * 0.8, { speed: 2 + seed() * 3, far: 260 }); }
    }
  }
  #near(x, z) { let d = 1e9; for (const p of this.line) d = Math.min(d, (p[0] - x) ** 2 + (p[1] - z) ** 2); return Math.sqrt(d); }
  /** -1 / +1 so that a fence normal points away from the middle of the corral. */
  #out(F, i, ox, oz) { const a = F[i], b = F[F.length - 1 - i], c = F[Math.floor(F.length / 2)], mx = (a[0] + b[0]) / 2 * 0.8 + c[0] * 0.2, mz = (a[1] + b[1]) / 2 * 0.8 + c[1] * 0.2; return (a[0] - mx) * ox + (a[1] - mz) * oz > 0 ? -1 : 1; }
  /** Row of glyph quads on an anchor; returns the first vertex. */
  #display(matrix, a, n) { const [x, y, z, w, h, ry] = a, gw = w / n, gh = Math.min(h * 0.9, gw * 1.64), r = ry * DEG; let first = -1; for (let i = 0; i < n; i++) { const off = (i - (n - 1) / 2) * (w / n); const k = this.prints.P.length / 3; this.prints.anchor(matrix, [x - off * Math.cos(r), y, z + off * Math.sin(r), gw, gh, ry], 'g: ', { emit: 1 }); if (first < 0) first = k; } return { first, n }; }
  #wandMatrix() { return M.copy(this.wandAt).multiply(new THREE.Matrix4().makeRotationY(this.wandAngle).setPosition(0.43, 0, -0.42)); }

  // ---- live ---------------------------------------------------------------------------------------------------------------
  openWand(open) { this.wandGoal = open ? -1.75 : 0; this.moving = true; }
  reset() { this.openWand(false); this.wandAngle = 0; this.cheer = 0.3; }
  finishBurst() { this.cheer = 1.4; }
  show(text) { if (this.boardAt && this.print) setGlyphs(this.print, this.yard.atlas, this.boardAt.first, this.boardAt.n, text); }
  clock(text) { if (text !== this.clockText && this.print && this.clockAt) { this.clockText = text; for (const c of this.clockAt) setGlyphs(this.print, this.yard.atlas, c.first, c.n, text); } }
  /** The roof would hide the racer from a camera that starts behind him: while the camera is inside or just behind the hut only its low walls are drawn. */
  #roof() {
    if (!this.hut) return; const c = this.ctx.camera.position, h = this.hut, dx = c.x - h.x, dz = c.z - h.z, r = Math.cos(h.heading) * dx + Math.sin(h.heading) * dz, b = -Math.sin(h.heading) * dx + Math.cos(h.heading) * dz, in0 = b > -1.2 && b < 15 && Math.abs(r) < 3.2 + b * 0.25;
    if (in0 !== this.isOpen) { this.isOpen = in0; this.yard.batch.hide(h.it, in0); this.yard.batch.hide(this.open, !in0); this.roofSign.visible = !in0; }
  }
  update(dt, state) {
    this.gates?.update(dt); this.#roof();
    if (this.moving) { const h = Math.min(dt, 0.03); this.wandV += ((this.wandGoal - this.wandAngle) * 190 - this.wandV * 11) * h; this.wandAngle += this.wandV * h; if (this.wand) this.yard.batch.move(this.wand, this.#wandMatrix()); if (Math.abs(this.wandV) < 0.01 && Math.abs(this.wandGoal - this.wandAngle) < 0.002) this.moving = false; }
    if (state) { const [x, z] = this.course.finish, d = Math.hypot(state.pos.x - x, state.pos.z - z), want = clamp(1.25 - d / 170, 0.25, 1); this.cheer = Math.max(want, this.cheer - dt * 0.12); CHEER.value += (Math.min(1, this.cheer) - CHEER.value) * Math.min(1, dt * 2); }
  }
  dispose() {
    const { yard } = this; for (const o of this.obs) this.ctx.obstacles.remove(o); for (const i of this.solid) yard.batch.remove(i); for (const p of this.folk) yard.people.remove(p); this.gates?.dispose(); this.group.removeFromParent(); this.group.traverse((o) => { if (o.isMesh && !o.isInstancedMesh) o.geometry.dispose(); });
  }
}
