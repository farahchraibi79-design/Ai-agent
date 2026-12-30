/**
 * Boulders and outcrops: seven sculpted rocks (tools/nature/rocks.py), three LODs, scattered by rock mask, slope and noise, never on
 * or beside a run. Snow lies on them according to the world normal and drifts against their foot.
 */
import * as THREE from 'three';
import { atlas, meshes } from './nature/assets.js';
import { rockDepthMaterial, rockPatch } from './nature/rock.glsl.js';
import { ROCKS as KINDS } from './nature/rockfield.js';
import { Casts, Scatter, View, band } from './nature/scatter.js';
export { scatterRocks } from './nature/rockfield.js';

const K = KINDS.length, LODS = 3, M = new THREE.Matrix4(), V = new THREE.Vector3();

export class Rocks {
  constructor(ctx) { this.ctx = ctx; this.group = new THREE.Group(); this.group.matrixAutoUpdate = false; this.lodScale = { value: 1 }; }
  async init() {
    const { scene, quality, renderer, load } = this.ctx, low = quality.tier === 'low', maps = atlas(renderer, 'rock', { alpha: false, size: low ? 1024 : 0, anisotropy: low ? 1 : 2 }), grain = atlas.detail(renderer, 'rock_detail'), models = this.models = await meshes('rocks.glb');
    this.info = KINDS.map((k) => models[`${k}_0`].info); this.frustum = new THREE.Frustum(); this.#draw(maps, grain); this.ctx.warm?.(this.group.children, this.group.children.map((o) => o.customDepthMaterial).filter(Boolean));
    this.set = Scatter.from((await load.nature).rocks); this.inst.value = this.set.texture; await Promise.all([maps.ready, grain.ready]); scene.add(this.group);
  }
  #draw(maps, grain) {
    const { materials, quality } = this.ctx, cap = 1024; this.inst = { value: null }; this.main = new View(Array(K * LODS).fill(cap)); this.casts = new Casts(Array(K).fill(cap)); this.shadowList = { value: null }; const D = quality.treeDistance, [a0, a1, b0, b1] = this.range = [D * 0.16, D * 0.19, D * 0.55, D * 0.65], BAND = [band(null, null, a0, a1), band(a0, a1, b0, b1), band(b0, b1)];
    const share = (row, l, extra) => ({ uInst: this.inst, uList: { value: this.main.texture }, uRow: { value: row }, uBand: { value: BAND[l] }, uLodScale: this.lodScale, uNrm: { value: maps.normal }, uGrain: { value: grain }, uKindR: { value: this.info.map((i) => i.R) }, ...extra });
    for (let l = 0; l < LODS; l++) KINDS.forEach((k, i) => {
      const g = this.models[`${k}_${l}`].geometry, slot = l * K + i, m = materials.patch(new THREE.MeshLambertMaterial({ map: maps.color }), rockPatch(share(this.main.rows[slot], l))), o = new THREE.Mesh(g, m); o.frustumCulled = false; o.matrixAutoUpdate = false; this.group.add(o);
      o.onBeforeRender = (_r, _s, cam) => { this.#select(cam); g.instanceCount = this.main.count[slot]; };
      if (l === 1) { o.castShadow = true; o.customDepthMaterial = rockDepthMaterial(share(i, l, { uList: this.shadowList })); o.onBeforeShadow = (_r, _o, _c, cam) => { const s = this.#cast(cam); this.shadowList.value = s.texture; g.instanceCount = s.count[i]; }; o.onAfterShadow = () => { g.instanceCount = 0; }; }
    });
  }
  #select(camera) {
    const A = this.main; M.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); if (!A.moved(M)) return; A.reset();
    const T = this.set, f = T.f, B = T.box, R = T.r, P = this.frustum.setFromProjectionMatrix(M).planes, c = V.setFromMatrixPosition(camera.matrixWorld), zoom = Math.max(0.1, Math.tan((camera.fov * Math.PI) / 360) / 0.577), [a0, a1, b0, b1] = this.range; this.lodScale.value = zoom;
    for (let j = 0; j < T.cells; j++) {
      if (!T.cellVisible(j, P)) continue; for (let i = T.first[j]; i < T.first[j + 1]; i++) { if (!T.visible(i, P)) continue; const k = i * 8, size = Math.max(0.6, R[i]), x = f[k] - c.x, y = f[k + 1] - c.y, z = f[k + 2] - c.z, e = Math.sqrt(x * x + y * y + z * z) * zoom, d = e * 2.2 / size, v = f[k + 5] | 0; if (e > (R[i] < 0.5 ? R[i] * 260 : size * 420)) continue; if (d < a1) A.push(v, i); if (d > a0 && d < b1) A.push(K + v, i); if (d > b0) A.push(2 * K + v, i); }
    }
    A.texture.needsUpdate = true;
  }
  #cast(cam) {
    const A = this.casts.get(cam); M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); if (!A.moved(M)) return A; A.reset(); const far = cam.right - cam.left > 250;
    const T = this.set, P = this.frustum.setFromProjectionMatrix(M).planes; for (let j = 0; j < T.cells; j++) { if (!T.cellVisible(j, P)) continue; for (let i = T.first[j]; i < T.first[j + 1]; i++) if (T.r[i] > (far ? 2.2 : 0.2) && T.visible(i, P)) A.push(T.f[i * 8 + 5] | 0, i); }
    A.texture.needsUpdate = true; return A;
  }
  update() {}
  dispose() {
    this.ctx.scene.remove(this.group); this.group.traverse((o) => { o.material?.dispose(); o.customDepthMaterial?.dispose(); }); this.main?.dispose(); this.set?.dispose(); this.casts?.dispose(); this.group.clear();
  }
}
