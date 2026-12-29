/** Plan geometry of runs. Pure functions, shared with tools/ui/bake.mjs. */
/** The point list of a course or a piste: [x, z, …]. Race lines go through the gates and are rounded by the drawing code. */
export function linePoints(json, sel) {
  const c = sel.course && json.courses.find((k) => k.id === sel.course); if (c?.gates?.length) return [[c.start[0], c.start[1]], ...c.gates.map((g) => [g.x, g.z]), [c.finish[0], c.finish[1]]];
  const p = json.pistes.find((k) => k.id === (sel.piste ?? c?.piste)) ?? json.pistes[0]; if (!p) return []; if (!c) return p.points.map((q) => [q[0], q[1]]);
  // A course without gates: the stretch of its piste between start and finish.
  const near = (x, z) => p.points.reduce((b, q, i) => { const d = (q[0] - x) ** 2 + (q[1] - z) ** 2; return d < b[1] ? [i, d] : b; }, [0, Infinity])[0], a = near(c.start[0], c.start[1]), b = near(c.finish[0], c.finish[1]);
  return [[c.start[0], c.start[1]], ...p.points.slice(Math.min(a, b) + 1, Math.max(a, b)).map((q) => [q[0], q[1]]), [c.finish[0], c.finish[1]]];
}
/** n points evenly spaced along a polyline. */
export function resample(pts, n) {
  const d = [0]; for (let i = 1; i < pts.length; i++) d.push(d[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); const L = d[d.length - 1], out = []; let j = 1;
  for (let i = 0; i < n; i++) { const t = (L * i) / (n - 1); while (j < pts.length - 1 && d[j] < t) j++; const u = (t - d[j - 1]) / (d[j] - d[j - 1] || 1); out.push([pts[j - 1][0] + (pts[j][0] - pts[j - 1][0]) * u, pts[j - 1][1] + (pts[j][1] - pts[j - 1][1]) * u]); } return out;
}
