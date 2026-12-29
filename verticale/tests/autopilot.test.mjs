import test from 'node:test';
import assert from 'node:assert/strict';
import { game, listMaps, loadHeadlessMap, treeObstacles } from '../tools/headless-map.mjs';
import { race, freeRun, parkRun } from './support/race.mjs';
import { COURSES, testMap } from './support/courses.mjs';
import { slope } from './support/slope.mjs';

const describe = (r) => `${r.time.toFixed(1)} s, missed ${JSON.stringify(r.missed)}, crashes ${JSON.stringify(r.crashes)}`;
for (const [name, { course, grade }] of Object.entries(COURSES)) test(`autopilot is clean on the ${name} test course from easy to elite`, () => {
  const times = [1, 0.8, 0.5, 0.2, 0].map((skill) => { const r = race(testMap(course, grade), null, course, { skill }); assert.ok(r.finished && !r.missed.length && !r.crashes.length, `skill ${skill}: ${describe(r)}`); return r.time; });
  for (let i = 1; i < times.length; i++) assert.ok(times[i] > times[i - 1], `a weaker skier is slower: ${times.map((t) => t.toFixed(1))}`); assert.ok(times.at(-1) > times[0] * 1.12, 'clear spread of levels');
});

test('free skiing links turns at a sensible pace on any slope', () => {
  for (const grade of [0.12, 0.25, 0.4, 0.55]) for (const skill of [0.9, 0.3]) {
    const r = freeRun(slope(grade), null, { points: Array.from({ length: 45 }, (_, i) => [0, i * 20, 44]) }, { skill }); const label = `${grade * 100} %, skill ${skill}`;
    assert.ok(r.finished && !r.crashes.length, `${label}: finishes`); assert.ok(r.turns > 14, `${label}: ${r.turns} turns`); assert.ok(r.avg > 14 && r.avg < 62 && r.top < 75, `${label}: ${r.avg.toFixed(0)} km/h, top ${r.top.toFixed(0)}`); assert.ok(r.maxG < 2.8);
  }
});

const { skiForDiscipline } = await game('player/physics.js');
for (const id of listMaps()) test(`autopilot on ${id}`, async (t) => {
  const map = await loadHeadlessMap(id), obstacles = await treeObstacles(map);
  for (const course of map.json.courses) await t.test(`${course.id} (${course.discipline})`, () => {
    if (course.gates.length) for (const skill of [1, 0.75, 0.45, 0.15]) { const r = race(map, obstacles, course, { skill, ski: skiForDiscipline(course.discipline) }); assert.ok(r.finished && !r.missed.length && !r.crashes.length, `skill ${skill}: ${describe(r)}`); }
    else if (course.discipline === 'park') { const r = parkRun(map, obstacles, course, { skill: 0.9 }); assert.ok(r.finished, `finishes, ${r.time.toFixed(0)} s`); assert.ok(r.crashes.length <= 1, JSON.stringify(r.crashes)); }
  });
  for (const piste of map.json.pistes) await t.test(`free skiing ${piste.name}`, () => { for (const skill of [0.85, 0.3]) { const r = freeRun(map, obstacles, piste, { skill }); assert.ok(r.finished && !r.crashes.length, `skill ${skill}: ${r.time.toFixed(0)} s, crashes ${JSON.stringify(r.crashes)}`); } });
});
