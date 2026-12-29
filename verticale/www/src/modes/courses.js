/** Picks a course for a mode, or sets one on a piste when the mountain has none for that discipline. Pure logic. */
import { DISCIPLINES } from './catalog.js';
import { Path } from './path.js';

const SPEC = { sl: { gap: 11, off: 2.6, width: 4.5, count: 52, medal: 9.2 }, gs: { gap: 26, off: 5.5, width: 6, count: 44, medal: 16.5 }, dh: { gap: 75, off: 9, width: 9, count: 40, medal: 24 } };
const DEG = 180 / Math.PI;

export function pickCourse(json, { course, discipline, piste } = {}) {
  const list = json.courses ?? []; let c = course && list.find((e) => e.id === course); if (c) return c;
  if (discipline) { c = list.find((e) => e.discipline === discipline && (!piste || e.piste === piste)) ?? list.find((e) => e.discipline === discipline); if (c) return c; return SPEC[discipline] && json.pistes?.length ? layCourse(json, discipline, piste) : null; }
  return list.find((e) => DISCIPLINES[e.discipline]?.gate) ?? list[0] ?? null;
}

/** Alternating gates along a piste. */
export function layCourse(json, discipline, pisteId) {
  const spec = SPEC[discipline], order = { sl: ['rouge', 'noire', 'bleue'], gs: ['rouge', 'noire', 'bleue'], dh: ['noire', 'rouge'] }[discipline];
  const piste = json.pistes.find((p) => p.id === pisteId) ?? order.map((l) => json.pistes.find((p) => p.level === l)).find(Boolean) ?? json.pistes[0], path = Path.smooth(piste.points, 6), o = {}, gates = [];
  const start = 18, room = path.length - start - 70, n = Math.max(6, Math.min(spec.count, Math.floor(room / spec.gap)));
  for (let i = 0; i < n; i++) { path.at(start + spec.gap * (i + 1), o); const side = i % 2 ? 1 : -1, d = side * Math.min(spec.off, o.width * 0.28), rx = Math.cos(o.heading), rz = Math.sin(o.heading); gates.push({ x: +(o.x + rx * d).toFixed(2), z: +(o.z + rz * d).toFixed(2), heading: +(o.heading * DEG).toFixed(1), width: spec.width, color: i % 2 ? 'bleu' : 'rouge', turn: -side }); }
  const at = (s) => { path.at(s, o); return [+o.x.toFixed(2), +o.z.toFixed(2), +(o.heading * DEG).toFixed(1)]; }, end = start + spec.gap * n + Math.max(20, spec.gap), len = end - start, best = len / spec.medal;
  return { id: `${discipline}-${piste.id}`, name: `${DISCIPLINES[discipline].name} ${piste.name}`, discipline, piste: piste.id, start: at(start - 4), finish: at(end), gates, medals: { gold: Math.round(best), silver: Math.round(best * 1.14), bronze: Math.round(best * 1.32) }, generated: true };
}

/** Points of a piste, carried on through the pistes it joins at the bottom until `length` metres are reached or the valley ends it. */
export function chainPistes(json, piste, length = Infinity) {
  let pts = [...piste.points], total = new Path(pts).length; const used = new Set([piste.id]);
  while (total < length) {
    const [x, z] = pts.at(-1); let best = null, room = 200;
    for (const p of json.pistes) { if (used.has(p.id)) continue; const P = new Path(p.points), h = P.project(x, z), left = P.length - h.s; if (h.dist < 60 && left > room) { room = left; best = { p, s: h.s, P }; } }
    if (!best) break; used.add(best.p.id); const from = best.s + 45, tail = best.p.points.filter((_, i) => best.P.s[i] > from); if (tail.length < 3) break; pts = [...pts, ...tail]; total = new Path(pts).length;   // 45 m to blend one into the other
  }
  return pts;
}
