/** Things that follow the ground: safety nets on posts, blue dye sprayed on the snow, advertising fences. */
import * as THREE from 'three';
import { rng } from '../../core/math.js';

// ---- netting ---------------------------------------------------------------------------------------------------------
/** White tile whose alpha is a knotted diamond mesh: mip levels turn it into a light veil far away. */
function netTexture() {
  const n = 128, d = new Uint8Array(n * n * 4), cells = 9; let seed = rng(3), k = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++, k += 4) {
    const u = (i / n) * cells, v = (j / n) * cells, a = Math.abs(((u + v) % 1) - 0.5), b = Math.abs((((u - v) % 1) + 1) % 1 - 0.5), e = 0.5 - Math.max(a, b), knot = 0.5 - Math.min(a, b);
    const line = Math.max(0, Math.min(1, (0.046 - e) * 15)), kn = Math.max(0, Math.min(1, (0.092 - Math.max(e, knot)) * 15)); d[k] = d[k + 1] = d[k + 2] = 255 - (seed() * 26); d[k + 3] = Math.max(line, kn) * 255;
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
/** What is left of the light where the pigment is dense (linear): sprayed dye is seen through, never a coat of paint. */
const INK = { blue: [0.085, 0.215, 0.62], red: [0.60, 0.055, 0.09] }, absorb = (c) => (INK[c] ?? INK.blue).map((v) => -Math.log(v));
const DYE_PARS = /* glsl */`
varying vec4 vDye; varying vec2 vDw; flat varying vec3 vInk; uniform highp sampler2D tTrack0; uniform highp vec4 uTrack0;
float dh( vec2 p ) { p = fract( p * vec2( 0.1031, 0.1030 ) ); p += dot( p, p.yx + 33.33 ); return fract( ( p.x + p.y ) * p.x ); }
float dn( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( dh( i ), dh( i + vec2( 1, 0 ) ), f.x ), mix( dh( i + vec2( 0, 1 ) ), dh( i + vec2( 1, 1 ) ), f.x ), f.y ); }
/** Dye on the snow at this point: 0 none, 1 what one steady pass of the spray gun leaves. */
float dyeDensity() {
  vec2 wx = dFdx( vDw ), wy = dFdy( vDw ); float s = vDye.x, q = vDye.y, w = abs( vDye.z ), px = sqrt( max( dot( wx, wx ), dot( wy, wy ) ) ), pq = length( vec2( dFdx( q ), dFdy( q ) ) );
  float near = 1.0 - smoothstep( 0.02, 0.09, px ), n = mix( 0.5, dn( vDw * 8.5 ), near ), f = mix( 0.5, dn( vDw * 43.0 ), 1.0 - smoothstep( 0.008, 0.03, px ) ), a, r;
  if ( vDye.z > 0.0 ) {
    q += 0.10 * ( dn( vec2( s * 0.37, 3.5 ) ) - 0.5 ) + 0.05 * ( dn( vec2( s * 1.7, 11.5 ) ) - 0.5 );                              // the hand that holds the gun
    float b = w * ( 0.70 + 0.70 * dn( vec2( s * 0.55, 71.5 ) ) ), v = sqrt( b * b * 0.20 + pq * pq * 0.4 ); r = abs( q );
    a = 1.25 * exp( - 0.5 * q * q / ( v * v ) ) * b * 0.45 / v; a *= mix( 1.0, 0.30 + 1.4 * n, 0.8 );                              // finer than a pixel: wider and paler, never broken up
    a *= 0.30 + 0.70 * smoothstep( 0.25, 0.75, dn( vec2( s * 0.95, 29.5 ) ) ); a *= smoothstep( 0.20, 0.34, dn( vec2( s * 0.19, 47.5 ) ) + 0.10 * ( n - 0.5 ) );   // thick and thin; the gun runs dry or is lifted
    float id = floor( s / 6.5 ), h = dh( vec2( id, 7.0 ) ), t = ( h < 0.5 ? - 1.0 : 1.0 ) * ( 0.10 + 0.5 * fract( h * 7.0 ) ), p = q - ( s - ( id + 0.5 ) * 6.5 ) * t, g = min( abs( p - 0.13 ), abs( p + 0.13 ) );
    a *= 1.0 - 0.80 * step( 0.45, fract( h * 13.0 ) ) * ( 1.0 - smoothstep( 0.022, 0.05 + pq, g ) ) * near;                        // two skis went across
    a *= smoothstep( 0.0, 0.55, vDye.w + 0.35 * ( n - 0.5 ) );
  } else { r = length( vDye.xy ); a = 0.95 * ( 1.0 - smoothstep( 0.05, 1.0, r / w + 0.75 * ( n - 0.5 ) ) ) * ( 0.45 + 1.1 * n ); }
  float mist = exp( - r / ( 1.4 * w + 0.03 ) ) * ( 1.0 - smoothstep( 0.55, 0.98, r / ( vDye.z > 0.0 ? 1.6 * w + 0.16 : 1.5 * w ) ) );      // nothing of it is left at the rim of the quad a += 0.13 * mist * ( 0.4 + 1.2 * n ) * ( vDye.z > 0.0 ? smoothstep( 0.0, 0.8, vDye.w ) : 1.0 );
  if ( px < 0.018 ) { vec2 g = vDw * 55.0, c = floor( g ), o = fract( g ) - 0.3 - 0.4 * vec2( dh( c + 17.0 ), dh( c + 31.0 ) ); float z = dh( c + 43.0 ); a += 0.8 * step( 1.0 - 0.30 * mist, dh( c + 5.0 ) ) * ( 1.0 - smoothstep( 0.04, 0.12 + 0.24 * z * z, length( o ) ) ) * ( 1.0 - smoothstep( 0.006, 0.018, px ) ); }   // droplets beside the jet, a few millimetres
  vec2 e = abs( vDw - uTrack0.xy ) * uTrack0.z; float win = 1.0 - smoothstep( 0.40, 0.47, max( e.x, e.y ) );
  if ( win > 0.0 ) { vec2 t = abs( textureGrad( tTrack0, vDw * uTrack0.z, wx * uTrack0.z, wy * uTrack0.z ).rg ); a *= 1.0 - 0.85 * win * clamp( smoothstep( 0.002, 0.012, t.x ) + smoothstep( 0.10, 0.5, t.y ), 0.0, 1.0 ); }                             // planed off or buried by a ski
  return a * ( 0.62 + 0.76 * f );
}`;
/**
 * Pigment sprayed on the snow. It MULTIPLIES what is already drawn, so grooves, shadows, lamps and fog show through it and it costs no lighting.
 * aDye = metres along, metres across, half width of the jet (negative: a blot, the first two are then x, z from its centre), metres to the nearer end; aInk = absorption.
 */
export function dyeMaterial(ctx) {
  const m = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }); m.forceSinglePass = true; const { tTrack0, uTrack0 } = ctx.terrain.trackUniforms;
  return ctx.materials.patch(m, { key: 'props-dye', uniforms: { tTrack0, uTrack0 }, vertexPars: 'attribute vec4 aDye; attribute vec3 aInk; varying vec4 vDye; varying vec2 vDw; flat varying vec3 vInk;', fragmentPars: DYE_PARS,
    vertex: (s) => s.replace('#include <project_vertex>', `#include <project_vertex>
      vDye = aDye; vInk = aInk; vDw = position.xz; { float d = length( mvPosition.xyz ); vec4 q = projectionMatrix * vec4( mvPosition.xyz * ( 1.0 - 0.004 - 0.0004 * min( d, 60.0 ) - 0.015 / max( d, 1.0 ) ), 1.0 ); gl_Position.z = q.z / q.w * gl_Position.w; }   // in front of whatever level of detail the ground has, behind the skis`),
    fragment: (s) => s.replace('#include <map_fragment>', 'float dye = dyeDensity(); if ( dye < 0.004 ) discard; dye = 0.70 * ( 1.0 - exp( - dye / 0.70 ) ) * mix( 0.72, 1.0, smoothstep( 2.5, 8.0, length( vAerial ) ) ); diffuseColor = vec4( mix( vec3( 1.0 ), exp( - vInk * dye ), exp( - length( vAerial ) * ( uFogDensity + uVeil.x ) ) ), 1.0 );').replace('#include <fog_fragment>', '') });
}
export class DyeBuilder {
  constructor(map) { this.map = map; this.P = []; this.C = []; this.D = []; this.I = []; this.at = 0; this.seed = rng(41); }
  #v(x, z, c, d) { this.P.push(x, this.map.height(x, z) + 0.012, z); this.C.push(...c); this.D.push(...d); return this.P.length / 3 - 1; }
  /** Nothing is sprayed over the edge of a jump, where the snow falls away: true when the step from a to b crosses it or b lies at its foot. */
  #lip(a, b) {
    for (const f of this.map.features ?? []) {
      const dx = b[0] - f.x, dz = b[1] - f.z; if (dx * dx + dz * dz > (f.width / 2 + 3) ** 2) continue; const h = f.heading * Math.PI / 180, S = Math.sin(h), C = Math.cos(h), u = dx * S - dz * C, u0 = a ? (a[0] - f.x) * S - (a[1] - f.z) * C : u;
      if (Math.abs(dx * C + dz * S) < f.width / 2 + 0.7 && ((u > -0.04 && u < 0.6) || (u0 <= 0 && u > 0) || (u0 > 0 && u <= 0))) return u > -0.04 && u < 0.6 ? 2 : 1;
    } return 0;
  }
  /** One pass of the gun along [[x, z]...]. width: of the jet, m; keep(s) -> false where the gun is off. The marks of one course follow one another in the noise, so no two of them are alike. */
  line(pts, width = 0.16, color = 'blue', keep = null) {
    const c = absorb(color), step = 1.4, all = []; let s = 0; for (let i = 0; i < pts.length - 1; i++) { const [ax, az] = pts[i], [bx, bz] = pts[i + 1], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / step)), nx = -(bz - az) / (L || 1), nz = (bx - ax) / (L || 1); for (let j = i ? 1 : 0; j <= n; j++) { const t = j / n; all.push([ax + (bx - ax) * t, az + (bz - az) * t, nx, nz, s + L * t]); } s += L; }
    const w = width / 2, W = w * 1.6 + 0.16; let run = []; const spray = () => { const e = run[run.length - 1]; if (run.length > 1) run.forEach(([x, z, nx, nz, u], i) => { const d = Math.min(u - run[0][4], e[4] - u), k = this.#v(x - nx * W, z - nz * W, c, [this.at + u, -W, w, d]); this.#v(x + nx * W, z + nz * W, c, [this.at + u, W, w, d]); if (i) this.I.push(k - 2, k - 1, k, k - 1, k + 1, k); }); run = []; };
    for (const [i, p] of all.entries()) { const lip = this.#lip(all[i - 1], p); if (lip) spray(); if (lip < 2 && (!keep || keep(p[4]))) run.push(p); else spray(); } spray(); this.at += s + 13.7; return this;
  }
  /** A mark across the way, by hand: never straight nor square. */
  bar(x, z, heading, half, width = 0.15, color = 'blue') { const r = this.seed, a = heading + (r() - 0.5) * 0.10, c = Math.cos(a), s = Math.sin(a), b = (r() - 0.5) * 0.35, m = half * (0.85 + r() * 0.3), o = (r() - 0.5) * 0.8, P = []; for (let i = 0; i <= 6; i++) { const t = i / 3 - 1, u = t * m + o, v = b * (1 - t * t); P.push([x + c * u + s * v, z + s * u - c * v]); } return this.line(P, width, color); }
  /** Blot at the foot of a pole: it goes back to the same hole. */
  spot(x, z, r = 0.38, color = 'blue') { const c = absorb(color), W = r * 1.5, k = [[-W, -W], [W, -W], [W, W], [-W, W]].map(([a, b]) => this.#v(x + a, z + b, c, [a, b, -r, 1]))[0]; this.I.push(k, k + 2, k + 1, k, k + 3, k + 2); }
  build(material) {
    if (!this.I.length) return null; const g = new THREE.BufferGeometry(), F = THREE.Float32BufferAttribute; g.setAttribute('position', new F(this.P, 3)); g.setAttribute('aInk', new F(this.C, 3)); g.setAttribute('aDye', new F(this.D, 4)); g.setIndex(this.I);
    const m = new THREE.Mesh(g, material); m.renderOrder = 2; return m;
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
/** Where the ground falls away under a line of points 3 m apart: indices of the brows, sharpest first within 30 m. min: change of slope, radians. */
export function rolls(map, line, min) {
  const H = line.map((p) => map.ground(p[0], p[1])), n = line.length, slope = (a, b) => Math.atan2(H[a] - H[b], (b - a) * 3), bend = H.map((_, i) => (i < 5 || i > n - 6 ? 0 : slope(i, i + 5) - slope(i - 5, i)));
  return bend.map((_, i) => i).filter((i) => bend[i] > min && bend.every((v, j) => Math.abs(j - i) > 10 || v < bend[i] || (v === bend[i] && j >= i)));
}
/** Marks sprayed across the race line (points 3 m apart) where the racers must read the ground: three before every jump, two or three down to every brow. Returns [{ x, z, heading, half, i }], i = index in the line. */
export function brows(map, line, discipline) {
  const dh = discipline === 'dh', out = [], put = (i, heading) => { const [rx, rz] = rightOf(line, i); out.push({ x: line[i][0], z: line[i][1], heading: heading ?? Math.atan2(rz, rx), half: dh ? 3.4 : 2.4, i }); }, jumps = (map.features ?? []).filter((f) => line.some((p) => (p[0] - f.x) ** 2 + (p[1] - f.z) ** 2 < 900));
  for (const f of jumps) for (const b of [3.5, 10, 17]) { const h = f.heading * Math.PI / 180, x = f.x - Math.sin(h) * (f.length + b), z = f.z + Math.cos(h) * (f.length + b); let k = 0, d = 1e9; line.forEach((p, i) => { const e = (p[0] - x) ** 2 + (p[1] - z) ** 2; if (e < d) { d = e; k = i; } }); put(k, h); }
  for (const i of rolls(map, line, dh ? 0.055 : 0.065)) if (i < line.length - 12) for (const k of dh ? [0, 3, 6] : [0, 3]) if (i >= k && jumps.every((f) => (f.x - line[i - k][0]) ** 2 + (f.z - line[i - k][1]) ** 2 > 900)) put(i - k);
  return out;
}
/** Boards round the run-out of a finish, len metres long: [right, down] from the finish line, from the left-hand side round to the right-hand one. */
export function runOut(len) { const side = (s) => [[s * 9.6, -15], [s * 9.6, 1], [s * 12.6, 10], [s * 15, Math.min(24, len - 19)], [s * 15.4, len - 16], [s * 12.5, len - 6], [s * 7, len]]; return [...side(-1), ...side(1).reverse()]; }
/** The gun is on for on0..on1 metres, then off for off0..off1: a function for DyeBuilder.line(). */
export function strokes(seed, on0, on1, off0, off1) { const r = rng(seed), E = [0]; while (E.length < 4000 && E[E.length - 1] < 6000) { const e = E[E.length - 1]; E.push(e + on0 + r() * (on1 - on0)); E.push(E[E.length - 1] + off0 + r() * (off1 - off0)); } let k = 0; return (s) => { while (k + 1 < E.length && E[k + 1] <= s) k++; return k % 2 === 0; }; }
