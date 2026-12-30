/**
 * Records the complete skier state for the replay. The layout is discovered from the state object itself (numbers, flags, names, vectors,
 * quaternions, nested objects), so anything the physics adds later is replayed too. Fixed memory, no garbage while recording.
 */
const NUM = 0, ANGLE = 1, FLAG = 2, NAME = 3, QUAT = 4, SKIP = new Set(['ski', 'params', 'time']);

/** Flat list of accessors: {o, k, type}. */
function layout(root) {
  const list = [], walk = (o, depth) => {
    for (const k of Object.keys(o)) {
      if (SKIP.has(k)) continue; const v = o[k], t = typeof v;
      if (t === 'number') list.push({ o, k, type: k === 'heading' ? ANGLE : NUM }); else if (t === 'boolean') list.push({ o, k, type: FLAG }); else if (v === null || t === 'string') list.push({ o, k, type: NAME });
      else if (v?.isQuaternion) list.push({ o: v, k: null, type: QUAT }); else if (v?.isVector3) for (const c of ['x', 'y', 'z']) list.push({ o: v, k: c, type: NUM });
      else if (t === 'object' && depth < 3 && !ArrayBuffer.isView(v)) walk(v, depth + 1);
    }
  };
  walk(root, 0); return list;
}
const width = (list) => list.reduce((n, a) => n + (a.type === QUAT ? 4 : 1), 0);

export class Recorder {
  /** hz of the samples, seconds kept (older ones are overwritten). extra: numbers the mode wants replayed (avalanche front...). */
  constructor({ hz = 40, seconds = 240, extra = 4 } = {}) { this.hz = hz; this.cap = hz * seconds; this.extra = extra; this.data = null; this.names = [null]; this.events = []; this.reset(); }
  reset() { this.n = 0; this.t = 0; this.clock = 0; this.events.length = 0; }
  /** Starts a new recording of `state`. */
  bind(state) { this.#link(state); this.stride = width(this.list) + this.extra; if (!this.data || this.data.length !== this.stride * this.cap) this.data = new Float32Array(this.stride * this.cap); this.reset(); }
  #link(state) { this.state = state; this.pos = state.pos; this.list = layout(state); }
  get duration() { return Math.max(0, Math.min(this.n, this.cap) - 1) / this.hz; }
  /** Start of what is still in memory, seconds since the beginning of the run. */
  get offset() { return Math.max(0, this.n - this.cap) / this.hz; }
  event(type, payload) { if (this.events.length < 4000) this.events.push({ t: this.clock, type, payload: { ...payload } }); }

  sample(dt, extra) {
    this.clock += dt; if (this.clock * this.hz < this.n) return; if (this.state.pos !== this.pos) this.#link(this.state); // physics.reset() replaced the vectors
    const d = this.data, k0 = (this.n++ % this.cap) * this.stride; let k = k0;
    for (const a of this.list) {
      if (a.type === QUAT) { d[k++] = a.o.x; d[k++] = a.o.y; d[k++] = a.o.z; d[k++] = a.o.w; } else if (a.type === NAME) { const v = a.o[a.k]; let i = this.names.indexOf(v ?? null); if (i < 0) i = this.names.push(v) - 1; d[k++] = i; } else d[k++] = +a.o[a.k];
    }
    if (extra) for (let i = 0; i < this.extra; i++) d[k + i] = extra[i] ?? 0;
  }

  /** Writes the pose at time t (s from the start of the kept part) into the bound state, or into `list` made with layoutOf(otherState). */
  read(t, extra, list) {
    if (!list) { if (this.state.pos !== this.pos) this.#link(this.state); list = this.list; }
    const kept = Math.min(this.n, this.cap); if (kept < 2) return false; const f = Math.min(kept - 1.001, Math.max(0, t * this.hz)), i = Math.floor(f), u = f - i, first = this.n - kept, d = this.data; let a = ((first + i) % this.cap) * this.stride, b = ((first + i + 1) % this.cap) * this.stride;
    for (const c of list) {
      if (c.type === QUAT) {
        const o = c.o, s = d[a] * d[b] + d[a + 1] * d[b + 1] + d[a + 2] * d[b + 2] + d[a + 3] * d[b + 3] < 0 ? -1 : 1, x = d[a] + (s * d[b] - d[a]) * u, y = d[a + 1] + (s * d[b + 1] - d[a + 1]) * u, z = d[a + 2] + (s * d[b + 2] - d[a + 2]) * u, w = d[a + 3] + (s * d[b + 3] - d[a + 3]) * u, l = 1 / (Math.hypot(x, y, z, w) || 1);
        o.set(x * l, y * l, z * l, w * l); a += 4; b += 4; continue;
      }
      const p = d[a++], q = d[b++];
      if (c.type === NUM) c.o[c.k] = p + (q - p) * u; else if (c.type === ANGLE) { let e = q - p; e -= 2 * Math.PI * Math.round(e / (2 * Math.PI)); c.o[c.k] = p + e * u; } else if (c.type === FLAG) c.o[c.k] = (u < 0.5 ? p : q) > 0.5; else c.o[c.k] = this.names[u < 0.5 ? p : q] ?? null;
    }
    if (extra) for (let i = 0; i < this.extra; i++) extra[i] = d[a + i] + (d[b + i] - d[a + i]) * u; return true;
  }
}
export const layoutOf = layout;
