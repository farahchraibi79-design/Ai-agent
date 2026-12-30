// Sets the medals of every race course and snowpark from simulated people playing with a thumb (tools/feel): gold ~ a good player who knows the course,
// silver ~ his first runs, bronze ~ a casual player on his second try. The autopilot runs first: a course it cannot ski cleanly is badly set.
// The runs that set the gold also give its pace: `pace` = for every gate, the share of the race time already gone, in ten-thousandths. The intermediate
// times are compared with it (modes/gates.js, paceSplits).
//   node tools/calibrate.mjs [map ...] [--dry] [--seeds=3] [--pace]        (about a minute per mountain; --pace leaves the medals alone)
import { readFileSync, writeFileSync } from 'node:fs';
import { MAPS, listMaps, loadHeadlessMap, treeObstacles } from './headless-map.mjs';
import { race } from '../tests/support/race.mjs';
import { phone, play } from './feel/play.mjs';

const args = process.argv.slice(2), dry = args.includes('--dry'), paceOnly = args.includes('--pace'), seeds = +(args.find((a) => a.startsWith('--seeds='))?.slice(8) ?? 3), maps = args.filter((a) => !a.startsWith('--'));
const median = (a) => { const b = a.filter(Number.isFinite).sort((x, y) => x - y); return b.length ? (b[(b.length - 1) >> 1] + b[b.length >> 1]) / 2 : NaN; }, tenth = (x) => Math.round(x * 10) / 10, round = (x) => Math.round(x / 100) * 100;
/** Notes the moment of every gate of a run of play(). */
const watch = () => { let on = false; const at = []; return { at, each: (G) => { if (on) return; on = true; const R = G.mode.referee, judge = R.onGate; R.onGate = (i, ok, t, straddle) => { at[i] = t; judge(i, ok, t, straddle); }; } }; };
/** Mean share of the time at each gate over the clean runs. */
const paceOf = (runs, n) => { const clean = runs.filter((r) => r.results && !r.results.dnf && !r.results.missed && r.gatesAt.length === n); return clean.length ? Array.from({ length: n }, (_, i) => Math.round((1e4 * clean.reduce((m, r) => m + r.gatesAt[i] / r.results.time, 0)) / clean.length)) : null; };
let bad = 0;
for (const id of maps.length ? maps : listMaps()) {
  const map = await loadHeadlessMap(id), obstacles = await treeObstacles(map), file = `${MAPS}${id}/map.json`, medals = [], paces = [], G = await phone(id, { assist: 0.7 });
  const tries = async (c, who, attempts) => { const out = []; for (const attempt of attempts) for (let k = 1; k <= seeds; k++) { const w = c.gates.length ? watch() : null, r = await play(id, { mode: c.discipline, course: c.id }, who, { G, seconds: 330, seed: k * 10 + attempt, attempt, assist: 0.7, each: w?.each }); r.gatesAt = w?.at ?? []; out.push(r); } return out; };
  for (const c of map.json.courses) {
    if (paceOnly) { paces.push(c.gates.length ? paceOf(await tries(c, 'good', [5]), c.gates.length) : null); if (c.gates.length) console.log(`${id}/${c.id} pace`, paces.at(-1) ? `of ${paces.at(-1).length} gates` : 'NO CLEAN RUN'); continue; }
    if (c.gates.length) {
      for (const skill of [1, 0.15]) { const r = race(map, obstacles, c, { skill, speed: 0 }); if (!r.finished || r.missed.length || r.crashes.length) { bad++; console.log(`  ${id}/${c.id} autopilot ${skill}: missed ${r.missed.map((m) => m.gate)}, crashes ${r.crashes.length}`); } }
      const total = (runs) => median(runs.filter((r) => r.results && !r.results.dnf).map((r) => r.results.total)), best = await tries(c, 'good', [5]), gold = total(best) * 1.005, silver = Math.max(gold * 1.035, total(await tries(c, 'good', [1])) * 1.015), bronze = Math.min(silver * 1.62, Math.max(silver * 1.12, (total(await tries(c, 'casual', [2])) || Infinity) * 1.01));
      medals.push({ gold: tenth(gold), silver: tenth(silver), bronze: tenth(bronze) }); paces.push(paceOf(best, c.gates.length));
    } else if (c.discipline === 'park') {
      const score = (runs) => median(runs.map((r) => r.results?.score ?? r.score)), good = score(await tries(c, 'good', [1, 3])), casual = score(await tries(c, 'casual', [1, 3])); medals.push({ gold: round(good * 1.08), silver: round(Math.min(good * 0.75, casual)), bronze: round(casual * 0.4) }); paces.push(null);
    } else { medals.push(null); paces.push(null); continue; }
    console.log(`${id}/${c.id} ${c.discipline}`, medals.at(-1));
  }
  if (dry || (medals.every((m) => !m) && paces.every((p) => !p))) continue;
  // Only the two fields change: everything else of the file stays byte for byte.
  let text = readFileSync(file, 'utf8'), i = -1; const n = JSON.parse(text).courses.length, field = /"medals":\s*(?:\{[^}]*\}|null)(?:,\s*"pace":\s*\[[^\]]*\])?/g;
  if (text.match(field)?.length !== n) throw new Error(`${file}: ${n} courses expected`);
  text = text.replace(field, (old) => { i++; const m = medals[i] ? `"medals":${JSON.stringify(medals[i])}` : old.replace(/,\s*"pace".*/s, ''), p = paces[i] ? `,"pace":[${paces[i]}]` : ''; return m + p; });
  JSON.parse(text); writeFileSync(file, text);
}
if (bad) console.log(`${bad} runs were not clean`);
