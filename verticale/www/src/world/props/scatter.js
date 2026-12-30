/** Thousands of small identical things (poles, posts, markers, gates) in two instanced draws, near and far, bucketed by distance. */
import * as THREE from 'three';
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1), E = new THREE.Euler();

/** Keeps small things out of the widest shadow cascade, where they would cover less than a texel. */
export function nearShadowsOnly(mesh) {
  let n = 0; const before = mesh.onBeforeShadow, batched = mesh.isBatchedMesh;
  mesh.onBeforeShadow = function (r, o, c, sc, g, m) { if (batched) { if (sc.right > 120) this._multiDrawCount = 0; else before.call(this, r, o, c, sc, g, m); return; } n = this.count; if (sc.right > 120) this.count = 0; };
  if (!batched) mesh.onAfterShadow = function () { this.count = n; }; return mesh;
}

/** Small geometry kit for the print material: merged tubes and quads with uv cells of the atlas. */
export class Kit {
  constructor(atlas) { this.atlas = atlas; this.P = []; this.N = []; this.U = []; this.X = []; this.I = []; }
  get n() { return this.P.length / 3; }
  vert(x, y, z, nx, ny, nz, u, v, prt) { this.P.push(x, y, z); this.N.push(nx, ny, nz); this.U.push(u, v); this.X.push(...prt); return this.n - 1; }
  /** Vertical pole; cell: colour (stretched along the height). part: see prints.js */
  pole(x, z, y0, y1, r, cell, { seg = 6, part = 0, rows = 1, thin = true, r1 = r, emit = 0 } = {}) {
    const c = this.atlas.get(cell), u = (c.u0 + c.u1) / 2, e = 1e-3, b = this.n; let i = 0;
    for (let j = 0; j <= rows; j++) for (let k = 0; k < seg; k++) { const a = 2 * Math.PI * k / seg, t = j / rows, q = r + (r1 - r) * t; this.vert(x + Math.cos(a) * q, y0 + (y1 - y0) * t, z + Math.sin(a) * q, Math.cos(a), 0, Math.sin(a), u, c.v0 + e + (c.v1 - c.v0 - 2 * e) * t, [part, 0, emit, thin ? q : 0]); }
    for (; i < rows; i++) for (let k = 0; k < seg; k++) { const a = b + i * seg + k, d = b + i * seg + (k + 1) % seg; this.I.push(a, a + seg, d, d, a + seg, d + seg); }
    const top = this.vert(x, y1 + r * 0.6, z, 0, 1, 0, u, c.v1 - e, [part, 0, emit, 0]), o = b + rows * seg; for (let k = 0; k < seg; k++) this.I.push(o + k, top, o + (k + 1) % seg); return this;
  }
  /** Upright cloth in the plane z, printed on both sides: it reads the right way round from either (see prints.js). flutter: function(u, v) -> amplitude in metres. */
  cloth(x0, x1, y0, y1, z, cell, { nx = 1, ny = 1, part = 0, flutter = null, emit = 0 } = {}) {
    const c = this.atlas.get(cell), b = this.n;
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const s = i / nx, t = j / ny; this.vert(x0 + (x1 - x0) * s, y0 + (y1 - y0) * t, z, 0, 0, -1, c.u0 + (c.u1 - c.u0) * (1 - s), c.v0 + (c.v1 - c.v0) * t, [part, flutter ? flutter(s, t) : 0, emit, -c.u0 - c.u1]); }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = b + j * (nx + 1) + i; this.I.push(a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2); } return this;
  }
  /** Disc facing -z. */
  disc(x, y, z, r, cell, { seg = 14, part = 0 } = {}) {
    const c = this.atlas.get(cell), cu = (c.u0 + c.u1) / 2, cv = (c.v0 + c.v1) / 2, ru = (c.u1 - c.u0) / 2, rv = (c.v1 - c.v0) / 2;
    for (const s of [-1, 1]) { const m = this.vert(x, y, z + s * 0.012, 0, 0, s, cu, cv, [part, 0, 0, 0]); for (let k = 0; k <= seg; k++) { const a = 2 * Math.PI * k / seg; this.vert(x + Math.cos(a) * r, y + Math.sin(a) * r, z + s * 0.012, 0, 0, s, cu + s * Math.cos(a) * ru, cv + Math.sin(a) * rv, [part, 0, 0, 0]); if (k) s > 0 ? this.I.push(m, m + k, m + k + 1) : this.I.push(m, m + k + 1, m + k); } } return this;
  }
  build() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.U, 2)); g.setAttribute('aPrt', new THREE.Float32BufferAttribute(this.X, 4)); g.setIndex(this.I); return g;
  }
}

export class Scatter {
  /** near / far: geometries (far may be null); items are added with add(), then build(). */
  constructor(ctx, material, near, far, { lod = 40, cull = 400, shadow = true } = {}) { Object.assign(this, { ctx, material, geo: [near, far].filter(Boolean), lod: lod * lod, cull: cull * cull, shadow }); this.items = []; this.last = new THREE.Vector3(1e9, 0, 0); this.meshes = []; }
  add(x, y, z, heading = 0, cell = null, { scale = 1, pitch = 0, roll = 0, sy = 1 } = {}) {
    E.set(pitch, -heading, roll, 'YXZ'); const m = M.compose(P.set(x, y, z), Q.setFromEuler(E), S.set(scale, scale * sy, scale)).toArray(new Float32Array(16)); S.setScalar(1);
    const it = { x, y, z, m, cell: cell ?? [0, 0, 0, 0], slot: -1, lodAt: -1 }; this.items.push(it); return it;
  }
  build(parent) {
    const n = Math.max(1, this.items.length);
    for (const g of this.geo) { const m = new THREE.InstancedMesh(g, this.material, n); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aCell', new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4)); m.count = 0; m.frustumCulled = false; m.castShadow = this.shadow && g === this.geo[0]; m.receiveShadow = true; nearShadowsOnly(m); this.meshes.push(m); parent.add(m); }
    this.update(true); return this;
  }
  /** Re-sorts into the near / far draws when the camera has moved. */
  update(force = false) {
    const cam = this.ctx.camera, c = cam.position, zoom = (Math.tan((cam.fov * Math.PI) / 360) / 0.577) ** 2; if (!force && this.last.distanceToSquared(c) < 9 * Math.max(1, 1 / zoom) && Math.abs(zoom - this.zoom) < 0.2 * this.zoom) return; this.last.copy(c); this.zoom = zoom; const n = this.count ??= this.meshes.map(() => 0), many = this.meshes.length > 1; n.fill(0);
    for (const it of this.items) {
      const d = ((it.x - c.x) ** 2 + (it.y - c.y) ** 2 + (it.z - c.z) ** 2) * zoom; if (d > this.cull) { it.lodAt = -1; continue; }
      const l = many && d > this.lod ? 1 : 0, k = n[l]++, m = this.meshes[l]; it.lodAt = l; it.slot = k; m.instanceMatrix.array.set(it.m, k * 16); m.geometry.attributes.aCell.array.set(it.cell, k * 4);
    }
    this.meshes.forEach((m, l) => { m.count = n[l]; m.visible = n[l] > 0; m.instanceMatrix.needsUpdate = true; m.geometry.attributes.aCell.needsUpdate = true; });
  }
  /** After it.m has been changed. */
  touch(it) { if (it.lodAt < 0) return; const a = this.meshes[it.lodAt].instanceMatrix; a.array.set(it.m, it.slot * 16); a.needsUpdate = true; }
  dispose() { for (const m of this.meshes) { m.removeFromParent(); m.dispose(); m.geometry.dispose(); } this.meshes = []; this.items = []; }
}
