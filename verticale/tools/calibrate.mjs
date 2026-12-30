// Sets the medals of every race course and snowpark from simulated people playing with a thumb (tools/feel): gold ~ a good player who knows the course,
// silver ~ his first runs, bronze ~ a casual player on his second try. The autopilot runs first: a course it cannot ski cleanly is badly set.
//   node tools/calibrate.mjs [map ...] [--dry] [--seeds=3]        (about a minute per mountain)
import { readFileSync, writeFileSync } from 'node:fs';
import { MAPS, listMaps, loadHeadlessMap, treeObstacles } from './headless-map.mjs';
import { race } from '../tests/support/race.mjs';
import { phone, play } from './feel/play.mjs';

const args = process.argv.slice(2), dry = args.includes('--dry'), seeds = +(args.find((a) => a.startsWith('--seeds='))?.slice(8) ?? 3), maps = args.filter((a) => !a.startsWith('--'));
const median = (a) => { const b = a.filter(Number.isFinite).sort((x, y) => x - y); return b.length ? (b[(b.length - 1) >> 1] + b[b.length >> 1]) / 2 : NaN; }, tenth = (x) => Math.round(x * 10) / 10, round = (x) => Math.round(x / 100) * 100;
let bad = 0;
for (const id of maps.length ? maps : listMaps()) {
  const map = await loadHeadlessMap(id), obstacles = await treeObstacles(map), file = `${MAPS}${id}/map.json`, medals = [], G = await phone(id, { assist: 0.7 });
  const tries = async (c, who, attempts) => { const out = []; for (const attempt of attempts) for (let k = 1; k <= seeds; k++) out.push(await play(id, { mode: c.discipline, course: c.id }, who, { G, seconds: 330, seed: k * 10 + attempt, attempt, assist: 0.7 })); return out; };
  for (const c of map.json.courses) {
    if (c.gates.length) {
      for (const skill of [1, 0.15]) { const r = race(map, obstacles, c, { skill, speed: 0 }); if (!r.finished || r.missed.length || r.crashes.length) { bad++; console.log(`  ${id}/${c.id} autopilot ${skill}: missed ${r.missed.map((m) => m.gate)}, crashes ${r.crashes.length}`); } }
      const total = (runs) => median(runs.filter((r) => r.results && !r.results.dnf).map((r) => r.results.total)), gold = total(await tries(c, 'good', [5])) * 1.005, silver = Math.max(gold * 1.035, total(await tries(c, 'good', [1])) * 1.015), bronze = Math.min(silver * 1.62, Math.max(silver * 1.12, (total(await tries(c, 'casual', [2])) || Infinity) * 1.01));
      medals.push({ gold: tenth(gold), silver: tenth(silver), bronze: tenth(bronze) });
    } else if (c.discipline === 'park') {
      const score = (runs) => median(runs.map((r) => r.results?.score ?? r.score)), good = score(await tries(c, 'good', [1, 3])), casual = score(await tries(c, 'casual', [1, 3])); medals.push({ gold: round(good * 1.08), silver: round(Math.min(good * 0.75, casual)), bronze: round(casual * 0.4) });
    } else { medals.push(null); continue; }
    console.log(`${id}/${c.id} ${c.discipline}`, medals.at(-1));
  }
  if (dry || medals.every((m) => !m)) continue;
  let text = readFileSync(file, 'utf8'); const json = JSON.parse(text), found = text.match(/"medals":\s*(\{[^}]*\}|null)/g) ?? [];
  if (found.length === json.courses.length) { let i = 0; text = text.replace(/"medals":\s*(\{[^}]*\}|null)/g, (old) => { const m = medals[i++]; return m ? `"medals":${JSON.stringify(m)}` : old; }); }
  else { json.courses.forEach((c, i) => { if (medals[i]) c.medals = medals[i]; }); text = JSON.stringify(json); }
  JSON.parse(text); writeFileSync(file, text);
}
if (bad) console.log(`${bad} runs were not clean`);
