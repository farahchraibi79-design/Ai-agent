/**
 * A loaded mountain: height grids, masks and every spatial query the game makes. World units are metres.
 * near  1 m grid actually skied on   far  ~32 m grid, +-16 km   outer  240 m grid, +-61 km
 */
import { featureOffset, prepareFeature } from '../world/features.js';
import { clamp, smoothstep } from './math.js';

const BASE = new URL('../../assets/maps/', import.meta.url).href;

export async function loadMap(id, onProgress = () => {}) {
  const dir = `${BASE}${id}/`;
  const json = await (await fetch(`${dir}map.json`)).json();
  const worker = new Worker(new URL('./map.worker.js', import.meta.url), { type: 'module' });
  let done = 0; const total = 4, tick = (v) => { onProgress(++done / total); return v; };
  const jobs = new Map(); let n = 0;
  worker.onmessage = ({ data }) => { const j = jobs.get(data.id); jobs.delete(data.id); data.error ? j.no(new Error(data.error)) : j.ok(data); };
  worker.onerror = (e) => { for (const j of jobs.values()) j.no(new Error(e.message || 'map worker failed')); };
  const run = (job) => new Promise((ok, no) => { jobs.set(++n, { ok, no }); worker.postMessage({ ...job, id: n }); });
  const grid = (g, kind) => run({ kind, url: dir + g.file, w: g.w, h: g.h, min: g.min, q: g.q, x0: g.x0, z0: g.z0, res: g.res, masks: g.masks && dir + g.masks, pistes: g.masks && json.pistes }).then(tick);
  try {
    const [near, far, outer, trees] = await Promise.all([grid(json.near, 'near'), grid(json.far, 'far'), grid(json.outer, 'outer'),
      fetch(dir + json.trees.file).then((r) => r.arrayBuffer()).then(tick)]);
    return new GameMap(dir, json, { ...json.near, ...near }, { ...json.far, ...far }, { ...json.outer, ...outer }, trees);
  } finally { worker.terminate(); }
}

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
    const row = (k) => d[k - 1] * a0 + d[k] * a1 + d[k + 1] * a2 + d[k + 2] * a3, k = j * w + i;
    return row(k - w) * b * (-0.5 + b * (1 - 0.5 * b)) + row(k) * (1 + b * b * (1.5 * b - 2.5)) + row(k + w) * b * (0.5 + b * (2 - 1.5 * b)) + row(k + 2 * w) * b * b * (0.5 * b - 0.5);
  }
}

/** Uniform hash of vertical capsules (trees, rocks, poles, buildings). kind: 'tree'|'rock'|'gate'|'post'|'building'|'net'|'person'. */
export class Obstacles {
  constructor(cell = 8) { this.cell = cell; this.map = new Map(); }
  add(o) { const k = this.#key(o.x, o.z); (this.map.get(k) ?? this.map.set(k, []).get(k)).push(o); return o; }   // {x,z,r,top?,kind,hit?}
  remove(o) { const a = this.map.get(this.#key(o.x, o.z)), i = a?.indexOf(o) ?? -1; if (i >= 0) a.splice(i, 1); }
  /** Calls fn(o, distance) for every obstacle whose surface lies within r of (x,z). */
  query(x, z, r, fn) {
    const c = this.cell, R = r + 4;
    for (let i = Math.floor((x - R) / c); i <= Math.floor((x + R) / c); i++) for (let j = Math.floor((z - R) / c); j <= Math.floor((z + R) / c); j++) {
      const a = this.map.get(i * 73856093 ^ j * 19349663); if (!a) continue;
      for (const o of a) { const d = Math.hypot(o.x - x, o.z - z) - o.r; if (d <= r) fn(o, d); }
    }
  }
  #key(x, z) { return Math.floor(x / this.cell) * 73856093 ^ Math.floor(z / this.cell) * 19349663; }
}
