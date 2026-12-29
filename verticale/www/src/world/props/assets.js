/** Loads the baked prop models and the two PBR texture arrays (assets/props, produced by tools/props). */
import * as THREE from 'three';

const DIR = new URL('../../../assets/props/', import.meta.url).href;
export const LAYERS = 14;
let models = null;       // parsed once, shared by every mountain (about 3 MB of plain arrays)

/** -> { name@lod: { geometry(): BufferGeometry, anchors, radius } } */
export function loadModels() { return models ??= parse().catch((e) => { models = null; throw e; }); }

async function parse() {
  const res = await fetch(`${DIR}models.bin`); if (!res.ok) throw new Error('models.bin');
  let buf = await res.arrayBuffer();
  if (new Uint8Array(buf, 0, 2)[0] === 0x1f) buf = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const hl = new Uint32Array(buf, 0, 1)[0], head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl))), at = 4 + hl, out = {};
  for (const [name, e] of Object.entries(head)) {
    const [p, q, u, t, m, x, extra] = e.o, n = e.n;
    out[name] = {
      vertices: n, indices: e.i, anchors: e.a, make: null,
      geometry() {
        const src = new Int16Array(buf, at + p, n * 3), P = new Float32Array(n * 3); for (let i = 0; i < P.length; i++) P[i] = src[i] * e.s;
        const h = new Uint16Array(buf, at + u, n * 2), U = new Float32Array(n * 2); for (let i = 0; i < U.length; i++) U[i] = THREE.DataUtils.fromHalfFloat(h[i]);
        const g = new THREE.BufferGeometry(), I = n < 65536 ? new Uint16Array(buf, at + x, e.i) : new Uint32Array(buf, at + x, e.i);
        g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(buf, at + q, n * 4), 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2));
        g.setAttribute('aTint', new THREE.BufferAttribute(new Uint8Array(buf, at + t, n * 4), 4, true)); g.setAttribute('aMat', new THREE.BufferAttribute(new Uint8Array(buf, at + m, n * 4), 4, false));
        if (extra !== undefined) { const b = new Int16Array(buf, at + extra, n * 3), B = new Float32Array(n * 3); for (let i = 0; i < B.length; i++) B[i] = b[i] * e.s; g.setAttribute('aPose', new THREE.BufferAttribute(B, 3)); }
        g.setIndex(new THREE.BufferAttribute(I, 1)); g.computeBoundingSphere(); g.computeBoundingBox(); return g;
      },
    };
  }
  return out;
}

const image = (url) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error(url)); i.src = url; });

/** Splits a vertical strip of square tiles into a mipmapped, repeating texture array. */
async function strip(file, size, srgb, aniso) {
  const img = await image(DIR + file), c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d', { willReadFrequently: true }), S = img.width, data = new Uint8Array(size * size * 4 * LAYERS);
  g.imageSmoothingQuality = 'high';
  for (let k = 0; k < LAYERS; k++) { g.drawImage(img, 0, k * S, S, S, 0, 0, size, size); data.set(g.getImageData(0, 0, size, size).data, k * size * size * 4); }
  const t = new THREE.DataArrayTexture(data, size, size, LAYERS); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = aniso; t.needsUpdate = true;
  t.onUpdate = () => { t.image.data = null; t.onUpdate = null; };          // the CPU copy is not needed once it is on the GPU
  return t;
}
export async function loadTextures(ctx) {
  const s = ctx.quality.tier === 'low' ? 256 : 512, a = Math.min(4, ctx.renderer.capabilities.getMaxAnisotropy());
  const [albedo, surface] = await Promise.all([strip('albedo.webp', s, true, a), strip('surface.webp', ctx.quality.tier === 'ultra' ? 512 : 256, false, a)]);
  return { albedo, surface, dispose() { albedo.dispose(); surface.dispose(); } };
}
