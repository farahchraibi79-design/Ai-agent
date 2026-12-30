/** Pure part of world/nature/scatter.js: positions, sorting and culling of thousands of static instances. No three.js, so that workers can plant. */
export const DW = 512;        // width of the instance texture, two texels per instance

/** Growing list of instances, then sorted by cell with a box around each. f: x y z scale yaw variant+tint slope-x slope-z per instance. */
export class Store {
  constructor(capacity, cell = 64) { this.cell = cell; this.n = 0; this.cap = capacity; this.f = new Float32Array(capacity * 8); this.h = new Float32Array(capacity); this.r = new Float32Array(capacity); }
  /** What a worker sends: plain arrays, and the buffers to hand over. */
  pack() { const { cell, n, cap, f, h, r, first, cells, box } = this; return { value: { cell, n, cap, f, h, r, first, cells, box }, transfer: [f.buffer, h.buffer, r.buffer, first.buffer, box.buffer] }; }
  /** tint 0..1; h, r: height and radius of the instance in metres. */
  add(x, y, z, scale, yaw, variant, tint, sx, sz, h, r) {
    if (this.n >= this.cap) return -1; const i = this.n++, f = this.f, o = i * 8; f[o] = x; f[o + 1] = y; f[o + 2] = z; f[o + 3] = scale; f[o + 4] = yaw; f[o + 5] = variant + Math.min(0.996, Math.max(0, tint)); f[o + 6] = sx; f[o + 7] = sz; this.h[i] = h; this.r[i] = r; return i;
  }
  /** Sorts by cell. */
  finish() {
    const { n, f, cell } = this, key = new Int32Array(n), order = new Uint32Array(n); for (let i = 0; i < n; i++) { key[i] = (Math.floor(f[i * 8 + 2] / cell) + 4096) * 8192 + Math.floor(f[i * 8] / cell) + 4096; order[i] = i; }
    order.sort((a, b) => key[a] - key[b]); const rows = Math.max(1, Math.ceil((n * 2) / DW)), g = new Float32Array(rows * DW * 4), H = new Float32Array(n), R = new Float32Array(n), first = [];
    for (let k = 0; k < n; k++) { const i = order[k]; for (let j = 0; j < 8; j++) g[k * 8 + j] = f[i * 8 + j]; H[k] = this.h[i]; R[k] = this.r[i]; if (!k || key[i] !== key[order[k - 1]]) first.push(k); }
    this.f = g; this.h = H; this.r = R; first.push(n); this.first = Uint32Array.from(first); const c = this.cells = first.length - 1; this.box = new Float32Array(c * 7); // centre, half size, bounding radius
    for (let j = 0; j < c; j++) {
      let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9; for (let i = first[j]; i < first[j + 1]; i++) { const o = i * 8, r = R[i]; x0 = Math.min(x0, g[o] - r); x1 = Math.max(x1, g[o] + r); z0 = Math.min(z0, g[o + 2] - r); z1 = Math.max(z1, g[o + 2] + r); y0 = Math.min(y0, g[o + 1] - 1); y1 = Math.max(y1, g[o + 1] + H[i]); }
      const b = this.box, o = j * 7; b[o] = (x0 + x1) / 2; b[o + 1] = (y0 + y1) / 2; b[o + 2] = (z0 + z1) / 2; b[o + 3] = (x1 - x0) / 2; b[o + 4] = (y1 - y0) / 2; b[o + 5] = (z1 - z0) / 2; b[o + 6] = Math.hypot(b[o + 3], b[o + 4], b[o + 5]);
    }
    return this;
  }
  /** Cells that may lie within r metres of a point, kept while the point moves by less than `slack` metres. slot: one memory per view. Returns { n, list }. */
  cellsNear(slot, x, y, z, r, slack = 24) {
    const q = (this.nears ??= [])[slot] ??= { x: 1e9, y: 0, z: 0, r: 0, n: 0, list: new Uint32Array(this.cells) }; if (Math.abs(q.x - x) < slack && Math.abs(q.z - z) < slack && Math.abs(q.y - y) < slack && r <= q.r && r > q.r * 0.6) return q;
    q.x = x; q.y = y; q.z = z; q.r = r * 1.1; q.n = 0; const b = this.box; for (let j = 0, o = 0; j < this.cells; j++, o += 7) { const dx = b[o] - x, dy = b[o + 1] - y, dz = b[o + 2] - z, d = q.r + b[o + 6] + slack * 1.8; if (dx * dx + dy * dy + dz * dz < d * d) q.list[q.n++] = j; } return q;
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
}
