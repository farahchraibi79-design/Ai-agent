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

/** Where one piste runs into another: within `dist` metres of its line, with more than `room` metres left below. */
const JOIN = { dist: 45, room: 260 };
/** The piste that carries on from the point (x, z), or null. list: [{p: piste, path: Path}]. */
export function joined(list, from, x, z) { let best = null, room = JOIN.room; for (const o of list) { if (o.p === from) continue; const h = o.path.project(x, z), left = o.path.length - h.s; if (h.dist < JOIN.dist && left > room) { room = left; best = o; } } return best && { p: best.p, left: room }; }
/** Metres of a free descent from the top of a piste to the end of the last one it runs into. Its medals are marked on them (freeMedals), in the menus and in the run. */
export function freeLength(json, piste) {
  const list = json.pistes.map((p) => ({ p, path: new Path(p.points) })), seen = new Set(); let p = piste, total = list.find((o) => o.p === piste)?.path.length ?? 0;
  while (p && !seen.has(p)) { seen.add(p); const [x, z] = p.points.at(-1), n = joined(list.filter((o) => !seen.has(o.p)), p, x, z); if (!n) break; total += n.left; p = n.p; } return total;
}

// ---- avalanche: which pistes, and which part of them ----
const REACH = 2500, SHORT = 1300, RUN = 1500, LEAST = 900;      // m: longest escape, what must be left below the slab, length asked of the chained pistes, shortest line worth an escape
/** Line of an escape: the piste and those it joins, smoothed. Shared by the mode and by the baked menu data. */
export const escapeLine = (json, piste) => Path.smooth(chainPistes(json, piste, RUN), 5);
/** Pistes that suit an avalanche, hardest first: steep enough for a slab, long enough for a race against it, no snowpark and no moguls in the way. */
export function escapes(json) {
  const parks = new Set((json.courses ?? []).filter((c) => c.discipline === 'park').map((c) => c.piste)), rank = { noire: 0, rouge: 1 };
  return json.pistes.filter((p) => p.level in rank && !parks.has(p.id) && !p.moguls && new Path(chainPistes(json, p, RUN)).length >= LEAST).sort((a, b) => rank[a.level] - rank[b.level]);
}
/** Metres along the line where the slab breaks and the skier waits: the steepest slope around the start, with a fair distance left to the valley. */
export function slabAt(map, path) {
  const L = path.length, a = {}, b = {}, from = Math.max(100, L - REACH), to = Math.max(from, L - SHORT); let best = from, bv = -1;
  for (let s = from; s <= to; s += 25) { path.at(s - 90, a); path.at(s + 60, b); const drop = map.height(a.x, a.z) - map.height(b.x, b.z); if (drop > bv) { bv = drop; best = s; } } return best;
}
/** The skier is safe this many metres before the end of the line. */
export const SAFE = 14;

/** Ski school: the gentlest 700 m of the whole mountain, on the whole and at the steepest, {p: piste, s: metres from its top}. A blue piste goes first. */
export const LESSON_LENGTH = 700;
export function lessonSlope(map) {
  let best = null; for (const p of map.json.pistes) {
    const P = Path.smooth(p.points, 10), a = {}, y = (s) => { P.at(Math.min(P.length - 1, s), a); return map.height(a.x, a.z); };
    for (let s = 10; s < Math.max(11, P.length - LESSON_LENGTH); s += 60) {
      let steep = 0; for (let k = 0; k < LESSON_LENGTH; k += 50) steep = Math.max(steep, (y(s + k) - y(s + k + 50)) / 50); const mean = (y(s) - y(s + LESSON_LENGTH)) / LESSON_LENGTH;
      const cost = mean + steep / 2 + (mean < 0.1 ? 1 : 0) + ({ verte: 0, bleue: 0, rouge: 0.1, noire: 0.3 }[p.level] ?? 0.1); if (!best || cost < best.cost - 1e-6) best = { cost, p, s };
    }
  } return best;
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
