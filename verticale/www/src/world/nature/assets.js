/** Loads the baked nature assets (tools/nature): atlases split into opaque colour + grey alpha so that no browser premultiplies them, and quantised GLB meshes. */
import * as THREE from 'three';
import { GLTFLoader } from '../../../vendor/three/addons/loaders/GLTFLoader.js';

const BASE = new URL('../../../assets/nature/', import.meta.url).href;

async function pixels(name) {
  const r = await fetch(BASE + name); if (!r.ok) throw new Error(`${r.status} ${name}`);
  const bmp = await createImageBitmap(await r.blob()), c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0); bmp.close?.(); const d = g.getImageData(0, 0, c.width, c.height); c.width = c.height = 0; return d;
}
function texture(d, { srgb = false, anisotropy = 1, repeat = false } = {}) {
  const t = new THREE.DataTexture(new Uint8Array(d.data.buffer), d.width, d.height, THREE.RGBAFormat); if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = anisotropy; if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; return t;
}
/** Colour from `<name>_rgb.webp`, alpha from the grey `<name>_a.webp` (optional), normal xy + mask from `<name>_n.webp`. */
export async function atlas(name, { alpha = true, ...opt } = {}) {
  const [c, a, n] = await Promise.all([pixels(`${name}_rgb.webp`), alpha ? pixels(`${name}_a.webp`) : null, pixels(`${name}_n.webp`)]);
  if (a) { const s = a.data, d = c.data; for (let i = 3; i < d.length; i += 4) d[i] = s[i - 3]; }
  return { color: texture(c, { srgb: true, ...opt }), normal: texture(n, opt) };
}
/** Tileable detail texture. */
atlas.detail = async (file) => texture(await pixels(file), { repeat: true, anisotropy: 2 });
/** name -> { geometry (metres, colour attribute renamed aData), info (node extras) } */
export async function meshes(file) {
  const gltf = await new GLTFLoader().loadAsync(BASE + file), out = {};
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return; const g = o.geometry, p = g.attributes.position, s = o.scale.x, P = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) { P[i * 3] = p.getX(i) * s; P[i * 3 + 1] = p.getY(i) * s; P[i * 3 + 2] = p.getZ(i) * s; }
    const h = new THREE.InstancedBufferGeometry(); h.setIndex(g.index); h.setAttribute('position', new THREE.BufferAttribute(P, 3)); h.setAttribute('normal', g.attributes.normal); if (g.attributes.uv) h.setAttribute('uv', g.attributes.uv); if (g.attributes.color) h.setAttribute('aData', g.attributes.color);
    h.instanceCount = 0; h.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6); o.material.dispose?.(); out[o.name] = { geometry: h, info: { ...o.userData } };
  });
  return out;
}
