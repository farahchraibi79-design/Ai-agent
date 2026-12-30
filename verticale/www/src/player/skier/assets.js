/** Models and textures of the skiers: loaded once, shared by the hero and everybody else on the slopes. */
import * as THREE from 'three';
import { GLTFLoader } from '../../../vendor/three/addons/loaders/GLTFLoader.js';

const BASE = new URL('../../../assets/skier/', import.meta.url).href, cache = new Map();
const once = (k, make) => { if (!cache.has(k)) cache.set(k, make().catch((e) => { cache.delete(k); throw e; })); return cache.get(k); };
export const loadModel = (file) => once(file, () => new GLTFLoader().loadAsync(BASE + file).then((g) => { const h = g.scene.getObjectByName('hood'); if (h?.geometry) layHood(h.geometry); return g.scene; }));
/** The draped hood sticks out in two horns beside the neck: they are laid down on the shoulders. Bind pose metres. */
export function layHood(geo) {
  const p = geo.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.abs(x), t = Math.min(1, Math.max(0, (a - 0.115) / 0.12)), k = t * t * (3 - 2 * t); if (k > 0) p.setXYZ(i, Math.sign(x) * (a - 0.075 * k), y - 0.014 * k, z + 0.012 * k); }
  p.needsUpdate = true; return geo;
}
const built = new WeakMap(), PLATE = [[-0.034, 0.034, 0.012, 0.042, -0.285, 0.270], [-0.036, 0.036, 0.038, 0.074, -0.258, -0.165], [-0.036, 0.036, 0.038, 0.080, 0.135, 0.232]];
/** The light ski with plate, toe and heel piece as three blocks: without them the boots of a distant skier float above it. */
export function bricks(geo) {
  let out = built.get(geo); if (out) return out; const n = geo.attributes.position.count, I = Array.from({ length: geo.index.count }, (_, i) => geo.index.getX(i)), A = Object.entries(geo.attributes).map(([k, a]) => { const v = new Float32Array((n + 72) * a.itemSize); for (let i = 0; i < n; i++) for (let c = 0; c < a.itemSize; c++) v[i * a.itemSize + c] = a.getComponent(i, c); return [k, a.itemSize, v]; }), col = Object.fromEntries(A.map(([k, m, v]) => [k, { m, v }])); let q = n;
  const put = (k, x) => { const a = col[k]; for (let c = 0; c < a.m; c++) a.v[q * a.m + c] = x[c] ?? 1; };
  for (const [x0, x1, y0, y1, z0, z1] of PLATE) for (let f = 0; f < 6; f++) { // six faces
    const ax = f >> 1, s = f & 1 ? 1 : -1, N = [0, 0, 0]; N[ax] = s; const lo = [x0, y0, z0], hi = [x1, y1, z1], u = (ax + 1) % 3, w = (ax + 2) % 3, b = q; for (let c = 0; c < 4; c++) { const p = [0, 0, 0]; p[ax] = s > 0 ? hi[ax] : lo[ax]; p[u] = c === 1 || c === 2 ? hi[u] : lo[u]; p[w] = c > 1 ? hi[w] : lo[w]; if (p[1] === y1) { p[0] *= 0.8; if (y1 > 0.05) p[2] += p[2] < (z0 + z1) / 2 ? 0.02 : -0.02; } put('position', p); put('normal', N); put('uv', [0.56, 0.5]); if (col.color) put('color', [1, 0, 0.5, 1]); q++; }
    if (s > 0) I.push(b, b + 1, b + 2, b, b + 2, b + 3); else I.push(b, b + 2, b + 1, b, b + 3, b + 2);
  }
  out = new THREE.BufferGeometry(); for (const [k, m, v] of A) out.setAttribute(k, new THREE.BufferAttribute(v, m)); out.setIndex(I); out.computeBoundingSphere(); built.set(geo, out); return out;
}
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
