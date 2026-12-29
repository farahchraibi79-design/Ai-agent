// Sets the medal times of every race course from autopilot runs: gold ~ strong racer, silver ~ good skier, bronze ~ careful skier.
//   node tools/calibrate.mjs [map ...] [--dry]
import { readFileSync, writeFileSync } from 'node:fs';
import { MAPS, listMaps, loadHeadlessMap, treeObstacles } from './headless-map.mjs';
import { race } from '../tests/support/race.mjs';

const LEVELS = { gold: 0.85, silver: 0.5, bronze: 0.15 }, MARGIN = 1.012, args = process.argv.slice(2), dry = args.includes('--dry'), maps = args.filter((a) => !a.startsWith('--'));
let bad = 0;
for (const id of maps.length ? maps : listMaps()) {
  const map = await loadHeadlessMap(id), obstacles = await treeObstacles(map), file = `${MAPS}${id}/map.json`, medals = [];
  for (const c of map.json.courses) {
    if (!c.gates.length) { medals.push(null); continue; }
    const out = {};
    for (const [medal, skill] of Object.entries(LEVELS)) {
      // The clean run nearest to the wanted level; a course the autopilot cannot finish cleanly is a course design problem worth reading about.
      let r = null; for (const s of [skill, skill - 0.05, skill + 0.05, skill - 0.12]) { r = race(map, obstacles, c, { skill: Math.min(1, Math.max(0, s)), speed: 0 }); if (r.finished && !r.missed.length && !r.crashes.length) break; }
      if (!r.finished || r.missed.length || r.crashes.length) { bad++; console.log(`  ${id}/${c.id} ${medal}: missed ${r.missed.map((m) => m.gate)}, crashes ${r.crashes.length}`); }
      out[medal] = Math.round((r.time + 2 * r.missed.length) * MARGIN * 10) / 10; out.last = r;
    }
    const { last, ...m } = out; m.silver = Math.max(m.silver, Math.round(m.gold * 10.4) / 10); m.bronze = Math.max(m.bronze, Math.round(m.silver * 10.8) / 10); medals.push(m);
    console.log(`${id}/${c.id} ${c.discipline} ${(last.distance / 1000).toFixed(2)} km ${c.gates.length} gates`, m);
  }
  if (dry || medals.every((m) => !m)) continue;
  let text = readFileSync(file, 'utf8'); const json = JSON.parse(text), found = text.match(/"medals":\s*(\{[^}]*\}|null)/g) ?? [];
  if (found.length === json.courses.length) { let i = 0; text = text.replace(/"medals":\s*(\{[^}]*\}|null)/g, (old) => { const m = medals[i++]; return m ? `"medals":${JSON.stringify(m)}` : old; }); }
  else { json.courses.forEach((c, i) => { if (medals[i]) c.medals = medals[i]; }); text = JSON.stringify(json); }
  JSON.parse(text); writeFileSync(file, text);
}
if (bad) console.log(`${bad} runs were not clean`);
