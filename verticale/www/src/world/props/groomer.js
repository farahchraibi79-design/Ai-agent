/** The piste basher: parked by the station in daytime, combing a quiet piste at night with its work lights on. */
import * as THREE from 'three';
import { headingOf } from '../../core/math.js';
import { centreLine } from './resort.js';
const M = new THREE.Matrix4(), X = new THREE.Vector3(), N = new THREE.Vector3(), Z = new THREE.Vector3();

export class Groomer {
  constructor(yard) {
    this.yard = yard; const { map } = yard, pistes = map.json.pistes ?? []; if (!pistes.length) return; this.night = yard.night; this.s = 0; this.dir = 1;
    this.it = yard.batch.add('groomer', M.identity(), { near: 60, far: 1400 }); this.obs = null; const a = yard.models['groomer@0'].anchors; this.glow = a.glow[0]; this.halos = this.night || yard.dim ? [yard.halos.add(0, -900, 0, 5.5, '#fff1d2', 1.5), yard.halos.add(0, -900, 0, 2.4, '#ff8a1c', 1.3)] : null; this.beacon = a.beacon[0];
    if (this.night) this.avoid(null); else { // parked on the flattest spot near a lift station (or the foot of the last piste)
      const ends = (map.json.lifts ?? []).flatMap((l) => [l.from, l.to]), e = pistes[pistes.length - 1].points.at(-1); if (!ends.length) ends.push([e[0], e[1]]); let best = null, top = 0.93; const surf = {};
      for (const [x, z] of ends) for (let r = 24; r < 52; r += 7) for (let a = 0; a < 6.28; a += 0.5) { const q = [x + Math.cos(a) * r, z + Math.sin(a) * r]; map.normal(q[0], q[1], N, 3); const v = N.y - map.surface(q[0], q[1], surf).piste * 0.03; if (v > top && !yard.trees(...q, 4) && !this.#busy(...q)) { top = v; best = [...q, a]; } }
      if (best) { this.#pose(best[0], best[1], best[2] + 2.2); yard.post(best[0], best[1], 2.6, 2.9, 'building'); } else yard.batch.hide(this.it); }
  }
  #busy(x, z) { let n = 0; this.yard.ctx.obstacles.query(x, z, 5, () => n++); for (const l of this.yard.map.json.lifts ?? []) { const dx = l.to[0] - l.from[0], dz = l.to[1] - l.from[1], L = Math.hypot(dx, dz), d = Math.abs((x - l.from[0]) * dz - (z - l.from[1]) * dx) / L, s = ((x - l.from[0]) * dx + (z - l.from[1]) * dz) / L; if (d < 8 && s > -14 && s < L + 14) n++; } return n > 0; }
  /** Works on a piste where nobody races. */
  avoid(id) { if (!this.night || !this.it) return; const list = this.yard.map.json.pistes, p = list.filter((q) => q.id !== id && q.level !== 'noire')[0] ?? list.filter((q) => q.id !== id)[0]; if (!p) { this.yard.batch.hide(this.it); this.L = null; this.#lights(0, -900, 0, 0, 0, 0); return; } this.yard.batch.hide(this.it, false); this.L = centreLine(p, 4); this.s = this.L.length * 0.5; }
  #pose(x, z, h) {
    const { map } = this.yard, y = map.ground(x, z); map.normal(x, z, N, 2.2); Z.set(-Math.sin(h), 0, Math.cos(h)); X.crossVectors(N, Z).normalize(); Z.crossVectors(X, N); M.makeBasis(X, N, Z).setPosition(x, y - 0.03, z); this.yard.batch.move(this.it, M);
    if (this.halos) { const g = this.glow, b = this.beacon; X.set(g[0], g[1], g[2] - 0.5).applyMatrix4(M); N.set(b[0], b[1], b[2]).applyMatrix4(M); this.#lights(X.x, X.y, X.z, N.x, N.y, N.z); }
  }
  #lights(a, b, c, d, e, f) { if (!this.halos) return; this.yard.halos.move(this.halos[0], a, b, c); this.yard.halos.move(this.halos[1], d, e, f); }
  update(dt) {
    if (!this.L || !this.it) return; this.s += (dt * 3.2 * this.dir) / 4; if (this.s > this.L.length - 6) this.dir = -1; else if (this.s < 5) this.dir = 1; const i = Math.max(0, Math.min(this.L.length - 2, Math.floor(this.s))), f = this.s - i, a = this.L[i], b = this.L[i + 1], h = headingOf((b[0] - a[0]) * this.dir, (b[1] - a[1]) * this.dir), lane = this.dir > 0 ? 6 : -6, x = a[0] + (b[0] - a[0]) * f + Math.cos(h) * lane * this.dir, z = a[1] + (b[1] - a[1]) * f + Math.sin(h) * lane * this.dir;
    this.#pose(x, z, h); const { obstacles } = this.yard.ctx; if (this.obs && Math.hypot(this.obs.x - x, this.obs.z - z) < 1.5) return; if (this.obs) obstacles.remove(this.obs); this.obs = obstacles.add({ x, z, r: 2.6, top: 2.9, kind: 'building' });
  }
}
