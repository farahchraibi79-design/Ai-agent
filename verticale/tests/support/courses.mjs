// Regulation-like courses on synthetic slopes (heading 180, falling towards +z).
import { slope } from './slope.mjs';
/** n gates, spacing m along the hill, offset m between successive turning poles across it, width of the opening (outside of the turning pole). */
export function course(discipline, { n, spacing, offset, width, start = 30, vary = 0 }) {
  const gates = [], L = start + n * spacing; let z = start;
  for (let i = 0; i < n; i++) { const d = i % 2 ? 1 : -1, off = offset * (1 + vary * Math.sin(i * 2.1)); gates.push({ x: d * (off / 2 + width / 2), z, heading: 180, width, color: i % 2 ? 'bleu' : 'rouge', turn: d }); z += spacing * (1 + vary * Math.sin(i * 1.3)); }
  return { id: `${discipline}-test`, name: discipline, discipline, piste: 'p', start: [0, 0, 180], finish: [0, L + 30, 180], gates, medals: {} };
}
/** Same, set like tools/geo/courses.py: wide offsets, hairpins and a flush. */
export function setCourse() {
  const gates = [], combos = { 9: 2, 17: 0, 24: 3, 33: 2 }; let z = 34, turn = 1; const add = (off, width, skew) => { const h = 180 + skew, a = h * Math.PI / 180, px = -off; gates.push({ x: px - Math.cos(a) * turn * width / 2, z: z - Math.sin(a) * turn * width / 2, heading: h, width, color: gates.length % 2 ? 'bleu' : 'rouge', turn }); };
  for (let i = 0; i < 42; i++) { const n = combos[i]; if (n) { for (let k = 0; k < n; k++) { add(-turn * 1.0, 5, -turn * 24); turn = -turn; z += 6.6; } z += 4.6; } else { add(-turn * (n === 0 ? 2.8 : 2.3 + 0.25 * Math.sin(i * 2.3)), 5, 0); turn = -turn; z += n === 0 ? 14 : 10.8 + 1.4 * Math.sin(i * 1.7); } }
  return { id: 'sl-set', name: 'sl', discipline: 'sl', piste: 'p', start: [0, 0, 180], finish: [0, z + 16, 180], gates, medals: {} };
}
export function testMap(c, grade, opts = {}) {
  const pts = []; for (let z = -20; z < c.finish[1] + 200; z += 20) pts.push([0, z, 60]);
  const m = slope(grade, opts); m.json = { pistes: [{ id: 'p', name: 'test', level: 'rouge', points: pts }], courses: [c], trees: { count: 0 } }; return m;
}
export const COURSES = {
  slset: { grade: 0.34, course: setCourse() },
  sl: { grade: 0.36, course: course('sl', { n: 45, spacing: 10, offset: 3.2, width: 4.5, vary: 0.12 }) },
  gs: { grade: 0.32, course: course('gs', { n: 40, spacing: 26, offset: 6.5, width: 7, vary: 0.12 }) },
  gswide: { grade: 0.34, course: course('gs', { n: 40, spacing: 27, offset: 8.6, width: 6.5, vary: 0.1 }) },
  dh: { grade: 0.34, course: course('dh', { n: 18, spacing: 130, offset: 42, width: 12, vary: 0.15, start: 120 }) },
};
