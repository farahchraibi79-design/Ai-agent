/**
 * Where the skier will be during the next seconds, sampled every STEP s: read from the tape in a replay, from the line of the autopilot in the
 * menu, else guessed along the piste. The television crew places its cameras from it.
 */
import { clamp, clamp01 } from '../../core/math.js';
import { Line } from './line.js';

export const STEP = 0.25, N = 73;                              // 18 s
const G = 9.81;

export class Future {
  constructor(ctx) { this.ctx = ctx; this.line = new Line(ctx); const a = () => new Float64Array(N); this.x = a(); this.y = a(); this.z = a(); /** 1 while flying */ this.air = new Uint8Array(N); /** seconds of the viewer: slow motion stretches them */ this.real = a(); /** samples that exist: the tape has an end */ this.n = N; this.known = false; this.p = { x: 0, z: 0, heading: 0, width: 0 }; this.list = null; }
  /** Fills the table from the present state. */
  read(s) { this.n = N; const r = this.ctx.game?.replay; this.known = Boolean(r?.rec?.data && this.#tape(r, s)); if (!this.known) this.#guess(s); return this; }

  #tape(r, s) {
    const rec = r.rec; if (rec.list !== this.list) { this.list = rec.list; this.at = this.fly = -1; let k = 0; for (const a of rec.list) { if (a.o === s.com && a.k === 'x') this.at = k; if (a.o === s && a.k === 'airborne') this.fly = k; k += a.type === 4 || a.o?.isQuaternion ? 4 : 1; } } if (this.at < 0) return false;
    const kept = Math.min(rec.n, rec.cap), first = rec.n - kept, d = rec.data; if (kept < 3) return false; let real = 0; this.n = 0;
    for (let i = 0; i < N; i++) {
      const t = r.t + i * STEP, f = clamp(t * rec.hz, 0, kept - 1.001), j = Math.floor(f), u = f - j, a = ((first + j) % rec.cap) * rec.stride, b = ((first + j + 1) % rec.cap) * rec.stride, k = this.at;
      this.x[i] = d[a + k] + (d[b + k] - d[a + k]) * u; this.y[i] = d[a + k + 1] + (d[b + k + 1] - d[a + k + 1]) * u; this.z[i] = d[a + k + 2] + (d[b + k + 2] - d[a + k + 2]) * u; this.air[i] = this.fly >= 0 && d[a + this.fly] > 0.5 ? 1 : 0;
      let slow = 1; for (const w of r.flights ?? []) if (t >= w[0] && t <= w[1]) slow = 0.36; this.real[i] = real; real += STEP / (slow * Math.max(0.1, r.speed || 1)); if (t <= r.duration) this.n = i + 1;
    }
    return this.n > 1;
  }

  #guess(s) {
    const { map, input } = this.ctx, P = input?.override?.path, sub = 5, h = STEP / sub; let v = Math.max(4, s.speed), x = s.com.x, z = s.com.z, y = s.com.y, vy = s.vel.y, flying = s.airborne;
    let j = -1, lat = 0; if (P?.n > 2 && P.x) { let best = 1e9; for (let i = 0; i < P.n; i++) { const d = (P.x[i] - x) ** 2 + (P.z[i] - z) ** 2; if (d < best) { best = d; j = i; } } if (best > 400) j = -1; }
    const onPiste = j < 0 && this.line.locate(x, z) && this.line.hit.dist < 60, path = this.line.path, last = P?.end ?? 0; let at = j >= 0 ? j : onPiste ? this.line.hit.s : 0; lat = onPiste ? this.line.hit.lateral : 0;
    let ex = 0, ez = 0, hx = s.vel.x, hz = s.vel.z; const hl = Math.hypot(hx, hz) || 1; hx = hl > 1 ? hx / hl : Math.sin(s.heading); hz = hl > 1 ? hz / hl : -Math.cos(s.heading); if (j >= 0) { ex = x - P.x[j]; ez = z - P.z[j]; }
    for (let i = 0; i < N; i++) {
      this.x[i] = x; this.y[i] = y; this.z[i] = z; this.air[i] = flying ? 1 : 0; this.real[i] = i * STEP;
      for (let q = 0; q < sub; q++) {
        const ox = x, oz = z;
        if (j >= 0) { const k = clamp(at, 0, P.n - 1.001), a = Math.floor(k), u = k - a, fade = Math.exp(-(i + q / sub) * STEP * 0.8); if (at < last) { v += (Math.min(P.v?.[a] ?? v, v + 4) - v) * h * 0.5; at += v * h; } x = P.x[a] + (P.x[a + 1] - P.x[a]) * u + ex * fade; z = P.z[a] + (P.z[a + 1] - P.z[a]) * u + ez * fade; }
        else if (onPiste) { at += v * h; path.at(Math.min(at, path.length + 20), this.p); const l = lat * Math.exp(-(i + q / sub) * STEP * 0.25); x = this.p.x + Math.cos(this.p.heading) * l; z = this.p.z + Math.sin(this.p.heading) * l; }
        else { x += hx * v * h; z += hz * v * h; }
        const g = map.height(x, z) + 0.92; if (flying) { vy -= G * h; y += vy * h; if (y <= g) { y = g; flying = false; } } else { const drop = g - y; if (drop < -0.35 && this.#lip(ox, oz)) { flying = true; y += vy * h; } else { vy = clamp(drop / h, -25, 8); y = g; } }
      }
    }
  }
  /** Has the edge of a jump just been crossed? */
  #lip(x, z) { for (const f of this.ctx.map.features ?? []) { const dx = x - f.x, dz = z - f.z, u = dx * f.sx + dz * f.sz; if (Math.abs(u) < 2.5 && Math.abs(dz * f.sx - dx * f.sz) < f.width / 2) return true; } return false; }

  /** Interpolated position t seconds from the moment of read(). */
  pos(t, out) { const f = clamp(t / STEP, 0, this.n - 1.001), i = Math.floor(f), u = f - i; out.x = this.x[i] + (this.x[i + 1] - this.x[i]) * u; out.y = this.y[i] + (this.y[i + 1] - this.y[i]) * u; out.z = this.z[i] + (this.z[i + 1] - this.z[i]) * u; return out; }
  /** Unit direction of travel around t, turns averaged out, and speed in m/s. */
  way(t, out, half = 1.3) {
    const T = (this.n - 1) * STEP, a = clamp(t - half, 0, Math.max(0, T - 0.5)), b = clamp(t + half, a + 0.5, Math.max(a + 0.5, T)); this.pos(a, out); const x = out.x, y = out.y, z = out.z; this.pos(b, out); const dx = out.x - x, dy = out.y - y, dz = out.z - z, l = Math.hypot(dx, dz) || 1; out.v = Math.hypot(l, dy) / (b - a); out.x = dx / l; out.y = dy / l; out.z = dz / l; return out;
  }
  /** Viewer seconds from now to t, and back. */
  viewer(t) { const f = clamp(t / STEP, 0, N - 1.001), i = Math.floor(f); return this.real[i] + (this.real[i + 1] - this.real[i]) * (f - i); }
  when(real) { let i = 0; while (i < N - 2 && this.real[i + 1] < real) i++; return (i + clamp01((real - this.real[i]) / (this.real[i + 1] - this.real[i] || 1))) * STEP; }
  /** Next flight of at least `min` seconds starting after t: writes [take-off, landing] into out, or returns false. */
  flight(t, out, min = 0.5) { for (let i = Math.max(0, Math.ceil(t / STEP)); i < this.n; i++) if (this.air[i]) { let k = i; while (k < this.n - 1 && this.air[k + 1]) k++; if ((k - i + 1) * STEP >= min) { out[0] = (i - 0.5) * STEP; out[1] = (k + 0.5) * STEP; return true; } i = k; } return false; }
}
