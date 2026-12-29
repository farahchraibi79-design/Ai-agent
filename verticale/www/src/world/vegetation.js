/** Forest (bootstrap version: instanced cones). Registers trunks in ctx.obstacles. */
import * as THREE from 'three';
export class Vegetation {
  constructor(ctx) { this.ctx = ctx; }
  async init() {
    const { map, scene, materials, obstacles } = this.ctx, n = map.trees.count, t = {}, m = new THREE.Matrix4();
    const g = new THREE.ConeGeometry(0.2, 0.92, 7); g.translate(0, 0.54, 0);
    this.mesh = new THREE.InstancedMesh(g, materials.patch(new THREE.MeshStandardMaterial({ color: 0x2a3b31, roughness: 1 })), n); this.mesh.castShadow = true;
    for (let i = 0; i < n; i++) { map.tree(i, t); const h = t.height; m.makeScale(h, h, h).setPosition(t.x, map.ground(t.x, t.z) - 0.3, t.z); this.mesh.setMatrixAt(i, m); obstacles.add({ x: t.x, z: t.z, r: 0.12 + h * 0.012, kind: 'tree' }); }
    scene.add(this.mesh);
  }
  update() {}
  dispose() { this.ctx.scene.remove(this.mesh); this.mesh.dispose(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
