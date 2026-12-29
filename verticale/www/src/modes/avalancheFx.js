/**
 * The picture of the avalanche: a wall of boiling powder made of lit sprites (normals and height baked in assets/modes/billows.webp), snow blocks
 * churning along its foot, wind-blown crystals around the camera. Three draw calls. Sprites are simulated on the CPU, sorted back to front, softened
 * where they meet the ground without needing a depth texture, and lit by the scene's own lights so that they always match the snow.
 */
import * as THREE from 'three';
import { clamp, damp, lerp, rng, smoothstep } from '../core/math.js';
import { frontLead } from './pursuit.js';

const ATLAS = new URL('../../assets/modes/billows.webp', import.meta.url).href;
const COUNT = { low: 120, medium: 170, high: 230, ultra: 280 };
// Kinds of puff. where: metres behind the edge; size: birth -> death (m); life s; share of the pool; soft = depth of the fade into the ground.
const HEAD = 0, BODY = 1, PLUME = 2, SHEET = 3, VEIL = 4;
const KIND = [
  { back: [-1, 6], size: [4.5, 13], life: [1.6, 2.8], share: 0.29, alpha: 1, rise: [1.5, 6], keep: 0.96, drag: 0.35, soft: 1.1, aspect: 1.1, span: 64 },
  { back: [4, 22], size: [13, 40], life: [3.6, 6], share: 0.31, alpha: 0.97, rise: [4, 10], keep: 0.8, drag: 0.42, soft: 4, aspect: 1.1, span: 80 },
  { back: [22, 58], size: [28, 66], life: [6, 9], share: 0.15, alpha: 0.7, rise: [5, 9], keep: 0.5, drag: 0.4, soft: 9, aspect: 1.2, span: 92 },
  { back: [-9, 9], size: [7, 20], life: [1.2, 2.4], share: 0.2, alpha: 0.5, rise: [0.2, 1.6], keep: 1.06, drag: 0.6, soft: 2.2, aspect: 2.2, span: 66 },
  { back: [0, 0], size: [4, 13], life: [0.9, 1.7], share: 0.05, alpha: 0.42, rise: [0, 1], keep: 1, drag: 0.1, soft: 0.6, aspect: 1.4, span: 0 },
];
const W = 20; // floats per puff: px py pz vx vy vz age life s0 s1 spin spinV tile alpha kind shade gy gsx gsz seed

const VERT = /* glsl */`
attribute vec4 aPos;   // xyz, width
attribute vec4 aLook;  // height, spin, tile, opacity
attribute vec4 aGnd;   // ground height, slope x, slope z, fade depth
attribute vec3 aAge;   // erosion, shade, seed
varying vec4 vPuff;    // uv, opacity, erosion
varying vec4 vPuff2;   // cos, sin of the spin, shade, distance above the ground / fade depth
uniform float uBoil;`;
const FRAG = /* glsl */`
varying vec4 vPuff; varying vec4 vPuff2; uniform sampler2D uBillow; uniform vec3 uPuffSun;`;

export class AvalancheFx {
  constructor(ctx, path) { this.ctx = ctx; this.path = path; this.n = COUNT[ctx.quality.tier] ?? 160; this.group = new THREE.Group(); this.r = rng(77); this.at = { x: 0, z: 0, heading: 0, width: 0 }; this.time = 0; this.wind = new THREE.Vector3(); this.cursor = 0; this.owed = new Float32Array(5); this.cluster = KIND.map((k, i) => ({ n: 0, q: i * 0.37, u: 0, b: 0 })); this.power = 0; this.warm = 2; this.ready = false; }

  async init() {
    const tex = await new THREE.TextureLoader().loadAsync(ATLAS).catch(() => null); if (this.dead) { tex?.dispose(); return; }
    this.tex = tex ?? new THREE.DataTexture(new Uint8Array([128, 128, 160, 255]), 1, 1); this.tex.colorSpace = THREE.NoColorSpace; this.tex.anisotropy = 2; this.tex.needsUpdate = true;
    this.#puffs(); this.#blocks(); this.#crystals(); this.group.visible = false; this.ctx.scene.add(this.group); this.ready = true;
  }

  #puffs() {
    const { materials, u } = this.ctx, n = this.n, g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    const attr = (k, size) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * size), size); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); return a; };
    this.aPos = attr('aPos', 4); this.aLook = attr('aLook', 4); this.aGnd = attr('aGnd', 4); this.aAge = attr('aAge', 3); g.instanceCount = 0;
    this.P = new Float32Array(n * W); for (let i = 0; i < n; i++) this.P[i * W + 7] = 0; this.order = new Uint16Array(n); this.depth = new Float32Array(n); this.boil = { value: 0 };
    const m = new THREE.MeshLambertMaterial({ color: 0xf4f7fb, transparent: true, depthWrite: false }); this.mat = m; if (this.ctx.env?.time !== 'night') m.defines = { ...m.defines, NO_KEY_SHADOW: 1 }; // the cascades are costly over so many layers: only the shadow of the mountains counts
    materials.patch(m, { key: 'avalanche-puff', uniforms: { uBillow: { value: this.tex }, uBoil: this.boil, uPuffSun: u.uSunDir }, vertexPars: VERT, fragmentPars: FRAG,
      vertex: (v) => v.replace('#include <begin_vertex>', /* glsl */`
        float cs = cos( aLook.y ), sn = sin( aLook.y ); vec2 q = vec2( cs * position.x - sn * position.y, sn * position.x + cs * position.y ) * 0.5 * vec2( aPos.w, aLook.x );
        vec3 transformed = aPos.xyz + vec3( viewMatrix[ 0 ][ 0 ], viewMatrix[ 1 ][ 0 ], viewMatrix[ 2 ][ 0 ] ) * q.x + vec3( viewMatrix[ 0 ][ 1 ], viewMatrix[ 1 ][ 1 ], viewMatrix[ 2 ][ 1 ] ) * q.y;
        vec2 uvp = position.xy * 0.49; uvp += 0.012 * sin( uvp.yx * 19.0 + aAge.z * 40.0 + uBoil * vec2( 2.1, 1.7 ) );
        float near = smoothstep( 0.6, 5.0, distance( aPos.xyz, cameraPosition ) );
        vPuff = vec4( ( uvp + 0.5 + vec2( mod( aLook.z, 2.0 ), 1.0 - floor( aLook.z * 0.5 ) ) ) * 0.5, aLook.w * near, aAge.x );
        vPuff2 = vec4( cs, sn, aAge.y, ( transformed.y - aGnd.x - dot( aGnd.yz, transformed.xz - aPos.xz ) ) / aGnd.w );`),
      fragment: (f) => f.replace('#include <map_fragment>', /* glsl */`
        vec3 bil = texture2D( uBillow, vPuff.xy ).rgb; float bilLow = texture2D( uBillow, vPuff.xy, 2.6 ).b;
        float bilA = smoothstep( vPuff.w, vPuff.w + 0.24 + vPuff.w * 0.4, bil.b ) * vPuff.z * smoothstep( -0.15, 1.0, vPuff2.w );
        if ( bilA < 0.012 ) discard;
        diffuseColor.a = bilA;`)
        .replace('#include <normal_fragment_maps>', /* glsl */`
        vec2 bn = bil.rg * 2.0 - 1.0; bn = vec2( vPuff2.x * bn.x - vPuff2.y * bn.y, vPuff2.y * bn.x + vPuff2.x * bn.y );
        vec3 sunV = ( viewMatrix * vec4( uPuffSun, 0.0 ) ).xyz; normal = normalize( vec3( bn, sqrt( max( 0.04, 1.0 - dot( bn, bn ) ) ) ) + sunV * 0.5 );`)
        .replace('#include <opaque_fragment>', /* glsl */`
        float crease = clamp( 1.0 + ( bil.b - bilLow ) * 3.4, 0.5, 1.18 ); float back = pow( max( 0.0, - sunV.z ), 3.0 );
        #if defined( NO_KEY_SHADOW ) && ! defined( KEY_FLOOD )
        if ( uTerrainSun > 0.0 ) reflectedLight.directDiffuse *= mix( 1.0, terrainSun( cameraPosition.xz + vAerial.xz ), uTerrainSun );
        #endif
        // light bounces many times inside a cloud of ice: shade stays bright, thin edges glow against the sun
        outgoingLight = ( reflectedLight.directDiffuse * crease + reflectedLight.indirectDiffuse * mix( 1.0, crease, 0.7 ) * 1.5 ) * vPuff2.z * ( 1.0 + 0.75 * back * ( 1.0 - smoothstep( 0.05, 0.75, bil.b ) ) );
        #include <opaque_fragment>`) });
    this.puffs = new THREE.Mesh(g, m); this.puffs.frustumCulled = false; this.puffs.renderOrder = 20; this.group.add(this.puffs);
  }

  /** Broken slab: angular blocks tumbling along the foot of the front. */
  #blocks() {
    const n = (this.nb = Math.round(this.n * 0.5)), g = new THREE.IcosahedronGeometry(0.62, 1), p = g.attributes.position, r = rng(5), h = new Map(); // same offset for the duplicated corners of a flat-shaded solid
    for (let i = 0; i < p.count; i++) { const k = `${p.getX(i).toFixed(2)}${p.getY(i).toFixed(2)}${p.getZ(i).toFixed(2)}`; if (!h.has(k)) h.set(k, 0.72 + r() * 0.5); const s = h.get(k); p.setXYZ(i, p.getX(i) * s * 1.25, clamp(p.getY(i) * s, -0.34, 0.34), p.getZ(i) * s); } g.computeVertexNormals();
    this.blockMat = this.ctx.materials.patch(new THREE.MeshStandardMaterial({ color: 0xe8eef6, roughness: 0.9, flatShading: true }), { key: 'avalanche-block' });
    this.blocks = new THREE.InstancedMesh(g, this.blockMat, n); this.blocks.frustumCulled = false; this.blocks.castShadow = false; this.blocks.receiveShadow = false; this.blocks.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.group.add(this.blocks);
    this.B = Array.from({ length: n }, () => ({ u: (this.r() - 0.5) * 100, size: 0.35 + this.r() ** 3 * 1.7, phase: this.r() * 20, rate: 3 + this.r() * 6, ax: this.r() * 6, spin: 2 + this.r() * 6, hop: this.r() * 1.6 })); this.m4 = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.e = new THREE.Euler(); this.p = new THREE.Vector3(); this.sc = new THREE.Vector3();
  }

  /** Ice crystals torn off by the blast, wrapped around the camera entirely on the GPU. */
  #crystals() {
    const n = Math.round(this.n * 1.6), g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    const s = new Float32Array(n * 4); for (let i = 0; i < s.length; i++) s[i] = this.r(); g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(s, 4)); g.instanceCount = n; this.flow = { value: new THREE.Vector3() }; this.streak = { value: new THREE.Vector3(0, 0, 1) }; this.fine = { value: 0 };
    this.fineMat = this.ctx.materials.patch(Object.assign(new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, depthWrite: false }), { defines: { NO_KEY_SHADOW: 1 } }), { key: 'avalanche-crystal', uniforms: { uFlow: this.flow, uStreak: this.streak, uFine: this.fine },
      vertexPars: 'attribute vec4 aSeed; uniform vec3 uFlow; uniform vec3 uStreak; uniform float uFine; varying vec3 vFine;',
      vertex: (v) => v.replace('#include <begin_vertex>', /* glsl */`
        vec3 box = vec3( 34.0, 15.0, 34.0 ), c = mod( aSeed.xyz * box + uFlow * ( 0.7 + 0.6 * aSeed.w ) - cameraPosition, box ) - box * 0.5 + cameraPosition; vec3 sv = ( viewMatrix * vec4( uStreak, 0.0 ) ).xyz; float sl = length( sv.xy ); vec2 d = sl > 1e-4 ? sv.xy / sl : vec2( 1.0, 0.0 );
        float w = mix( 0.010, 0.035, aSeed.w * aSeed.w ); vec2 q = d * position.x * ( w + sl * 0.55 ) + vec2( - d.y, d.x ) * position.y * w;
        vec3 transformed = c + vec3( viewMatrix[ 0 ][ 0 ], viewMatrix[ 1 ][ 0 ], viewMatrix[ 2 ][ 0 ] ) * q.x + vec3( viewMatrix[ 0 ][ 1 ], viewMatrix[ 1 ][ 1 ], viewMatrix[ 2 ][ 1 ] ) * q.y;
        float far = length( c - cameraPosition ); vFine = vec3( position.xy, uFine * step( aSeed.y, 0.25 + uFine ) * smoothstep( 0.8, 2.5, far ) * ( 1.0 - smoothstep( 11.0, 17.0, far ) ) );`),
      fragmentPars: 'varying vec3 vFine;', fragment: (f) => f.replace('#include <map_fragment>', 'float fa = ( 1.0 - smoothstep( 0.2, 1.0, length( vFine.xy ) ) ) * vFine.z; if ( fa < 0.01 ) discard; diffuseColor.a = fa * 0.8;') });
    this.crystals = new THREE.Mesh(g, this.fineMat); this.crystals.frustumCulled = false; this.crystals.renderOrder = 21; this.group.add(this.crystals);
  }

  /** Forget every puff (replay, restart). */
  clear() { this.P?.fill(0); this.owed.fill(0); this.power = 0; this.time = 0; }

  #spawn(kind, st) {
    const P = this.P, r = this.r, K = KIND[kind]; let i = -1; for (let k = 0; k < this.n; k++) { this.cursor = (this.cursor + 1) % this.n; if (P[this.cursor * W + 6] >= P[this.cursor * W + 7]) { i = this.cursor; break; } } if (i < 0) return;
    const o = i * W, at = this.at, map = this.ctx.map, cam = this.ctx.camera.position; P[o + 6] = 0; P[o + 7] = lerp(K.life[0], K.life[1], r()); const fast = clamp(st.v / 18, 0.25, 1.25), grow = 0.75 + 0.5 * r(), young = smoothstep(0, 3.5, this.time) * 0.55 + 0.45;
    if (kind === VEIL) { // passes through the camera from behind
      const h = st.heading, side = (r() - 0.5) * 16, back = 5 + r() * 5; P[o] = cam.x - Math.sin(h) * back + Math.cos(h) * side; P[o + 2] = cam.z + Math.cos(h) * back + Math.sin(h) * side; P[o + 1] = cam.y - 1.5 + r() * 3; const v = st.playerV + 7 + r() * 8; P[o + 3] = Math.sin(h) * v; P[o + 5] = -Math.cos(h) * v; P[o + 4] = -v * 0.32 + r();
    } else {
      // Puffs are born in small clusters, the clusters evenly spread over the lobes, the centre and the flanks: lumpy, and no holes in the wall.
      const c0 = this.cluster[kind]; if (kind >= PLUME || c0.n-- <= 0) { c0.n = 2; c0.q = (c0.q + 0.618034) % 1; const z0 = r(), q = c0.q, wide = 0.35 + 0.65 * smoothstep(0.3, 3.2, st.t); c0.u = (z0 < 0.4 ? (q < 0.5 ? -1 : 1) * (20 + 28 * ((q * 2) % 1)) : z0 < 0.74 ? (q - 0.5) * 58 : (q * 2 - 1) * K.span) * wide; c0.b = r(); }
      const v0 = c0.u + (r() - 0.5) * K.size[0] * 1.5, u = v0 + st.axis, s = st.s + frontLead(v0, st.t) - lerp(K.back[0], K.back[1], clamp(c0.b + (r() - 0.5) * 0.25, 0, 1)); this.path.at(s, at); const x = at.x + Math.cos(at.heading) * u, z = at.z + Math.sin(at.heading) * u, gy = map.height(x, z), hx = Math.sin(at.heading), hz = -Math.cos(at.heading), drop = (gy - map.height(x + hx * 6, z + hz * 6)) / 6, v = st.v * K.keep * (0.85 + 0.3 * r()), c = 1 / Math.hypot(1, drop);
      P[o] = x; P[o + 2] = z; P[o + 1] = gy + K.size[0] * grow * (kind === SHEET ? 0.1 : kind === HEAD ? 0.12 + 0.3 * r() : 0.2 + 0.4 * r()) * young; P[o + 3] = hx * v * c + (r() - 0.5) * 3; P[o + 5] = hz * v * c + (r() - 0.5) * 3; P[o + 4] = -v * drop * c + lerp(K.rise[0], K.rise[1], r()) * fast * (0.35 + 0.65 * smoothstep(1, 6, st.t));
    }
    const big = kind === VEIL ? 1 + 1.3 * st.buried : young; P[o + 8] = K.size[0] * grow * big; P[o + 9] = K.size[1] * grow * big * (0.6 + 0.4 * fast); P[o + 10] = kind === SHEET ? (r() - 0.5) * 0.5 : r() * 6.28; P[o + 11] = (r() - 0.5) * (kind === HEAD ? 1.5 : 0.5); P[o + 12] = kind >= SHEET ? 3 : kind === PLUME && r() < 0.35 ? 3 : Math.floor(r() * 3); P[o + 13] = kind === VEIL ? K.alpha + 0.5 * st.buried : K.alpha; P[o + 14] = kind; P[o + 15] = kind === HEAD ? 0.92 + 0.1 * r() : 0.9 + 0.14 * r(); P[o + 16] = -1e9; P[o + 19] = r(); this.#ground(o);
  }
  #ground(o) { const P = this.P, m = this.ctx.map, x = P[o], z = P[o + 2], y = m.height(x, z); P[o + 16] = y; P[o + 17] = (m.height(x + 3, z) - y) / 3; P[o + 18] = (m.height(x, z + 3) - y) / 3; }

  /**
   * st: { s: arc length of the front, v: its speed, t: time since the release, axis: lateral offset of the middle of the front, danger 0..1, heading: slope direction at the skier,
   *       playerV: his speed, live: feeding (false once it dies out), buried 0..1 }
   */
  update(dt, st) {
    if (!this.ready) return; this.group.visible = st.t > 0 || this.warm-- > 0; if (st.t <= 0) return; // drawn empty for two frames: the shaders are compiled before the slab breaks
    this.time = st.t; this.boil.value += dt; const P = this.P, cam = this.ctx.camera, map = this.ctx.map;
    this.power = damp(this.power, st.live ? clamp(0.35 + st.v / 11, 0, 1.15) : 0, st.live ? 2.5 : 0.7, dt);
    for (let k = 0; k < 5; k++) { const K = KIND[k], rate = k === VEIL ? ((this.n * K.share) / 1.3) * Math.max(st.buried * 5, smoothstep(0.62, 1, st.danger)) : ((this.n * K.share) / ((K.life[0] + K.life[1]) / 2)) * this.power; this.owed[k] = Math.min(6, this.owed[k] + rate * dt); while (this.owed[k] >= 1) { this.owed[k]--; this.#spawn(k, st); } }

    // Integrate, then sort back to front.
    let live = 0; const f = cam.matrixWorld.elements, fx = -f[8], fy = -f[9], fz = -f[10], c = cam.position; this.tick = (this.tick ?? 0) + 1;
    for (let i = 0; i < this.n; i++) {
      const o = i * W; if (P[o + 6] >= P[o + 7]) continue; P[o + 6] += dt; if (P[o + 6] >= P[o + 7]) continue; const K = KIND[P[o + 14]], d = Math.exp(-K.drag * dt), age = P[o + 6] / P[o + 7], size = lerp(P[o + 8], P[o + 9], 1 - (1 - age) ** 1.8);
      P[o + 3] *= d; P[o + 5] *= d; P[o + 4] = P[o + 4] * d - (P[o + 14] === BODY ? 0.5 : 0.2) * dt; const mx = P[o + 3] * dt, mz = P[o + 5] * dt; P[o] += mx; P[o + 1] += P[o + 4] * dt; P[o + 2] += mz; P[o + 10] += P[o + 11] * dt; P[o + 16] += P[o + 17] * mx + P[o + 18] * mz; if ((this.tick + i) % 4 === 0) this.#ground(o);
      const floor = P[o + 16] + size * (P[o + 14] === SHEET ? 0.12 : 0.24); if (P[o + 1] < floor) { P[o + 1] += (floor - P[o + 1]) * Math.min(1, dt * 8); if (P[o + 4] < 0) P[o + 4] = P[o + 17] * P[o + 3] + P[o + 18] * P[o + 5]; }
      const depth = (P[o] - c.x) * fx + (P[o + 1] - c.y) * fy + (P[o + 2] - c.z) * fz; if (depth < -size * 0.6 || (depth < 1 && Math.abs(P[o] - c.x) + Math.abs(P[o + 1] - c.y) + Math.abs(P[o + 2] - c.z) < 1.2)) continue; /* behind the lens, or wrapped around it */ this.depth[i] = depth; this.order[live++] = i;
    }
    const O = this.order, D = this.depth; for (let i = 1; i < live; i++) { const v = O[i], dv = D[v]; let j = i - 1; while (j >= 0 && D[O[j]] < dv) { O[j + 1] = O[j]; j--; } O[j + 1] = v; }
    const a = this.aPos.array, b = this.aLook.array, g = this.aGnd.array, e = this.aAge.array;
    for (let n = 0; n < live; n++) {
      const o = O[n] * W, K = KIND[P[o + 14]], age = P[o + 6] / P[o + 7], size = lerp(P[o + 8], P[o + 9], 1 - (1 - age) ** 1.8), k = n * 4, up = clamp((P[o + 1] - P[o + 16]) / 26, 0, 1);
      a[k] = P[o]; a[k + 1] = P[o + 1]; a[k + 2] = P[o + 2]; a[k + 3] = size * K.aspect * (0.92 + 0.3 * P[o + 19]); b[k] = size; b[k + 1] = P[o + 10]; b[k + 2] = P[o + 12]; b[k + 3] = P[o + 13] * smoothstep(0, P[o + 14] === HEAD ? 0.08 : 0.16, age) * (1 - smoothstep(0.55, 1, age));
      g[k] = P[o + 16]; g[k + 1] = P[o + 17]; g[k + 2] = P[o + 18]; g[k + 3] = K.soft; const q = n * 3; e[q] = 0.02 + 0.42 * age * age; e[q + 1] = P[o + 15] * lerp(0.74, 1.06, up); e[q + 2] = P[o + 19];
    }
    for (const at of [this.aPos, this.aLook, this.aGnd, this.aAge]) at.needsUpdate = true; this.puffs.geometry.instanceCount = live;

    // Blocks: overtaken by the front, thrown out again at its foot.
    const dir = this.at, foot = this.power * smoothstep(0, 1.5, st.t); this.blocks.visible = foot > 0.02;
    if (this.blocks.visible) { for (let i = 0; i < this.nb; i++) { const k = this.B[i], cyc = (k.phase + st.t * k.rate) % 17, s = st.s + frontLead(k.u, st.t) + 2.6 - cyc, u = k.u + st.axis; this.path.at(s, dir); const x = dir.x + Math.cos(dir.heading) * u, z = dir.z + Math.sin(dir.heading) * u, hop = Math.abs(Math.sin(st.t * (2.2 + k.hop) + k.phase)) * k.hop * clamp(st.v / 16, 0, 1.2); this.p.set(x, map.height(x, z) + k.size * 0.18 + hop, z); this.e.set(st.t * k.spin * 0.8 + k.ax, k.ax * 3, st.t * k.spin * 0.35); this.q.setFromEuler(this.e); const z1 = k.size * smoothstep(0, 1.2, cyc) * (1 - smoothstep(13, 17, cyc)) * foot; this.sc.setScalar(Math.max(1e-3, z1)); this.blocks.setMatrixAt(i, this.m4.compose(this.p, this.q, this.sc)); } this.blocks.instanceMatrix.needsUpdate = true; }

    const w = st.playerV * 0.2 + st.v * 0.75, H = st.heading; this.wind.set(Math.sin(H) * w, -w * 0.25 + Math.sin(this.boil.value * 3) * 1.4, -Math.cos(H) * w); this.flow.value.addScaledVector(this.wind, dt); this.streak.value.copy(this.wind).multiplyScalar(0.022); this.fine.value = damp(this.fine.value, Math.max(st.buried, smoothstep(0.3, 1, st.danger)) * 0.9, 3, dt); this.crystals.visible = this.fine.value > 0.02;
  }
  dispose() { this.dead = true; this.ctx.scene.remove(this.group); for (const m of [this.puffs, this.blocks, this.crystals]) m?.geometry.dispose(); this.blocks?.dispose(); for (const m of [this.mat, this.blockMat, this.fineMat]) m?.dispose(); this.tex?.dispose(); }
}
