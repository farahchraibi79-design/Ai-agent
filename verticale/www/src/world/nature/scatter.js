/**
 * Thousands of static instances. Their data live in one float texture; every view of the frame (camera, each shadow cascade) gets
 * its own small index texture, one block of rows per mesh. Lists are rebuilt right before a view is drawn, so any camera works and
 * nothing is allocated per frame. Shader side: SCATTER_PARS, fetchInstance().
 */
import * as THREE from 'three';
import { DW, Store } from './store.js';

const LW = 1024;

export const SCATTER_PARS = /* glsl */`
uniform highp sampler2D uInst; uniform highp usampler2D uList; uniform int uRow;
vec4 iA, iB;   // iA = x y z scale, iB = yaw, variant + tint, slope dy/dx, slope dy/dz
void fetchInstance() {
  int k = int( texelFetch( uList, ivec2( gl_InstanceID & ${LW - 1}, uRow + ( gl_InstanceID >> 10 ) ), 0 ).r ) * 2; ivec2 p = ivec2( k & ${DW - 1}, k >> 9 );
  iA = texelFetch( uInst, p, 0 ); iB = texelFetch( uInst, p + ivec2( 1, 0 ), 0 );
}`;

/** Draw lists of one view. rows[i] = first row of block i, caps[i] = its capacity. */
export class View {
  /** First row of each block. */
  static rows(blocks) { let r = 0; return blocks.map((c) => { const y = r; r += Math.max(1, Math.ceil(c / LW)); return y; }); }
  constructor(blocks) {
    this.rows = View.rows(blocks); this.caps = blocks.map((c) => Math.max(1, Math.ceil(c / LW)) * LW); const r = this.caps.reduce((a, c) => a + c / LW, 0);
    this.data = new Uint16Array(LW * r); this.count = new Int32Array(blocks.length); this.start = Int32Array.from(this.rows, (y) => y * LW);
    const t = this.texture = new THREE.DataTexture(this.data, LW, r, THREE.RedIntegerFormat, THREE.UnsignedShortType); t.internalFormat = 'R16UI'; t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.unpackAlignment = 2;
    this.key = new Float64Array(16);
  }
  /** True when the view matrix changed since the last call. */
  moved(m) { let d = false; const e = m.elements, k = this.key; for (let i = 0; i < 16; i++) if (k[i] !== e[i]) { k[i] = e[i]; d = true; } return d; }
  reset() { this.count.fill(0); }
  push(b, i) { const n = this.count[b]; if (n < this.caps[b]) { this.data[this.start[b] + n] = i; this.count[b] = n + 1; } }
  /** Instances i0..i1 (excluded) at once. */
  run(b, i0, i1) { const n = this.count[b], k = Math.min(i1 - i0, this.caps[b] - n); if (k <= 0) return; const d = this.data, o = this.start[b] + n; for (let q = 0; q < k; q++) d[o + q] = i0 + q; this.count[b] = n + k; }
  dispose() { this.texture.dispose(); }
}

export class Scatter extends Store {
  /** From the arrays of Store.pack(). */
  static from(data) { return Object.assign(new Scatter(0, data.cell), data).upload(); }
  finish() { super.finish(); return this.upload(); }
  upload() { const t = this.texture = new THREE.DataTexture(this.f, DW, this.f.length / (DW * 4), THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; return this; }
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
