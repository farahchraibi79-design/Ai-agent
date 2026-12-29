/** The visible skier, posed from the physics state every frame. (bootstrap version: mannequin) */
import * as THREE from 'three';
export class Skier {
  constructor(ctx, { outfit = 0 } = {}) { this.ctx = ctx; this.root = new THREE.Group(); }
  async init() {
    const { scene, materials } = this.ctx, mk = (g, c, x, y, z) => { const m = new THREE.Mesh(g, materials.patch(new THREE.MeshStandardMaterial({ color: c, roughness: 0.6 }))); m.position.set(x, y, z); m.castShadow = true; return m; };
    this.body = new THREE.Group(); this.body.add(mk(new THREE.CapsuleGeometry(0.2, 0.5, 6, 12), 0xc8102e, 0, 1.15, 0), mk(new THREE.SphereGeometry(0.14, 16, 12), 0x11151c, 0, 1.68, -0.05), mk(new THREE.CapsuleGeometry(0.09, 0.6, 4, 8), 0x1b2130, -0.16, 0.5, 0), mk(new THREE.CapsuleGeometry(0.09, 0.6, 4, 8), 0x1b2130, 0.16, 0.5, 0));
    this.skis = [-0.17, 0.17].map((x) => mk(new THREE.BoxGeometry(0.075, 0.03, 1.8), 0xf2c200, x, 0.03, -0.1)); this.root.add(this.body, ...this.skis); scene.add(this.root);
  }
  update(dt, s) { this.root.position.copy(s.pos); this.root.quaternion.copy(s.quat); this.body.rotation.z = -s.lean * 0.8; this.body.rotation.x = -s.tuck * 0.5; for (const k of this.skis) k.rotation.z = -s.edge; }
  setVisible(v) { this.root.visible = v; }
  dispose() { this.ctx.scene.remove(this.root); }
}
