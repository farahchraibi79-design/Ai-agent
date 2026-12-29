/**
 * Thousands of static instances. Their data live in one float texture; every view of the frame (camera, each shadow cascade) gets
 * its own small index texture, one block of rows per mesh. Lists are rebuilt right before a view is drawn, so any camera works and
 * nothing is allocated per frame. Shader side: SCATTER_PARS, fetchInstance().
 */
import * as THREE from 'three';

const LW = 1024, DW = 512;

export const SCATTER_PARS = /* glsl */`
uniform highp sampler2D uInst; uniform highp usampler2D uList; uniform int uRow;
vec4 iA, iB;   // iA = x y z scale, iB = yaw, variant + tint, slope dy/dx, slope dy/dz
void fetchInstance() {
  int k = int( texelFetch( uList, ivec2( gl_InstanceID & ${LW - 1}, uRow + ( gl_InstanceID >> 10 ) ), 0 ).r ) * 2; ivec2 p = ivec2( k & ${DW - 1}, k >> 9 );
  iA = texelFetch( uInst, p, 0 ); iB = texelFetch( uInst, p + ivec2( 1, 0 ), 0 );
}`;

/** Draw lists of one view. rows[i] = first row of block i, caps[i] = its capacity. */
export class View {
  constructor(blocks) {
    this.rows = []; this.caps = []; let r = 0; for (const c of blocks) { const h = Math.max(1, Math.ceil(c / LW)); this.rows.push(r); this.caps.push(h * LW); r += h; }
    this.data = new Uint16Array(LW * r); this.count = new Int32Array(blocks.length); this.start = Int32Array.from(this.rows, (y) => y * LW);
    const t = this.texture = new THREE.DataTexture(this.data, LW, r, THREE.RedIntegerFormat, THREE.UnsignedShortType); t.internalFormat = 'R16UI'; t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.unpackAlignment = 2;
    this.key = new Float64Array(16);
  }
  /** True when the view matrix changed since the last call. */
  moved(m) { let d = false; const e = m.elements, k = this.key; for (let i = 0; i < 16; i++) if (k[i] !== e[i]) { k[i] = e[i]; d = true; } return d; }
  reset() { this.count.fill(0); }
  push(b, i) { const n = this.count[b]; if (n < this.caps[b]) { this.data[this.start[b] + n] = i; this.count[b] = n + 1; } }
  dispose() { this.texture.dispose(); }
}

export class Scatter {
  constructor(capacity, cell = 64) { this.cell = cell; this.n = 0; this.cap = capacity; this.f = new Float32Array(capacity * 8); this.h = new Float32Array(capacity); this.r = new Float32Array(capacity); }
  /** tint 0..1; h, r: height and radius of the instance in metres. */
  add(x, y, z, scale, yaw, variant, tint, sx, sz, h, r) {
    if (this.n >= this.cap) return -1; const i = this.n++, f = this.f, o = i * 8; f[o] = x; f[o + 1] = y; f[o + 2] = z; f[o + 3] = scale; f[o + 4] = yaw; f[o + 5] = variant + Math.min(0.996, Math.max(0, tint)); f[o + 6] = sx; f[o + 7] = sz; this.h[i] = h; this.r[i] = r; return i;
  }
  /** Sorts by cell and uploads. */
  finish() {
    const { n, f, cell } = this, key = new Int32Array(n), order = new Uint32Array(n); for (let i = 0; i < n; i++) { key[i] = (Math.floor(f[i * 8 + 2] / cell) + 4096) * 8192 + Math.floor(f[i * 8] / cell) + 4096; order[i] = i; }
    order.sort((a, b) => key[a] - key[b]); const rows = Math.max(1, Math.ceil((n * 2) / DW)), g = new Float32Array(rows * DW * 4), H = new Float32Array(n), R = new Float32Array(n), first = [];
    for (let k = 0; k < n; k++) { const i = order[k]; for (let j = 0; j < 8; j++) g[k * 8 + j] = f[i * 8 + j]; H[k] = this.h[i]; R[k] = this.r[i]; if (!k || key[i] !== key[order[k - 1]]) first.push(k); }
    this.f = g; this.h = H; this.r = R; first.push(n); this.first = Uint32Array.from(first); const c = this.cells = first.length - 1; this.box = new Float32Array(c * 7); // centre, half size, bounding radius
    for (let j = 0; j < c; j++) {
      let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9; for (let i = first[j]; i < first[j + 1]; i++) { const o = i * 8, r = R[i]; x0 = Math.min(x0, g[o] - r); x1 = Math.max(x1, g[o] + r); z0 = Math.min(z0, g[o + 2] - r); z1 = Math.max(z1, g[o + 2] + r); y0 = Math.min(y0, g[o + 1] - 1); y1 = Math.max(y1, g[o + 1] + H[i]); }
      const b = this.box, o = j * 7; b[o] = (x0 + x1) / 2; b[o + 1] = (y0 + y1) / 2; b[o + 2] = (z0 + z1) / 2; b[o + 3] = (x1 - x0) / 2; b[o + 4] = (y1 - y0) / 2; b[o + 5] = (z1 - z0) / 2; b[o + 6] = Math.hypot(b[o + 3], b[o + 4], b[o + 5]);
    }
    const t = this.texture = new THREE.DataTexture(g, DW, rows, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; return this;
  }
  cellVisible(j, planes) {
    const b = this.box, o = j * 7; for (let k = 0; k < 6; k++) { const p = planes[k], n = p.normal; if (n.x * b[o] + n.y * b[o + 1] + n.z * b[o + 2] + p.constant < -(Math.abs(n.x) * b[o + 3] + Math.abs(n.y) * b[o + 4] + Math.abs(n.z) * b[o + 5])) return false; } return true;
  }
  /** Sphere around instance i against the frustum. */
  visible(i, planes) {
    const f = this.f, o = i * 8, h = this.h[i] * 0.5, r = Math.max(h, this.r[i]) * 1.08, x = f[o], y = f[o + 1] + h, z = f[o + 2]; for (let k = 0; k < 6; k++) { const p = planes[k], n = p.normal; if (n.x * x + n.y * y + n.z * z + p.constant < -r) return false; } return true;
  }
  /** Index of the instance nearest to (x, z) within r metres, or -1. */
  nearest(x, z, r) {
    const b = this.box, f = this.f; let best = -1, d0 = r * r; for (let j = 0; j < this.cells; j++) { const o = j * 7; if (Math.abs(b[o] - x) > b[o + 3] + r || Math.abs(b[o + 2] - z) > b[o + 5] + r) continue; for (let i = this.first[j]; i < this.first[j + 1]; i++) { const u = f[i * 8] - x, v = f[i * 8 + 2] - z, d = u * u + v * v; if (d < d0) { d0 = d; best = i; } } }
    return best;
  }
  dispose() { this.texture?.dispose(); }
}

/** One View per shadow camera, created the first time that camera shows up. */
export class Casts {
  constructor(blocks) { this.blocks = blocks; this.cams = []; this.views = []; }
  get(cam) { let i = this.cams.indexOf(cam); if (i < 0) { i = this.cams.length; this.cams.push(cam); this.views.push(new View(this.blocks)); } return this.views[i]; }
  dispose() { for (const v of this.views) v.dispose(); this.cams.length = this.views.length = 0; }
}

/** Fade band (see lodFade in tree.glsl.js): the next level comes in fully over the first half of the overlap, then the previous one leaves. */
export const band = (in0, in1, out0, out1) => new THREE.Vector4(in0 ?? -10, in0 == null ? 1 : 2 / (in1 - in0), out0 == null ? 1e9 : (out0 + out1) / 2, out0 == null ? 1 : 2 / (out1 - out0));
