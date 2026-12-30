/**
 * Textures made from pictures, decoded in the workers. With `encode` they are packed there in ASTC (a quarter of the memory and of the bandwidth of the GPU)
 * when the GPU reads it, as every iPhone and iPad does; elsewhere they stay plain RGBA8.
 *   const t = packed(renderer, 'nature/foliage', { srgb, anisotropy, repeat, encode: 'rgb'|'rgba'|null, picture: { kind, urls, size } })
 * returns the THREE texture at once, so that materials can be built and compiled; `await t.ready` before drawing with it. The pixels leave the memory of the
 * page after the upload. shared() keeps a texture for the whole session. `?tex=plain` switches ASTC off.
 */
import * as THREE from 'three';
import { bytes } from './bytes.js';
import { run } from './pool.js';

const BASE = new URL('../../assets/', import.meta.url).href, plain = (() => { try { return new URLSearchParams(location.search).get('tex') === 'plain'; } catch { return false; } })(), cache = new Map();
export const hasAstc = (renderer) => !plain && renderer.extensions.has('WEBGL_compressed_texture_astc');
/** Lets go of the arrays of a texture once they are on the GPU. */
export function freeAfterUpload(t) { t.onUpdate = () => { t.onUpdate = null; if (t.mipmaps?.length) for (const m of t.mipmaps) m.data = null; else t.image.data = null; }; return t; }

/** Empty texture of the right kind; fill() gives it its pixels (a job of core/jobs/texture.js or jobs/map.js). */
export function slot(renderer, { srgb = false, astc = false, layers = 0, anisotropy = 1, repeat = false, mips = true } = {}) {
  const F = THREE.RGBA_ASTC_4x4_Format, t = astc ? (layers ? new THREE.CompressedArrayTexture([], 1, 1, layers, F, THREE.UnsignedByteType) : new THREE.CompressedTexture([], 1, 1, F, THREE.UnsignedByteType)) : layers ? new THREE.DataArrayTexture(null, 1, 1, layers) : new THREE.DataTexture(null, 1, 1);
  t.format = astc ? F : THREE.RGBAFormat; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.magFilter = THREE.LinearFilter; t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; t.generateMipmaps = mips && !astc; t.anisotropy = Math.min(anisotropy, renderer.capabilities.getMaxAnisotropy()); if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
export function fill(t, { width, height, depth = 1, data, mipmaps }) { if (mipmaps) t.mipmaps = mipmaps; t.image = { width, height, depth, ...(mipmaps ? {} : { data }) }; freeAfterUpload(t); t.needsUpdate = true; return t; }

export function packed(renderer, name, { encode = null, picture, ...opt }) {
  const astc = Boolean(encode) && hasAstc(renderer), t = slot(renderer, { ...opt, astc }), { urls, ...job } = picture; t.name = name;
  // Downloaded here, all at once; decoded by whichever worker is free.
  t.ready = Promise.all(urls.map((u) => bytes(BASE + u))).then((files) => run('texture', { ...job, files, encode: astc ? encode : null, srgb: opt.srgb ?? false, mips: opt.mips ?? true }, { transfer: files })).then((d) => fill(t, d)); t.ready.catch(() => {}); return t;
}
/** A canvas as a texture, packed like the others; the canvas is emptied. */
export async function drawn(renderer, name, canvas, { encode = null, ...opt }) {
  const astc = Boolean(encode) && hasAstc(renderer), t = slot(renderer, { ...opt, astc }), bitmap = await createImageBitmap(canvas); t.name = name; canvas.width = canvas.height = 0;
  return fill(t, await run('texture', { kind: 'bitmap', bitmap, flip: true, encode: astc ? encode : null, srgb: opt.srgb ?? false, mips: opt.mips ?? true }, { transfer: [bitmap] }));
}
/** One copy for the session; asked again with other options (another quality tier) it is replaced and the old one freed. */
export function shared(renderer, name, options) {
  const key = JSON.stringify(options), c = cache.get(name); if (c?.key === key) return c.texture; const texture = packed(renderer, name, options); if (c) texture.ready.then(() => c.texture.dispose()); cache.set(name, { key, texture }); texture.ready.catch(() => { if (cache.get(name)?.texture === texture) cache.delete(name); }); return texture;
}
