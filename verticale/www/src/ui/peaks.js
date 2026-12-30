/**
 * Orientation table: names and elevations of the real summits, pinned to the live 3D mountain behind the home screen.
 * A name is shown only when its summit is really in view (line of sight against the height map, a few tests per frame).
 */
import { el, flag } from './dom.js';
import { int } from './format.js';
import * as THREE from 'three';

const V = new THREE.Vector3(), F = new THREE.Vector3();
export class Peaks {
  constructor(ui, root) { this.ui = ui; this.ctx = ui.ctx; this.root = el('div.peaks', { 'aria-hidden': 'true' }); root.append(this.root); this.map = null; this.list = []; this.i = 0; this.on = false; }
  build(map) {
    this.map = map; this.list = (map.json.pois ?? []).filter((p) => p.name && p.elev > 0 && Number.isFinite(p.x)).map((p) => { const n = el('div.peak', null, el('p', null, el('b', null, p.name), el('span', null, `${int(p.elev)} m`)), el('i')); return { p, n, y: Math.max(map.height(p.x, p.z), p.elev - 60) + 12, seen: false, x: 0, tx: 0, dx: 0, sy: 0, w: 0 }; }).sort((a, b) => b.p.elev - a.p.elev).slice(0, 16);
    this.root.replaceChildren(...this.list.map((q) => q.n)); this.wide = 0;
  }
  /** Straight line from the camera to the summit above the terrain? */
  visible(q) {
    const c = this.ctx.camera.position, m = this.map, dx = q.p.x - c.x, dy = q.y - c.y, dz = q.p.z - c.z, d = Math.hypot(dx, dz); let step = 12;
    for (let s = 15; s < d - 260; s += step) { const t = s / d; if (m.height(c.x + dx * t, c.z + dz * t) > c.y + dy * t + 4) return false; step = Math.min(420, 10 + s * 0.09); } return true;
  }
  /** Names must stay clear of the header: 68 px of label above the summit. */
  top() { if (this.size !== innerWidth * 1e4 + innerHeight) { const r = this.ui.root.querySelector('.s-home .top .wm')?.getBoundingClientRect(); if (!r?.height) return 170; this.size = innerWidth * 1e4 + innerHeight; this.bar = r.bottom + 80; this.edge = Math.max(8, r.left - 10); } return this.bar; }
  update(dt, want) {
    const map = this.ctx.map, on = want && Boolean(map); if (on !== this.on) { this.on = on; flag(this.root, 'on', on); } if (!on) return; if (map !== this.map) { this.build(map); this.fresh = true; } if (!this.list.length) return; if (this.fresh) { this.fresh = false; for (const q of this.list) q.seen = this.visible(q); }
    this.i = (this.i + 1) % this.list.length; const test = this.list[this.i]; test.seen = this.visible(test);
    const cam = this.ctx.camera, w = innerWidth, h = innerHeight, top = this.top(), low = h * (w > h ? 0.52 : 0.46); cam.updateMatrixWorld(); cam.getWorldDirection(F);
    if (this.wide !== w) { this.wide = w; for (const q of this.list) q.w = Math.max(q.n.firstChild.offsetWidth, 52); }
    const edge = this.edge ?? 8; let placed = 0; for (const q of this.list) {
      let show = q.seen; if (show) {
        V.set(q.p.x, q.y, q.p.z).sub(cam.position); show = V.dot(F) > 0; if (show) { V.set(q.p.x, q.y, q.p.z).project(cam); q.x = (V.x * 0.5 + 0.5) * w; q.sy = (0.5 - V.y * 0.5) * h; const half = q.w / 2; q.tx = Math.max(edge + half, Math.min(w - edge - half, q.x)); show = Math.abs(q.tx - q.x) < half - 6 && q.sy > top && q.sy < low; }      // near the edge the name slides inwards, the tick stays on the summit
        for (let k = 0; show && k < placed; k++) { const o = this.shown[k]; const near = Math.abs(o.tx - q.tx) - (o.w + q.w) / 2, dy = q.sy - o.sy; if (near < 6 && Math.abs(dy) < 46 || near < 26 && dy > 0 && dy < 110) show = false; }      // neither on another name nor on the face of a higher summit
      }
      flag(q.n, 'on', show); if (show) { (this.shown ??= [])[placed++] = q; q.n.style.transform = `translate3d(${q.x.toFixed(1)}px,${q.sy.toFixed(1)}px,0)`; const dx = Math.round(q.tx - q.x); if (dx !== q.dx) { q.dx = dx; q.n.style.setProperty('--dx', `${dx}px`); } }
    }
  }
}
