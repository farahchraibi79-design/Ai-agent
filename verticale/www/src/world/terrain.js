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
import { LAYERS, SURFACE_PARS, patchFragment } from './terrain/snow.glsl.js';
import { TRACK_PARS, TRACK_VERTEX, trackUniforms } from './terrain/track.glsl.js';
import { buildKickers } from './terrain/kickers.js';
import { TERRAIN_TIERS, extents } from './terrain/tiers.js';
import { fill as upload, hasAstc, shared, slot } from '../core/textures.js';
import { settingsOf, sunVisibility } from '../core/mountain.js';
export { TERRAIN_TIERS };

/** corduroy, fresh snow, wear: how the runs look at each time of day and in each weather. */
const CONDITION = { morning: [1, 0.35, 0.25], noon: [0.72, 0.1, 0.75], afternoon: [0.5, 0.05, 1], sunset: [0.4, 0.05, 1], night: [1, 0.3, 0.35] };

const MIP = { minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true };
/** Reads the prefiltered sky in 26 directions, as bytes (24 bits per value) because every GPU can give those back. */
const SHADE_PROBE = /* glsl */`
#include <cube_uv_reflection_fragment>
uniform sampler2D envMap; uniform vec3 uDirs[ 26 ];
void main() { int i = int( gl_FragCoord.x ), k = i / 3; vec3 c = textureCubeUV( envMap, uDirs[ k ], 1.0 ).rgb; float v = clamp( ( i - k * 3 == 0 ? c.r : i - k * 3 == 1 ? c.g : c.b ) / 8.0, 0.0, 0.99999 ) * 255.0, a = floor( v ), b = floor( ( v - a ) * 255.0 ); gl_FragColor = vec4( a / 255.0, b / 255.0, fract( ( v - a ) * 255.0 ), 1.0 ); }`;
/** The nine terms of shadeLight() in snow.glsl.js. */
export const shadeTerms = ({ x, y, z }) => [1, x, y, z, x * y, y * z, z * x, x * x - z * z, 3 * y * y - 1];
/** Least squares: rows of terms with a weight, one value each -> nine coefficients. */
export function fitShade(dirs, values, weight = (d) => (d.y > -0.3 ? 1 : 0.15)) {
  const n = 9, A = Array.from({ length: n }, () => new Float64Array(n + 1)); dirs.forEach((d, i) => { const t = shadeTerms(d), w = weight(d); for (let a = 0; a < n; a++) { for (let b = 0; b < n; b++) A[a][b] += w * t[a] * t[b]; A[a][n] += w * t[a] * values[i]; } });
  for (let c = 0; c < n; c++) { let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r; [A[c], A[p]] = [A[p], A[c]]; for (let r = 0; r < n; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k]; } } return A.map((r, i) => r[n] / r[i]);
}
const V4 = (...a) => ({ value: new THREE.Vector4(...a) }), V3 = (...a) => ({ value: new THREE.Vector3(...a) });

export class Terrain {
  constructor(ctx) { this.ctx = ctx; this.group = new THREE.Group(); this.textures = []; this.materials = []; this.eye = new THREE.Vector3(); this.trackUniforms = trackUniforms(); }

  /** Materials first, so that their programs compile while the workers prepare the ground; then everything that needs the heights. */
  async init() {
    const { load, scene, renderer, quality, env, u } = this.ctx, tier = this.tier = settingsOf(quality), [json, meta] = await Promise.all([load.json, load.meta]), { near: n0, far } = json, { bounds: b, rect, span } = extents(json); this.rect = rect;
    const keep = (t) => { this.textures.push(t); return t; }, aniso = Math.min(tier.simple ? 2 : 8, renderer.capabilities.getMaxAnisotropy()), near = { x0: n0.x0, z0: n0.z0, w: n0.w * 2, h: n0.h * 2, res: n0.res / 2 }, astc = hasAstc(renderer);
    const empty = (o = {}) => { const t = keep(new THREE.DataTexture(null, 1, 1)); Object.assign(t, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false }, o); return t; }, fill = (t, data, w, h) => { t.image = { data, width: w, height: h }; t.needsUpdate = true; };
    const detail = shared(renderer, 'snow/detail', { layers: LAYERS.length, repeat: true, anisotropy: tier.detail > 512 ? 6 : 2, picture: { kind: 'stack', urls: LAYERS.map((n) => `snow/${n}.webp`), size: Math.min(tier.detail, 1024) } });
    const layers = keep(slot(renderer, { astc, layers: astc ? 3 : 2, anisotropy: aniso })); this.astc = astc;

    // The far grid is only needed around the near map; the far mesh carries its own heights.
    const ci = Math.round((rect[0] - far.x0) / far.res) - 2, cj = Math.round((rect[1] - far.z0) / far.res) - 2, cw = Math.round((rect[2] - rect[0]) / far.res) + 5, ch = Math.round((rect[3] - rect[1]) / far.res) + 5, R32 = { format: THREE.RedFormat, type: THREE.FloatType };
    this.heightUniforms = { tNear: { value: empty({ format: THREE.RedIntegerFormat, type: THREE.UnsignedShortType, internalFormat: 'R16UI', unpackAlignment: 2 }) }, tBase: { value: empty({ format: THREE.RGFormat, type: THREE.FloatType }) }, tFar: { value: empty(R32) }, uNearBox: V4(b.x0, b.z0, b.x1, b.z1), uNearG: V3(near.x0, near.z0, 1 / near.res), uFarG: V3(far.x0 + ci * far.res, far.z0 + cj * far.res, 1 / far.res) };
    this.condition = V4(); this.uniforms = { ...this.heightUniforms, uFarBox: V4(far.x0, far.z0, far.x0 + far.w * far.res, far.z0 + far.h * far.res), tNormal: { value: empty({ format: THREE.RGFormat, ...MIP, anisotropy: aniso }) }, tMask: { value: empty({ ...MIP, anisotropy: 4 }) },
      tLateral: { value: empty({ format: THREE.RGIntegerFormat, type: THREE.UnsignedIntType, internalFormat: 'RG32UI' }) }, uLateral: V4(near.x0, near.z0, 1, 1), tDetail: { value: detail }, tFarLayers: { value: layers }, uShade: { value: Array.from({ length: 9 }, () => new THREE.Vector3()) }, uCondition: this.condition,
      uNearUv: V4(near.x0, near.z0, 1 / (near.w * near.res), 1 / (near.h * near.res)), uFarUv: V4(far.x0, far.z0, 1 / (far.w * far.res), 1 / (far.h * far.res)), uOrigin: V3(), uZoom: { value: 1 }, uClip: V4(0, 0, tier.range / 2 + CELLS, 2 / (tier.range - 2 * CELLS)), uRect: V4(...rect) };
    Object.assign(this.uniforms, this.trackUniforms); this.surface = SURFACE_PARS(meta, TRACK_PARS); this.#conditions();
    this.litDefault = u.uSunMap.value; const reach = quality.shadows >= 2048 ? 290 : 230; u.uSunFade.value.set(reach * 0.8, reach * 1.15);

    this.lod = new Lod({ rect, origin: [near.x0, near.z0], bounds: (x, z, s, out) => this.#bounds(x, z, s, out), finest: tier.finest, coarsest: 32, range: tier.range });
    this.geometry = blockGeometry(); this.mesh = this.#add(this.geometry, this.#material('lod'));
    // Shadow casters: one coarse grid for each of the two near cascades, only the blocks inside it. Farther away the sun map takes over.
    const depth = this.#material('cast', new THREE.MeshDepthMaterial()); this.casters = [0.5, 1].map((finest, i) => {
      const lod = new Lod({ rect, origin: [near.x0, near.z0], bounds: (x, z, s, out) => this.#bounds(x, z, s, out), finest, coarsest: 32, range: 40 }), g = blockGeometry(420), m = this.#add(g, this.mesh.material); m.castShadow = true; m.customDepthMaterial = depth;
      m.onBeforeShadow = (_r, _o, _c, cam) => { g.instanceCount = cam === this.ctx.sky.shadows.cascade(i) ? lod.count : 0; }; m.onBeforeRender = () => { g.instanceCount = 0; }; return { lod, g };
    });
    const farMaterial = this.#material('far'), kicker = (json.features ?? []).some((f) => f.type === 'kicker') ? this.#material('kicker', new THREE.MeshLambertMaterial({ side: THREE.DoubleSide })) : null;
    this.warm = [this.mesh, new THREE.Mesh(this.geometry, farMaterial), ...(kicker ? [new THREE.Mesh(this.geometry, kicker)] : [])]; this.ctx.warm?.([...this.warm, this.group.children[1]]);

    // ---- The ground arrives
    const map = this.map = await load.map, uniforms = this.uniforms; const crop = new Float32Array(cw * ch); for (let j = 0; j < ch; j++) crop.set(map.far.data.subarray((cj + j) * far.w + ci, (cj + j) * far.w + ci + cw), j * cw); fill(uniforms.tFar.value, crop, cw, ch);
    const ground = load.shade.then(({ normals, masks, heights: q }) => { const { w: width, h: height } = map.near; upload(uniforms.tNear.value, { data: q.data, width, height }); upload(uniforms.tBase.value, { data: q.base, width: q.tw, height: q.th }); upload(uniforms.tNormal.value, { data: normals, width, height }); upload(uniforms.tMask.value, masks); });
    const parts = [ground, detail.ready, load.layers(astc).then((d) => upload(layers, d)), load.lateral.then((l) => { uniforms.uLateral.value.set(near.x0, near.z0, 1 / l.cell, l.cell); fill(uniforms.tLateral.value, l.data, l.w, l.h); }),
      load.mesh.then((m) => this.#far(m, farMaterial)), load.shape.then((s) => { this.levels = s.levels; this.low = s.low; return this.relight(true); })];
    this.kickers = kicker && buildKickers(map, () => kicker, (await load.nature).kickers);
    await Promise.all(parts); scene.add(this.group); if (this.kickers) scene.add(this.kickers); this.ctx.beforeRender.push(this.hook = (_renderer, camera) => { if (camera.isPerspectiveCamera) this.place(camera); });
  }
  /** Static mesh of everything beyond the LOD grid: shared buffers, drawn in ranges by a few meshes. */
  #far({ pos, idx, sectors, tris }, material) {
    const n = pos.length / 3, nm = new Int8Array(n * 3), P = new THREE.BufferAttribute(pos, 3), N = new THREE.BufferAttribute(nm, 3, true), I = new THREE.BufferAttribute(idx, 1); for (let k = 1; k < nm.length; k += 3) nm[k] = 127;
    this.sectors = sectors; this.ranges = Array.from({ length: 10 }, () => { const g = new THREE.BufferGeometry(); g.setAttribute('position', P); g.setAttribute('normal', N); g.setIndex(I); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6); const m = this.#add(g, material); m.renderOrder = 5; return m; });     // after the near ground: hidden pixels are rejected early
    this.farTriangles = tris;
  }
  #conditions() { const { env } = this.ctx, c = CONDITION[env.time] ?? CONDITION.noon, v = this.condition.value; v.set(c[0], c[1], c[2], 0); if (env.weather === 'snow') v.set(0.35, 1, 0.1, 0); if (env.weather === 'fog') v.y = 0.6; }
  /** The same mountain at another time of day or in another weather: snow condition and shadows of the mountains. */
  async relight(first = false) {
    const { env, u, load } = this.ctx, { map, tier } = this, { near, far } = map, { span } = extents(map.json); this.#conditions(); const shade = this.#shade(); await load.sunDir; const dir = env.sunDir.toArray(), key = dir.join(); if (this.sunKey === key) return shade;
    const data = await sunVisibility(map, this.low, dir, tier.sun, first ? load : null); this.sunKey = key; const old = this.sun, sun = this.sun = new THREE.DataArrayTexture(data, tier.sun, tier.sun, 2); Object.assign(sun, { format: THREE.RGFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, needsUpdate: true }); sun.onUpdate = () => { sun.image.data = null; sun.onUpdate = null; };
    u.uSunMap.value = sun; u.uSunNear.value.set(near.x0, near.z0, 1 / span, 0); u.uSunFar.value.set(far.x0, far.z0, 1 / (far.w * far.res), 0); old?.dispose(); return shade;
  }
  /** The light of the shade does not need a picture on ground that covers most of the screen: nine numbers per colour, fitted to the environment map once the sky is ready. */
  async #shade() {
    const { renderer, scene, load, u } = this.ctx, U = this.uniforms.uShade.value; await load.lit; const map = scene.environment, h = map?.image?.height, dirs = []; for (let k = 0; k < 27; k++) if (k !== 13) dirs.push(new THREE.Vector3((k % 3) - 1, (((k / 3) | 0) % 3) - 1, ((k / 9) | 0) - 1).normalize());
    const flat = () => U.forEach((c, i) => c.copy(u.uSkyColor.value).multiplyScalar(i === 0 ? 0.92 : i === 2 ? 0.08 : 0)); if (!h || !this.uniforms) return flat(); const size = Math.log2(h) - 2, n = dirs.length * 3;
    const m = new THREE.ShaderMaterial({ defines: { ENVMAP_TYPE_CUBE_UV: 1, CUBEUV_TEXEL_WIDTH: 1 / (3 * Math.max(2 ** size, 112)), CUBEUV_TEXEL_HEIGHT: 1 / h, CUBEUV_MAX_MIP: `${size}.0` }, uniforms: { envMap: { value: map }, uDirs: { value: dirs } }, vertexShader: 'void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }', fragmentShader: SHADE_PROBE, depthTest: false, depthWrite: false, toneMapped: false });
    const rt = new THREE.WebGLRenderTarget(n, 1, { depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)), quad = new THREE.Mesh(g, m), s = new THREE.Scene(), px = new Uint8Array(n * 4); quad.frustumCulled = false; s.add(quad);
    try {
      const into = (run) => { const old = renderer.getRenderTarget(); renderer.setRenderTarget(rt); try { return run(); } finally { renderer.setRenderTarget(old); } }; await into(() => renderer.compileAsync(s, this.ctx.camera)); into(() => renderer.render(s, this.ctx.camera)); await renderer.readRenderTargetPixelsAsync(rt, 0, 0, n, 1, px);
      const c = ['x', 'y', 'z'].map((_, k) => fitShade(dirs, dirs.map((_d, i) => { const o = (i * 3 + k) * 4; return ((px[o] + px[o + 1] / 255 + px[o + 2] / 65025) / 255) * 8; }))); if (!c.flat().every(Number.isFinite) || c[1][0] < 1e-4) return flat(); U.forEach((v, i) => v.set(c[0][i], c[1][i], c[2][i]));
    } catch (e) { console.warn('[verticale] light of the shade', e?.message ?? e); flat(); } finally { rt.dispose(); m.dispose(); g.dispose(); }
  }

  #add(geometry, material) { const m = new THREE.Mesh(geometry, material); m.frustumCulled = false; m.receiveShadow = true; m.matrixAutoUpdate = false; this.group.add(m); return m; }

  /** kind: 'lod' instanced blocks, 'far' static mesh, 'kicker' plain geometry, 'cast' depth only. */
  #material(kind, base = new THREE.MeshLambertMaterial()) {
    const { materials } = this.ctx, far = kind === 'far', plain = kind === 'kicker', glints = this.tier.glints && !far;
    const defs = `${this.astc ? '#define FAR_SPLIT\n' : ''}${this.tier.simple ? '#define LOWQ\n' : ''}${plain ? '#define KICKER\n' : ''}${glints ? '#define GLINTS\n' : ''}${far ? '' : '#define TRACKS\n'}${kind === 'lod' ? '#define BIG_VERTEX\n' : ''}`;
    const place = far ? 'vec2 tp = position.xz; float th = position.y - earthDrop( tp );'
      : kind === 'cast' ? 'vec2 tp = lodPosition( position.xz ); float th = terrainHeight( tp ) - 0.02 - 0.09 * aBlock.z;'
        : 'vec2 tp = lodPosition( position.xz ); float th = terrainHeight( tp ) - earthDrop( tp ); if ( aBlock.z < 0.4 ) th += trackRelief( tp, aBlock.z ); vBig = textureLod( tDetail, vec3( tp / 420.0, 7.0 ), log2( max( 1.0, 1.5 * max( abs( tp.x - uClip.x ), abs( tp.y - uClip.y ) ) / ( uClip.z * 2.0 - 32.0 ) * float( textureSize( tDetail, 0 ).x ) / 420.0 ) ) );';
    const vertexPars = `${defs}${HEIGHT_PARS}\nuniform vec3 uOrigin; varying highp vec3 vWorld;\n${plain ? 'attribute vec4 paint; attribute vec3 cut; varying vec3 vKNormal, vCut; varying vec4 vPaint;' : far ? '' : LOD_VERTEX + (kind === 'lod' ? `${TRACK_VERTEX}\nuniform highp sampler2DArray tDetail; varying vec4 vBig;` : '')}`;
    const m = materials.patch(base, { key: `terrain-${kind}-${defs.replace(/#define |\n/g, ' ')}`, uniforms: this.uniforms, vertexPars,
      vertex: (s) => plain ? s.replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = ( modelMatrix * vec4( position, 1.0 ) ).xyz; vKNormal = normal; vPaint = paint; vCut = cut;')
        : s.replace('#include <begin_vertex>', `${place}\nvWorld = vec3( tp.x, th, tp.y ); vec3 transformed = vWorld - uOrigin;`),
      fragment: kind === 'cast' ? undefined : (s) => patchFragment(s).replace('#include <fog_pars_fragment>', `${defs}#include <fog_pars_fragment>\n${this.surface}`) });
    this.materials.push(m); return m;
  }

  #bounds(x, z, size, out) {
    let l = 0, c = 8; while (c < size) { c *= 2; l++; } const { near, far, bounds: B } = this.map, L = this.levels[l < this.levels.length ? l : this.levels.length - 1], i = Math.floor((x - near.x0) / c), j = Math.floor((z - near.z0) / c);
    let lo = 1e9, hi = -1e9; if (i >= 0 && j >= 0 && i < L.w && j < L.w) { lo = L.lo[j * L.w + i]; hi = L.hi[j * L.w + i]; }
    if (lo > hi || !(x > B.x0 + 50 && z > B.z0 + 50 && x + size < B.x1 - 50 && z + size < B.z1 - 50)) { // the margin is drawn from the far grid
      const d = far.data, i0 = Math.floor((x - far.x0) / far.res), i1 = Math.ceil((x + size - far.x0) / far.res), j0 = Math.floor((z - far.z0) / far.res), j1 = Math.ceil((z + size - far.z0) / far.res);
      for (let b = j0; b <= j1; b++) for (let a = i0; a <= i1; a++) { const v = d[b * far.w + a]; if (v < lo) lo = v; if (v > hi) hi = v; }
    }
    out[0] = lo - 2; out[1] = hi + 2; return out;
  }

  update() {}

  /** Selects blocks and sectors for the camera about to draw the scene (runs from ctx.beforeRender). */
  place(camera) {
    if (!this.lod) return; const cam = this.eye.setFromMatrixPosition(camera.matrixWorld), focus = this.ctx.focus, U = this.uniforms;
    // Finest cells around the skier while he is large in the picture (a long lens brings him closer), around the camera otherwise.
    const zoom = Math.min(1, Math.tan((camera.fov * Math.PI) / 360) / 0.577), dx = cam.x - focus.x, dz = cam.z - focus.z, k = smoothstep(30, 120, Math.hypot(dx, dz) * zoom), x = focus.x + dx * k, z = focus.z + dz * k; U.uZoom.value = zoom;
    U.uClip.value.x = x; U.uClip.value.y = z; U.uOrigin.value.set(Math.round(cam.x), Math.round(cam.y), Math.round(cam.z));
    this.lod.setFrustum(camera); this.geometry.instanceCount = this.lod.select(x, z, this.geometry.attributes.aBlock); this.kickers?.userData.lod(cam, zoom);
    for (let i = 0; i < 2; i++) { const c = this.ctx.sky.shadows.cascade(i), { lod, g } = this.casters[i]; lod.setFrustum(c); lod.select(x, z, g.attributes.aBlock, { reach: this.tier.shadowReach }); }
    const p = this.lod.planes, R = this.ranges; let used = 0, end = -1; for (const { start, count, hull: h } of this.sectors) {
      if (!count) continue; let seen = true; for (let i = 0; i < 16 && seen; i += 4) { let out = true; for (let q = 0; q < h.length && out; q += 3) out = p[i] * h[q] + p[i + 1] * h[q + 1] + p[i + 2] * h[q + 2] + p[i + 3] < 0; seen = !out; }
      if (!seen) continue; if (start === end || used === R.length) { const d = R[used - 1].geometry.drawRange; d.count = start + count - d.start; } else { const d = R[used++].geometry.drawRange; d.start = start; d.count = count; } end = start + count;
    }
    for (let i = 0; i < R.length; i++) R[i].visible = i < used;
    for (const m of this.group.children) { m.matrix.setPosition(U.uOrigin.value); m.matrixWorld.copy(m.matrix); }
  }

  dispose() {
    const { scene, u, beforeRender } = this.ctx; scene.remove(this.group); if (this.kickers) { scene.remove(this.kickers); for (const o of this.kickers.children) o.geometry.dispose(); } if (this.hook) beforeRender.splice(beforeRender.indexOf(this.hook), 1); this.group.traverse((o) => o.geometry?.dispose()); for (const m of this.materials) m.dispose(); for (const t of this.textures) t.dispose(); this.sun?.dispose();
    if (this.litDefault) { u.uSunMap.value = this.litDefault; u.uSunNear.value.set(0, 0, 0, 0); } this.sectors = null; this.lod = null; this.levels = null; this.uniforms = null;
  }
}
