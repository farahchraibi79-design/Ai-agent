/** The baked nature assets (tools/nature), shared by every mountain: texture atlases and quantised GLB meshes. */
import * as THREE from 'three';
import { GLTFLoader } from '../../../vendor/three/addons/loaders/GLTFLoader.js';
import { file } from '../../core/mountain.js';
import { shared } from '../../core/textures.js';
import { unplane } from './planes.js';

/** Colour from `<name>_rgb.webp`, alpha from the grey `<name>_a.webp` (optional), normal xy + mask from `<name>_n.webp`. size: width of the colour picture, 0 = as it is. */
export function atlas(renderer, name, { alpha = true, size = 0, anisotropy = 1 } = {}) {
  const color = shared(renderer, `nature/${name}`, { srgb: true, anisotropy, encode: alpha ? 'rgba' : 'rgb', picture: { kind: 'rgba', size, urls: [`nature/${name}_rgb.webp`, ...(alpha ? [`nature/${name}_a.webp`] : [])] } }), normal = shared(renderer, `nature/${name}_n`, { anisotropy, picture: { kind: 'rgba', size: size / 2, urls: [`nature/${name}_n.webp`] } });
  return { color, normal, ready: Promise.all([color.ready, normal.ready]) };
}
/** Tileable detail texture. */
atlas.detail = (renderer, name) => shared(renderer, `nature/${name}`, { repeat: true, anisotropy: 2, picture: { kind: 'rgba', urls: [`nature/${name}.webp`] } });

const parsed = new Map();
/** name -> { geometry (metres, colour attribute renamed aData), info (node extras) }, parsed once per session */
export function meshes(name) { let p = parsed.get(name); if (!p) { parsed.set(name, (p = parse(name))); p.catch(() => parsed.delete(name)); } return p; }
/** Copy of a file whose attributes are stored as planes(), ready for GLTFLoader. */
function plain(glb) {
  const head = new DataView(glb), n = head.getUint32(12, true), json = JSON.parse(new TextDecoder().decode(new Uint8Array(glb, 20, n))); if (!json.extras?.planes) return glb; const out = glb.slice(0);
  for (const a of json.accessors) { const v = json.bufferViews[a.bufferView], at = 28 + n + v.byteOffset, wide = a.componentType === 5122 || a.componentType === 5123, k = v.byteLength / (wide ? 2 : 1); unplane(new Uint8Array(glb, at, v.byteLength), wide ? new Uint16Array(out, at, k) : new Uint8Array(out, at, k), a.count, k / a.count); }
  return out;
}
async function parse(name) {
  const gltf = await new GLTFLoader().parseAsync(plain(await file(`nature/${name}`)), ''), out = {};
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return; const g = o.geometry, p = g.attributes.position, s = o.scale.x, P = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) { P[i * 3] = p.getX(i) * s; P[i * 3 + 1] = p.getY(i) * s; P[i * 3 + 2] = p.getZ(i) * s; }
    const h = new THREE.InstancedBufferGeometry(); h.setIndex(g.index); h.setAttribute('position', new THREE.BufferAttribute(P, 3)); h.setAttribute('normal', g.attributes.normal); if (g.attributes.uv) h.setAttribute('uv', g.attributes.uv); if (g.attributes.color) h.setAttribute('aData', g.attributes.color);
    h.instanceCount = 0; h.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6); o.material.dispose?.(); out[o.name] = { geometry: h, info: { ...o.userData } };
  });
  return out;
}
