/** Things that follow the ground: safety nets on posts, blue dye sprayed on the snow, advertising fences. */
import * as THREE from 'three';
import { rng } from '../../core/math.js';

// ---- netting ---------------------------------------------------------------------------------------------------------
/** White tile whose alpha is a knotted diamond mesh: mip levels turn it into a light veil far away. */
function netTexture() {
  const n = 128, d = new Uint8Array(n * n * 4), cells = 9; let seed = rng(3), k = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++, k += 4) {
    const u = (i / n) * cells, v = (j / n) * cells, a = Math.abs(((u + v) % 1) - 0.5), b = Math.abs((((u - v) % 1) + 1) % 1 - 0.5), e = 0.5 - Math.max(a, b), knot = 0.5 - Math.min(a, b);
    const line = Math.max(0, Math.min(1, (0.058 - e) * 16)), kn = Math.max(0, Math.min(1, (0.105 - Math.max(e, knot)) * 16)); d[k] = d[k + 1] = d[k + 2] = 255 - (seed() * 26); d[k + 3] = Math.max(line, kn) * 255;
  }
  const t = new THREE.DataTexture(d, n, n); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true; return t;
}
export function netMaterial(ctx) {
  const m = new THREE.MeshStandardMaterial({ map: netTexture(), transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.85, vertexColors: true }); m.forceSinglePass = true;
  return ctx.materials.patch(m, { key: 'props-net', vertexPars: 'attribute float aH; varying float vH; uniform float uTime;',
    vertex: (s) => s.replace('#include <begin_vertex>', 'vec3 transformed = position; vH = aH; transformed += normal * sin( aH * 3.1416 ) * 0.05 * sin( uTime * 2.1 + position.x * 0.31 + position.z * 0.23 );'),
    fragmentPars: 'varying float vH;', fragment: (s) => s.replace('#include <map_fragment>', '#include <map_fragment>\nif ( vH > 0.968 || vH < 0.02 ) diffuseColor.a = max( diffuseColor.a, 0.92 );')
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize( vNormal * 0.25 + ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz ); vec3 nonPerturbedNormal = normal;') }); // thin strands catch the light from every side
}
export class NetBuilder {
  constructor(map) { this.map = map; this.P = []; this.N = []; this.U = []; this.C = []; this.H = []; this.I = []; this.posts = []; this.points = []; this.seed = rng(17); }
  /** pts: [[x, z]...] about 2 m apart, one post per point. */
  add(pts, { height = 2.05, color = '#e23a1a', post = 0 } = {}) {
    if (pts.length < 3) return; const c = new THREE.Color(color), { map } = this, sub = 2, rows = 2; let s = 0; const cols = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[Math.min(i + 1, pts.length - 1)], o = pts[Math.max(0, i - 1)], dx = q[0] - o[0], dz = q[1] - o[1], l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l, y = map.height(p[0], p[1]);
      this.posts.push([p[0], y, p[1], Math.atan2(dx, -dz), height, post]); this.points.push(p); const n = i < pts.length - 1 ? sub : 1, step = Math.hypot(q[0] - p[0], q[1] - p[1]);
      for (let k = 0; k < n; k++) { const t = k / sub, x = p[0] + (q[0] - p[0]) * t, z = p[1] + (q[1] - p[1]) * t; cols.push([x, map.height(x, z), z, nx, nz, s + step * t, k ? 1 : 0]); } s += step;
    }
    const b = this.P.length / 3;
    for (const [x, y, z, nx, nz, u, mid] of cols) { const bow = mid ? (this.seed() - 0.35) * 0.16 : 0, sag = mid ? 0.035 + this.seed() * 0.03 : 0;
      for (let j = 0; j <= rows; j++) { const t = j / rows, w = Math.sin(Math.PI * Math.min(1, t * 1.05)) * bow; this.P.push(x + nx * w, y - 0.05 + (height + 0.05) * t - sag * t, z + nz * w); this.N.push(nx, 0, nz); this.U.push(u / 0.5, (height * t) / 0.5); this.C.push(c.r, c.g, c.b); this.H.push(t); } }
    const r = rows + 1; for (let i = 0; i < cols.length - 1; i++) for (let j = 0; j < rows; j++) { const a = b + i * r + j; this.I.push(a, a + 1, a + r, a + r, a + 1, a + r + 1); }
  }
  build(material) {
    if (!this.I.length) return null; const g = new THREE.BufferGeometry(), F = THREE.Float32BufferAttribute; g.setAttribute('position', new F(this.P, 3)); g.setAttribute('normal', new F(this.N, 3)); g.setAttribute('uv', new F(this.U, 2)); g.setAttribute('color', new F(this.C, 3)); g.setAttribute('aH', new F(this.H, 1)); g.setIndex(this.I);
    const m = new THREE.Mesh(g, material); m.receiveShadow = true; m.renderOrder = 4; return m;
  }
  /** Soft colliders along the nets. */
  collide(obstacles, list) { for (let i = 0; i < this.points.length; i++) { const [x, z] = this.points[i], q = this.points[i + 1]; list.push(obstacles.add({ x, z, r: 0.35, top: 2.0, kind: 'net' })); if (q && Math.hypot(q[0] - x, q[1] - z) < 3.5) for (const t of [1 / 3, 2 / 3]) list.push(obstacles.add({ x: x + (q[0] - x) * t, z: z + (q[1] - z) * t, r: 0.35, top: 2.0, kind: 'net' })); } }
}

// ---- dye -------------------------------------------------------------------------------------------------------------
const NOISE = /* glsl */`
float dh( vec2 p ) { p = fract( p * vec2( 0.1031, 0.1030 ) ); p += dot( p, p.yx + 33.33 ); return fract( ( p.x + p.y ) * p.x ); }
float dn( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( dh( i ), dh( i + vec2( 1, 0 ) ), f.x ), mix( dh( i + vec2( 0, 1 ) ), dh( i + vec2( 1, 1 ) ), f.x ), f.y ); }`;
/** Pigment sprayed on the snow. aDye = (metres along, -1..1 across, 0 line | 1 spot | 2 dashed line). Pulled towards the camera so that no terrain LOD hides it. */
export function dyeMaterial(ctx) {
  const m = new THREE.MeshStandardMaterial({ transparent: true, depthWrite: false, roughness: 0.75, vertexColors: true });
  return ctx.materials.patch(m, { key: 'props-dye', vertexPars: 'attribute vec3 aDye; varying vec3 vDye; varying vec2 vDw;', fragmentPars: `varying vec3 vDye; varying vec2 vDw;${NOISE}`,
    vertex: (s) => s.replace('#include <project_vertex>', `#include <project_vertex>
      vDye = aDye; vDw = position.xz; { float d = length( mvPosition.xyz ); vec4 q = projectionMatrix * vec4( mvPosition.xyz * ( 1.0 - 0.012 - 0.03 / max( d, 1.0 ) ), 1.0 ); gl_Position.z = q.z / q.w * gl_Position.w; }`),
    fragment: (s) => s.replace('#include <map_fragment>', `{ float px = length( fwidth( vDw ) ), k = clamp( 1.0 - px * 6.0, 0.0, 1.0 ), n = mix( 0.5, dn( vDw * 9.0 ), k ), f = mix( 0.5, dn( vDw * 46.0 ), clamp( 1.0 - px * 30.0, 0.0, 1.0 ) ), b = dn( vDw * 0.8 );
      float spot = step( 0.5, vDye.z ) * step( vDye.z, 1.5 ), e = spot > 0.5 ? length( vDye.xy ) : abs( vDye.y ); if ( vDye.z > 1.5 ) { float q = abs( fract( vDye.x / 7.0 ) - 0.5 ) * 7.0; e = max( e, q / 1.75 + 0.25 * ( n - 0.5 ) ); } float a = 1.0 - smoothstep( 0.42 + 0.35 * ( n - 0.5 ), 1.0, e + ( f - 0.5 ) * 0.34 ); if ( spot > 0.5 ) a *= 0.7; a *= 0.62 + 0.38 * b; diffuseColor.a = a * 0.86; diffuseColor.rgb *= 0.86 + 0.28 * n; }`) });
}
export class DyeBuilder {
  constructor(map) { this.map = map; this.P = []; this.N = []; this.C = []; this.D = []; this.I = []; this.n = new THREE.Vector3(); }
  #v(x, z, c, d) { const n = this.map.normal(x, z, this.n, 0.5); this.P.push(x, this.map.height(x, z) + 0.015, z); this.N.push(n.x, n.y, n.z); this.C.push(c.r, c.g, c.b); this.D.push(...d); }
  /** Line through [[x, z]...]; breaks: keep(s) -> bool lets the paint lift off the snow. */
  line(pts, width = 0.4, color = '#1f62c8', keep = null, dashed = false) {
    const c = new THREE.Color(color), step = 1.4; let s = 0, prev = -1, k = 0;
    for (let i = 0; i < pts.length - 1; i++) { const [ax, az] = pts[i], [bx, bz] = pts[i + 1], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / step)), nx = -(bz - az) / (L || 1), nz = (bx - ax) / (L || 1);
      for (let j = i ? 1 : 0; j <= n; j++) { const t = j / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t, u = s + L * t; if (keep && !keep(u)) { prev = -1; continue; } k = this.P.length / 3; const w = width / 2; this.#v(x - nx * w, z - nz * w, c, [u, -1, dashed ? 2 : 0]); this.#v(x + nx * w, z + nz * w, c, [u, 1, dashed ? 2 : 0]); if (prev >= 0) this.I.push(prev, prev + 1, k, prev + 1, k + 1, k); prev = k; } s += L; }
  }
  spot(x, z, r = 0.38, color = '#1f62c8') { const c = new THREE.Color(color), k = this.P.length / 3, n = 8; this.#v(x, z, c, [0, 0, 1]); for (let i = 0; i < n; i++) { const a = 6.2832 * i / n, q = r * (0.8 + 0.4 * Math.abs(Math.sin(i * 3.7 + x))); this.#v(x + Math.cos(a) * q, z + Math.sin(a) * q, c, [Math.cos(a), Math.sin(a), 1]); this.I.push(k, k + 1 + ((i + 1) % n), k + 1 + i); } }
  build(material) {
    if (!this.I.length) return null; const g = new THREE.BufferGeometry(), F = THREE.Float32BufferAttribute; g.setAttribute('position', new F(this.P, 3)); g.setAttribute('normal', new F(this.N, 3)); g.setAttribute('color', new F(this.C, 3)); g.setAttribute('aDye', new F(this.D, 3)); g.setIndex(this.I);
    const m = new THREE.Mesh(g, material); m.receiveShadow = true; m.renderOrder = 2; return m;
  }
}

// ---- polylines -------------------------------------------------------------------------------------------------------
/** Resamples [[x, z]...] every `step` metres. */
export function resample(pts, step) {
  const out = [[pts[0][0], pts[0][1]]]; let rest = step; for (let i = 0; i < pts.length - 1; i++) { const [ax, az] = pts[i], [bx, bz] = pts[i + 1], L = Math.hypot(bx - ax, bz - az); let d = rest; while (d <= L) { out.push([ax + (bx - ax) * d / L, az + (bz - az) * d / L]); d += step; } rest = d - L; } return out;
}
/** Gaussian smoothing, end points kept. */
export function smooth(pts, sigma) {
  const r = Math.ceil(sigma * 2.5); return pts.map((p, i) => { let x = 0, z = 0, w = 0; const R = Math.min(r, i, pts.length - 1 - i); for (let k = -R; k <= R; k++) { const g = Math.exp(-0.5 * (k / sigma) ** 2), q = pts[i + k]; x += q[0] * g; z += q[1] * g; w += g; } return [x / w, z / w]; });
}
/** Unit normal pointing to the right of the travel direction at point i. */
export function rightOf(pts, i) { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1; return [-dz / l, dx / l]; }
/** Signed curvature (1/m, + = turning right). */
export function curvature(pts, i, k = 3) { const a = pts[Math.max(0, i - k)], b = pts[i], c = pts[Math.min(pts.length - 1, i + k)], h1 = Math.atan2(b[0] - a[0], a[1] - b[1]), h2 = Math.atan2(c[0] - b[0], b[1] - c[1]); let d = h2 - h1; d -= 2 * Math.PI * Math.round(d / (2 * Math.PI)); return d / (Math.hypot(c[0] - a[0], c[1] - a[1]) / 2 || 1); }
/** Turns a boolean array into runs [i0, i1], closing gaps shorter than `gap` and dropping runs shorter than `min`. */
export function runs(flags, gap, min) { const out = []; let s = -1, last = -1; flags.forEach((f, i) => { if (!f) return; if (s < 0) s = i; else if (i - last > gap) { out.push([s, last]); s = i; } last = i; }); if (s >= 0) out.push([s, last]); return out.filter(([a, b]) => b - a >= min); }
