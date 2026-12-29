/**
 * Boulders and outcrops: seven sculpted rocks (tools/nature/rocks.py), three LODs, scattered by rock mask, slope and noise, never on
 * or beside a run. Snow lies on them according to the world normal and drifts against their foot.
 */
import * as THREE from 'three';
import { clamp01, fbm2, rng, smoothstep } from '../core/math.js';
import { atlas, meshes } from './nature/assets.js';
import { Clearance } from './nature/clearance.js';
import { rockDepthMaterial, rockPatch } from './nature/rock.glsl.js';
import { Casts, Scatter, View, band } from './nature/scatter.js';

const KINDS = ['boulder', 'block', 'slab', 'outcrop', 'fin', 'ledges', 'stones'], K = KINDS.length, LODS = 3, M = new THREE.Matrix4(), V = new THREE.Vector3();

/** Places every rock of a mountain (deterministic) and registers what sticks out of the snow. info = extras of the LOD 0 nodes of rocks.glb. */
export function scatterRocks(map, info, obstacles) {
  const b = map.bounds, clear = new Clearance(map), r = rng(20260), S = {}, T = new Scatter(3200, 96), I = info, step = 11; let budget = 3000;
  const cand = []; for (let z = b.z0 + 60; z < b.z1 - 60; z += step) for (let x = b.x0 + 60; x < b.x1 - 60; x += step) {
    const px = x + r() * step, pz = z + r() * step, a = r(), c = r(), d = r(), e = r(), rock = map.surface(px, pz, S).rock; if (S.piste > 0.02) continue;
    const g = 2.5, sx = (map.ground(px + g, pz) - map.ground(px - g, pz)) / (2 * g), sz = (map.ground(px, pz + g) - map.ground(px, pz - g)) / (2 * g), slope = Math.hypot(sx, sz); if (slope > 1.7) continue;
    // blocks broken off a cliff gather below it; ledges pierce the snow where rock and snow meet; loners elsewhere
    const field = fbm2(px * 0.013 + 9, pz * 0.013 - 31, 3), up = slope > 0.2 ? [14, 30, 50].reduce((m, d) => Math.max(m, map.surface(px + (sx / slope) * d, pz + (sz / slope) * d, S).rock), 0) : 0;
    const talus = smoothstep(0.45, 0.85, up) * (1 - smoothstep(0.3, 0.6, rock)) * (1 - smoothstep(0.75, 1.0, slope)), seam = smoothstep(0.12, 0.35, rock) * (1 - smoothstep(0.55, 0.85, rock)) * (1 - smoothstep(0.8, 1.1, slope));
    const p = 0.30 * talus * smoothstep(0.35, 0.6, field) + 0.40 * seam + smoothstep(0.60, 0.76, field) * (0.05 + 0.16 * smoothstep(0.35, 0.8, slope)) * (slope < 1 ? 1 : 0) + 0.0025 + (slope < 0.9 && clear.piste(px, pz, 14) > 0.3 ? 0.035 : 0);
    if (a < p) cand.push([px, pz, c, d, e, rock, slope, sx, sz, a / p, talus]);
  }
  if (cand.length > budget) { cand.sort((p, q) => p[9] - q[9]); cand.length = budget; }
  for (const [x, z, c, d, e, rock, slope, sx, sz, , talus] of cand) {
    const big = talus < 0.3 && (rock > 0.3 || (field(x, z) > 0.74 && slope > 0.45)), v = big ? (c < 0.24 ? 3 : c < 0.42 ? 4 : c < 0.64 ? 5 : c < 0.80 ? 1 : c < 0.92 ? 2 : 0) : (c < 0.34 ? 0 : c < 0.58 ? 6 : c < 0.80 ? 1 : c < 0.95 ? 2 : 3), s = (0.5 + 0.7 * d * d + (big ? 0.2 : 0)) * (v === 0 ? 0.8 + e : 1), R = I[v].R * s; if (!clear.free(x, z, R + 1.5)) continue;
    const sink = Math.min(I[v].H * s * 0.42, R * slope * 0.38) + 0.04, y = map.ground(x, z) - sink, yaw = Math.atan2(sx, sz) + (e - 0.5) * 1.5 + (v === 4 ? 1.57 : 0), tint = clamp01(0.5 + (e - 0.5) * 0.9); if (T.add(x, y, z, s, yaw, v, tint, sx, sz, I[v].H * s, R) < 0) break;
    const co = Math.cos(yaw), si = Math.sin(yaw); for (let q = 0; I[v][`c${q * 4}`] !== undefined; q++) { const cx = I[v][`c${q * 4}`] * s, cz = I[v][`c${q * 4 + 1}`] * s, rr = I[v][`c${q * 4 + 2}`] * s, ox = x + cx * co + cz * si, oz = z + cz * co - cx * si, top = y + I[v][`c${q * 4 + 3}`] * s - map.ground(ox, oz); if (rr > 0.16 && top > 0.22) obstacles.add({ x: ox, z: oz, r: rr, top, kind: 'rock' }); }
  }
  return T.finish();
  function field(x, z) { return fbm2(x * 0.013 + 9, z * 0.013 - 31, 3); }
}

export class Rocks {
  constructor(ctx) { this.ctx = ctx; this.group = new THREE.Group(); this.group.matrixAutoUpdate = false; this.lodScale = { value: 1 }; }
  async init() {
    const { scene, quality } = this.ctx, [models, maps, grain] = await Promise.all([meshes('rocks.glb'), atlas('rock', { alpha: false, anisotropy: quality.tier === 'low' ? 1 : 2 }), atlas.detail('rock_detail.webp')]);
    this.models = models; this.textures = [maps.color, maps.normal, grain]; this.info = KINDS.map((k) => models[`${k}_0`].info); this.frustum = new THREE.Frustum(); this.set = scatterRocks(this.ctx.map, this.info, this.ctx.obstacles); this.#draw(maps, grain); scene.add(this.group);
  }
  #draw(maps, grain) {
    const { materials, quality, u } = this.ctx, T = this.set, cap = 1024; this.main = new View(Array(K * LODS).fill(cap)); this.casts = new Casts(Array(K).fill(cap)); this.shadowList = { value: null }; const D = quality.treeDistance, [a0, a1, b0, b1] = this.range = [D * 0.16, D * 0.19, D * 0.55, D * 0.65], BAND = [band(null, null, a0, a1), band(a0, a1, b0, b1), band(b0, b1)];
    const share = (row, l, extra) => ({ uInst: { value: T.texture }, uList: { value: this.main.texture }, uRow: { value: row }, uBand: { value: BAND[l] }, uLodScale: this.lodScale, uNrm: { value: maps.normal }, uGrain: { value: grain }, uKindR: { value: this.info.map((i) => i.R) }, ...extra });
    for (let l = 0; l < LODS; l++) KINDS.forEach((k, i) => {
      const g = this.models[`${k}_${l}`].geometry, slot = l * K + i, m = materials.patch(new THREE.MeshLambertMaterial({ map: maps.color }), rockPatch(share(this.main.rows[slot], l))), o = new THREE.Mesh(g, m); o.frustumCulled = false; o.matrixAutoUpdate = false; this.group.add(o);
      o.onBeforeRender = (_r, _s, cam) => { this.#select(cam); g.instanceCount = this.main.count[slot]; };
      if (l === 1) { o.castShadow = true; o.customDepthMaterial = rockDepthMaterial(share(i, l, { uList: this.shadowList })); o.onBeforeShadow = (_r, _o, _c, cam) => { const s = this.#cast(cam); this.shadowList.value = s.texture; g.instanceCount = s.count[i]; }; o.onAfterShadow = () => { g.instanceCount = 0; }; }
    });
  }
  #select(camera) {
    const A = this.main; M.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); if (!A.moved(M)) return; A.reset();
    const T = this.set, f = T.f, B = T.box, R = T.r, P = this.frustum.setFromProjectionMatrix(M).planes, c = V.setFromMatrixPosition(camera.matrixWorld), zoom = Math.max(0.25, Math.tan((camera.fov * Math.PI) / 360) / 0.577), [a0, a1, b0, b1] = this.range; this.lodScale.value = zoom;
    for (let j = 0; j < T.cells; j++) {
      if (!T.cellVisible(j, P)) continue; for (let i = T.first[j]; i < T.first[j + 1]; i++) { if (!T.visible(i, P)) continue; const k = i * 8, size = Math.max(0.6, R[i]), e = Math.hypot(f[k] - c.x, f[k + 1] - c.y, f[k + 2] - c.z) * zoom, d = e * 2.2 / size, v = f[k + 5] | 0; if (e > size * 420) continue; if (d < a1) A.push(v, i); if (d > a0 && d < b1) A.push(K + v, i); if (d > b0) A.push(2 * K + v, i); }
    }
    A.texture.needsUpdate = true;
  }
  #cast(cam) {
    const A = this.casts.get(cam); M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); if (!A.moved(M)) return A; A.reset(); const far = cam.right - cam.left > 250;
    const T = this.set, P = this.frustum.setFromProjectionMatrix(M).planes; for (let j = 0; j < T.cells; j++) { if (!T.cellVisible(j, P)) continue; for (let i = T.first[j]; i < T.first[j + 1]; i++) if ((!far || T.r[i] > 2.2) && T.visible(i, P)) A.push(T.f[i * 8 + 5] | 0, i); }
    A.texture.needsUpdate = true; return A;
  }
  update() {}
  dispose() {
    this.ctx.scene.remove(this.group); this.group.traverse((o) => { o.material?.dispose(); o.customDepthMaterial?.dispose(); }); for (const m of Object.values(this.models ?? {})) m.geometry.dispose(); for (const t of this.textures ?? []) t.dispose(); this.main?.dispose(); this.set?.dispose(); this.casts?.dispose(); this.group.clear();
  }
}
