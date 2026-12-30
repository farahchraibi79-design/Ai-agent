/** Studio for the garage and the photo mode: freezes the run, stands the skier on the snow and lets a finger orbit the camera around him. */
import * as THREE from 'three';
import { clamp, damp } from '../core/math.js';

const T = new THREE.Vector3(), D = new THREE.Vector3();
export class Stage {
  constructor(ui) { this.ui = ui; this.on = false; this.yaw = 0; this.pitch = 0.12; this.dist = 4; this.goal = { yaw: 0, pitch: 0.12, dist: 4, x: 0, y: 0 }; this.pts = new Map(); }
  /** opt: { stand: straight pose on a gentle spot, auto: slow turntable, dist (or a function of « landscape »), fov, shiftX/shiftY: where the skier sits on screen (-1..1) } */
  begin(opt = {}) {
    const g = this.ui.game, s = g.physics?.state; if (!s) return; this.wide = innerWidth > innerHeight; opt = { ...opt, distFor: typeof opt.dist === 'function' ? opt.dist : null }; if (opt.distFor) opt.dist = opt.distFor(this.wide); this.opt = opt; this.on = true; if (!opt.photo) g.paused = true; g.rig?.setMode?.('free'); if (opt.stand) this.stand(s);
    const c = g.ctx.camera; this.fov = opt.fov ?? 34; T.copy(s.pos); D.subVectors(c.position, T); this.goal.yaw = this.yaw = opt.stand ? s.heading + 0.5 : Math.atan2(D.x, -D.z); this.goal.pitch = this.pitch = opt.stand ? 0.1 : clamp(Math.atan2(D.y - 1, Math.hypot(D.x, D.z)), -0.1, 1.2); this.goal.dist = this.dist = opt.dist ?? clamp(D.length(), 2.5, 14); this.idle = 0; this.height = opt.height ?? 0.95;
  }
  /** Gentle, open spot near the skier, facing across the slope. */
  stand(s) {
    const g = this.ui.game, map = g.ctx.map, N = new THREE.Vector3(); let best = null; const base = map.json.pistes[0]?.points ?? [[s.pos.x, s.pos.z]];
    for (const p of map.json.pistes) for (let i = 1; i < p.points.length - 1; i += 3) { const q = p.points[i]; map.normal(q[0], q[1], N, 3); const a = N.y; if (!best || a > best.a) best = { a, x: q[0], z: q[1] }; if (a > 0.995) break; } best ??= { x: base[0][0], z: base[0][1] };
    map.normal(best.x, best.z, N, 3); const h = (Math.atan2(N.x, -N.z) * 180) / Math.PI + 90; g.mode?.exit?.(); g.mode = null; g.physics.reset(best.x, best.z, h, 0); s.vel.set(0, 0, 0); s.speed = 0; s.flex = 0.22; s.tuck = s.brake = s.edge = s.lean = s.skid = 0; g.ctx.focus.copy(s.pos); this.pose(1 / 60, 30);
  }
  pose(dt, n = 1) { const g = this.ui.game, s = g.physics?.state; if (!s) return; for (let i = 0; i < n; i++) g.skier?.update?.(dt, s); }
  end() { if (!this.on) return; this.on = false; this.pts.clear(); this.ui.game.ctx.camera.clearViewOffset?.(); if (!this.opt.photo) this.ui.game.paused = false; }
  /** Drag to orbit, pinch or wheel to zoom. */
  bind(n) {
    n.style.touchAction = 'none'; const P = this.pts, G = this.goal;
    n.addEventListener('pointerdown', (e) => { if (e.target !== n) return; try { n.setPointerCapture(e.pointerId); } catch { /* synthetic */ } P.set(e.pointerId, [e.clientX, e.clientY]); this.idle = 0; });
    n.addEventListener('pointermove', (e) => {
      const p = P.get(e.pointerId); if (!p) return; const dx = e.clientX - p[0], dy = e.clientY - p[1]; this.idle = 0;
      if (P.size === 1) { G.yaw += dx * 0.0075; G.pitch = clamp(G.pitch + dy * 0.005, -0.12, 1.35); } else { const o = [...P.entries()].find(([k]) => k !== e.pointerId)?.[1]; if (o) { const a = Math.hypot(p[0] - o[0], p[1] - o[1]), b = Math.hypot(e.clientX - o[0], e.clientY - o[1]); if (a > 8) G.dist = clamp((G.dist * a) / Math.max(8, b), this.opt.min ?? 1.6, this.opt.max ?? 40); } }
      p[0] = e.clientX; p[1] = e.clientY;
    });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) n.addEventListener(t, (e) => P.delete(e.pointerId)); n.addEventListener('wheel', (e) => { e.preventDefault(); G.dist = clamp(G.dist * Math.exp(e.deltaY * 0.0012), this.opt.min ?? 1.6, this.opt.max ?? 40); }, { passive: false });
  }
  key(a) { const G = this.goal; if (a === 'left') G.yaw -= 0.18; else if (a === 'right') G.yaw += 0.18; else if (a === 'up') G.pitch = clamp(G.pitch + 0.1, -0.12, 1.35); else if (a === 'down') G.pitch = clamp(G.pitch - 0.1, -0.12, 1.35); this.idle = 0; }
  update(dt) {
    if (!this.on) return; const g = this.ui.game, s = g.physics?.state, cam = g.ctx.camera, G = this.goal; if (!s) return; this.idle += dt; if (this.opt.auto && this.idle > 1.4 && !this.ui.calm) G.yaw += dt * 0.32;
    this.yaw = damp(this.yaw, G.yaw, 9, dt); this.pitch = damp(this.pitch, G.pitch, 9, dt); this.dist = damp(this.dist, G.dist, 9, dt); if (!this.opt.photo) { if (this.opt.stand) this.pose(dt); for (const sys of g.systems ?? []) sys.update(0, s); }   // light and shadows follow the camera while the simulation is stopped
    const c = Math.cos(this.pitch) * this.dist; T.copy(s.pos); T.y += this.height; cam.position.set(T.x + Math.sin(this.yaw) * c, T.y + Math.sin(this.pitch) * this.dist, T.z - Math.cos(this.yaw) * c); const ground = g.ctx.map.height(cam.position.x, cam.position.z) + 0.3; if (cam.position.y < ground) cam.position.y = ground;
    const w = innerWidth, h = innerHeight; if (w > h !== this.wide) { this.wide = w > h; if (this.opt.distFor) G.dist = this.opt.distFor(this.wide); }      // the phone has been turned
    const k = this.opt.shift?.(w > h) ?? [0, 0]; cam.fov = this.fov * (w > h ? 1 : 1.25); if (k[0] || k[1]) cam.setViewOffset(w, h, -k[0] * w * 0.5, -k[1] * h * 0.5, w, h); else if (cam.view?.enabled) cam.clearViewOffset(); cam.updateProjectionMatrix(); cam.lookAt(T);
  }
}
