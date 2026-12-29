/**
 * Right-triangulated irregular network of a (2^k + 1)^2 height grid: few triangles on smooth ground, many on ridges, no cracks.
 * Used once per mountain for everything beyond the ground the player can reach, so it can afford to be view independent.
 * After "Right-Triangulated Irregular Networks", Evans, Kirkpatrick, Townsend (1997); error pyramid as in Mapbox Martini (ISC).
 */
export function rtin(size, height, tolerance, keep) {
  const tile = size - 1, err = new Float32Array(size * size), h = height, abs = Math.abs;
  // Error of leaving out each vertex, relative to the tolerance there, smallest triangles first; a parent is never below its
  // children. Every vertex halves one axis-aligned edge (one odd coordinate) or the diagonal of a square (two odd coordinates).
  for (let s = 1; s <= tile / 2; s *= 2) {
    const q = s / 2, dy = s * size, d2 = q * size;
    for (let y = 0; y <= tile; y += s) for (let odd = (y / s) & 1, x = odd ? 0 : s; x <= tile; x += 2 * s) {
      const k = y * size + x; let e = abs((odd ? h[k - dy] + h[k + dy] : h[k - s] + h[k + s]) / 2 - h[k]) / tolerance(x, y);
      if (q >= 1) { if (y > 0) { if (x > 0) e = Math.max(e, err[k - d2 - q]); if (x < tile) e = Math.max(e, err[k - d2 + q]); } if (y < tile) { if (x > 0) e = Math.max(e, err[k + d2 - q]); if (x < tile) e = Math.max(e, err[k + d2 + q]); } }
      err[k] = e;
    }
    for (let y = s; y < tile; y += 2 * s) for (let x = s; x < tile; x += 2 * s) {
      const k = y * size + x, same = (((x - s) / (2 * s)) & 1) === (((y - s) / (2 * s)) & 1), m = same ? h[k - dy - s] + h[k + dy + s] : h[k - dy + s] + h[k + dy - s];
      err[k] = Math.max(abs(m / 2 - h[k]) / tolerance(x, y), err[k - s], err[k + s], err[k - dy], err[k + dy]);
    }
  }
  const index = new Uint32Array(size * size), verts = [], tris = [];
  const v = (x, y) => { const k = y * size + x; if (!index[k]) { verts.push(x, y); index[k] = verts.length / 2; } return index[k] - 1; };
  const emit = (ax, ay, bx, by, cx, cy) => {
    const mx = (ax + bx) >> 1, my = (ay + by) >> 1;
    if (Math.abs(ax - cx) + Math.abs(ay - cy) > 1 && err[my * size + mx] > 1) { emit(cx, cy, ax, ay, mx, my); emit(bx, by, cx, cy, mx, my); }
    else if (keep((ax + bx + cx) / 3, (ay + by + cy) / 3)) tris.push(v(ax, ay), v(bx, by), v(cx, cy));
  };
  emit(0, 0, tile, tile, tile, 0); emit(tile, tile, 0, 0, 0, tile);
  return { verts, tris };
}
