/** What the menus know about the mountains without loading a 3D world: map.json, baked relief and elevation profiles, catalog and career. */
import * as catalog from '../modes/catalog.js';
import { career } from '../modes/career.js';
import { escapes, freeLength } from '../modes/courses.js';
import { storage } from '../core/storage.js';
import { headingOf } from '../core/math.js';
import { int, time as clock } from './format.js';
import { linePoints as line, partKey, resample } from './lines.js';

export { catalog, career };
const url = (p) => new URL(`../../assets/${p}`, import.meta.url).href;
export const still = (id, wide) => url(`ui/still-${id}-${wide ? 'l' : 'p'}.webp`);
export const reliefUrl = (id) => url(`ui/relief-${id}.webp`);
const jsons = new Map(); let profiles = null, outfits = null;

export async function mapJson(id) {
  if (!jsons.has(id)) jsons.set(id, fetch(url(`maps/${id}/map.json`)).then((r) => { if (!r.ok) throw new Error(`map ${id}`); return r.json(); }).catch((e) => { jsons.delete(id); throw e; }));
  return jsons.get(id);
}
let asking = null;
export const loadProfiles = () => (asking ??= fetch(url('ui/profiles.json')).then((r) => (r.ok ? r.json() : {})).catch(() => ({})).then((p) => (profiles = p)));
/** Rectangle covered by the baked relief picture: [x0, z0, width, height] in metres. */
export const reliefArea = (id) => profiles?.[id]?.area ?? null;
/** Viewpoint of the home screen, see panorama.js. */
export const viewOf = (id) => profiles?.[id]?.view ?? null;
/** Metres between the top and the bottom of all the pistes of a mountain. */
export const areaDrop = (id) => profiles?.[id]?.drop ?? null;
/** Points of what is really skied: for an avalanche or the school, only the part of the piste the mode uses. */
export const linePoints = (json, sel) => line(json, sel, profiles?.[json.id]?.runs);
export async function loadOutfits() {
  if (outfits) return outfits; let list = [];
  try { const m = await import('../player/skier/outfits.js'); list = m.OUTFITS ?? m.default ?? []; } catch { /* the skier module has no wardrobe yet */ }
  outfits = list.map((o, i) => ({ ...o, id: String(o.id ?? i), index: i, name: o.name ?? `Tenue ${i + 1}` })); if (outfits.length) career.registerOutfits(list); return outfits;
}

const SPAN = 100;      // m: a slope is felt over a stretch, not over one roll of the ground
const length = (pts) => { let n = 0; for (let i = 1; i < pts.length; i++) n += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return n; };
/** Elevation profile {len: metres skied, drop, top, bottom, mean and steep: slope of the hill in %, h: number[]} : from the loaded mountain when it is the right one, else from the baked file, else null. */
export function profile(json, sel, map) {
  const pts = linePoints(json, sel); if (pts.length < 2) return null; const len = length(pts), c = sel.course && json.courses.find((k) => k.id === sel.course), hill = c?.gates?.length ? length(linePoints({ ...json, courses: [{ ...c, gates: [] }] }, sel)) : len;      // from gate to gate the way is longer than the hill
  let h = null; if (map?.id === json.id) h = resample(pts, 72).map(([x, z]) => map.ground(x, z)); else { const b = profiles?.[json.id], k = partKey(sel), p = b?.lines?.[b.runs?.[k] ? k : sel.course ?? sel.piste]; if (p && Math.abs(p.len - len) < 60) h = p.h; }
  const out = { len: Math.round(len), h, top: null, bottom: null, drop: null, mean: null, steep: null }; if (!h) return out;
  out.top = Math.round(h[0]); out.bottom = Math.round(h[h.length - 1]); out.drop = Math.round(Math.max(...h) - Math.min(...h)); out.mean = Math.round((100 * (h[0] - h[h.length - 1])) / hill); const step = hill / (h.length - 1), k = Math.max(1, Math.round(SPAN / step)); let steep = 0; for (let i = k; i < h.length; i++) steep = Math.max(steep, (h[i - k] - h[i]) / (k * step)); out.steep = Math.round(steep * 100); return out;
}
export const lineHeading = (pts) => headingOf(pts[pts.length - 1][0] - pts[0][0], pts[pts.length - 1][1] - pts[0][1]);

const EASY = { verte: 0, bleue: 1, rouge: 2, noire: 3 };
export const LEVELS = { verte: 'Verte', bleue: 'Bleue', rouge: 'Rouge', noire: 'Noire' };
/** What can be skied in a mode on a mountain: [{key, rec: id of its record in the career, name, course?, piste?, level, gates, medals, park: a snowpark stands on the piste, moguls}]. */
export function entries(json, mode) {
  const level = (id) => json.pistes.find((p) => p.id === id)?.level ?? null, C = (c) => ({ key: c.id, rec: c.id, name: c.name, course: c.id, piste: c.piste, level: level(c.piste), gates: c.gates?.length ?? 0, medals: c.discipline === 'park' && !(c.medals?.gold > c.medals?.bronze) ? catalog.SCORE_MEDALS.park : c.medals ?? null, discipline: c.discipline });
  const of = (...d) => json.courses.filter((c) => d.includes(c.discipline)).map(C), P = (p) => ({ key: p.id, rec: `${mode}-${p.id}`, name: p.name, piste: p.id, level: p.level, gates: 0, medals: mode === 'free' ? catalog.freeMedals(freeLength(json, p)) : null, discipline: 'free', park: json.courses.some((c) => c.discipline === 'park' && c.piste === p.id), moguls: Boolean(p.moguls) }), pistes = () => [...json.pistes].sort((a, b) => (EASY[a.level] ?? 4) - (EASY[b.level] ?? 4));
  switch (mode) {
    case 'sl': case 'gs': case 'dh': return of(mode);
    case 'duel': return of('sl', 'gs', 'dh');
    case 'park': { const l = of('park'); return l.length ? l : pistes().slice(0, 1).map(P); }
    case 'avalanche': return escapes(json).map(P);
    case 'school': { const id = profiles?.[json.id]?.runs?.school?.piste; return [json.pistes.find((p) => p.id === id) ?? pistes()[0]].map((p) => ({ ...P(p), rec: 'school', name: 'École de ski' })); }
    default: return [...pistes().map(P), ...of('free')];
  }
}

/** Last selection, repaired against what exists and what is unlocked. */
export const DEFAULT_SEL = { map: 'chamonix', mode: 'free', course: null, piste: null, time: 'afternoon', weather: 'clear', skis: 'allmountain', outfit: 0, rival: 'facile' };
export function loadSelection() {
  if (storage.get('outfit', null) === 0) storage.set('outfit', null);      // first outfit = race suit in races (screens/garage.js); 0 comes from older saves
  const raw = storage.get('last', null), s = { ...DEFAULT_SEL, ...(raw && typeof raw === 'object' ? raw : null) }, D = DEFAULT_SEL, has = (list, id) => list.some((e) => e.id === id);
  for (const [k, list] of [['map', catalog.MOUNTAINS], ['mode', catalog.MODES], ['skis', catalog.SKI_SETS]]) if (!has(list, s[k]) || !career.isUnlocked(k, s[k])) { s[k] = D[k]; if (k !== 'skis') s.course = s.piste = null; }
  for (const [k, list] of [['time', catalog.TIMES], ['weather', catalog.WEATHERS], ['rival', catalog.RIVALS]]) if (!has(list, s[k])) s[k] = D[k];
  for (const k of ['course', 'piste']) if (typeof s[k] !== 'string') s[k] = null; if (!Number.isInteger(s.outfit) || s.outfit < 0) s.outfit = 0; return s;
}
export const saveSelection = (s) => storage.set('last', s);

/** What keeps a selection from being skied: {name, level, xp: points of experience to go} of its mountain, event or skis, else null. */
export function lockOf(sel) { for (const type of ['map', 'mode', 'skis']) { const l = career.lock(type, sel[type]); if (l) return { ...l, name: career.item(type, sel[type]).name }; } return null; }
/** « S’ouvre au niveau 3, encore 290 points d’expérience ». */
export const lockText = (l) => `S’ouvre au niveau ${l.level}, encore ${int(l.xp)} ${l.xp > 1 ? 'points' : 'point'} d’expérience`;
export const lockToast = (l) => `${l.name} : ouverture au niveau ${l.level}, encore ${int(l.xp)} ${l.xp > 1 ? 'points' : 'point'} d’expérience`;

/**
 * Everything of a mountain that holds or may hold a medal, for the career screen: [{sel: what to select, name, note, medal}]. Races and snowparks always, pistes and
 * avalanches once skied, duels once won. Every medal of the career is in one of these lists, so the totals always match.
 */
export function trophies(json) {
  const out = [], note = (rec, mode) => (rec?.score ? `${int(rec.score)} points` : rec?.time ? clock(rec.time) : catalog.find(catalog.MODES, mode).name);
  for (const mode of ['gs', 'sl', 'dh', 'park', 'free', 'avalanche']) for (const e of entries(json, mode)) {
    const rec = career.record(json.id, e.rec), medal = career.medal(json.id, e.rec); if ((mode === 'free' || mode === 'avalanche') && !rec && !medal) continue;
    out.push({ sel: { map: json.id, mode, course: e.course ?? null, piste: e.piste ?? null, skis: suggestSkis(mode, e.discipline) }, name: mode === 'avalanche' ? `Avalanche, ${e.name}` : e.name, note: note(rec, mode), medal });
  }
  for (const e of entries(json, 'duel')) for (const r of catalog.RIVALS) { const medal = career.medal(json.id, `duel-${r.id}-${e.course}`); if (medal) out.push({ sel: { map: json.id, mode: 'duel', course: e.course, piste: e.piste, rival: r.id, skis: suggestSkis('duel', e.discipline) }, name: `Duel, ${e.name}`, note: `${r.name} battu`, medal }); }
  return out;
}

/** Next sensible run after `sel`. Races and park: the next course of this mountain, all disciplines, that is unlocked and not yet gold. Free skiing: the next piste. */
export async function nextRun(sel) {
  const json = await mapJson(sel.map), id = sel.course ?? sel.piste, run = (mode, e) => ({ ...sel, mode, course: e.course ?? null, piste: e.piste ?? null, skis: mode === sel.mode ? sel.skis : suggestSkis(mode, e.discipline) }); const cup = ['gs', 'sl', 'dh', 'park'];
  if (cup.includes(sel.mode)) {
    const pool = cup.filter((m) => career.isUnlocked('mode', m)).flatMap((m) => entries(json, m).map((e) => [m, e])), i = pool.findIndex(([m, e]) => m === sel.mode && e.key === id);
    for (let k = 1; k < pool.length; k++) { const [m, e] = pool[(i + k) % pool.length]; if (career.medal(sel.map, e.rec) !== 'gold') return run(m, e); } return null;
  }
  const list = entries(json, sel.mode); if (list.length < 2) return null; return run(sel.mode, list[(list.findIndex((e) => e.key === id) + 1) % list.length]);
}
/** Skis that suit a discipline and are unlocked. */
export function suggestSkis(mode, discipline) { const want = catalog.DISCIPLINES[catalog.isRace(mode) ? mode : mode === 'duel' ? discipline : mode === 'park' ? 'park' : 'free']?.skis ?? 'allmountain'; return career.isUnlocked('skis', want) ? want : 'allmountain'; }
