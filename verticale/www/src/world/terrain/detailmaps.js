/** Loads the detail layers (assets/snow) into one RGBA8 array texture. Shared by every mountain, so it is kept for the session. */
import * as THREE from 'three';
import { LAYERS } from './snow.glsl.js';

const BASE = new URL('../../../assets/snow/', import.meta.url).href;
let cache = null;

export function loadDetail(renderer, size) {
  if (cache?.size === size) return cache.promise; const old = cache;
  const promise = (async () => {
    const meta = await (await fetch(`${BASE}layers.json`)).json(), data = new Uint8Array(size * size * 4 * LAYERS.length);
    const canvas = document.createElement('canvas'); canvas.width = size; canvas.height = size * 4; const g = canvas.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high';
    const images = await Promise.all(LAYERS.map(async (n) => createImageBitmap(await (await fetch(`${BASE}${n}.webp`)).blob())));
    images.forEach((bmp, l) => { // four grey planes stacked in the file -> four channels
      g.drawImage(bmp, 0, 0, size, size * 4); bmp.close(); const px = g.getImageData(0, 0, size, size * 4).data, n = size * size, o = l * n * 4;
      for (let c = 0; c < 4; c++) for (let k = 0, s = c * n * 4, d = o + c; k < n; k++, s += 4, d += 4) data[d] = px[s];
    });
    const t = new THREE.DataArrayTexture(data, size, size, LAYERS.length); t.format = THREE.RGBAFormat; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true; t.anisotropy = Math.min(size > 512 ? 6 : 2, renderer.capabilities.getMaxAnisotropy()); t.needsUpdate = true; t.onUpdate = () => { t.image.data = null; t.onUpdate = null; };   // the GPU copy is enough
    old?.promise.then((q) => q.texture.dispose()); return { texture: t, meta };
  })();
  cache = { size, promise }; promise.catch(() => { cache = null; }); return promise;
}
