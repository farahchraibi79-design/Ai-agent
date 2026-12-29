/**
 * Terrain rendering. The ground the player can reach is an instanced LOD grid displaced on the GPU by the same height data the
 * physics reads (terrain/lod.js, terrain/height.glsl.js); everything beyond is a static, error-driven mesh (terrain/rtin.js).
 * One snow/rock/forest material for all of it (terrain/snow.glsl.js). Also builds the kickers and fills the sun-visibility map.
 *
 * For other systems: terrain.heightUniforms + HEIGHT_PARS (height in a vertex shader), terrain.condition (snow condition uniform).
 */
import * as THREE from 'three';
import { smoothstep } from '../core/math.js';
import { HEIGHT_PARS } from './terrain/height.glsl.js';
import { CELLS, LOD_VERTEX, Lod, blockGeometry } from './terrain/lod.js';
import { SURFACE_PARS, patchFragment } from './terrain/snow.glsl.js';
import { loadDetail } from './terrain/detailmaps.js';
import { TRACK_PARS, TRACK_VERTEX, trackUniforms } from './terrain/track.glsl.js';
import { buildKickers } from './terrain/kickers.js';

/** range: cells between a LOD change and the camera; finest: cell size at the skier (m); detail: size of the detail textures; far: error of the far mesh, m per m. */
export const TERRAIN_TIERS = {
  low: { range: 52, finest: 0.5, detail: 512, far: 0.008, sun: 512, farSize: 1024, glints: false, shadowReach: 60, simple: true },
  medium: { range: 60, finest: 0.25, detail: 512, far: 0.005, sun: 1024, farSize: 1024, glints: true, shadowReach: 90 },
  high: { range: 76, finest: 0.125, detail: 768, far: 0.0034, sun: 1024, farSize: 2048, glints: true, shadowReach: 110 },
  ultra: { range: 104, finest: 0.125, detail: 1024, far: 0.0026, sun: 1024, farSize: 2048, glints: true, shadowReach: 150 },
};
/** corduroy, fresh snow, wear: how the runs look at each time of day and in each weather. */
const CONDITION = { morning: [1, 0.35, 0.25], noon: [0.72, 0.1, 0.75], afternoon: [0.5, 0.05, 1], sunset: [0.4, 0.05, 1], night: [1, 0.3, 0.35] };

const texture = (data, w, h, format, type, o = {}) => { const t = new THREE.DataTexture(data, w, h, format, type); Object.assign(t, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false }, o); t.needsUpdate = true; return t; };
const MIP = { minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true };
const V4 = (...a) => ({ value: new THREE.Vector4(...a) }), V3 = (...a) => ({ value: new THREE.Vector3(...a) });

export class Terrain {
  constructor(ctx) { this.ctx = ctx; this.group = new THREE.Group(); this.textures = []; this.materials = []; this.eye = new THREE.Vector3(); }

  async init() {
    const { map, scene, renderer, quality, env, u } = this.ctx, tier = this.tier = { ...TERRAIN_TIERS[quality.tier ?? 'high'], ...quality.terrain }, { near, far, outer, bounds: b } = map;
    // The LOD grid covers the near map plus a margin that ends on lines of the far grid, where both meshes are the same surface.
    const snap = (x, o, up) => o + (up ? Math.ceil((x - o) / far.res) : Math.floor((x - o) / far.res)) * far.res, rect = this.rect = [snap(b.x0 - 64, far.x0, 0), snap(b.z0 - 64, far.z0, 0), snap(b.x1 + 64, far.x0, 1), snap(b.z1 + 64, far.z0, 1)];
    const T0 = performance.now(), span = Math.max(near.w, near.h) * near.res, low = this.#lowHeights(tier.sun, span), detail = loadDetail(renderer, Math.min(tier.detail, 1024));
    const grid = (g, copy) => ({ x0: g.x0, z0: g.z0, res: g.res, w: g.w, h: g.h, ...(copy ? { data: g.data.slice() } : {}) });
    const T1 = performance.now(), built = await this.#build({ far: grid(far, true), outer: grid(outer, true), near: { ...grid(near), low, span }, pistes: map.json.pistes, rect, sectors: 16, detail: tier.far, eyeTop: this.#top() + 60,
      farColor: map.dir + map.json.far.color, farMasks: map.dir + map.json.far.masks, farSize: tier.farSize, aux: map.dir + map.json.near.aux, sun: env.sunDir.toArray(), sunSize: tier.sun, trees: map.trees.view.buffer, treeCount: map.trees.count });
    const T2 = performance.now(), { texture: detailMap, meta } = await detail, keep = (t) => { this.textures.push(t); return t; }, aniso = Math.min(tier.simple ? 2 : 8, renderer.capabilities.getMaxAnisotropy());

    // ---- Textures
    const heights = (g) => keep(texture(g.data, g.w, g.h, THREE.RedFormat, THREE.FloatType));
    // The far grid is only needed around the near map; the far mesh carries its own heights.
    const ci = Math.round((rect[0] - far.x0) / far.res) - 2, cj = Math.round((rect[1] - far.z0) / far.res) - 2, cw = Math.round((rect[2] - rect[0]) / far.res) + 5, ch = Math.round((rect[3] - rect[1]) / far.res) + 5, crop = new Float32Array(cw * ch); for (let j = 0; j < ch; j++) crop.set(far.data.subarray((cj + j) * far.w + ci, (cj + j) * far.w + ci + cw), j * cw);
    this.heightUniforms = { tNear: { value: heights(near) }, tFar: { value: heights({ data: crop, w: cw, h: ch }) }, uNearBox: V4(b.x0, b.z0, b.x1, b.z1), uNearG: V3(near.x0, near.z0, 1 / near.res), uFarG: V3(far.x0 + ci * far.res, far.z0 + cj * far.res, 1 / far.res) };
    const masks = this.#occlusion(near, built.aux), layers = keep(new THREE.DataArrayTexture(built.far, tier.farSize, tier.farSize, 2)); Object.assign(layers, { format: THREE.RGBAFormat, ...MIP, anisotropy: aniso, needsUpdate: true });
    const c = CONDITION[env.time] ?? CONDITION.noon; this.condition = V4(c[0], c[1], c[2], 0); if (env.weather === 'snow') this.condition.value.set(0.35, 1, 0.1, 0); if (env.weather === 'fog') this.condition.value.y = 0.6;
    this.uniforms = { ...this.heightUniforms, uFarBox: V4(far.x0, far.z0, far.x0 + far.w * far.res, far.z0 + far.h * far.res), tNormal: { value: keep(texture(near.normals, near.w, near.h, THREE.RGFormat, THREE.UnsignedByteType, { ...MIP, anisotropy: aniso })) }, tMask: { value: keep(texture(masks.data, masks.width, masks.height, THREE.RGBAFormat, THREE.UnsignedByteType, { ...MIP, anisotropy: 4 })) },
      tLateral: { value: keep(texture(built.lat.data, built.lat.w, built.lat.h, THREE.RGFormat, THREE.FloatType)) }, uLateral: V4(near.x0, near.z0, 0.25, 0), tDetail: { value: detailMap }, tFarLayers: { value: layers }, uCondition: this.condition,
      uNearUv: V4(near.x0, near.z0, 1 / (near.w * near.res), 1 / (near.h * near.res)), uFarUv: V4(far.x0, far.z0, 1 / (far.w * far.res), 1 / (far.h * far.res)), uOrigin: V3(), uClip: V4(0, 0, tier.range / 2 + CELLS, 2 / (tier.range - 2 * CELLS)), uRect: V4(...rect) };

    this.trackUniforms = trackUniforms(); Object.assign(this.uniforms, this.trackUniforms);

    // ---- Sun visibility
    const sun = keep(new THREE.DataArrayTexture(built.sun, tier.sun, tier.sun, 2)); Object.assign(sun, { format: THREE.RGFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, needsUpdate: true });
    this.litDefault = u.uSunMap.value; u.uSunMap.value = sun; u.uSunNear.value.set(near.x0, near.z0, 1 / span, 0); u.uSunFar.value.set(far.x0, far.z0, 1 / (far.w * far.res), 0); const reach = quality.shadows >= 2048 ? 290 : 230; u.uSunFade.value.set(reach * 0.8, reach * 1.15);

    // ---- Meshes
    this.#pyramid(low.length ? near : near); this.surface = SURFACE_PARS(meta, TRACK_PARS);
    this.lod = new Lod({ rect, origin: [near.x0, near.z0], bounds: (x, z, s, out) => this.#bounds(x, z, s, out), finest: tier.finest, coarsest: 32, range: tier.range });
    this.geometry = blockGeometry(); this.mesh = this.#add(this.geometry, this.#material('lod'));
    this.caster = new Lod({ rect, origin: [near.x0, near.z0], bounds: null, finest: 0.5, coarsest: 32, range: 40 }); this.casterGeometry = blockGeometry(420);
    const shadow = this.shadow = this.#add(this.casterGeometry, this.mesh.material); shadow.castShadow = true; shadow.customDepthMaterial = this.#material('cast', new THREE.MeshDepthMaterial());
    shadow.onBeforeShadow = () => { this.casterGeometry.instanceCount = this.caster.count; }; shadow.onBeforeRender = () => { this.casterGeometry.instanceCount = 0; };
    const farMaterial = this.#material('far'); this.sectors = built.mesh.sectors.filter((s) => s.idx.length).map((s) => {
      const g = new THREE.BufferGeometry(), n = s.pos.length / 3, nm = new Int8Array(n * 3); for (let k = 1; k < nm.length; k += 3) nm[k] = 127;
      g.setAttribute('position', new THREE.BufferAttribute(s.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nm, 3, true)); g.setIndex(new THREE.BufferAttribute(s.idx, 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
      const m = this.#add(g, farMaterial); m.userData.hull = s.hull; m.renderOrder = 5; return m; });     // after the near ground: hidden pixels are rejected early
    this.farTriangles = built.mesh.tris; this.times = { ...built.times, prepare: Math.round(T1 - T0), worker: Math.round(T2 - T1), finish: Math.round(performance.now() - T2) }; this.kickers = buildKickers(map, (d) => this.#material('kicker', new THREE.MeshLambertMaterial(d))); if (this.kickers) this.group.add(this.kickers);
    scene.add(this.group); const previous = this.previous = scene.onBeforeRender; scene.onBeforeRender = (...a) => { previous.apply(scene, a); if (a[2].isPerspectiveCamera) this.place(a[2]); };
  }

  #add(geometry, material) { const m = new THREE.Mesh(geometry, material); m.frustumCulled = false; m.receiveShadow = true; m.matrixAutoUpdate = false; this.group.add(m); return m; }

  /** kind: 'lod' instanced blocks, 'far' static mesh, 'kicker' plain geometry, 'cast' depth only. */
  #material(kind, base = new THREE.MeshLambertMaterial()) {
    const { materials } = this.ctx, far = kind === 'far', plain = kind === 'kicker', glints = this.tier.glints && !far;
    const defs = `${this.tier.simple ? '#define LOWQ\n' : ''}${plain ? '#define KICKER\n' : ''}${glints ? '#define GLINTS\n' : ''}${far ? '' : '#define TRACKS\n'}`;
    const place = far ? 'vec2 tp = position.xz; float th = position.y - earthDrop( tp );'
      : kind === 'cast' ? 'vec2 tp = lodPosition( position.xz ); float th = terrainHeight( tp ) - 0.02 - 0.09 * aBlock.z;'
        : 'vec2 tp = lodPosition( position.xz ); float th = terrainHeight( tp ) - earthDrop( tp ); if ( aBlock.z < 0.4 ) th += trackRelief( tp, aBlock.z );';
    const vertexPars = `${defs}${HEIGHT_PARS}\nuniform vec3 uOrigin; varying highp vec3 vWorld;\n${plain ? 'attribute vec4 paint; varying vec3 vKNormal; varying vec4 vPaint;' : far ? '' : LOD_VERTEX + (kind === 'lod' ? TRACK_VERTEX : '')}`;
    const m = materials.patch(base, { key: `terrain-${kind}-${defs.length}-${this.surface?.length ?? 0}`, uniforms: this.uniforms, vertexPars,
      vertex: (s) => plain ? s.replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = ( modelMatrix * vec4( position, 1.0 ) ).xyz; vKNormal = normal; vPaint = paint;')
        : s.replace('#include <begin_vertex>', `${place}\nvWorld = vec3( tp.x, th, tp.y ); vec3 transformed = vWorld - uOrigin;`),
      fragment: kind === 'cast' ? undefined : (s) => patchFragment(s).replace('#include <fog_pars_fragment>', `#include <fog_pars_fragment>\n${defs}${this.surface}`) });
    this.materials.push(m); return m;
  }

  #build(job) {
    const worker = new Worker(new URL('./terrain/build.worker.js', import.meta.url), { type: 'module' });
    return new Promise((ok, no) => { worker.onmessage = ({ data }) => (data.error ? no(new Error(data.error)) : ok(data)); worker.onerror = (e) => no(new Error(e.message || 'terrain worker failed')); worker.postMessage(job, [job.far.data.buffer, job.outer.data.buffer, job.near.low.buffer]); }).finally(() => worker.terminate());
  }
  /** Near heights resampled to n x n over a square of `span` metres, for the shadow sweep. */
  #lowHeights(n, span) {
    const { map } = this.ctx, g = map.near, d = g.data, cell = span / n / g.res, out = new Float32Array(n * n), s = Math.max(1, Math.floor(cell / 2));
    for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++, k++) {
      const u = (i + 0.5) * cell, v = (j + 0.5) * cell, a = u | 0, b = v | 0, q = b * g.w + a; if (a >= g.w - 1 - s || b >= g.h - 1 - s) { out[k] = map.farHeight(g.x0 + u * g.res, g.z0 + v * g.res); continue; } out[k] = (d[q] + d[q + s] + d[q + s * g.w] + d[q + s * g.w + s]) / 4;
    }
    return out;
  }
  #top() { const d = this.ctx.map.near.data; let m = -1e9; for (let k = 0; k < d.length; k += 97) if (d[k] > m) m = d[k]; return m; }
  /** Mask texture with occlusion in alpha: baked sky visibility times the hollows of the metre-scale relief (mogul troughs). */
  #occlusion(near, aux) {
    const { width: w, height: h, data } = near.masks, d = near.data, W = near.w, r = Math.max(1, Math.round(near.w / w)), R = 2 * W; const fx = aux.width / w, fy = aux.height / h;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const a = Math.min(W - 4, Math.max(3, i * r)), b = Math.min(near.h - 4, Math.max(3, j * r)), k = b * W + a, hollow = (d[k - 2] + d[k + 2] + d[k - R] + d[k + R]) / 4 - d[k] ;
      const sky = aux.data[(((j * fy) | 0) * aux.width + ((i * fx) | 0)) * 4 + 2] / 255; data[(j * w + i) * 4 + 3] = 255 * Math.min(1, sky * (1 - Math.min(0.5, Math.max(-0.08, hollow * 1.15))) * 0.93);
    }
    return near.masks;
  }
  /** Lowest and highest ground per 8 m cell and coarser, for culling. */
  #pyramid(g) {
    const C = 8, n = Math.ceil((Math.max(g.w, g.h) * g.res) / C), w = 1 << Math.ceil(Math.log2(n)); let lo = new Float32Array(w * w).fill(1e9), hi = new Float32Array(w * w).fill(-1e9); this.levels = [{ w, lo, hi }]; const f = g.res / C;
    for (let j = 0, k = 0; j < g.h; j++) { const r = Math.floor(j * f) * w; for (let i = 0; i < g.w; i++, k++) { const c = r + Math.floor(i * f), v = g.data[k]; if (v < lo[c]) lo[c] = v; if (v > hi[c]) hi[c] = v; } }
    for (let s = w; s > 1; s >>= 1) { const p = this.levels.at(-1), q = s >> 1, L = new Float32Array(q * q), H = new Float32Array(q * q); for (let j = 0; j < q; j++) for (let i = 0; i < q; i++) { const a = 2 * j * s + 2 * i; L[j * q + i] = Math.min(p.lo[a], p.lo[a + 1], p.lo[a + s], p.lo[a + s + 1]); H[j * q + i] = Math.max(p.hi[a], p.hi[a + 1], p.hi[a + s], p.hi[a + s + 1]); } this.levels.push({ w: q, lo: L, hi: H }); }
  }
  #bounds(x, z, size, out) {
    const { near, far } = this.ctx.map, l = Math.max(0, Math.min(this.levels.length - 1, Math.round(Math.log2(size / 8)))), L = this.levels[l], c = 8 << l, i = Math.floor((x - near.x0) / c), j = Math.floor((z - near.z0) / c), inside = x > this.ctx.map.bounds.x0 + 50 && z > this.ctx.map.bounds.z0 + 50 && x + size < this.ctx.map.bounds.x1 - 50 && z + size < this.ctx.map.bounds.z1 - 50;
    let lo = 1e9, hi = -1e9; if (i >= 0 && j >= 0 && i < L.w && j < L.w) { lo = L.lo[j * L.w + i]; hi = L.hi[j * L.w + i]; }
    if (!inside || lo > hi) { // the margin is drawn from the far grid
      const d = far.data, i0 = Math.floor((x - far.x0) / far.res), i1 = Math.ceil((x + size - far.x0) / far.res), j0 = Math.floor((z - far.z0) / far.res), j1 = Math.ceil((z + size - far.z0) / far.res);
      for (let b = j0; b <= j1; b++) for (let a = i0; a <= i1; a++) { const v = d[b * far.w + a]; if (v < lo) lo = v; if (v > hi) hi = v; }
    }
    out[0] = lo - 2; out[1] = hi + 2; return out;
  }

  update() {}

  /** Selects blocks and sectors for the camera about to draw the scene (runs from scene.onBeforeRender). */
  place(camera) {
    if (!this.lod) return; const cam = this.eye.setFromMatrixPosition(camera.matrixWorld), focus = this.ctx.focus, U = this.uniforms;
    // Finest cells around the skier while he is filmed from close by, around the camera otherwise.
    const dx = cam.x - focus.x, dz = cam.z - focus.z, k = smoothstep(30, 120, Math.hypot(dx, dz)), x = focus.x + dx * k, z = focus.z + dz * k;
    U.uClip.value.x = x; U.uClip.value.y = z; U.uOrigin.value.set(Math.round(cam.x), Math.round(cam.y), Math.round(cam.z));
    this.lod.setFrustum(camera); this.geometry.instanceCount = this.lod.select(x, z, this.geometry.attributes.aBlock);
    this.caster.select(x, z, this.casterGeometry.attributes.aBlock, { cull: false, reach: this.tier.shadowReach });
    const p = this.lod.planes; for (const m of this.sectors) {
      const h = m.userData.hull; let seen = true;
      for (let i = 0; i < 16 && seen; i += 4) { let out = true; for (let q = 0; q < h.length && out; q += 3) out = p[i] * h[q] + p[i + 1] * h[q + 1] + p[i + 2] * h[q + 2] + p[i + 3] < 0; seen = !out; }
      m.visible = seen;
    }
    for (const m of this.group.children) if (m !== this.kickers) { m.matrix.setPosition(U.uOrigin.value); m.matrixWorld.copy(m.matrix); }
  }

  dispose() {
    const { scene, u } = this.ctx; scene.remove(this.group); if (this.previous) scene.onBeforeRender = this.previous; this.group.traverse((o) => o.geometry?.dispose()); for (const m of this.materials) m.dispose(); for (const t of this.textures) t.dispose();
    if (this.litDefault) { u.uSunMap.value = this.litDefault; u.uSunNear.value.set(0, 0, 0, 0); } this.sectors = null; this.lod = null; this.levels = null; this.uniforms = null;
  }
}
