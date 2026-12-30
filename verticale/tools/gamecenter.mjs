// Prints the leaderboards and achievements to create in App Store Connect, as the tables of docs/IOS.md.
//   node tools/gamecenter.mjs
import { readFileSync } from 'node:fs';
import { MAPS, game, listMaps } from './headless-map.mjs';
const { ACHIEVEMENTS, boards } = await game('modes/gamecenter.js'), rows = (list) => list.map((c) => `| ${c.join(' | ')} |`).join('\n');
const all = ['chamonix', 'zermatt', 'kitzbuhel'].filter((id) => listMaps().includes(id)).flatMap((id) => { const j = JSON.parse(readFileSync(`${MAPS}${id}/map.json`)); return boards(j).map((b) => ({ ...b, map: j.name })); });
console.log(`| Classement | Identifiant | Format et ordre |\n|---|---|---|\n${rows(all.map((b) => [`${b.map}, ${b.name}`, `\`${b.id}\``, b.time ? 'temps, au centième, croissant' : 'entier, décroissant']))}\n`);
console.log(`| Succès | Identifiant | Condition | Points |\n|---|---|---|---|\n${rows(ACHIEVEMENTS.map((a) => [a.name, `\`${a.id}\``, a.text, a.points]))}`);
