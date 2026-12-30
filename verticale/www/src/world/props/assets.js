/** Loads the baked prop models and the two PBR texture arrays (assets/props, produced by tools/props). */
import * as THREE from 'three';
import { file } from '../../core/mountain.js';
import { shared } from '../../core/textures.js';
import { unplane } from '../nature/planes.js';

export const LAYERS = 14;
let models = null;       // parsed once, shared by every mountain (about 3 MB of plain arrays)

/** -> { name@lod: { geometry(): BufferGeometry, anchors, radius } } */
export function loadModels() { return models ??= parse().catch((e) => { models = null; throw e; }); }

async function parse() {
  const buf = await file('props/models.bin');
  const hl = new Uint32Array(buf, 0, 1)[0], head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl))), at = 4 + hl, out = {};
  for (const [name, e] of Object.entries(head)) {
    const [p, q, u, t, m, x, extra] = e.o, n = e.n;
    out[name] = {
      vertices: n, indices: e.i, anchors: e.a, make: null,
      geometry() {
        const read = (T, o, rows, cols) => { const out = new T(rows * cols); unplane(new Uint8Array(buf, at + o, out.byteLength), out, rows, cols); return out; }, src = read(Int16Array, p, n, 3), P = new Float32Array(n * 3); for (let i = 0; i < P.length; i++) P[i] = src[i] * e.s;
        const h = read(Uint16Array, u, n, 2), U = new Float32Array(n * 2); for (let i = 0; i < U.length; i++) U[i] = THREE.DataUtils.fromHalfFloat(h[i]);
        const g = new THREE.BufferGeometry(), I = read(Uint16Array, x, e.i, 1);
        g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(read(Int8Array, q, n, 4), 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2));
        g.setAttribute('aTint', new THREE.BufferAttribute(read(Uint8Array, t, n, 4), 4, true)); g.setAttribute('aMat', new THREE.BufferAttribute(read(Uint8Array, m, n, 4), 4, false));
        if (extra !== undefined) { const b = read(Int16Array, extra, n, 3), B = new Float32Array(n * 3); for (let i = 0; i < B.length; i++) B[i] = b[i] * e.s; g.setAttribute('aPose', new THREE.BufferAttribute(B, 3)); }
        g.setIndex(new THREE.BufferAttribute(I, 1)); g.computeBoundingSphere(); return g;
      },
    };
  }
  return out;
}

/** The two texture arrays (LAYERS square tiles): colour, and normal xy + roughness. Shared by every mountain. */
export function loadTextures({ renderer, quality }) {
  const low = quality.tier === 'low', opt = { layers: LAYERS, repeat: true, anisotropy: 4 };
  const albedo = shared(renderer, 'props/albedo', { ...opt, srgb: true, encode: 'rgb', picture: { kind: 'strip', size: low ? 256 : 512, urls: ['props/albedo.webp'] } }), surface = shared(renderer, 'props/surface', { ...opt, encode: 'rgb', picture: { kind: 'strip', size: quality.tier === 'ultra' ? 512 : 256, urls: ['props/surface.webp'] } });
  return { albedo, surface, ready: Promise.all([albedo.ready, surface.ready]) };
}
