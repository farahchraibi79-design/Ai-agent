/** Models and textures of the skiers: loaded once, shared by the hero and everybody else on the slopes. */
import * as THREE from 'three';
import { GLTFLoader } from '../../../vendor/three/addons/loaders/GLTFLoader.js';

const BASE = new URL('../../../assets/skier/', import.meta.url).href, cache = new Map();
const once = (k, make) => { if (!cache.has(k)) cache.set(k, make().catch((e) => { cache.delete(k); throw e; })); return cache.get(k); };
export const loadModel = (file) => once(file, () => new GLTFLoader().loadAsync(BASE + file).then((g) => g.scene));
/** normal: only x and y are kept (two channels, half the memory; the shader rebuilds z). max: largest side in pixels. */
export const loadTexture = (file, { srgb = false, normal = false, aniso = 4, max = 4096 } = {}) => once(`${file}@${max}`, async () => {
  const t = await new THREE.TextureLoader().loadAsync(BASE + file), i = t.image; t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = aniso; if (normal) t.format = THREE.RGFormat;
  if (i.width > max) { const c = document.createElement('canvas'); c.width = max; c.height = Math.round((max * i.height) / i.width); const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(i, 0, 0, c.width, c.height); t.image = c; }
  return t;
});

let weave = null;
/** Tiling normal map of a plain woven shell fabric (64 px = 8 threads). */
export function weaveTexture() {
  if (weave) return weave; const n = 64, h = new Float32Array(n * n), d = new Uint8Array(n * n * 4), T = 8;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const u = (x / n) * T, v = (y / n) * T, over = (Math.floor(u) + Math.floor(v)) & 1, a = Math.sin((u % 1) * Math.PI), b = Math.sin((v % 1) * Math.PI); h[y * n + x] = over ? a * (0.55 + 0.45 * b) : b * (0.55 + 0.45 * a); }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = y * n + x, dx = h[y * n + ((x + 1) % n)] - h[y * n + ((x + n - 1) % n)], dy = h[((y + 1) % n) * n + x] - h[((y + n - 1) % n) * n + x]; d[i * 4] = 128 - dx * 90; d[i * 4 + 1] = 128 - dy * 90; d[i * 4 + 2] = 255; d[i * 4 + 3] = 255; }
  weave = new THREE.DataTexture(d, n, n); weave.wrapS = weave.wrapT = THREE.RepeatWrapping; weave.magFilter = THREE.LinearFilter; weave.minFilter = THREE.LinearMipmapLinearFilter; weave.generateMipmaps = true; weave.anisotropy = 4; weave.needsUpdate = true; return weave;
}
