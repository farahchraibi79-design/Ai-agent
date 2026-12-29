/** What the menus know about the mountains without loading a 3D world: map.json, baked relief and elevation profiles, catalog and career. */
import * as catalog from '../modes/catalog.js';
import { career } from '../modes/career.js';
import { storage } from '../core/storage.js';
import { headingOf } from '../core/math.js';
import { linePoints, resample } from './lines.js';

export { catalog, career, linePoints };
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
export async function loadOutfits() {
  if (outfits) return outfits; let list = [];
  try { const m = await import('../player/skier/outfits.js'); list = m.OUTFITS ?? m.default ?? []; } catch { /* the skier module has no wardrobe yet */ }
  outfits = list.map((o, i) => ({ ...o, id: String(o.id ?? i), index: i, name: o.name ?? `Tenue ${i + 1}` })); if (outfits.length) career.registerOutfits(list); return outfits;
}

/** Elevation profile {len, drop, top, bottom, h: number[]} : from the loaded mountain when it is the right one, else from the baked file, else null. */
export function profile(json, sel, map) {
  const pts = linePoints(json, sel); if (pts.length < 2) return null; let len = 0; for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  let h = null; if (map?.id === json.id) h = resample(pts, 72).map(([x, z]) => map.ground(x, z)); else { const p = profiles?.[json.id]?.lines?.[sel.course ?? sel.piste]; if (p && Math.abs(p.len - len) < 60) h = p.h; }
  const out = { len: Math.round(len), h, top: null, bottom: null, drop: null, steep: null }; if (!h) return out;
  out.top = Math.round(h[0]); out.bottom = Math.round(h[h.length - 1]); out.drop = Math.round(Math.max(...h) - Math.min(...h)); const step = len / (h.length - 1); let steep = 0; for (let i = 3; i < h.length; i++) steep = Math.max(steep, (h[i - 3] - h[i]) / (3 * step)); out.steep = Math.round(steep * 100); return out;
}
export const lineHeading = (pts) => headingOf(pts[pts.length - 1][0] - pts[0][0], pts[pts.length - 1][1] - pts[0][1]);

const EASY = { verte: 0, bleue: 1, rouge: 2, noire: 3 };
export const LEVELS = { verte: 'Verte', bleue: 'Bleue', rouge: 'Rouge', noire: 'Noire' };
/** What can be skied in a mode on a mountain: [{key, rec: id of its record in the career, name, course?, piste?, level, gates, medals}]. */
export function entries(json, mode) {
  const level = (id) => json.pistes.find((p) => p.id === id)?.level ?? null, C = (c) => ({ key: c.id, rec: c.id, name: c.name, course: c.id, piste: c.piste, level: level(c.piste), gates: c.gates?.length ?? 0, medals: c.discipline === 'park' && !(c.medals?.gold > c.medals?.bronze) ? catalog.SCORE_MEDALS.park : c.medals ?? null, discipline: c.discipline });
  const of = (...d) => json.courses.filter((c) => d.includes(c.discipline)).map(C), pistes = () => [...json.pistes].sort((a, b) => (EASY[a.level] ?? 4) - (EASY[b.level] ?? 4)).map((p) => ({ key: p.id, rec: `${mode === 'free' ? 'free' : mode}-${p.id}`, name: p.name, piste: p.id, level: p.level, gates: 0, medals: null, discipline: 'free' }));
  switch (mode) {
    case 'sl': case 'gs': case 'dh': return of(mode);
    case 'duel': return of('sl', 'gs', 'dh');
    case 'park': { const l = of('park'); return l.length ? l : pistes().slice(0, 1); }
    case 'avalanche': { const l = pistes().reverse(); return l.slice(0, Math.max(1, Math.ceil(l.length / 2))); }
    case 'school': return pistes().slice(0, 1);
    default: return [...pistes(), ...of('free')];
  }
}

/** Last selection, repaired against what exists and what is unlocked. */
export const DEFAULT_SEL = { map: 'chamonix', mode: 'free', course: null, piste: null, time: 'afternoon', weather: 'clear', skis: 'allmountain', outfit: 0, rival: 'facile' };
export function loadSelection() { const s = { ...DEFAULT_SEL, ...storage.get('last', null) }; if (!career.isUnlocked('map', s.map) || !catalog.find(catalog.MOUNTAINS, s.map)) s.map = DEFAULT_SEL.map; if (!career.isUnlocked('mode', s.mode)) s.mode = 'free'; if (!career.isUnlocked('skis', s.skis)) s.skis = 'allmountain'; return s; }
export const saveSelection = (s) => storage.set('last', s);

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
