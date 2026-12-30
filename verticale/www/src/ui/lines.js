/** Plan geometry of runs. Pure functions, shared with tools/ui/bake.mjs. */
import { LESSON_LENGTH, SAFE, escapeLine, slabAt, lessonSlope } from '../modes/courses.js';
import { Path } from '../modes/path.js';

/** The part of a line between two distances, every 12 m. */
const cut = (path, from, to) => { const o = {}, n = Math.max(1, Math.round((to - from) / 12)); return Array.from({ length: n + 1 }, (_, i) => { path.at(from + ((to - from) * i) / n, o); return [o.x, o.z]; }); };
/** Modes that ski only a part of a piste: its name in profiles.json `runs`, else null. */
export const partKey = (sel) => (sel.mode === 'avalanche' && sel.piste ? `avalanche-${sel.piste}` : sel.mode === 'school' ? 'school' : null);
/** Where that part lies: {piste, from, to} in metres along the line of the mode. Needs the relief, hence baked by tools/ui/bake.mjs. */
export function part(map, sel) {
  if (sel.mode === 'school') { const { p, s } = lessonSlope(map); return { piste: p.id, from: s, to: s + LESSON_LENGTH }; }
  const path = escapeLine(map.json, map.json.pistes.find((p) => p.id === sel.piste)); return { piste: sel.piste, from: Math.round(slabAt(map, path)), to: Math.round(path.length - SAFE) };
}
/** The point list of a course or a piste: [x, z, …]. Race lines go through the gates and are rounded by the drawing code. runs: baked parts, see part(). */
export function linePoints(json, sel, runs = null) {
  const r = runs?.[partKey(sel)], own = r && json.pistes.find((k) => k.id === r.piste); if (own) return cut(sel.mode === 'school' ? Path.smooth(own.points, 5) : escapeLine(json, own), r.from, r.to);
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
