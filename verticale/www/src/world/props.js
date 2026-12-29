/** Everything man-made: gates, start hut, finish arch, nets, markers, lifts, chalets, crowd. (bootstrap: coloured gates) */
import * as THREE from 'three';
import { DEG } from '../core/math.js';
export class Props {
  constructor(ctx) { this.ctx = ctx; this.group = new THREE.Group(); }
  async init() { this.ctx.scene.add(this.group); }
  /** Builds the gates and start/finish of a course (map.json course object), or clears them with null. */
  setCourse(course) {
    this.group.clear(); if (!course) return;
    const { map, materials } = this.ctx, g = new THREE.CylinderGeometry(0.03, 0.03, 1.8, 8); g.translate(0, 0.9, 0);
    const mat = { rouge: materials.patch(new THREE.MeshStandardMaterial({ color: 0xd4121f })), bleu: materials.patch(new THREE.MeshStandardMaterial({ color: 0x1246c8 })) };
    for (const k of course.gates) { const a = k.heading * DEG; for (const s of [-0.5, 0.5]) { const x = k.x + Math.cos(a) * k.width * s, z = k.z + Math.sin(a) * k.width * s, p = new THREE.Mesh(g, mat[k.color]); p.position.set(x, map.height(x, z), z); p.castShadow = true; this.group.add(p); } }
  }
  /** Called when the skier brushes gate i on side -1|1 so the pole can bend away. */
  hitGate(i, side, speed) {}
  update() {}
  dispose() { this.ctx.scene.remove(this.group); }
}
