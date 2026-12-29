/** Race gates: single slalom poles hinged at the snow, giant / downhill pairs with a cloth panel. Each bends on its own damped spring. */
import { DEG } from '../../core/math.js';
import { Kit, Scatter } from './scatter.js';

export const PANEL = 0.75;                 // width of a giant slalom panel, metres (FIS: 0.75 x 0.50, lower edge 1 m above the snow)
const LIMIT = 1.42;                        // a pole lies almost flat on the snow at most

export class Gates {
  constructor(ctx, atlas, material, course, parent) {
    this.ctx = ctx; this.course = course; this.active = new Set(); const { map, obstacles } = ctx, sl = course.discipline === 'sl', big = course.discipline === 'dh', kit = (lod) => {
      const k = new Kit(atlas), o = { seg: lod ? 4 : 8, rows: lod ? 1 : 3, part: 1, emit: 0.2 };
      if (sl) return k.pole(0, 0, -0.25, 1.78, 0.0145, 'c:red', o).pole(0, 0, -0.06, 0.10, 0.026, 'c:black', { seg: lod ? 4 : 8, thin: false }).build();
      const w = PANEL / 2, r = big ? 0.0155 : 0.0140; for (const s of [-1, 1]) { k.pole(s * w, 0, -0.25, 1.86, r, 'c:red', o); if (!lod) k.pole(s * w, 0, -0.05, 0.09, 0.024, 'c:black', { seg: 8, thin: false }); }
      return k.cloth(-w, w, 1.02, 1.52, -0.004, 'gate:rouge', { mirror: true, nx: lod ? 1 : 8, ny: lod ? 1 : 3, part: 2, emit: 0.16, flutter: lod ? null : (u, v) => 0.021 * Math.sin(Math.PI * u) * (0.75 + 0.5 * Math.abs(v - 0.5)) }).build();
    };
    this.pool = new Scatter(ctx, material, kit(0), kit(1), { lod: 38, cull: sl ? 330 : 460 }); this.poles = []; this.obs = [];
    const C = (a, b) => { const p = atlas.get(a), q = atlas.get(b); return [q.u0 - p.u0, q.v0 - p.v0]; }, cells = { rouge: [0, 0, 0, 0], bleu: [...C('c:red', 'c:blue'), ...C('gate:rouge', 'gate:bleu')] };
    course.gates.forEach((g, i) => {
      const a = g.heading * DEG, rx = Math.cos(a), rz = Math.sin(a), turn = g.turn || 1, ends = i === 0 || i === course.gates.length - 1 || g.outer === true;
      for (const side of [-1, 1]) {
        if (sl && side !== turn && !ends) continue;                              // single pole slalom: the outer pole only where the rules keep it
        const off = side * (g.width / 2 + (sl ? 0 : PANEL / 2)), x = g.x + rx * off, z = g.z + rz * off, y = map.height(x, z), it = this.pool.add(x, y, z, a, cells[g.color] ?? cells.rouge);
        const q = { it, i, side, x, y, z, c: rx, s: rz, lx: 0, lz: 0, vx: 0, vz: 0, k: sl ? 270 : 150, d: sl ? 4.2 : 3.4, h: this.course.heading }; this.poles.push(q); q.tilt = (Math.sin(i * 7.3 + side) * 0.018);
        this.#pose(q); const near = side * g.width / 2;
        for (const o of sl ? [off] : [near, near + side * PANEL]) this.obs.push(obstacles.add({ x: g.x + rx * o, z: g.z + rz * o, r: 0.03, top: 1.8, kind: 'gate', gate: i, side }));
      }
    });
    this.pool.build(parent);
  }
  /** Knocks the pole(s) of gate i on one side; speed in m/s along the travel direction of the skier. */
  hit(i, side, speed = 12) {
    const v = this.ctx.player?.vel;
    for (const p of this.poles) if (p.i === i && p.side === side) {
      const n = v ? Math.hypot(v.x, v.z) || 1 : 1, dx = v ? v.x / n : p.s, dz = v ? v.z / n : -p.c, k = Math.min(34, 6 + speed * 1.55);      // rad/s given by the shin guard
      p.vx += dx * k + p.c * side * k * 0.18; p.vz += dz * k + p.s * side * k * 0.18; this.active.add(p);
    }
  }
  /** Pole direction d = lean (lx, lz); the pair of a panel shears so that both poles stay planted. */
  #pose(p) {
    const a = Math.hypot(p.lx, p.lz), s = a > 1e-4 ? Math.sin(a) / a : 1, dx = p.lx * s + p.c * p.tilt, dy = Math.cos(a), dz = p.lz * s + p.s * p.tilt, m = p.it.m;
    m[0] = p.c; m[1] = 0; m[2] = p.s; m[4] = dx; m[5] = dy; m[6] = dz;          // x axis along the gate line, y axis along the poles
    const nx = -p.s, nz = p.c, f = dx * nx + dz * nz, l = Math.hypot(dy, f) || 1; m[8] = nx * dy / l; m[9] = -f / l; m[10] = nz * dy / l; // z axis perpendicular to both (within the plane of the bend)
    this.pool.touch(p.it);
  }
  update(dt) {
    this.pool.update(); if (!this.active.size) return; const n = Math.max(1, Math.ceil(dt / 0.004)), h = dt / n;
    for (const p of this.active) {
      for (let k = 0; k < n; k++) {
        p.vx -= (p.k * p.lx + p.d * p.vx) * h; p.vz -= (p.k * p.lz + p.d * p.vz) * h; p.lx += p.vx * h; p.lz += p.vz * h;
        const a = Math.hypot(p.lx, p.lz); if (a > LIMIT) { const ux = p.lx / a, uz = p.lz / a, o = p.vx * ux + p.vz * uz; p.lx = ux * LIMIT; p.lz = uz * LIMIT; if (o > 0) { p.vx -= 1.25 * o * ux; p.vz -= 1.25 * o * uz; } }
      }
      if (Math.abs(p.lx) + Math.abs(p.lz) < 0.004 && Math.abs(p.vx) + Math.abs(p.vz) < 0.08) { p.lx = p.lz = p.vx = p.vz = 0; this.active.delete(p); } this.#pose(p);
    }
  }
  dispose() { for (const o of this.obs) this.ctx.obstacles.remove(o); this.pool.dispose(); }
}
