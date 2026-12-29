/** Sea of clouds filling the valley (morning): a displaced deck around the mountain that thins out against the slopes. */
import * as THREE from 'three';
import { AERIAL_PARS } from '../atmosphere.glsl.js';

const N = 256;
/** Tileable cauliflower relief: billowed gradient noise. RGBA8 = height, slope x, slope z, cavity. */
function billows() {
  const h = new Float32Array(N * N), rnd = (x, y, s) => { const v = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453; return v - Math.floor(v); };
  for (let o = 0, f = 4, a = 1; o < 5; o++, f *= 2, a *= 0.52) {
    const G = new Float32Array(f * f * 2); for (let i = 0; i < f * f; i++) { const t = rnd(i % f, (i / f) | 0, o) * 6.2832; G[i * 2] = Math.cos(t); G[i * 2 + 1] = Math.sin(t); }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = (i / N) * f, y = (j / N) * f, xi = Math.floor(x), yi = Math.floor(y), u = x - xi, v = y - yi, su = u * u * u * (u * (u * 6 - 15) + 10), sv = v * v * v * (v * (v * 6 - 15) + 10);
      const g = (dx, dy) => { const k = (((yi + dy) % f) * f + ((xi + dx) % f)) * 2; return G[k] * (u - dx) + G[k + 1] * (v - dy); };
      const n = (g(0, 0) * (1 - su) + g(1, 0) * su) * (1 - sv) + (g(0, 1) * (1 - su) + g(1, 1) * su) * sv; h[j * N + i] += a * (o ? 1 - Math.min(1, Math.abs(n) * 2.6) : 0.5 + n * 1.4);
    }
  }
  let lo = 1e9, hi = -1e9; for (const v of h) { lo = Math.min(lo, v); hi = Math.max(hi, v); } for (let i = 0; i < h.length; i++) h[i] = (h[i] - lo) / (hi - lo);
  const D = new Uint8Array(N * N * 4), at = (i, j) => h[((j + N) % N) * N + ((i + N) % N)];
  for (let j = 0, k = 0; j < N; j++) for (let i = 0; i < N; i++) { let m = 0; for (const [a, b] of [[5, 0], [-5, 0], [0, 5], [0, -5], [9, 9], [-9, -9], [9, -9], [-9, 9]]) m += at(i + a, j + b) / 8;
    D[k++] = at(i, j) * 255; D[k++] = Math.min(255, Math.max(0, 127.5 + (at(i - 1, j) - at(i + 1, j)) * 900)); D[k++] = Math.min(255, Math.max(0, 127.5 + (at(i, j - 1) - at(i, j + 1)) * 900)); D[k++] = Math.min(255, Math.max(0, 128 + (at(i, j) - m) * 420)); }
  const t = new THREE.DataTexture(D, N, N, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return { texture: t, at };
}

export class CloudSea {
  /** top: mean altitude of the deck (m). */
  constructor(ctx, top, { sun, sky }) {
    const low = []; for (const p of ctx.map.json.pistes ?? []) for (let i = 0; i < p.points.length; i += 3) { const q = p.points[i]; if (ctx.map.ground(q[0], q[1]) < top + 110) low.push(q); } // the deck opens around the foot of the runs
    const { map, u } = this.ctx = ctx, { texture, at } = this.noise = billows(), R = 104, S = 176, P = new Float32Array(R * S * 3), A = new Float32Array(R * S), I = [];
    const big = (x, z, s) => { const a = ((x / s) % 1 + 1) % 1 * N, b = ((z / s) % 1 + 1) % 1 * N, i = a | 0, j = b | 0, p = a - i, q = b - j; return (at(i, j) * (1 - p) + at(i + 1, j) * p) * (1 - q) + (at(i, j + 1) * (1 - p) + at(i + 1, j + 1) * p) * q; };
    for (let r = 0, k = 0; r < R; r++) for (let s = 0; s < S; s++, k++) {
      const d = 60 * (1000 ** (r / (R - 1))), a = ((s + (r & 1) * 0.5) / S) * Math.PI * 2, x = Math.sin(a) * d, z = -Math.cos(a) * d, y = top + (big(x, z, 9000) - 0.5) * 150 + (big(x + 700, z, 2600) - 0.5) * 90;
      P[k * 3] = x; P[k * 3 + 1] = y; P[k * 3 + 2] = z; A[k] = y - map.farHeight(Math.max(-61000, Math.min(61000, x)), Math.max(-61000, Math.min(61000, z)));
      if (low.length && d < 6000) { let m = 1e9; for (const q of low) m = Math.min(m, Math.hypot(q[0] - x, q[1] - z)); A[k] -= 620 * Math.exp(-((m / 620) ** 2)); }
      if (r < R - 1) { const n = (s + 1) % S, c = r * S, e = c + S; if (r & 1) I.push(c + s, e + s, e + n, c + s, e + n, c + n); else I.push(c + s, e + s, c + n, c + n, e + s, e + n); }
    }
    const g = this.geometry = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('depth', new THREE.BufferAttribute(A, 1)); g.setIndex(I); g.computeVertexNormals();
    this.material = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { ...u, tBillow: { value: texture }, uSeaSun: { value: new THREE.Vector3(...sun).multiplyScalar(1 / Math.PI) }, uSeaSky: { value: new THREE.Vector3(...sky) } },
      vertexShader: /* glsl */`attribute float depth; varying vec3 vRel, vN; varying float vDepth; void main() { vRel = position - cameraPosition; vN = normal; vDepth = depth; gl_Position = projectionMatrix * viewMatrix * vec4( position, 1.0 ); }`,
      fragmentShader: /* glsl */`varying vec3 vRel, vN; varying float vDepth; uniform sampler2D tBillow; uniform vec3 uSeaSun, uSeaSky;
${AERIAL_PARS}
void main() {
  vec3 p = cameraPosition + vRel; float d = length( vRel ); vec3 v = vRel / d; vec2 w = uWind.xz * uTime;
  vec4 a = texture2D( tBillow, ( p.xz - w * 0.6 ) / 6000.0 ), b = texture2D( tBillow, ( p.zx + w.yx * 0.9 ) / 1900.0 + 0.37 ), c = texture2D( tBillow, ( p.xz - w ) / 430.0 + 0.11 );
  float near = 1.0 - smoothstep( 1200.0, 7000.0, d );
  vec2 s = ( a.yz - 0.5 ) * 0.7 + ( b.zy - 0.5 ) * 0.5 + ( c.yz - 0.5 ) * 0.26 * near; vec3 n = normalize( normalize( vN ) + vec3( s.x, 0.0, s.y ) );
  float h = a.r * 0.55 + b.r * 0.35 + c.r * 0.1 * near, cav = a.a * 0.5 + b.a * 0.35 + mix( 0.5, c.a, near ) * 0.15;
  float thick = vDepth + ( h - 0.55 ) * 240.0, o = smoothstep( 0.0, 190.0, thick ) * ( 1.0 - smoothstep( 42000.0, 58000.0, d ) );
  if ( o < 0.004 ) discard;
  float l = dot( n, uSunDir ) - n.y * uSunDir.y, lit = clamp( 0.48 + l * 1.9, 0.0, 1.15 ), back = max( dot( v, uSunDir ), 0.0 ), shade = smoothstep( 0.2, 0.72, cav * 0.65 + h * 0.35 );
  vec3 col = uSeaSun * ( mix( 0.2, 0.66, lit ) * mix( 0.62, 1.0, shade ) + pow( back, 5.0 ) * ( 0.12 + 0.4 * ( 1.0 - smoothstep( 40.0, 280.0, thick ) ) ) ) + uSeaSky * mix( 1.0, 1.5, shade );
  gl_FragColor = vec4( applyAerial( col, vRel ), o );
}` });
    this.mesh = new THREE.Mesh(g, this.material); this.mesh.frustumCulled = false; this.mesh.renderOrder = -400;
  }
  dispose() { this.geometry.dispose(); this.material.dispose(); this.noise.texture.dispose(); }
}
