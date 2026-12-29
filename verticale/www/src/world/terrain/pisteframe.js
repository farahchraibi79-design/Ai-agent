/**
 * Curvilinear frame of the pistes: for any point, distance along (s) and across (v, + = right of travel) the nearest centreline.
 * Groomer passes, corduroy, mogul rows and ruts are all laid out in this frame, so they follow the run like the real ones.
 * Pure JS (used by the loading worker, the terrain worker and Node).
 */
const CELL = 16;

/** pistes: map.json entries. Returns { nearest(x, z, out) -> bool, lines } ; reach in metres. */
export function pisteFrame(pistes, reach = 90) {
  const seg = [], lines = []; let offset = 0;
  for (const p of pistes ?? []) {
    const pts = smooth(p.points); if (pts.length < 2) continue;
    const line = { id: p.id, start: seg.length, s0: offset }; let s = offset;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz);
      if (l < 1e-3) continue;
      seg.push({ x: a[0], z: a[1], dx: dx / l, dz: dz / l, l, s, w: a[2] }); s += l;
    }
    line.end = seg.length; line.length = s - offset; lines.push(line); offset = s + 1000;
  }
  // Segments bucketed by cell; a query looks at growing squares of cells.
  const hash = new Map(), key = (i, j) => i * 73856093 ^ j * 19349663;
  seg.forEach((g, n) => { const i = Math.floor((g.x + g.dx * g.l / 2) / CELL), j = Math.floor((g.z + g.dz * g.l / 2) / CELL), k = key(i, j); (hash.get(k) ?? hash.set(k, []).get(k)).push(n); });
  const maxRing = Math.ceil(reach / CELL);
  function nearest(x, z, out) {
    const ci = Math.floor(x / CELL), cj = Math.floor(z / CELL); let best = reach * reach, bn = -1, bt = 0;
    for (let r = 0; r <= maxRing; r++) {
      if (bn >= 0 && (r - 1) * CELL > Math.sqrt(best) + 3) break;
      for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) {
        if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r) continue;
        const a = hash.get(key(i, j)); if (!a) continue;
        for (const n of a) {
          const g = seg[n], px = x - g.x, pz = z - g.z; let t = px * g.dx + pz * g.dz; t = t < 0 ? 0 : t > g.l ? g.l : t;
          const ex = px - g.dx * t, ez = pz - g.dz * t, d = ex * ex + ez * ez; if (d < best) { best = d; bn = n; bt = t; }
        }
      }
    }
    if (bn < 0) return false;
    const g = seg[bn], px = x - g.x, pz = z - g.z, side = -px * g.dz + pz * g.dx;
    out.s = g.s + bt; out.v = (side < 0 ? -1 : 1) * Math.sqrt(best); out.dx = g.dx; out.dz = g.dz; out.width = g.w; out.n = bn; return true;
  }
  return { nearest, lines, seg };
}

/** Catmull-Rom through the control points, about 4 m between samples. */
export function smooth(P, step = 4) {
  const n = P.length, out = [], at = (i) => P[i < 0 ? 0 : i >= n ? n - 1 : i];
  for (let i = 0; i < n - 1; i++) {
    const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2), m = Math.max(1, Math.round(Math.hypot(c[0] - b[0], c[1] - b[1]) / step));
    for (let k = 0; k < m; k++) { const t = k / m, t2 = t * t, t3 = t2 * t;
      out.push([0, 1, 2].map((q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t2 + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t3))); }
  }
  if (n) out.push([...P[n - 1]]); return out;
}
