/**
 * The forest: every tree of the map (plus young growth, bushes, stumps and logs) as real branch-card meshes near the camera (three levels: the first,
 * with every side shoot, only within a few metres of the lens) and octagonal impostors further away. Draw lists are rebuilt per view (camera, each
 * shadow cascade) right before drawing. The snow at the foot of the trees is shaped by discs laid on the terrain (nature/settle.js).
 */
import * as THREE from 'three';
import { atlas, meshes } from './nature/assets.js';
import { KINDS, LARCH, PINE, SMALL, YOUNG } from './nature/plant.js';
import { Casts, Scatter, View, band } from './nature/scatter.js';
import { settleDisc, settleMaterial } from './nature/settle.js';
import { SnowFall } from './nature/snowfall.js';
import { cardPatch, depthMaterial, meshPatch } from './nature/tree.glsl.js';

export { KINDS, YOUNG, PINE, LARCH, SMALL };
const K = KINDS.length, CLOSE = 2 * K, CARD = 3 * K, FOOT = CARD + 1, FAR = CARD + 2;      // rows of the lists: near, mid, close (per kind), impostors, feet in the snow; FAR: the same impostors on a plain quad, for trees a few dozen pixels tall
/** Cells near the box of a shadow camera (one memory per cascade, told apart by their width). */
const around = (T, cam) => { const m = cam.matrixWorld.elements, d = (cam.far - cam.near) / 2, w = cam.right - cam.left; return T.cellsNear(w < 60 ? 1 : w < 200 ? 2 : 3, m[12] - m[8] * d, m[13] - m[9] * d, m[14] - m[10] * d, Math.sqrt(d * d + w * w * 0.5)); };
const V = new THREE.Vector3(), M = new THREE.Matrix4(), SIZED = new THREE.Vector2(1, 1), PLAIN = new THREE.Vector2(0, 0);

export class Vegetation {
  constructor(ctx) { this.ctx = ctx; this.group = new THREE.Group(); this.group.matrixAutoUpdate = false; this.shakes = { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) }; this.shaken = 0; this.lodScale = { value: 1 }; this.press = 1; this.brushed = -1; }

  async init() {
    const { scene, quality, renderer, load } = this.ctx, low = quality.tier === 'low', leaf = atlas(renderer, 'foliage', { anisotropy: low ? 1 : 4, size: low ? 1024 : 0 }), imp = atlas(renderer, 'impostor', { size: low ? 1536 : 0 }), models = this.models = await meshes('trees.glb');
    this.info = KINDS.map((k) => models[`${k}_0`].info); this.frustum = new THREE.Frustum(); this.#draw(leaf, imp); this.ctx.warm?.(this.group.children, this.group.children.map((o) => o.customDepthMaterial).filter(Boolean));
    const n = await load.nature; this.trees = Scatter.from(n.forest); this.under = Scatter.from(n.under); this.#lists(); this.snow = new SnowFall(this.ctx); this.ctx.warm?.([this.snow.mesh]);
    await Promise.all([leaf.ready, imp.ready]); scene.add(this.group);
    this.offCrash = this.ctx.bus?.on?.('crash', (e) => { if (e?.cause === 'tree') { const p = this.ctx.focus; this.shake(p.x, p.z, 1); } });
  }

  #draw(leaf, imp) {
    const { materials, quality, u } = this.ctx, a2c = quality.msaa > 0, near = 1024;
    this.slots = [...KINDS.map(() => near), ...KINDS.map(() => near), ...KINDS.map(() => near), 8192, near, 1]; const rows = View.rows(this.slots), smallRows = View.rows([...SMALL.map(() => near), near]); this.instances = { value: null }; this.smallInstances = { value: null }; this.list = { value: null }; this.smallList = { value: null }; this.shadowList = { value: null }; this.toView = { value: new THREE.Vector3(0, 1, 0) };
    const D = quality.treeDistance, [a0, a1, b0, b1, c0, c1] = this.range = [D * 0.15, D * 0.185, D * 0.42, D * 0.5, D * 0.05, D * 0.065], u0 = this.underRange = D * 0.42, BAND = { close: band(null, null, c0, c1), near: band(null, null, a0, a1), next: band(c0, c1, a0, a1), mid: band(a0, a1, b0, b1), card: band(b0, b1), small: new THREE.Vector4(-10, 1, u0 * 0.75, 4 / u0) };
    this.cells = { value: this.info.map((i) => i.cell) }; const base = (inst, list, row, extra) => ({ uInst: inst, uList: list, uRow: { value: row }, uShakes: this.shakes, uSized: { value: SIZED }, uBand: { value: BAND.mid }, uLodScale: this.lodScale, uCells: this.cells, ...extra });
    const lambert = (map, opt) => { const m = materials.patch(new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide, alphaTest: 0.5, alphaToCoverage: a2c }), opt); m.forceSinglePass = true; return m; };
    const mesh = (g, m, select, under, b) => { const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.matrixAutoUpdate = false; o.receiveShadow = false; o.onBeforeRender = (_r, _s, cam) => { select.call(this, cam); g.instanceCount = (under ? this.underMain : this.main).count[b]; }; this.group.add(o); return o; };
    const caster = (o, T, card, slot, row, select) => {
      const g = o.geometry; o.castShadow = true; o.customDepthMaterial = depthMaterial(this.ctx, card, base(T, this.shadowList, row, { uCells: this.cells, uToView: this.toView, map: { value: o.material.map } }));
      o.onBeforeShadow = (_r, _o, _c, cam) => { const s = select.call(this, cam); this.shadowList.value = s.texture; g.instanceCount = s.count[slot]; }; o.onAfterShadow = () => { g.instanceCount = 0; };
    };
    // shadow lists: one row per kind, the impostors last
    const part = this.part = KINDS.map((k) => (this.models[`${k}_2`] ? 1 : 0)), HALF = new THREE.Vector2(0, 1);      // which kinds have a close mesh: its distance does not depend on the size of the tree
    KINDS.forEach((k, i) => { mesh(this.models[`${k}_0`].geometry, lambert(leaf.color, meshPatch(base(this.instances, this.list, rows[i], { uNrm: { value: leaf.normal }, uBand: { value: part[i] ? BAND.next : BAND.near }, uSized: { value: part[i] ? HALF : SIZED } }))), this.#select, false, i);
      if (part[i]) mesh(this.models[`${k}_2`].geometry, lambert(leaf.color, meshPatch(base(this.instances, this.list, rows[CLOSE + i], { uNrm: { value: leaf.normal }, uBand: { value: BAND.close }, uSized: { value: PLAIN } }))), this.#select, false, CLOSE + i);
      const o = mesh(this.models[`${k}_1`].geometry, lambert(leaf.color, meshPatch(base(this.instances, this.list, rows[K + i], { uNrm: { value: leaf.normal } }))), this.#select, false, K + i); caster(o, this.instances, false, i, i, this.#cast); });
    SMALL.forEach((k, i) => { const o = mesh(this.models[k].geometry, lambert(leaf.color, meshPatch(base(this.smallInstances, this.smallList, smallRows[i], { uNrm: { value: leaf.normal }, uBand: { value: BAND.small }, uSized: { value: PLAIN } }))), this.#selectUnder, true, i); caster(o, this.smallInstances, false, i, i, this.#castUnder); });
    const flat = (P, I) => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((P.length / 3) * 2), 2)); g.setIndex(I); g.instanceCount = 0; return g; };
    const g = this.card = flat([-0.5, 0, 0, 0.5, 0, 0, -0.5, 0.55, 0, 0.5, 0.55, 0, -0.27, 1, 0, 0.27, 1, 0], [0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5]), quad = this.quad = flat([-0.5, 0, 0, 0.5, 0, 0, -0.5, 1, 0, 0.5, 1, 0], [0, 1, 2, 2, 1, 3]);
    for (const [shape, slot] of [[g, CARD], [quad, FAR]]) { const c = mesh(shape, lambert(imp.color, cardPatch(base(this.instances, this.list, rows[slot], { uNrm: { value: imp.normal }, uBand: { value: slot === FAR ? new THREE.Vector4(-10, 1, 1e9, 1) : BAND.card }, uToView: this.toView }))), this.#select, false, slot); if (slot === FAR) caster(c, this.instances, true, K, K, this.#cast); }
    this.tris = ['_0', '_1', '_2'].flatMap((l) => KINDS.map((k) => (this.models[k + l]?.geometry.index.count ?? 0) / 3)); this.budget = { low: 90e3, medium: 150e3, high: 230e3, ultra: 380e3 }[quality.tier] ?? 230e3; this.eye = new THREE.Vector3(1e9, 0, 0); this.lens = 1;
  }

  /** Once the forest is planted. */
  #lists() {
    this.slots[FAR] = this.trees.n; this.main = new View(this.slots); this.underMain = new View([...SMALL.map(() => 1024), 1024]); this.casts = new Casts([...KINDS.map(() => 1024), 4096]); this.underCasts = new Casts(SMALL.map(() => 512));
    this.instances.value = this.trees.texture; this.smallInstances.value = this.under.texture; this.list.value = this.main.texture; this.smallList.value = this.underMain.texture;
    // feet: the ground has its heights by now
    const D = this.ctx.quality.treeDistance, F = (this.footRange = D * 0.2), pad = (a) => [...a, ...Array(8 - a.length).fill(1)], small = SMALL.map((k) => this.models[k].info), disc = (under, view, slot, inst, list, reach, core, long, range) => {
      const g = settleDisc(), m = settleMaterial(this.ctx, { uInst: inst, uList: list, uRow: { value: view.rows[slot] }, uReach: { value: pad(reach) }, uTrunk: { value: pad(core) }, uLong: { value: pad(long) }, uLodScale: this.lodScale, uRange: { value: range } }, 'forest'), o = new THREE.Mesh(g, m);
      o.frustumCulled = false; o.matrixAutoUpdate = false; o.renderOrder = 1; o.onBeforeRender = (_r, _s, cam) => { (under ? this.#selectUnder : this.#select).call(this, cam); g.instanceCount = view.count[slot]; }; this.group.add(o); return o;
    };
    this.feet = [disc(false, this.main, FOOT, this.instances, this.list, this.info.map((i) => 0.75 + 0.45 * i.R), this.info.map((i) => i.trunk * 1.3), KINDS.map(() => 1), F), disc(true, this.underMain, SMALL.length, this.smallInstances, this.smallList, [0.6, 0.6, 1.0, 0.75], [0.03, 0.05, 0.3, 0.17], [1, 1, 1, 3.6], F * 0.7)]; this.ctx.warm?.(this.feet);
  }

  /** Lists for the camera. */
  #select(camera) {
    const A = this.main; M.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); if (!A.moved(M)) return; A.reset();
    const lens = Math.max(0.1, Math.tan((camera.fov * Math.PI) / 360) / 0.577), c = V.setFromMatrixPosition(camera.matrixWorld), floor = 0.55 * Math.min(1, lens / 0.5), cut = c.distanceToSquared(this.eye) > 64 || Math.abs(lens - this.lens) > 0.1 * lens; this.eye.copy(c); this.lens = lens;
    if (cut) this.press = Math.max(this.press, 0.75); let n = this.#fill(A, c, lens / this.press); for (let k = 0; k < 3 && cut && n > this.budget * 1.3 && this.press > floor; k++) { this.press = Math.max(floor, this.press * Math.sqrt(this.budget / n)); A.reset(); n = this.#fill(A, c, lens / this.press); }      // a cut to another camera: at once
    A.texture.needsUpdate = true; this.press = Math.max(floor, Math.min(1, this.press * (n > this.budget * 1.3 ? 0.93 : n > this.budget ? 0.97 : n < this.budget * 0.8 ? 1.02 : 1))); // dense woods, long lenses: shorter mesh ranges
  }
  /** Sorts the trees in view by level of detail; returns the triangles of the meshes. */
  #fill(A, c, zoom) {
    const T = this.trees, f = T.f, F = T.first, B = T.box, P = this.frustum.setFromProjectionMatrix(M).planes, [a0, a1, b0, b1, c0, c1] = this.range, C = this.cells.value, foot = this.footRange, part = this.part; this.lodScale.value = zoom;
    for (let j = 0; j < T.cells; j++) {
      if (!T.cellVisible(j, P)) continue; const o = j * 7, dx = B[o] - c.x, dy = B[o + 1] - c.y, dz = B[o + 2] - c.z, d = (Math.sqrt(dx * dx + dy * dy + dz * dz) - B[o + 6]) * zoom;
      if (d > b1 * 2) { A.run(FAR, F[j], F[j + 1]); continue; }
      for (let i = F[j]; i < F[j + 1]; i++) {
        if (!T.visible(i, P)) continue; const k = i * 8, v = f[k + 5] | 0, x = f[k] - c.x, y = f[k + 1] - c.y, z = f[k + 2] - c.z, q = Math.sqrt(x * x + y * y + z * z) * zoom, e = (q * 14) / Math.min(28, Math.max(7, C[v] * f[k + 3]));
        if (q < foot) A.push(FOOT, i); if (q < c1 && part[v]) A.push(CLOSE + v, i); if (e < a1 && (q > c0 || !part[v])) A.push(v, i); if (e > a0 && e < b1) A.push(K + v, i); if (e > b0) A.push(CARD, i);
      }
    }
    let n = 0; for (let b = 0; b < CARD; b++) n += A.count[b] * this.tris[b]; return n;
  }
  #selectUnder(camera) {
    const A = this.underMain; M.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); if (!A.moved(M)) return; A.reset(); const T = this.under, f = T.f, P = this.frustum.setFromProjectionMatrix(M).planes, c = V.setFromMatrixPosition(camera.matrixWorld), z = this.lodScale.value, D = this.underRange;
    const R = D / z, R2 = R * R, S2 = (this.footRange * 0.7) ** 2, near = T.cellsNear(0, c.x, c.y, c.z, R); for (let q = 0; q < near.n; q++) { const j = near.list[q]; if (!T.cellVisible(j, P)) continue; for (let i = T.first[j]; i < T.first[j + 1]; i++) { const k = i * 8, dx = f[k] - c.x, dy = f[k + 1] - c.y, dz = f[k + 2] - c.z; const e = dx * dx + dy * dy + dz * dz; if (e < R2 && T.visible(i, P)) { A.push(f[k + 5] | 0, i); if (e * z * z < S2) A.push(SMALL.length, i); } } }
    A.texture.needsUpdate = true;
  }
  #cast(cam) {
    const A = this.casts.get(cam); this.toView.value.setFromMatrixColumn(cam.matrixWorld, 2); M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); if (!A.moved(M)) return A; A.reset();
    const T = this.trees, f = T.f, P = this.frustum.setFromProjectionMatrix(M).planes, span = cam.right - cam.left, wide = span > 250, eye = this.ctx.camera.matrixWorld.elements, R = this.range[2] * (span < 100 ? 0.7 : 0.42);
    const near = around(T, cam); for (let q = 0; q < near.n; q++) { const j = near.list[q]; if (!T.cellVisible(j, P)) continue; for (let i = T.first[j]; i < T.first[j + 1]; i++) { if (!T.visible(i, P)) continue; const k = i * 8, x = f[k] - eye[12], z = f[k + 2] - eye[14]; if (!wide && x * x + z * z < R * R) A.push(f[k + 5] | 0, i); else A.push(K, i); } }
    A.texture.needsUpdate = true; return A;
  }
  #castUnder(cam) {
    const A = this.underCasts.get(cam); M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); if (!A.moved(M)) return A; A.reset(); if (cam.right - cam.left > 100) return A;
    const T = this.under, P = this.frustum.setFromProjectionMatrix(M).planes, near = around(T, cam); for (let q = 0; q < near.n; q++) { const j = near.list[q]; if (!T.cellVisible(j, P)) continue; for (let i = T.first[j]; i < T.first[j + 1]; i++) if (T.visible(i, P)) A.push(T.f[i * 8 + 5] | 0, i); } A.texture.needsUpdate = true; return A;
  }

  /** Shakes the tree nearest to (x, z): boughs swing, their snow comes down. strength 0..1 (1 = hit at speed). */
  shake(x, z, strength = 1) {
    const T = this.trees; if (!T) return; const best = T.nearest(x, z, 5); if (best < 0) return;
    const o = best * 8, now = this.ctx.u.uTime.value, S = this.shakes.value, s = Math.min(1, strength), old = S.find((q) => Math.hypot(q.x - T.f[o], q.y - T.f[o + 2]) < 0.05 && now - q.z < 60);
    if (old) { if (now - old.z > 1.2 || s > old.w) { old.w = Math.max(old.w, s); old.z = now; } else return; } else S[this.shaken++ % 4].set(T.f[o], T.f[o + 2], now, s);
    const wet = (T.f[o + 5] | 0) === LARCH ? 0.4 : 1; this.snow.burst(T.f[o], T.f[o + 1], T.f[o + 2], Math.min(T.h[best], 4 + 9 * s), T.r[best], s * wet);
  }
  update(dt, state) {
    this.snow?.update(); if (!state || state.speed < 4 || !this.trees) return;
    const T = this.trees, p = state.pos; let hit = T.nearest(p.x, p.z, 2.2); if (hit >= 0 && Math.hypot(T.f[hit * 8] - p.x, T.f[hit * 8 + 2] - p.z) > T.r[hit] * 0.62) hit = -1; // brushing through the boughs
    if (hit >= 0 && hit !== this.brushed) this.shake(T.f[hit * 8], T.f[hit * 8 + 2], Math.min(0.7, 0.15 + state.speed * 0.02)); this.brushed = hit;
  }
  dispose() {
    this.ctx.scene.remove(this.group); this.offCrash?.(); this.snow?.dispose(); this.group.traverse((o) => { o.material?.dispose(); o.customDepthMaterial?.dispose(); }); this.card?.dispose(); this.quad?.dispose(); for (const o of this.feet ?? []) o.geometry.dispose();       // models and atlases stay for the next mountain
    for (const s of [this.main, this.underMain, this.trees, this.under, this.casts, this.underCasts]) s?.dispose(); this.group.clear();
  }
}
