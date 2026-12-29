/**
 * The forest: every tree of the map (plus young growth, bushes, stumps and logs) as real branch-card meshes near the camera and
 * octagonal impostors further away. Draw lists are rebuilt per view (camera, each shadow cascade) right before drawing.
 */
import * as THREE from 'three';
import { clamp01, fbm2, noise2, rng, smoothstep } from '../core/math.js';
import { atlas, meshes } from './nature/assets.js';
import { Clearance } from './nature/clearance.js';
import { Casts, Scatter, View, band } from './nature/scatter.js';
import { SnowFall } from './nature/snowfall.js';
import { cardPatch, depthMaterial, meshPatch } from './nature/tree.glsl.js';

/** Order = rows of the impostor atlas (tools/nature/trees.py TREES). */
export const KINDS = ['young', 'classic', 'tall', 'bare', 'laden', 'dense', 'pine', 'larch'], YOUNG = 0, PINE = 6, LARCH = 7, SMALL = ['sapling', 'bush', 'stump', 'log'], K = KINDS.length, CARD = 2 * K;
const V = new THREE.Vector3(), M = new THREE.Matrix4();

export class Vegetation {
  constructor(ctx) { this.ctx = ctx; this.group = new THREE.Group(); this.group.matrixAutoUpdate = false; this.shakes = { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) }; this.shaken = 0; this.lodScale = { value: 1 }; this.press = 1; this.brushed = -1; }

  async init() {
    const { map, scene, obstacles, quality } = this.ctx, [models, leaf, imp] = await Promise.all([meshes('trees.glb'), atlas('foliage', { anisotropy: quality.tier === 'low' ? 1 : 4 }), atlas('impostor', { anisotropy: 1 })]);
    this.models = models; this.textures = [leaf.color, leaf.normal, imp.color, imp.normal]; this.info = KINDS.map((k) => models[`${k}_0`].info); this.frustum = new THREE.Frustum(); this.clearance = new Clearance(map);
    this.#plant(map, obstacles); this.#undergrowth(map); this.#draw(leaf, imp); this.snow = new SnowFall(this.ctx); scene.add(this.group);
    this.offCrash = this.ctx.bus?.on?.('crash', (e) => { if (e?.cause === 'tree') { const p = this.ctx.focus; this.shake(p.x, p.z, 1); } });
  }

  /** Species, size and pose of every tree. Deterministic: depends on the map only. */
  #plant(map, obstacles) {
    const n = map.trees.count, t = {}, info = this.info, T = this.trees = new Scatter(Math.min(65000, Math.round(n * 1.5) + 10)), h = (a, b) => { const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return s - Math.floor(s); };
    let lo = 1e9, hi = -1e9; for (let i = 0; i < n; i += 7) { map.tree(i, t); const y = map.ground(t.x, t.z); lo = Math.min(lo, y); hi = Math.max(hi, y); }
    const plant = (x, z, height, seed, young) => {
      const y = map.ground(x, z), e = 1.6, sx = (map.ground(x + e, z) - map.ground(x - e, z)) / (2 * e), sz = (map.ground(x, z + e) - map.ground(x, z - e)) / (2 * e), a = h(x, z), b = h(z + 3.1, x - 7.7), up = clamp01((y - lo) / Math.max(60, hi - lo));
      let v; const grove = noise2(x * 0.011 + 40, z * 0.011 - 7), snowy = fbm2(x * 0.004, z * 0.004, 2) * 0.6 + up * 0.55;
      if (height < 9.6) v = young && a < 0.12 ? LARCH : YOUNG;
      else if (grove > 0.66 && a < 0.62) v = LARCH; else if (a < smoothstep(0.55, 1, up) * 0.42) v = PINE;
      else if (b < 0.08 + 0.26 * smoothstep(0.35, 0.8, snowy)) v = 4; else if (b < 0.36 + 0.3 * smoothstep(0.3, 0.8, snowy)) v = 5; else if (height > 15 && b > 0.80) v = 3; else v = height > 17.5 ? 2 : 1;
      if (height > info[v].H * 1.52) v = b > 0.45 && b < 0.62 ? 3 : 2; // a small model blown up would show its size
      const I = info[v], s = height / I.H, r = I.trunk * s; T.add(x, y - 0.04 * s, z, s, h(x + 1, z - 2) * 6.2832, v, 0.5 + (h(x * 3, z * 5) - 0.5) * 0.95, Math.max(-1.6, Math.min(1.6, sx)), Math.max(-1.6, Math.min(1.6, sz)), height, I.R * s);
      obstacles.add({ x, z, r: Math.max(0.05, r * 1.15), top: height, kind: 'tree' }); return { s, r };
    };
    for (let i = 0; i < n; i++) { map.tree(i, t); plant(t.x, t.z, t.height, t.seed, false); }
    // Young trees filling the gaps: a forest is never one age.
    const r = rng(4711); if (n < 24000) for (let i = 0; i < n && T.n < T.cap - 1; i++) { map.tree(i, t); if (r() > 0.42) continue; const a = r() * 6.2832, d = 2.4 + 5 * r(), x = t.x + Math.cos(a) * d, z = t.z + Math.sin(a) * d; if (map.nearWeight(x, z) < 0.5 || !this.clearance.free(x, z, 1.2)) continue; plant(x, z, 3.2 + 5.2 * r() * r() + 1.2 * r(), 0, true); }
    T.finish();
  }

  #undergrowth(map) {
    const n = map.trees.count, t = {}, r = rng(1789), U = this.under = new Scatter(Math.min(40000, n + 10), 32), I = SMALL.map((k) => this.models[k].info);
    for (let i = 0; i < n; i++) {
      map.tree(i, t);
      {
        const u = r(), v = u < 0.24 ? 0 : u < 0.44 ? 1 : u < 0.49 ? 2 : u < 0.515 ? 3 : -1, a = r() * 6.2832, d = 1.6 + 7 * r(), x = t.x + Math.cos(a) * d, z = t.z + Math.sin(a) * d, q = r(), w = r(), tint = r(); if (v < 0 || map.nearWeight(x, z) < 0.5 || !this.clearance.free(x, z, v === 3 ? 3 : 0.8)) continue;
        const e = 1.2, sx = (map.ground(x + e, z) - map.ground(x - e, z)) / (2 * e), sz = (map.ground(x, z + e) - map.ground(x, z - e)) / (2 * e); let yaw = w * 6.2832; if (v === 3) yaw = Math.atan2(sx, sz) + (w - 0.5) * 0.7; // logs come to rest across the slope
        const s = (v === 3 ? 0.7 : v === 2 ? 0.75 : 0.65) + q * (v === 2 ? 0.35 : 0.7); U.add(x, map.ground(x, z) - 0.03, z, s, yaw, v, tint, sx, sz, I[v].H * s, I[v].R * s);
        if (v === 2) this.ctx.obstacles.add({ x, z, r: 0.26 * s, top: 0.75 * s, kind: 'tree' }); if (v === 3) for (const o of [-1.8, -0.6, 0.6, 1.8]) this.ctx.obstacles.add({ x: x + Math.cos(yaw) * o * s, z: z - Math.sin(yaw) * o * s, r: 0.22 * s, top: 0.36 * s, kind: 'tree' });
      }
    }
    U.finish();
  }

  #draw(leaf, imp) {
    const { materials, quality, u } = this.ctx, a2c = quality.msaa > 0, near = 1024;
    this.main = new View([...KINDS.map(() => near), ...KINDS.map(() => near), this.trees.n]); this.casts = new Casts([...KINDS.map(() => near), 4096]); this.underCasts = new Casts(SMALL.map(() => 512)); this.shadowList = { value: null }; this.toView = { value: new THREE.Vector3(0, 1, 0) }; this.underMain = new View(SMALL.map(() => near));
    const D = quality.treeDistance, [a0, a1, b0, b1] = this.range = [D * 0.15, D * 0.185, D * 0.42, D * 0.5], u0 = this.underRange = D * 0.42, BAND = { near: band(null, null, a0, a1), mid: band(a0, a1, b0, b1), card: band(b0, b1), small: new THREE.Vector4(-10, 1, u0 * 0.75, 4 / u0) };
    this.cells = { value: this.info.map((i) => i.cell) }; const base = (T, list, row, extra) => ({ uInst: { value: T.texture }, uList: { value: list }, uRow: { value: row }, uShakes: this.shakes, uSized: { value: 1 }, uBand: { value: BAND.mid }, uLodScale: this.lodScale, uCells: this.cells, ...extra });
    const lambert = (map, opt) => { const m = materials.patch(new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide, alphaTest: 0.5, alphaToCoverage: a2c }), opt); m.forceSinglePass = true; return m; };
    const mesh = (g, m, select, view, b) => { const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.matrixAutoUpdate = false; o.receiveShadow = false; o.onBeforeRender = (_r, _s, cam) => { select.call(this, cam); g.instanceCount = view.count[b]; }; this.group.add(o); return o; };
    const caster = (o, T, card, slot, row, select) => {
      const g = o.geometry; o.castShadow = true; o.customDepthMaterial = depthMaterial(this.ctx, card, base(T, null, row, { uList: this.shadowList, uCells: this.cells, uToView: this.toView, map: { value: o.material.map } }));
      o.onBeforeShadow = (_r, _o, _c, cam) => { const s = select.call(this, cam); this.shadowList.value = s.texture; g.instanceCount = s.count[slot]; }; o.onAfterShadow = () => { g.instanceCount = 0; };
    };
    // shadow lists: one row per kind, the impostors last
    KINDS.forEach((k, i) => { mesh(this.models[`${k}_0`].geometry, lambert(leaf.color, meshPatch(base(this.trees, this.main.texture, this.main.rows[i], { uNrm: { value: leaf.normal }, uBand: { value: BAND.near } }))), this.#select, this.main, i);
      const o = mesh(this.models[`${k}_1`].geometry, lambert(leaf.color, meshPatch(base(this.trees, this.main.texture, this.main.rows[K + i], { uNrm: { value: leaf.normal } }))), this.#select, this.main, K + i); caster(o, this.trees, false, i, i, this.#cast); });
    SMALL.forEach((k, i) => { const o = mesh(this.models[k].geometry, lambert(leaf.color, meshPatch(base(this.under, this.underMain.texture, this.underMain.rows[i], { uNrm: { value: leaf.normal }, uBand: { value: BAND.small }, uSized: { value: 0 } }))), this.#selectUnder, this.underMain, i); caster(o, this.under, false, i, i, this.#castUnder); });
    const g = this.card = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, -0.5, 0.55, 0, 0.5, 0.55, 0, -0.27, 1, 0, 0.27, 1, 0]), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(12), 2)); g.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5]); g.instanceCount = 0;
    const c = mesh(g, lambert(imp.color, cardPatch(base(this.trees, this.main.texture, this.main.rows[CARD], { uNrm: { value: imp.normal }, uBand: { value: BAND.card }, uToView: this.toView }))), this.#select, this.main, CARD); caster(c, this.trees, true, K, K, this.#cast);
    this.tris = [...KINDS.map((k) => this.models[`${k}_0`].geometry.index.count / 3), ...KINDS.map((k) => this.models[`${k}_1`].geometry.index.count / 3), 4]; this.budget = { low: 90e3, medium: 150e3, high: 230e3, ultra: 380e3 }[quality.tier] ?? 230e3;
  }

  /** Lists for the camera. */
  #select(camera) {
    const A = this.main; M.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); if (!A.moved(M)) return; A.reset();
    const T = this.trees, f = T.f, F = T.first, B = T.box, P = this.frustum.setFromProjectionMatrix(M).planes, c = V.setFromMatrixPosition(camera.matrixWorld), zoom = Math.max(0.25, Math.tan((camera.fov * Math.PI) / 360) / 0.577) / this.press, [a0, a1, b0, b1] = this.range, C = this.cells.value; this.lodScale.value = zoom;
    for (let j = 0; j < T.cells; j++) {
      if (!T.cellVisible(j, P)) continue; const o = j * 7, d = (Math.hypot(B[o] - c.x, B[o + 1] - c.y, B[o + 2] - c.z) - B[o + 6]) * zoom;
      if (d > b1 * 2) { for (let i = F[j]; i < F[j + 1]; i++) A.push(CARD, i); continue; }
      for (let i = F[j]; i < F[j + 1]; i++) {
        if (!T.visible(i, P)) continue; const k = i * 8, v = f[k + 5] | 0, e = (Math.hypot(f[k] - c.x, f[k + 1] - c.y, f[k + 2] - c.z) * zoom * 14) / Math.min(28, Math.max(7, C[v] * f[k + 3]));
        if (e < a1) A.push(v, i); if (e > a0 && e < b1) A.push(K + v, i); if (e > b0) A.push(CARD, i);
      }
    }
    A.texture.needsUpdate = true; let n = 0; for (let b = 0; b < CARD; b++) n += A.count[b] * this.tris[b]; this.press = Math.max(0.55, Math.min(1, this.press * (n > this.budget ? 0.97 : n < this.budget * 0.8 ? 1.02 : 1))); // dense woods: shorter mesh ranges
  }
  #selectUnder(camera) {
    const A = this.underMain; M.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); if (!A.moved(M)) return; A.reset(); const T = this.under, f = T.f, P = this.frustum.setFromProjectionMatrix(M).planes, c = V.setFromMatrixPosition(camera.matrixWorld), z = this.lodScale.value, D = this.underRange;
    for (let j = 0; j < T.cells; j++) { const o = j * 7; if ((Math.hypot(T.box[o] - c.x, T.box[o + 1] - c.y, T.box[o + 2] - c.z) - T.box[o + 6]) * z > D || !T.cellVisible(j, P)) continue; for (let i = T.first[j]; i < T.first[j + 1]; i++) { const k = i * 8; if (Math.hypot(f[k] - c.x, f[k + 1] - c.y, f[k + 2] - c.z) * z < D && T.visible(i, P)) A.push(f[k + 5] | 0, i); } }
    A.texture.needsUpdate = true;
  }
  #cast(cam) {
    const A = this.casts.get(cam); this.toView.value.setFromMatrixColumn(cam.matrixWorld, 2); M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); if (!A.moved(M)) return A; A.reset();
    const T = this.trees, f = T.f, P = this.frustum.setFromProjectionMatrix(M).planes, span = cam.right - cam.left, wide = span > 250, eye = this.ctx.camera.matrixWorld.elements, R = this.range[2] * (span < 100 ? 0.7 : 0.42);
    for (let j = 0; j < T.cells; j++) { if (!T.cellVisible(j, P)) continue; for (let i = T.first[j]; i < T.first[j + 1]; i++) { if (!T.visible(i, P)) continue; const k = i * 8; if (!wide && Math.hypot(f[k] - eye[12], f[k + 2] - eye[14]) < R) A.push(f[k + 5] | 0, i); else A.push(K, i); } }
    A.texture.needsUpdate = true; return A;
  }
  #castUnder(cam) {
    const A = this.underCasts.get(cam); M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); if (!A.moved(M)) return A; A.reset(); if (cam.right - cam.left > 100) return A;
    const T = this.under, P = this.frustum.setFromProjectionMatrix(M).planes; for (let j = 0; j < T.cells; j++) { if (!T.cellVisible(j, P)) continue; for (let i = T.first[j]; i < T.first[j + 1]; i++) if (T.visible(i, P)) A.push(T.f[i * 8 + 5] | 0, i); } A.texture.needsUpdate = true; return A;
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
    this.ctx.scene.remove(this.group); this.offCrash?.(); this.snow?.dispose(); this.group.traverse((o) => { o.material?.dispose(); o.customDepthMaterial?.dispose(); }); for (const m of Object.values(this.models ?? {})) m.geometry.dispose(); this.card?.dispose();
    for (const t of this.textures ?? []) t.dispose(); for (const s of [this.main, this.underMain, this.trees, this.under, this.casts, this.underCasts]) s?.dispose(); this.group.clear();
  }
}
