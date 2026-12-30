/**
 * A loaded mountain: height grids, masks and every spatial query the game makes. World units are metres.
 * near  1 m grid actually skied on   far  ~32 m grid, +-16 km   outer  240 m grid, +-61 km
 * Loading: core/mountain.js. No three.js and no DOM here: the loading worker plants the forest on the same class.
 */
import { featureOffset, prepareFeature } from '../world/features.js';
import { clamp, smoothstep } from './math.js';

/** Bilinear sample of a grid; clamps at the border. */
function bilinear(g, x, z) {
  const u = clamp((x - g.x0) / g.res, 0, g.w - 1.001), v = clamp((z - g.z0) / g.res, 0, g.h - 1.001);
  const i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * g.w + i, d = g.data;
  return (d[k] * (1 - a) + d[k + 1] * a) * (1 - b) + (d[k + g.w] * (1 - a) + d[k + g.w + 1] * a) * b;
}

export class GameMap {
  constructor(dir, json, near, far, outer, trees) {
    Object.assign(this, { dir, json, near, far, outer, id: json.id });
    this.features = (json.features ?? []).map(prepareFeature);
    /** Trees: Int16 x*10, Int16 z*10, Uint8 height/10 m, Uint8 variant seed. */
    this.trees = { count: json.trees.count, view: new DataView(trees) };
    this.bounds = { x0: near.x0, z0: near.z0, x1: near.x0 + (near.w - 1) * near.res, z1: near.z0 + (near.h - 1) * near.res };
  }
  tree(i, out) { const v = this.trees.view, o = i * 6; out.x = v.getInt16(o, true) / 10; out.z = v.getInt16(o + 2, true) / 10; out.height = v.getUint8(o + 4) / 10; out.seed = v.getUint8(o + 5); return out; }
  /** 1 well inside the near grid, fading to 0 over its last 48 m. The terrain shader uses the same blend. */
  nearWeight(x, z) { const b = this.bounds; return smoothstep(0, 48, Math.min(x - b.x0, b.x1 - x, z - b.z0, b.z1 - z)); }
  /** Ground without jumps. */
  ground(x, z) {
    const w = this.nearWeight(x, z);
    if (w >= 1) return this.#cubic(x, z);
    const f = this.farHeight(x, z);
    return w <= 0 ? f : f + (bilinear(this.near, x, z) - f) * w;
  }
  farHeight(x, z) {
    const f = this.far, e = Math.min(x - f.x0, f.x0 + f.w * f.res - x, z - f.z0, f.z0 + f.h * f.res - z);
    const t = smoothstep(0, 1200, e);
    return t >= 1 ? bilinear(f, x, z) : bilinear(this.outer, x, z) * (1 - t) + (t > 0 ? bilinear(f, x, z) * t : 0);
  }
  /** Skiable surface height, jumps included. */
  height(x, z) { let h = this.ground(x, z); for (const f of this.features) h += featureOffset(f, x, z); return h; }
  /** Unit surface normal (jumps included). `e` is the finite-difference step in metres. */
  normal(x, z, out, e = 0.35) { return out.set(this.height(x - e, z) - this.height(x + e, z), 2 * e, this.height(x, z - e) - this.height(x, z + e)).normalize(); }
  /** Surface make-up, each 0..1. out = {piste, mogul, rock} */
  surface(x, z, out) {
    const m = this.near.masks, u = clamp(((x - this.near.x0) / (this.near.w * this.near.res)) * m.width, 0, m.width - 1) | 0;
    const v = clamp(((z - this.near.z0) / (this.near.h * this.near.res)) * m.height, 0, m.height - 1) | 0, p = (v * m.width + u) * 4;
    out.piste = m.data[p] / 255; out.mogul = m.data[p + 1] / 255; out.rock = m.data[p + 2] / 255; return out;
  }
  /** Catmull-Rom bicubic on the near grid: C1, so edges and lips never feel faceted. */
  #cubic(x, z) {
    const g = this.near, d = g.data, w = g.w, u = (x - g.x0) / g.res, v = (z - g.z0) / g.res, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
    const a0 = a * (-0.5 + a * (1 - 0.5 * a)), a1 = 1 + a * a * (1.5 * a - 2.5), a2 = a * (0.5 + a * (2 - 1.5 * a)), a3 = a * a * (0.5 * a - 0.5);
    const b0 = b * (-0.5 + b * (1 - 0.5 * b)), b1 = 1 + b * b * (1.5 * b - 2.5), b2 = b * (0.5 + b * (2 - 1.5 * b)), b3 = b * b * (0.5 * b - 0.5), k = j * w + i, p = k - w, q = k + w, r = q + w;
    return (d[p - 1] * a0 + d[p] * a1 + d[p + 1] * a2 + d[p + 2] * a3) * b0 + (d[k - 1] * a0 + d[k] * a1 + d[k + 1] * a2 + d[k + 2] * a3) * b1
      + (d[q - 1] * a0 + d[q] * a1 + d[q + 1] * a2 + d[q + 2] * a3) * b2 + (d[r - 1] * a0 + d[r] * a1 + d[r + 1] * a2 + d[r + 2] * a3) * b3;
  }
}

const KINDS = ['tree', 'rock'], cellKey = (x, z, cell) => Math.floor(x / cell) * 73856093 ^ Math.floor(z / cell) * 19349663;
/** Uniform hash of vertical capsules (trees, rocks, poles, buildings). kind: 'tree'|'rock'|'gate'|'post'|'building'|'net'|'person'. */
export class Obstacles {
  constructor(cell = 8) { this.cell = cell; this.map = new Map(); this.sets = []; /** When it is an array, what is added is also written there. */ this.log = null; }
  add(o) { const k = this.#key(o.x, o.z); (this.map.get(k) ?? this.map.set(k, []).get(k)).push(o); this.log?.push(o); return o; }   // {x,z,r,top?,kind,hit?}
  remove(o) { const a = this.map.get(this.#key(o.x, o.z)), i = a?.indexOf(o) ?? -1; if (i >= 0) a.splice(i, 1); }
  /** Thousands at once, from ObstacleList.pack(): an object only exists once somebody comes near its cell. */
  bulk(set) { const at = new Map(); for (let i = 0; i < set.keys.length; i++) at.set(set.keys[i], i); this.sets.push({ ...set, at }); }
  #wake(k) { for (const s of this.sets) { const i = s.at.get(k); if (i === undefined) continue; s.at.delete(k); const a = this.map.get(k) ?? this.map.set(k, []).get(k), d = s.data; for (let n = s.start[i]; n < s.start[i + 1]; n++) a.push({ x: d[n * 4], z: d[n * 4 + 1], r: d[n * 4 + 2], top: d[n * 4 + 3], kind: KINDS[s.kinds[n]] }); } }
  /** Calls fn(o, distance) for every obstacle whose surface lies within r of (x,z). */
  query(x, z, r, fn) {
    const c = this.cell, R = r + 4, sets = this.sets.length;
    for (let i = Math.floor((x - R) / c); i <= Math.floor((x + R) / c); i++) for (let j = Math.floor((z - R) / c); j <= Math.floor((z + R) / c); j++) {
      const k = i * 73856093 ^ j * 19349663; if (sets) this.#wake(k); const a = this.map.get(k); if (!a) continue;
      for (const o of a) { const d = Math.hypot(o.x - x, o.z - z) - o.r; if (d <= r) fn(o, d); }
    }
  }
  #key(x, z) { return cellKey(x, z, this.cell); }
}
/** Collects obstacles in a worker (same add() as Obstacles); pack() sorts them by cell for Obstacles.bulk(). */
export class ObstacleList {
  constructor(cell = 8) { this.cell = cell; this.list = []; }
  add(o) { this.list.push(o); return o; }
  pack() {
    const l = this.list, n = l.length, key = new Int32Array(n), order = new Uint32Array(n), data = new Float32Array(n * 4), kinds = new Uint8Array(n), keys = [], start = []; for (let i = 0; i < n; i++) { key[i] = cellKey(l[i].x, l[i].z, this.cell); order[i] = i; } order.sort((a, b) => key[a] - key[b] || a - b);
    for (let i = 0; i < n; i++) { const o = l[order[i]], k = key[order[i]]; if (!i || k !== keys[keys.length - 1]) { keys.push(k); start.push(i); } data[i * 4] = o.x; data[i * 4 + 1] = o.z; data[i * 4 + 2] = o.r; data[i * 4 + 3] = o.top; kinds[i] = KINDS.indexOf(o.kind); } start.push(n);
    const value = { keys: Int32Array.from(keys), start: Uint32Array.from(start), data, kinds }; return { value, transfer: Object.values(value).map((a) => a.buffer) };
  }
}
