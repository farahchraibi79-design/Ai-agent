/** Cameras: 'chase' | 'fpv' | 'low' | 'tv' | 'orbit' | 'free'. (bootstrap: chase only) */
import * as THREE from 'three';
import { damp } from '../core/math.js';
export class CameraRig {
  constructor(ctx) { this.ctx = ctx; this.mode = 'chase'; this.pos = new THREE.Vector3(); this.dir = new THREE.Vector3(0, 0, -1); this.snap = true; }
  setMode(m) { this.mode = m; this.snap = true; }
  update(dt, s) {
    const cam = this.ctx.camera; if (this.mode === 'free') return;
    const d = s.speed > 1.5 ? s.vel.clone().normalize() : new THREE.Vector3(Math.sin(s.heading), -0.2, -Math.cos(s.heading)); if (this.snap) this.dir.copy(d); else this.dir.lerp(d, 1 - Math.exp(-4 * dt)).normalize();
    const p = s.pos.clone().addScaledVector(this.dir, -5.2); p.y += 2.1; const g = this.ctx.map.height(p.x, p.z) + 1.0; if (p.y < g) p.y = g;
    if (this.snap) this.pos.copy(p); else { this.pos.lerp(p, 1 - Math.exp(-14 * dt)); } this.snap = false;
    cam.position.copy(this.pos); cam.fov = damp(cam.fov, 58 + Math.min(18, s.speed * 0.55), 3, dt); cam.updateProjectionMatrix(); cam.lookAt(s.pos.x + this.dir.x * 4, s.pos.y + 1.1 + this.dir.y * 4, s.pos.z + this.dir.z * 4);
  }
}
