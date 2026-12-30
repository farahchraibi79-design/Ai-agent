/** Chairlifts and gondolas: terminals, pylons fitted to the terrain, sagging ropes and carriers that slow down in the stations. */
import * as THREE from 'three';
import { headingOf, rng } from '../../core/math.js';
import { centreLine, matrixAt } from './resort.js';

const M = new THREE.Matrix4(), GAUGE = 2.9, SAG = 2.1e-4, STEP = 0.25;
const KIND = { chair: { station: 'station', dy: 4.75, front: 10.4, back: 16.6, carrier: 'chair', clear: 7.4, speed: 5, every: 6.6, near: 32, far: 850 }, gondola: { station: 'gstation', dy: 5.35, front: 10, back: 15, carrier: 'cabin', clear: 8.6, speed: 6, every: 13, near: 40, far: 1500 } };

export class Ropeway {
  constructor(yard, lift, index) {
    this.yard = yard; const K = (this.K = KIND[lift.type] ?? KIND.chair), [ax, az] = lift.from, [bx, bz] = lift.to, h = (this.heading = headingOf(bx - ax, bz - az)), L0 = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / L0, dz = (bz - az) / L0, map = yard.map; Object.assign(this, { ax, az, dx, dz });
    const at = (s) => [ax + dx * s, az + dz * s], G = (s) => map.ground(...at(s)), hall = lift.type === 'gondola' ? 0.75 : 0;
    // Terminals
    const y0 = Math.max(G(0), G(-6)) - hall, y1 = Math.max(G(L0), G(L0 + 6)) - hall; this.ends = [[0, y0, h], [L0, y1, h + Math.PI]].map(([s, y, a], k) => {
      const [x, z] = at(s), p = yard.put(K.station, x, y, z, a, { near: 85, far: 3000 }); for (const n of p.anchors.name ?? []) yard.prints.anchor(p.matrix, n, `lift${index}`); if (p.anchors.sign) yard.prints.anchor(p.matrix, p.anchors.sign[0], `lift${index}`); if (p.anchors.front) yard.prints.anchor(p.matrix, p.anchors.front[0], `lift${index}`);
      if (lift.type === 'gondola') { yard.block(...yard.local(x, z, a, -6.3, 0), a, 1.2, 20); yard.block(...yard.local(x, z, a, 6.3, 0), a, 1.2, 20); yard.block(...yard.local(x, z, a, 0, 9.6), a, 13, 1.2); } else for (const q of [-5.4, 5.6]) yard.block(...yard.local(x, z, a, 0, q), a, 1.8, 1.4); if (lift.type !== 'gondola') yard.block(...yard.local(x, z, a, 6.6, -2.5), a, 2.8, 3.6);
      const seed = rng(index * 9 + k + 5); for (const [r, b, R] of k ? [[-1.5, -9, 3.4], [1.5, -13, 3.2]] : [[0, -7.5, 3.6], [1.6, -12.5, 3.6], [-1.8, -11, 3.2], [0.5, -18, 3.4]]) { const q = yard.local(x, z, a, r, b); yard.settled.add(q[0], yard.ground(...q), q[1], { r: R, core: 0, heap: 0, shade: 0, lumps: 0.022, prints: k ? 0 : 0.022, far: 60 }); }      // where everybody slides about
      if (!k) for (const q of p.at('queue')) if (seed() < 0.8) yard.person('p_skier', q[0], yard.ground(q[0], q[2]), q[2], q[3] + Math.PI, { speed: 0.6, far: 200 }); for (const q of p.at('stand')) yard.person('p_stand', q[0], yard.ground(q[0], q[2]), q[2], q[3], { speed: 0.5, color: '#b01628' });
      if (yard.night) for (const q of p.at('glow')) yard.halos.add(q[0], q[1], q[2], 4, '#ffd9a0', 1.2); return p; });
    // Supports: [s, y] of the rope. Greedy: the longest span that clears the ground, then taller pylons if needed.
    const s0 = K.front, s1 = L0 - K.front, sup = [[s0, y0 + K.dy]]; let s = s0;
    const clears = (a, b) => { const L = b[0] - a[0], sag = SAG * L * L; for (let t = 0; t <= 1; t += 0.06) { const q = a[0] + L * t; if (a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t) < G(q) + K.clear * Math.min(1, 0.6 + 0.4 * Math.min(q - s0, s1 - q) / 25)) return false; } return true; };
    const end = [s1, y1 + K.dy], lines = yard.lines ??= (map.json.pistes ?? []).map((p) => centreLine(p, 8)), cache = new Map();
    // How badly a pylon at q would stand in the way: 0 beside the pistes .. 1 in the middle of one.
    const nuisance = (q) => { const k = Math.round(q); let v = cache.get(k); if (v === undefined) { v = 0; const [x, z] = at(k); for (const L of lines) for (const p of L) v = Math.max(v, 1 - (Math.hypot(p[0] - x, p[1] - z) - 2) / p[2]); cache.set(k, v = Math.max(0, v)); } return v; };
    for (let guard = 0; guard < 60; guard++) {
      const cur = sup[sup.length - 1]; if (s1 - cur[0] < 60 && sup.length > 1 && clears(cur, end)) break; if (s1 - cur[0] < 34) break;
      let best = null; const first = sup.length === 1; for (const [worst, reach] of [[0, 118], [0, 175], [0.4, 118], [0.4, 175], [1, 118]]) for (let H = first ? 8.5 : 9.5; H <= 23 && !best; H += 1.5) for (let l = first ? 26 : reach; l >= (first ? 18 : 36); l -= first ? 4 : 6) { const q = cur[0] + l; if (q > s1 - 20 || nuisance(q) > worst) continue; const c = [q, G(q) + H]; if (clears(cur, c)) { best = c; break; } }
      if (!best) { const q = Math.min(cur[0] + 40, s1 - 20); if (q <= cur[0] + 10) break; best = [q, Math.max(G(q) + 14, cur[1] + 2)]; } sup.push(best);
    }
    sup.push(end); this.sup = sup;
    for (let i = 1; i < sup.length - 1; i++) {
      const [q, y] = sup[i], [x, z] = at(q), g = G(q); yard.put('mast', x, y - 0.95, z, h, { near: 38, far: 2200 }); const p = yard.put('head', x, y - 0.62, z, h, { near: 55, far: 2200 }); yard.put('footing', x, g, z, h, { near: 38, far: 700 }); yard.post(x, z, 0.95);
      const n = p.anchors.plate[0]; yard.prints.anchor(p.matrix, n, `p:${Math.min(30, i)}`); yard.prints.anchor(p.matrix, [n[0], n[1], -n[2], n[3], n[4], 180], `p:${Math.min(30, i)}`);
    }
    const c = Math.cos(h), sn = Math.sin(h); for (let i = 0; i < sup.length - 1; i++) { const [p, q] = [sup[i], sup[i + 1]], L = q[0] - p[0]; for (const e of [-GAUGE, GAUGE]) { const [px, pz] = at(p[0]), [qx, qz] = at(q[0]); yard.wires.add([px + c * e, p[1], pz + sn * e], [qx + c * e, q[1], qz + sn * e], SAG * L * L, 0.024); } }
    this.#path(L0, y0 + K.dy, y1 + K.dy); this.#carriers(index);
  }
  /** Rope height at line coordinate s. */
  #y(s) { const u = this.sup, n = u.length; if (s <= u[0][0]) return u[0][1]; if (s >= u[n - 1][0]) return u[n - 1][1]; let i = 0; while (u[i + 1][0] < s) i++; const L = u[i + 1][0] - u[i][0], t = (s - u[i][0]) / L; return u[i][1] + (u[i + 1][1] - u[i][1]) * t - SAG * L * L * 4 * t * (1 - t); }
  /** Position tables at equal time steps along the whole loop: up on the right-hand side, round the bullwheel, down, round again. */
  #path(L0) {
    const K = this.K, lo = K.front - K.back + 0, hi = L0 - K.front + K.back, T = [], R = GAUGE, arc = Math.PI * R, len = 2 * (hi - lo) + 2 * arc; let d = 0;
    while (d < len) {
      let s, e, a = 0; if (d < hi - lo) { s = lo + d; e = R; } else if (d < hi - lo + arc) { const q = (d - (hi - lo)) / R; s = hi + Math.sin(q) * R; e = Math.cos(q) * R; a = -q; } else if (d < 2 * (hi - lo) + arc) { s = hi - (d - (hi - lo) - arc); e = -R; a = -Math.PI; } else { const q = (d - 2 * (hi - lo) - arc) / R; s = lo - Math.sin(q) * R; e = -Math.cos(q) * R; a = -Math.PI - q; }
      const out = Math.min(s - K.front, L0 - K.front - s), v = 0.8 + (K.speed - 0.8) * Math.min(1, Math.max(0, (out + 4) / 14)); T.push(s, e, this.#y(s), a); d += v * STEP;
    }
    this.T = new Float32Array(T); this.n = T.length / 4; this.up = 0; while (this.up < this.n && this.T[this.up * 4 + 1] === Math.fround(R)) this.up++;
  }
  #carriers(index) {
    const { yard, K } = this, per = K.every / STEP, count = Math.floor(this.n / per), seed = rng(index + 91); this.list = []; this.t = seed() * 40;
    const seats = yard.models[`${K.carrier}@0`].anchors.seat ?? [], tints = ['#c8142a', '#e6e8ea', '#1c4a8c', '#e6e8ea'].map((c) => new THREE.Color(c));
    for (let i = 0; i < count; i++) {
      const it = yard.batch.add(K.carrier, matrixAt(0, -500, 0, 0), { near: K.near, far: K.far, color: K.carrier === 'cabin' ? tints[(index + (i % 5 ? 0 : 1)) % 4] : null }), riders = [];
      if (seats.length && i % 1 === 0 && seed() < 0.62) { const n = 1 + Math.floor(seed() * 3.4), o = Math.floor(seed() * 4); for (let k = 0; k < n; k++) { const s = seats[(o + k) % 4]; riders.push([yard.person('p_sit', 0, -500, 0, 0, { near: 14, mid: 40, far: 190, speed: 0.8 }), s]); } }
      this.list.push({ it, riders, phase: (i * this.n) / count, x: 0, y: 0, z: 0, wake: 0, sway: seed() * 6 });
    }
  }
  update(dt, frame, cam) {
    this.t = (this.t + dt / STEP) % this.n; const { T, n, K, ax, az, dx, dz } = this, batch = this.yard.batch, people = this.yard.people;
    for (let i = 0; i < this.list.length; i++) {
      const c = this.list[i]; if (c.wake > 0 && (frame + i) % 12) continue;                       // far away: look again later
      let q = c.phase + this.t; if (q >= n) q -= n; const a = q | 0, b = a + 1 < n ? a + 1 : 0, f = q - a, A = a * 4, B = b * 4, s = T[A] + (T[B] - T[A]) * f, e = T[A + 1] + (T[B + 1] - T[A + 1]) * f, y = T[A + 2] + (T[B + 2] - T[A + 2]) * f; let w = T[B + 3]; if (b === 0) w = -2 * Math.PI; const h = this.heading + T[A + 3] + (w - T[A + 3]) * f;
      const x = ax + dx * s - dz * e, z = az + dz * s + dx * e, D = (x - cam.x) ** 2 + (y - cam.y) ** 2 + (z - cam.z) ** 2; c.wake = D > K.far * K.far * 1.1 ? 1 : 0; if (c.wake && !c.it.on) { c.it.x = x; c.it.y = y; c.it.z = z; continue; }
      const roll = 0.022 * Math.sin(this.t * 0.35 + c.sway), pitch = 0.018 * Math.sin(this.t * 0.27 + c.sway * 2), sh = Math.sin(-h), ch = Math.cos(-h), m = M.elements;    // R = Ry(-h) * small Rx, Rz
      m[0] = ch; m[1] = roll; m[2] = -sh; m[3] = 0; m[4] = -roll * ch + pitch * sh; m[5] = 1; m[6] = roll * sh + pitch * ch; m[7] = 0; m[8] = sh; m[9] = -pitch; m[10] = ch; m[11] = 0; m[12] = x; m[13] = y; m[14] = z; m[15] = 1;
      batch.move(c.it, M); if (!c.riders.length) continue; const show = a < this.up - 8 && a > 30 && D < 4e4;
      for (const [r, seat] of c.riders) { if (r.hidden === show) people.hide(r, !show); if (!show) continue; const X = seat[0], Y = seat[1], Z = seat[2]; m[12] = x + ch * X + (-roll * ch + pitch * sh) * Y + sh * Z; m[13] = y + roll * X + Y - pitch * Z; m[14] = z - sh * X + (roll * sh + pitch * ch) * Y + ch * Z; people.move(r, M); }
      m[12] = x;
    }
  }
}
