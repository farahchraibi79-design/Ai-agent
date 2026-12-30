/**
 * Continuous distance-dependent LOD (Strugar 2010) over the ground the player can reach: a quadtree of 16 x 16 cell blocks,
 * all drawn as instances of one grid. Blocks of cell size s cover Chebyshev distances up to range * s around the centre; the
 * vertex shader slides odd vertices onto their even neighbours over the end of that range, so levels meet without cracks or pops.
 */
import * as THREE from 'three';

export const CELLS = 16;
const MAX = 2600;

export function blockGeometry(max = MAX) {
  const g = new THREE.InstancedBufferGeometry(), n = CELLS + 1, P = new Float32Array(n * n * 3), Nm = new Int8Array(n * n * 3), I = new Uint16Array(CELLS * CELLS * 6);
  for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++, k += 3) { P[k] = i; P[k + 2] = j; Nm[k + 1] = 127; }
  for (let j = 0, k = 0; j < CELLS; j++) for (let i = 0; i < CELLS; i++) { const a = j * n + i; I[k++] = a; I[k++] = a + n; I[k++] = a + 1; I[k++] = a + 1; I[k++] = a + n; I[k++] = a + n + 1; }
  g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(Nm, 3, true)); g.setIndex(new THREE.BufferAttribute(I, 1));
  const a = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aBlock', a); g.instanceCount = 0;
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6); return g;
}

export class Lod {
  /** rect: covered rectangle; origin: lattice origin; bounds(x0, z0, size, out) -> [min, max] height; min/max cell size. */
  constructor({ rect, origin, bounds, finest, coarsest, range }) {
    Object.assign(this, { rect, origin, bounds, finest, coarsest, range }); this.lohi = [0, 0];
    this.planes = new Float32Array(20); this.m = new THREE.Matrix4(); this.f = new THREE.Frustum(); this.cx = 0; this.cz = 0; this.count = 0;
  }
  setFrustum(camera) {
    this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); this.f.setFromProjectionMatrix(this.m, camera.coordinateSystem, camera.reversedDepth);
    for (let i = 0; i < 5; i++) { const p = this.f.planes[i === 4 ? 5 : i], o = i * 4; this.planes[o] = p.normal.x; this.planes[o + 1] = p.normal.y; this.planes[o + 2] = p.normal.z; this.planes[o + 3] = p.constant; }
  }
  /** Writes the visible blocks around (x, z) into `attr`; reach limits the distance (shadow casters). Returns the count. */
  select(x, z, attr, { cull = true, reach = Infinity } = {}) {
    this.cx = x; this.cz = z; this.out = attr.array; this.max = attr.array.length / 3; this.n = 0; this.cull = cull; this.reach = reach;
    const S = this.coarsest * CELLS, x0 = this.rect[0], z0 = this.rect[1], x1 = this.rect[2], z1 = this.rect[3], ox = this.origin[0], oz = this.origin[1];
    for (let j = Math.floor((z0 - oz) / S); oz + j * S < z1; j++) for (let i = Math.floor((x0 - ox) / S); ox + i * S < x1; i++) this.#node(ox + i * S, oz + j * S, this.coarsest, cull);
    attr.clearUpdateRanges(); attr.addUpdateRange(0, this.n * 3); attr.needsUpdate = true; this.count = this.n; return this.n;
  }
  #node(x, z, s, test) {
    const S = s * CELLS, r = this.rect; if (x >= r[2] || z >= r[3] || x + S <= r[0] || z + S <= r[1]) return;
    const dx = Math.max(x - this.cx, this.cx - x - S, 0), dz = Math.max(z - this.cz, this.cz - z - S, 0), d = Math.max(dx, dz); if (d > this.reach) return;
    if (test) {
      const q = this.bounds(x, z, S, this.lohi), lo = q[0], hi = q[1], p = this.planes; let inside = true;
      for (let i = 0; i < 20; i += 4) {
        const a = p[i], b = p[i + 1], c = p[i + 2], w = p[i + 3];
        if (a * (a > 0 ? x + S : x) + b * (b > 0 ? hi : lo) + c * (c > 0 ? z + S : z) + w < 0) return;
        if (a * (a > 0 ? x : x + S) + b * (b > 0 ? lo : hi) + c * (c > 0 ? z : z + S) + w < 0) inside = false;
      }
      test = !inside;
    }
    if (s > this.finest && d < this.range * s * 0.5) { const h = S / 2, q = s / 2; this.#node(x, z, q, test); this.#node(x + h, z, q, test); this.#node(x, z + h, q, test); this.#node(x + h, z + h, q, test); return; }
    if (this.n >= this.max) return; const k = this.n++ * 3; this.out[k] = x; this.out[k + 1] = z; this.out[k + 2] = s;
  }
}

/** Vertex shader side. uClip = centre x, centre z, morph start, 1 / morph width (in cells). */
export const LOD_VERTEX = /* glsl */`
attribute vec3 aBlock; uniform vec4 uClip; uniform vec4 uRect;
vec2 lodPosition( vec2 cell ) {
  vec2 p = aBlock.xy + cell * aBlock.z, d = abs( p - uClip.xy );
  float a = clamp( ( max( d.x, d.y ) / aBlock.z - uClip.z ) * uClip.w, 0.0, 1.0 );
  return clamp( p - mod( cell, 2.0 ) * a * aBlock.z, uRect.xy, uRect.zw );
}`;
