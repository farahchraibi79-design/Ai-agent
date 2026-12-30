/**
 * Ghosts: the best run of a course, 20 poses per second, stored as second-order deltas in variable-length bytes (about 9 bytes per pose,
 * 20 kB for a two-minute race), base64 in storage. A small index keeps the total under a fixed budget by dropping the oldest runs.
 */
import { wrapAngle } from '../core/math.js';
import { PENALTY, Referee } from './gates.js';

export const GHOST_HZ = 20;
const VERSION = 1, INDEX = 'ghosts', BUDGET = 700_000, MAX_TIME = 420;
// Channel: [state reader, unit]. Heading is unwrapped while recording so that deltas stay small.
const CHANNELS = [0.02, 0.02, 0.02, 0.01, 0.02, 0.02, 0.05, 0.1]; // x y z heading lean flex tuck air-yaw/pitch packed separately
const N = CHANNELS.length + 2;                                     // + pitch, flags

export class GhostRecorder {
  constructor() { this.rows = new Int32Array(N * GHOST_HZ * 60); this.reset(); }
  reset() { this.n = 0; this.t = 0; this.head = 0; this.last = 0; }
  /** time: race time in seconds. Samples itself at 20 Hz. */
  sample(time, s) {
    if (time < this.n / GHOST_HZ || this.n >= MAX_TIME * GHOST_HZ) return; if ((this.n + 1) * N > this.rows.length) { const r = new Int32Array(this.rows.length * 2); r.set(this.rows); this.rows = r; }
    if (this.n === 0) this.head = s.heading; else this.head += wrapAngle(s.heading - this.last); this.last = s.heading;
    const r = this.rows, k = this.n * N, C = CHANNELS;
    r[k] = Math.round(s.pos.x / C[0]); r[k + 1] = Math.round(s.pos.y / C[1]); r[k + 2] = Math.round(s.pos.z / C[2]); r[k + 3] = Math.round(this.head / C[3]); r[k + 4] = Math.round(s.lean / C[4]); r[k + 5] = Math.round(s.flex / C[5]);
    r[k + 6] = Math.round(s.tuck / C[6]); r[k + 7] = Math.round(s.air.yaw / C[7]); r[k + 8] = Math.round(s.air.pitch / C[7]); r[k + 9] = (s.airborne ? 1 : 0) | (s.crashed ? 2 : 0); this.n++;
  }
  encode() { return encode(this.rows, this.n); }
}

function encode(rows, n) {
  const out = [VERSION, GHOST_HZ, n & 255, n >> 8]; // channel by channel: neighbours are alike
  for (let c = 0; c < N; c++) { let a = 0, b = 0; for (let i = 0; i < n; i++) { const v = rows[i * N + c], p = i < 2 ? (i ? a : 0) : 2 * a - b; let d = v - p; d = d >= 0 ? d * 2 : -d * 2 - 1; while (d > 127) { out.push((d & 127) | 128); d = Math.floor(d / 128); } out.push(d); b = a; a = v; } }
  let s = ''; for (let i = 0; i < out.length; i += 4096) s += String.fromCharCode(...out.slice(i, i + 4096)); return btoa(s);
}
/** Returns {n, hz, rows Float32Array(n * 10)} in real units, or null when the data is unreadable. */
export function decode(text) {
  try {
    const s = atob(text), b = (i) => s.charCodeAt(i); if (b(0) !== VERSION) return null; const hz = b(1), n = b(2) | (b(3) << 8), rows = new Float32Array(n * N); let p = 4; const U = [...CHANNELS, CHANNELS[7], 1];
    for (let c = 0; c < N; c++) { let a = 0, q = 0; for (let i = 0; i < n; i++) { let d = 0, m = 1, k; do { k = b(p++); if (k !== k) return null; d += (k & 127) * m; m *= 128; } while (k & 128); d = d & 1 ? -(d + 1) / 2 : d / 2; const v = d + (i < 2 ? (i ? a : 0) : 2 * a - q); q = a; a = v; rows[i * N + c] = v * U[c]; } }
    return n > 1 ? { n, hz, rows } : null;
  } catch { return null; }
}

/** Plays a decoded ghost into a skier state (see player/physics.js createSkierState), deriving speed, edge and skis from the motion. */
export class GhostPlayer {
  constructor(data) { this.d = data; this.duration = (data.n - 1) / data.hz; this.done = false; }
  sample(time, s, map) {
    const { n, hz, rows: r } = this.d, f = Math.min(n - 1.001, Math.max(0, time * hz)), i = Math.floor(f), t = f - i, k = i * N, j = k + N; this.done = time >= this.duration;
    // Cubic Hermite on the position: 20 Hz poses, no visible corners at 30 m/s.
    const a = Math.max(0, i - 1) * N, b = Math.min(n - 1, i + 2) * N, t2 = t * t, t3 = t2 * t, h0 = 2 * t3 - 3 * t2 + 1, h1 = t3 - 2 * t2 + t, h2 = -2 * t3 + 3 * t2, h3 = t3 - t2;
    const px = (c) => r[k + c] * h0 + (r[j + c] - r[a + c]) * 0.5 * h1 + r[j + c] * h2 + (r[b + c] - r[k + c]) * 0.5 * h3, L = (c) => r[k + c] + (r[j + c] - r[k + c]) * t;
    s.pos.set(px(0), px(1), px(2)); s.vel.set((r[j] - r[k]) * hz, (r[j + 1] - r[k + 1]) * hz, (r[j + 2] - r[k + 2]) * hz); if (this.done) s.vel.set(0, 0, 0);
    s.speed = s.vel.length(); s.heading = wrapAngle(L(3)); s.lean = L(4); s.edge = s.lean * 1.05; s.flex = L(5); s.tuck = L(6); s.air.yaw = L(7); s.air.pitch = L(8); s.airborne = (r[k + 9] & 1) === 1; s.crashed = (r[k + 9] & 2) === 2; s.airTime = s.airborne ? s.airTime + 0.016 : 0; s.time = time;
    s.spray = 0; s.skid = 0; s.load = 1; if (map && !s.airborne) s.pos.y = Math.max(s.pos.y, map.height(s.pos.x, s.pos.z)); return s;
  }
}

/** Race times at which the ghost took a penalty: the referee judges his recorded path again. The number of misses is that of his official time. */
export function ghostPenalties(data, course, total) {
  const at = [], raw = (data.n - 1) / data.hz, R = new Referee(course, { onGate: (i, ok, t) => { if (!ok) at.push(t); } }); R.maxRow = Infinity; for (let i = 1; i < data.n; i++) { const a = (i - 1) * N, b = i * N, r = data.rows; R.advance(r[a], r[a + 2], r[b], r[b + 2], (i - 1) / data.hz, i / data.hz); }
  const n = Math.max(0, Math.round((total - raw) / PENALTY)); while (at.length < n) at.push(raw); at.length = n; return at;
}

/** Size-bounded store: one ghost per course. */
export class GhostStore {
  constructor(store, budget = BUDGET) { this.store = store; this.budget = budget; }
  #index() { const l = this.store.get(INDEX, []); return Array.isArray(l) ? l.filter((e) => e && typeof e.key === 'string') : []; }
  get(key) { const t = this.store.get(`ghost.${key}`, null); return typeof t === 'string' ? decode(t) : null; }
  /** Official time of the stored run, penalties included. */
  time(key) { const t = this.#index().find((e) => e.key === key)?.time; return Number.isFinite(t) ? t : null; }
  /** Forgets every ghost. */
  clear() { for (const e of this.#index()) this.store.set(`ghost.${e.key}`, null); this.store.set(INDEX, []); }
  has(key) { return this.#index().some((e) => e.key === key); }
  put(key, text, time) {
    if (text.length > this.budget) return false; const list = this.#index().filter((e) => e.key !== key); list.push({ key, size: text.length, time, at: Date.now() });
    let total = list.reduce((n, e) => n + e.size, 0); while (total > this.budget && list.length > 1) { const old = list.shift(); total -= old.size; this.store.set(`ghost.${old.key}`, null); }
    this.store.set(`ghost.${key}`, text); this.store.set(INDEX, list); return this.store.get(`ghost.${key}`, null) === text; // false when the quota refused it
  }
}
