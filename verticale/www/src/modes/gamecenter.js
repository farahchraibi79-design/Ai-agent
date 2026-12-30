/**
 * What the game tells Game Center, and under which identifiers. docs/IOS.md lists them all for App Store Connect (`node tools/gamecenter.mjs` prints the tables,
 * tests/gamecenter.test.mjs compares). Nothing here runs in a browser. Identifiers are permanent at Apple: never rename one that has shipped.
 */
import { MOUNTAINS, LESSON_IDS } from './catalog.js';
import { escapes } from './courses.js';

/** Leaderboard of a result or a record key « chamonix/free-nants » -> « chamonix.free_nants » (letters, digits, points and underscores only). */
export const boardId = (key) => key.replace('/', '.').replace(/-/g, '_');
/** Duels are a matter between two people: no board. */
const ranked = (r) => r.newRecord && r.ranked !== false && !/\/(duel|school)/.test(r.key);
/** Every board of a mountain: [{id, name, time: true = hundredths of a second, lowest first; false = points, highest first}]. */
export function boards(json) {
  const race = json.courses.map((c) => ({ id: boardId(`${json.id}/${c.id}`), name: c.name, time: c.gates.length > 0 })), piste = (kind, list, name) => list.map((p) => ({ id: boardId(`${json.id}/${kind}-${p.id}`), name: `${name}, ${p.name}`, time: false }));
  return [...race, ...piste('free', json.pistes, 'Descente libre'), ...piste('avalanche', escapes(json), 'Avalanche')];
}

const share = (v, goal) => Math.min(100, Math.floor((100 * (v ?? 0)) / goal)), medals = (p, re) => Object.entries(p.medals).filter(([k]) => re.test(k)).map(([, m]) => m);
/** Milestones of the career. percent(profile) 0..100; points: what App Store Connect may give (1000 in all at most, 100 each). */
export const ACHIEVEMENTS = [
  { id: 'verticale.premiere_descente', name: 'Première descente', text: 'Finir une descente', points: 10, percent: (p) => share(p.totals.runs, 1) },
  { id: 'verticale.ecole', name: 'Élève appliqué', text: 'Réussir les cinq exercices de l’école de ski', points: 20, percent: (p) => share(p.lessons.length, LESSON_IDS.length) },
  { id: 'verticale.cent_kmh', name: 'Cent à l’heure', text: 'Dépasser 100 km/h', points: 30, percent: (p) => share(p.totals.topSpeed, 100) },
  { id: 'verticale.premier_or', name: 'Premier or', text: 'Gagner une médaille d’or en course', points: 50, percent: (p) => (medals(p, /\/(gs|sl|dh)\d/).includes('gold') ? 100 : 0) },
  { id: 'verticale.vallee', name: 'Plus vite que la neige', text: 'Atteindre la vallée devant l’avalanche', points: 50, percent: (p) => (medals(p, /\/avalanche-/).includes('gold') ? 100 : 0) },
  { id: 'verticale.duel_expert', name: 'Sans complexe', text: 'Battre Aksel en duel', points: 80, percent: (p) => (medals(p, /\/duel-expert-/).length ? 100 : 0) },
  { id: 'verticale.trois_montagnes', name: 'Grand tour', text: 'Gagner une médaille sur chacune des trois montagnes', points: 60, percent: (p) => share(MOUNTAINS.filter((m) => medals(p, new RegExp(`^${m.id}/`)).length).length, MOUNTAINS.length) },
  { id: 'verticale.everest', name: 'L’Everest à l’envers', text: 'Descendre 8 849 m de dénivelé en tout', points: 60, percent: (p) => share(p.totals.drop, 8849) },
];

const SENT = 'gamecenter';
/** After a run: the record, then every milestone that has moved since the last report. Without a signed-in player nothing is kept as sent, so nothing is lost. */
export function report(r, profile, native, store) {
  if (!native.isApp || !native.gameCenter?.enabled) return; if (ranked(r)) native.submitScore(boardId(r.key), r.scored ? r.score : Math.floor(r.total * 100 + 1e-6)); if (!native.gameCenter.authenticated) return;
  const sent = { ...store.get(SENT, null) }; let moved = false; for (const a of ACHIEVEMENTS) { const v = a.percent(profile); if (v > (sent[a.id] ?? 0)) { native.achievement(a.id, v); sent[a.id] = v; moved = true; } } if (moved) store.set(SENT, sent);
}
