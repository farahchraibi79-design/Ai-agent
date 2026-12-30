/** Many different models in ONE draw call (THREE.BatchedMesh) with distance culling and two levels of detail. */
import * as THREE from 'three';
const FRUSTUM = new THREE.Frustum(), PLANES = new Float64Array(24), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1), E = new THREE.Euler(), WHITE = new THREE.Color(1, 1, 1);

export class PropBatch {
  /** names: every model that may be used (LOD suffixes are added); capacity: maximum number of instances */
  constructor(ctx, models, material, names, capacity, { shadow = true } = {}) {
    const keys = [...new Set(names)].flatMap((n) => [0, 1, 2].map((l) => `${n}@${l}`)).filter((k) => models[k]);
    let v = 0, i = 0; for (const k of keys) { v += models[k].vertices; i += models[k].indices; }
    this.ctx = ctx; this.mesh = new THREE.BatchedMesh(capacity, v, i, material); this.mesh.castShadow = shadow; this.mesh.receiveShadow = true; this.mesh.frustumCulled = false;
    this.mesh.sortObjects = false; this.ids = {}; this.capacity = capacity; this.items = []; this.cursor = 0;
    const R = (this.radius = []); for (const k of keys) { const g = models[k].geometry(), id = (this.ids[k] = this.mesh.addGeometry(g)), b = g.boundingSphere; R[id] = b.center.length() + b.radius; g.dispose(); }
    this.mesh.onBeforeRender = (_r, _s, camera, geometry) => this.#cull(camera, geometry); this.mesh.onBeforeShadow = (_r, _o, _c, camera, geometry) => this.#cull(camera, geometry);
  }
  /** Draw list of one view. Same result as THREE.BatchedMesh.onBeforeRender, from the few numbers kept in `items` instead of a matrix and a sphere per instance. */
  #cull(camera, geometry) {
    const m = this.mesh, F = PLANES, info = m._geometryInfo, starts = m._multiDrawStarts, counts = m._multiDrawCounts, list = m._indirectTexture.image.data, size = geometry.index.array.BYTES_PER_ELEMENT, R = this.radius; FRUSTUM.setFromProjectionMatrix(M.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth);
    for (let i = 0; i < 6; i++) { const p = FRUSTUM.planes[i], n = p.normal; F[i * 4] = n.x; F[i * 4 + 1] = n.y; F[i * 4 + 2] = n.z; F[i * 4 + 3] = p.constant; }
    let k = 0; for (const it of this.items) {
      if (!it.on) continue; const g = it.lods[it.lod], r = -R[g] * it.scale; let i = 0; for (; i < 24; i += 4) if (F[i] * it.x + F[i + 1] * it.y + F[i + 2] * it.z + F[i + 3] < r) break; if (i < 24) continue;
      const q = info[g]; starts[k] = q.start * size; counts[k] = q.count; list[k++] = it.id;
    }
    m._indirectTexture.needsUpdate = true; m._multiDrawCount = k; m._multiDrawBytesPerElement = size; m._visibilityChanged = false;
  }
  has(name) { return this.ids[`${name}@0`] !== undefined; }
  /** far: culling distance, near: distance where LOD 1 starts (LOD 2 at mid). Returns a handle {id, x, y, z, on}. */
  add(name, matrix, { near = 45, mid = 1e9, far = 900, color = null } = {}) {
    const lods = [0, 1, 2].map((l) => this.ids[`${name}@${l}`]).filter((q) => q !== undefined); if (!lods.length) return null;
    if (this.items.length >= this.capacity) { this.capacity = Math.ceil(this.capacity * 1.5); this.mesh.setInstanceCount(this.capacity); }
    const id = this.mesh.addInstance(lods[lods.length - 1]), e = matrix.elements;
    this.mesh.setMatrixAt(id, matrix); this.mesh.setColorAt(id, color ?? WHITE); this.mesh.setVisibleAt(id, false);
    const it = { id, x: e[12], y: e[13], z: e[14], lods, near: near * near, mid: mid * mid, far: far * far, on: false, lod: lods.length - 1, hidden: false, scale: Math.max(Math.hypot(e[0], e[1], e[2]), Math.hypot(e[4], e[5], e[6]), Math.hypot(e[8], e[9], e[10])) }; this.items.push(it); return it;
  }
  /** Position + heading (radians, compass) + optional pitch/roll. */
  place(name, x, y, z, heading = 0, opt = {}) { E.set(opt.pitch ?? 0, -heading, opt.roll ?? 0, 'YXZ'); return this.add(name, M.compose(P.set(x, y, z), Q.setFromEuler(E), S.setScalar(opt.scale ?? 1)), opt); }
  move(it, matrix) { const e = matrix.elements; it.x = e[12]; it.y = e[13]; it.z = e[14]; this.mesh.setMatrixAt(it.id, matrix); }
  hide(it, v = true) { it.hidden = v; this.#refresh(it); }
  remove(it) { const i = this.items.indexOf(it); if (i >= 0) { this.items.splice(i, 1); this.mesh.deleteInstance(it.id); } }
  #refresh(it, c = this.ctx.camera.position, k = 1) {
    const d = ((it.x - c.x) ** 2 + (it.y - c.y) ** 2 + (it.z - c.z) ** 2) * k, on = !it.hidden && d < it.far * (it.on ? 1.04 : 1);
    if (on !== it.on) { it.on = on; this.mesh.setVisibleAt(it.id, on); }
    if (on) { const l = Math.min(it.lods.length - 1, d < it.near ? 0 : d < it.mid ? 1 : 2); if (l !== it.lod) { it.lod = l; this.mesh.setGeometryIdAt(it.id, it.lods[l]); } }
  }
  /** Spreads the work: a quarter of the instances per call. `all` for the first frame or a camera cut. zoom: tan(fov/2) correction. */
  update(all = false) {
    const c = this.ctx.camera, k = (Math.tan(c.fov * Math.PI / 360) / 0.577) ** 2 * (this.ctx.quality.tier === 'low' ? 1.8 : 1), n = this.items.length;
    const cut = this.last && this.last.distanceToSquared(c.position) > 400; (this.last ??= new THREE.Vector3()).copy(c.position);
    if (all || cut) { for (const it of this.items) this.#refresh(it, c.position, k); return; }
    for (let i = this.cursor; i < n; i += 4) this.#refresh(this.items[i], c.position, k); this.cursor = (this.cursor + 1) & 3;
  }
  dispose() { this.mesh.removeFromParent(); this.mesh.dispose(); }
}
