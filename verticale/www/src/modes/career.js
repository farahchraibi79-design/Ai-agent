/**
 * Career profile: XP, levels, medals, records, challenges, unlocks. The only module that writes the save.
 * `new Career(store)` takes any {get, set}; the game uses the `career` singleton on core/storage.js.
 */
import { storage } from '../core/storage.js';
import { MODES, MOUNTAINS, SKI_SETS, DISCIPLINES, LEVEL_TITLES, LESSON_IDS } from './catalog.js';
import { CHALLENGES, challenge } from './challenges.js';

export const SAVE_VERSION = 3;
const KEY = 'career', RANK = { bronze: 1, silver: 2, gold: 3 }, MEDAL_XP = { bronze: 120, silver: 200, gold: 320 };
/** Total XP needed to reach level n (level 1 = 0). */
export const xpFor = (n) => 160 * (n - 1) + 65 * (n - 1) * (n - 2);
export const levelOf = (xp) => { let n = 1; while (n < 50 && xp >= xpFor(n + 1)) n++; return n; };
export const betterMedal = (a, b) => ((RANK[b] ?? 0) > (RANK[a] ?? 0) ? b : a ?? null);
/** medals: seconds (lower wins) or points when scored. */
export function medalFor(value, medals, scored = false) {
  if (!medals || !Number.isFinite(value)) return null; if (!scored) value = Math.floor(value * 100 + 1e-6) / 100;      // as it is shown: 1:37.70 on the board earns the gold of 1:37.70
  for (const m of ['gold', 'silver', 'bronze']) if (medals[m] !== undefined && (scored ? value >= medals[m] : value <= medals[m])) return m; return null;
}

const blank = () => ({ v: SAVE_VERSION, xp: 0, level: 1, medals: {}, records: {}, totals: { runs: 0, distance: 0, drop: 0, topSpeed: 0, airTime: 0, crashes: 0, tricks: 0, time: 0, gates: 0 }, unlocked: [], challenges: [], done: {}, lessons: [], created: today() });
/** Seconds to the millisecond, cut like the times on the screen (ui/format.js): a record rounded up would read one hundredth slower than the result it comes from. */
const cut = (t) => Math.floor(t * 1000 + 1e-6) / 1000;
const today = () => new Date().toISOString().slice(0, 10);
const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : d);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

/** Upgrades and repairs whatever was stored: old versions, missing fields, hand-edited or truncated data. */
export function migrate(raw) {
  const p = blank(), r = obj(raw); if (!Object.keys(r).length) return p; const v = num(r.v, 1);
  p.xp = num(r.xp); p.level = levelOf(p.xp); p.lessons = Array.isArray(r.lessons) ? LESSON_IDS.filter((l) => r.lessons.includes(l)) : LESSON_IDS.slice(0, num(r.lessons)); /* once a count, passed in order */ if (typeof r.created === 'string') p.created = r.created;
  for (const k of Object.keys(p.totals)) p.totals[k] = num(obj(r.totals)[k]);
  for (const [k, m] of Object.entries(obj(r.medals))) if (RANK[m]) p.medals[k] = m;
  for (const [k, rec] of Object.entries(obj(r.records))) {
    const e = typeof rec === 'number' ? { time: rec } : obj(rec), out = { date: typeof e.date === 'string' ? e.date : today() }; // v1 stored plain times
    if (num(e.time) > 0) out.time = e.time; if (num(e.score) > 0) out.score = e.score; if (Array.isArray(e.splits)) out.splits = e.splits.map(Number).filter(Number.isFinite); if (typeof e.ghostKey === 'string') out.ghostKey = e.ghostKey;
    if (out.time || out.score) p.records[k] = out;
  }
  if (Array.isArray(r.unlocked)) p.unlocked = [...new Set(r.unlocked.map((u) => (typeof u === 'string' ? (v < 2 && !u.includes(':') ? `map:${u}` : u) : '')).filter(Boolean))]; // v1: mountains only, without a prefix
  for (const [k, n] of Object.entries(obj(r.done))) if (challenge(k)) p.done[k] = num(n);
  if (Array.isArray(r.challenges)) for (const c of r.challenges) { const d = challenge(obj(c).id); if (d && !p.challenges.some((e) => e.id === d.id)) p.challenges.push(make(d, p.done[d.id] ?? 0, num(c.progress))); }
  return p;
}
function make(def, stage, progress = 0) { const goal = def.goals[Math.min(stage, def.goals.length - 1)]; return { id: def.id, text: def.text(goal), progress: Math.min(progress, goal), goal, done: false, xp: Math.round(def.xp * (1 + 0.35 * stage)) }; }

export class Career {
  constructor(store = storage) { this.store = store; this.outfits = []; this.load(); }
  load() { this.profile = migrate(this.store.get(KEY, null)); this.#fill(); this.#unlock(); }
  save() { this.store.set(KEY, this.profile); }
  reset() { this.profile = blank(); this.#fill(); this.#unlock(); this.save(); }
  /** Outfits belong to the skier model; the game registers them so that they can be unlocked: [{id, name, unlock}]. */
  registerOutfits(list) { this.outfits = (list ?? []).map((o, i) => ({ id: String(o.id ?? i), name: o.name ?? `Tenue ${i + 1}`, unlock: o.unlock === undefined ? (i < 3 ? null : { level: i }) : o.unlock })); this.#unlock(); }

  get level() { return this.profile.level; }
  get title() { return LEVEL_TITLES[Math.min(LEVEL_TITLES.length, this.level) - 1]; }
  get progress() { const p = this.profile, a = xpFor(p.level), b = xpFor(p.level + 1); return Math.min(1, Math.max(0, (p.xp - a) / (b - a))); }
  get xpToNext() { return Math.max(0, xpFor(this.level + 1) - this.profile.xp); }
  get challenges() { return this.profile.challenges; }
  record(map, course) { return this.profile.records[`${map}/${course}`] ?? null; }
  medal(map, course) { return this.profile.medals[`${map}/${course}`] ?? null; }
  medalCount() { const n = { gold: 0, silver: 0, bronze: 0 }; for (const m of Object.values(this.profile.medals)) n[m]++; return n; }

  #items() { return [['map', MOUNTAINS], ['skis', SKI_SETS], ['mode', MODES], ['outfit', this.outfits]]; }
  item(type, id) { return this.#items().find((e) => e[0] === type)?.[1].find((e) => e.id === String(id)) ?? null; }
  isUnlocked(type, id) { const it = this.item(type, id); if (!it) return true; return !it.unlock || this.level >= (it.unlock.level ?? 1) || this.profile.unlocked.includes(`${type}:${it.id}`); }
  unlockText(item) { return item?.unlock?.level ? `Niveau ${item.unlock.level}` : ''; }
  /** What still stands between the player and an item: {level, xp: points of experience to go}, or null when it is open. */
  lock(type, id) { const it = this.item(type, id); return !it || this.isUnlocked(type, id) ? null : { level: it.unlock.level, xp: Math.max(1, xpFor(it.unlock.level) - this.profile.xp) }; }
  /** Exercises of the ski school already passed (ids of catalog.js LESSON_IDS). Saved the moment one is. */
  get lessons() { return this.profile.lessons; }
  learn(id) { const l = this.profile.lessons; if (LESSON_IDS.includes(id) && !l.includes(id)) { this.profile.lessons = LESSON_IDS.filter((k) => k === id || l.includes(k)); this.save(); } }
  #unlock() { // returns what has just opened
    const fresh = [], p = this.profile;
    for (const [type, list] of this.#items()) for (const it of list) { const k = `${type}:${it.id}`; if (it.unlock && p.level >= (it.unlock.level ?? 1) && !p.unlocked.includes(k)) { p.unlocked.push(k); fresh.push({ type, id: it.id, name: it.name }); } }
    return fresh;
  }
  #fill() { // always three active challenges, the least advanced families first, never one that is active or needs a locked mode
    const p = this.profile, need = { escape: 'avalanche', duel: 'duel' };
    while (p.challenges.length < 3) {
      const c = CHALLENGES.filter((d) => !p.challenges.some((e) => e.id === d.id) && (!need[d.id] || this.isUnlocked('mode', need[d.id]))).sort((a, b) => (p.done[a.id] ?? 0) - (p.done[b.id] ?? 0))[0];
      if (!c) break; p.challenges.push(make(c, p.done[c.id] ?? 0));
    }
  }

  /** Books a finished run. Returns the reward shown by the results screen. */
  finish(r) {
    const p = this.profile, t = p.totals, key = r.key ?? `${r.map}/${r.course ?? r.mode}`, xpParts = [], add = (label, xp) => { xp = Math.round(xp); if (xp > 0) xpParts.push({ label, xp }); };
    if (r.counts === false) return { xp: 0, xpParts, level: p.level, levelUp: false, progress: this.progress, unlocked: [], newRecord: false, medal: null, medalUp: false, challengesDone: [] };
    t.runs++; t.distance += num(r.distance); t.drop += num(r.drop); t.topSpeed = Math.max(t.topSpeed, num(r.topSpeed)); t.airTime += num(r.airTime); t.crashes += num(r.crashes); t.tricks += r.tricks?.length ?? 0; t.time += num(r.time); t.gates += num(r.passed);
    add('Descente', Math.min(110, num(r.distance) / 22)); if (!r.dnf && r.race) add('Arrivée', 30); if (r.race && !r.dnf && r.missed === 0) add('Sans-faute', 40);
    if (r.scored) add('Style', Math.min(220, num(r.score) / 45)); if (r.mode === 'avalanche') add('Survie', Math.min(160, num(r.time) * 1.6)); if (r.mode === 'school') add('Leçon', num(r.lesson?.now ?? r.lesson?.done) * 30); if (r.rivalXp) add('Duel gagné', r.rivalXp);
    const old = p.records[key], value = r.scored ? num(r.score) : num(r.total ?? r.time), best = old && (r.scored ? old.score : old.time); let newRecord = false, medalUp = false;
    if (r.ranked !== false && !r.dnf && value > 0 && (!best || (r.scored ? value > best : value < best))) {
      newRecord = true; const e = { date: today() }; if (r.scored) e.score = Math.round(value); else { e.time = cut(value); if (r.splits?.length) e.splits = r.splits.map((s) => cut(s.time)); } if (r.ghostKey) e.ghostKey = r.ghostKey; p.records[key] = e;
      if (best) add('Record battu', 80);
    }
    if (r.medal && !r.dnf && r.ranked !== false) { const had = p.medals[key] ?? null, now = betterMedal(had, r.medal); medalUp = now !== had; if (medalUp) { p.medals[key] = now; add(`Médaille ${{ gold: 'd’or', silver: 'd’argent', bronze: 'de bronze' }[r.medal]}`, MEDAL_XP[r.medal] - (had ? MEDAL_XP[had] : 0)); } else add('Médaille confirmée', MEDAL_XP[r.medal] * 0.2); }
    const challengesDone = [];
    for (const c of p.challenges) { const d = challenge(c.id), m = num(d?.measure(r)); c.progress = Math.min(c.goal, d?.mode === 'sum' ? c.progress + m : Math.max(c.progress, m)); if (c.progress >= c.goal) { c.done = true; p.done[c.id] = (p.done[c.id] ?? 0) + 1; challengesDone.push({ text: c.text, xp: c.xp }); add('Défi réussi', c.xp); } }
    p.challenges = p.challenges.filter((c) => !c.done);
    const xp = xpParts.reduce((n, e) => n + e.xp, 0), before = p.level; p.xp += xp; p.level = levelOf(p.xp); const unlocked = this.#unlock(); this.#fill(); this.save();
    return { xp, xpParts, level: p.level, levelUp: p.level > before, progress: this.progress, title: this.title, unlocked, newRecord, medal: r.dnf ? null : r.medal ?? null, medalUp, challengesDone };
  }
}
export const career = new Career();
export { DISCIPLINES };
