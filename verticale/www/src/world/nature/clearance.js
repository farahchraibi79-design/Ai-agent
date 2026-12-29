/** Places where nature must keep out: pistes, gates, jumps, lifts, buildings. Pure function of map.json and the masks. */
const S = {};
export class Clearance {
  constructor(map) {
    this.map = map; const j = map.json, pts = this.points = new Map(), add = (x, z, r) => { const k = this.#key(x, z); (pts.get(k) ?? pts.set(k, []).get(k)).push([x, z, r]); };
    for (const c of j.courses ?? []) { for (const g of c.gates ?? []) add(g.x, g.z, 6 + (g.width ?? 6) / 2); for (const p of [c.start, c.finish]) if (p) add(p[0], p[1], 16); }
    for (const f of j.features ?? []) { const a = (f.heading * Math.PI) / 180, s = Math.sin(a), c = -Math.cos(a); for (let d = -(f.length ?? 10) - 12; d <= 45; d += 6) add(f.x + s * d, f.z + c * d, 6 + (f.width ?? 8) / 2); }
    for (const b of j.buildings ?? []) add(b.x, b.z, 14);
    for (const l of j.lifts ?? []) { const [x0, z0] = l.from, [x1, z1] = l.to, L = Math.hypot(x1 - x0, z1 - z0); for (let d = 0; d <= L; d += 6) add(x0 + ((x1 - x0) * d) / L, z0 + ((z1 - z0) * d) / L, 7); }
  }
  #key(x, z) { return Math.floor(x / 24) * 73856093 ^ Math.floor(z / 24) * 19349663; }
  /** Largest piste mask found within r metres. */
  piste(x, z, r = 0) { let p = this.map.surface(x, z, S).piste; if (r) for (let k = 0; k < 6; k++) p = Math.max(p, this.map.surface(x + Math.cos(k * 1.047) * r, z + Math.sin(k * 1.047) * r, S).piste); return p; }
  /** True when a thing of radius r may stand at (x, z). */
  free(x, z, r = 0) {
    if (this.piste(x, z, r + 1.5) > 0.03) return false;
    for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) { const a = this.points.get(this.#key(x + i * 24, z + k * 24)); if (a) for (const p of a) if (Math.hypot(p[0] - x, p[1] - z) < p[2] + r) return false; }
    return true;
  }
}
