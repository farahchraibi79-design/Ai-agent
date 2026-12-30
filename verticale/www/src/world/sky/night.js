/** Night only: the real naked-eye stars over the Alps, the Milky Way, and the lights of the valley. */
import * as THREE from 'three';
import { unpacked } from '../../core/bytes.js';
import { DEG } from '../../core/math.js';

const url = (f) => new URL(`../../../assets/sky/${f}`, import.meta.url).href;

/** Equatorial -> world frame (x east, y up, z south) for a latitude and a local sidereal time. */
export function equatorial(lat, lst) {
  const s = Math.sin(lat), c = Math.cos(lat); // columns: vernal equinox (ra 0), ra 90, pole
  const f = (ra, dec) => { const h = lst - ra, x = Math.cos(dec) * Math.sin(h), y = Math.sin(dec) * s + Math.cos(dec) * c * Math.cos(h), n = Math.sin(dec) * c - Math.cos(dec) * s * Math.cos(h); return new THREE.Vector3(-x, y, -n); };
  return { dir: f, matrix: new THREE.Matrix3().set(...transpose(f(0, 0), f(Math.PI / 2, 0), f(0, Math.PI / 2))) };
}
const transpose = (a, b, c) => [a.x, b.x, c.x, a.y, b.y, c.y, a.z, b.z, c.z];

const VERT = /* glsl */`attribute vec3 tint; attribute vec2 star; varying vec3 vC; uniform float uTime, uPx;
void main() { float y = position.y, e = exp( - 0.16 / max( y + 0.02, 0.01 ) ), tw = 1.0 + 0.35 * ( 1.0 - smoothstep( 0.1, 0.7, y ) ) * sin( uTime * ( 5.0 + star.y * 6.0 ) + star.y * 90.0 ) * sin( uTime * 7.3 + star.y * 41.0 );
  vC = tint * star.x * e * tw; vec4 p = projectionMatrix * vec4( mat3( viewMatrix ) * position, 1.0 ); gl_Position = p.xyww; gl_PointSize = uPx * ( 1.5 + min( star.x, 6.0 ) * 0.42 ); if ( y < - 0.02 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); }`;
const FRAG = /* glsl */`varying vec3 vC; void main() { vec2 q = gl_PointCoord * 2.0 - 1.0; float r = dot( q, q ); gl_FragColor = vec4( vC * exp( - r * 3.2 ) * ( 1.0 - smoothstep( 0.7, 1.0, r ) ), 1.0 ); }`;

/** Colour of a star from its B-V index. */
const bvColor = (bv) => { const t = 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62)), x = Math.max(0, Math.min(1, (t - 3000) / 9000)); return [1.15 - 0.45 * x, 0.86 + 0.02 * x, 0.55 + 0.75 * x]; };

export async function stars(u, frame, px) {
  const v = new DataView(await unpacked(url('stars.bin'))), n = v.byteLength / 6, P = new Float32Array(n * 3), C = new Float32Array(n * 3), S = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { const o = i * 6, d = frame.dir((v.getInt16(o, true) / 180) * DEG, (v.getInt16(o + 2, true) / 360) * DEG), m = v.getUint8(o + 4) / 30 - 2; d.toArray(P, i * 3); C.set(bvColor(v.getUint8(o + 5) / 100 - 0.5), i * 3); S[i * 2] = 0.95 * 10 ** (-0.24 * (m - 2)); S[i * 2 + 1] = (i * 0.61803) % 1; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('tint', new THREE.BufferAttribute(C, 3)); g.setAttribute('star', new THREE.BufferAttribute(S, 2));
  const p = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: { uTime: u.uTime, uPx: { value: px } }, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); p.frustumCulled = false; p.renderOrder = -500; return p;
}
export async function milkyWay() { try { const t = await new THREE.TextureLoader().loadAsync(url('milkyway.webp')); t.wrapS = THREE.RepeatWrapping; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; return t; } catch { return null; } }

/** Villages: clusters of warm lamps on the flat, low ground of the far relief. */
export function valleyLights(u, map, valley, px) {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, P = [], C = [], S = [], spots = [], flat = (x, z) => { const h = map.farHeight(x, z); return Math.abs(map.farHeight(x + 90, z) - h) + Math.abs(map.farHeight(x, z + 90) - h); };
  for (let i = 0; i < 4000 && spots.length < 70; i++) { const r = 700 + 13000 * rnd() ** 0.8, a = rnd() * 6.2832, x = Math.cos(a) * r, z = Math.sin(a) * r, h = map.farHeight(x, z); if (h < valley + 330 && flat(x, z) < 18 && !spots.some((s) => Math.hypot(s[0] - x, s[1] - z) < 420)) spots.push([x, z, 0.4 + rnd() ** 2 * 1.6]); }
  for (const [x, z, k] of spots) for (let i = 0, n = 12 + k * 42; i < n; i++) { const r = 90 + 300 * k * -Math.log(1 - rnd() * 0.95) * 0.5, a = rnd() * 6.2832, X = x + Math.cos(a) * r, Z = z + Math.sin(a) * r * 0.7, h = map.farHeight(X, Z); if (h > valley + 520 || flat(X, Z) > 42) continue;
    P.push(X, h + 6, Z); const w = rnd(); C.push(1.25, w < 0.7 ? 0.62 : 0.92, w < 0.7 ? 0.24 : 0.7); S.push(0.35 + rnd() ** 4 * 2.2, rnd()); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('tint', new THREE.Float32BufferAttribute(C, 3)); g.setAttribute('star', new THREE.Float32BufferAttribute(S, 2));
  const p = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: { uTime: u.uTime, uPx: { value: px } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fragmentShader: FRAG,
    vertexShader: /* glsl */`attribute vec3 tint; attribute vec2 star; varying vec3 vC; uniform float uTime, uPx; void main() { vec4 m = viewMatrix * vec4( position, 1.0 ); float d = - m.z; vC = tint * star.x * min( 2.2, 3200.0 / max( d, 400.0 ) ) * exp( - d / 26000.0 ) * ( 0.88 + 0.12 * sin( uTime * 3.0 + star.y * 80.0 ) ); gl_Position = projectionMatrix * m; gl_PointSize = uPx * clamp( 4600.0 / max( d, 1.0 ), 1.5, 3.4 ); }` }));
  p.frustumCulled = false; p.renderOrder = -300; return p;
}
