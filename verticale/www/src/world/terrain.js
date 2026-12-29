/** Terrain rendering (bootstrap version: static concentric grids displaced on the CPU). */
import * as THREE from 'three';
export class Terrain {
  constructor(ctx) { this.ctx = ctx; this.group = new THREE.Group(); }
  async init() {
    const { map, scene, materials } = this.ctx, b = map.bounds;
    this.material = materials.patch(new THREE.MeshStandardMaterial({ color: 0xe9eff7, roughness: 0.75 }), { key: 'terrain0' });
    const patch = (x0, z0, x1, z1, step, sink) => {
      const w = Math.round((x1 - x0) / step) + 1, h = Math.round((z1 - z0) / step) + 1, P = new Float32Array(w * h * 3), I = new Uint32Array((w - 1) * (h - 1) * 6);
      for (let j = 0, k = 0; j < h; j++) for (let i = 0; i < w; i++) { const x = x0 + i * step, z = z0 + j * step; P[k++] = x; P[k++] = map.height(x, z) - sink; P[k++] = z; }
      for (let j = 0, k = 0; j < h - 1; j++) for (let i = 0; i < w - 1; i++) { const a = j * w + i; I[k++] = a; I[k++] = a + w; I[k++] = a + 1; I[k++] = a + 1; I[k++] = a + w; I[k++] = a + w + 1; }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setIndex(new THREE.BufferAttribute(I, 1)); g.computeVertexNormals();
      const m = new THREE.Mesh(g, this.material); m.receiveShadow = true; this.group.add(m);
    };
    patch(b.x0, b.z0, b.x1, b.z1, 4, 0); patch(-16000, -16000, 16000, 16000, 64, 25); scene.add(this.group);
  }
  update() {}
  dispose() { this.ctx.scene.remove(this.group); this.group.traverse((o) => o.geometry?.dispose()); this.material.dispose(); }
}
