// Pure parts of the interface: number formats, joystick response, plan geometry, and the consistency of the baked menu data with the maps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import * as fmt from '../www/src/ui/format.js';
import { MAPS as DIR, game, listMaps, loadHeadlessMap } from '../tools/headless-map.mjs';

const { linePoints, part, partKey, resample } = await game('ui/lines.js'), D = await game('ui/data.js'), { career, xpFor } = await game('modes/career.js'), { storage } = await game('core/storage.js'), { MODES, SKI_SETS, RIVALS, freeMedals, weatherName } = await game('modes/catalog.js'), { escapes, freeLength } = await game('modes/courses.js'), { how } = await game('modes/howto.js');
const maps = Object.fromEntries(listMaps().map((id) => [id, JSON.parse(readFileSync(`${DIR}${id}/map.json`))]));

const UI = new URL('../www/assets/ui/', import.meta.url), MAPS = new URL('../www/assets/maps/', import.meta.url);

test('race times are truncated like official timing', () => {
  assert.equal(fmt.time(68.479), '1:08.47'); assert.equal(fmt.time(59.999), '59.99'); assert.equal(fmt.time(9.96, 1), '9.9'); assert.equal(fmt.time(120), '2:00.00'); assert.equal(fmt.time(null), '\u2013');
  assert.equal(fmt.delta(-0.32), '\u22120.32'); assert.equal(fmt.delta(1.7), '+1.70');
});
test('French number formats', () => { assert.equal(fmt.int(12480), '12\u202f480'); assert.equal(fmt.int(-4), '\u22124'); assert.equal(fmt.dist(1000), '1\u202fkm'); assert.equal(fmt.dist(3240), '3,2\u202fkm'); assert.equal(fmt.plural(1, 'porte'), '1 porte'); assert.equal(fmt.plural(2, 'porte'), '2 portes'); });
test('French typography: spaces that do not break, curly apostrophes', () => {
  assert.equal(fmt.typo("Bravo ! L'or à 1:33.10 ; quoi ? Défi : 40 virages"), 'Bravo\u202f! L’or à 1:33.10\u202f; quoi\u202f? Défi\u00a0: 40 virages'); assert.equal(fmt.typo('8 849 m, 26 %, 2 g dans 3 gants, 80 km/h'), '8\u202f849\u202fm, 26\u202f%, 2\u202fg dans 3 gants, 80\u202fkm/h'); assert.equal(fmt.typo('« Verticale »'), '«\u00a0Verticale\u00a0»'); assert.equal(fmt.typo('Niveau 3'), 'Niveau\u00a03'); const once = fmt.typo('Pause : 12 s !'); assert.equal(fmt.typo(once), once);
  for (const j of Object.values(maps)) assert.ok(!/'/.test(JSON.stringify([j.name, j.peak, j.pistes.map((p) => p.name), j.courses.map((c) => c.name), j.pois.map((p) => p.name), j.lifts.map((l) => l.name), j.attribution])), `${j.id}: straight apostrophe`);
});
test('a verb and its pronoun are never cut at the end of a line', () => { assert.equal(fmt.typo('Sans à-coup, gardez-le'), 'Sans à-\ufeffcoup, gardez-\ufeffle'); assert.equal(fmt.typo('Après-midi'), 'Après-midi'); });
test('the first outfit means « race suit in races »: saved as null, also after older saves; any other one is worn everywhere', async () => {
  const { pickOutfit, raceNote } = await game('ui/screens/garage.js'), { OUTFITS } = await game('player/skier/outfits.js'), has = () => storage.get('outfit', null) !== null, line = (i) => raceNote({ ...OUTFITS[i], index: i });
  pickOutfit(3); assert.equal(storage.get('outfit', 0), 3); assert.ok(has()); pickOutfit(0); assert.ok(!has()); storage.set('outfit', 0); D.loadSelection(); assert.ok(!has());
  assert.match(line(0), /^En course, la combinaison/); assert.match(line(1), /même en course/); assert.equal(OUTFITS[2].suit, 'race'); assert.match(line(2), /même en descente libre/);
  assert.match(readFileSync(new URL('../www/src/ui/screens/settings.js', import.meta.url), 'utf8'), /storage\.set\('outfit', null\)/);      // erasing the progress gives the suit back
});
test('the gap to a rival comes in once and never blinks; a new intermediate time comes in each time', async () => {
  const { Hud } = await game('ui/hud.js'), node = () => { const on = new Set(); return { textContent: '', classList: { contains: (c) => on.has(c), toggle: (c, v) => (v ? on.add(c) : on.delete(c), v) } }; }; let pops = 0;
  const run = (deltas, live) => { pops = 0; const n = node(), a = node(), b = node(); for (const d of deltas) Hud.prototype.plate.call({ pop: () => { pops++; } }, n, a, b, d === null ? null : { delta: d }, 'Lucas', live); return b.textContent; };
  assert.equal(run([-0.1, -0.12, -0.15, 0.02], true), '+0.02'); assert.equal(pops, 1); run([-0.1, null, -0.2], true); assert.equal(pops, 2); run([-0.1, -0.3], false); assert.equal(pops, 2);
});
test('one table of gestures for every control scheme, hand and direction', () => {
  for (const g of ['steer', 'brake', 'tuck', 'jump', 'glide', 'carve', 'trick']) for (const scheme of ['thumb', 'buttons', 'tilt', 'keyboard', 'gamepad']) for (const left of [false, true]) for (const invert of [false, true]) { const t = how(g, { scheme, left, invert }); assert.ok(t.length > 10 && /^\p{Lu}/u.test(t) && !/undefined/.test(t), `${g} ${scheme}: ${t}`); assert.ok(!/^(Glisser|Tirer|Pousser|Maintenir|Incliner|Appuyer)\b/.test(t), `vous, not the infinitive: ${t}`); }
  assert.match(how('jump', { left: true }), /^À gauche de l’écran/); assert.equal(how('brake', { invert: true }), 'Poussez le pouce vers le haut pour freiner'); assert.equal(how('brake', { scheme: 'keyboard', invert: true }), how('brake', { scheme: 'keyboard' }));
});
test('a saved selection is repaired: unknown or locked mountain, event, skis, hour', () => {
  career.reset(); const load = (last) => { storage.set('last', last); return D.loadSelection(); }; assert.deepEqual(load(null), D.DEFAULT_SEL); assert.deepEqual(load('wood'), D.DEFAULT_SEL); const s = load({ map: 'kitzbuhel', mode: 'dh', course: 'dh1', piste: 'crete', skis: 'wood', time: 'tea', weather: 7, rival: 'x', outfit: -2 }); assert.deepEqual(s, D.DEFAULT_SEL); assert.equal(D.lockOf(s), null);
  assert.equal(load({ mode: 'nope' }).mode, 'free'); assert.equal(load({ mode: 'gs', course: 'gs1' }).course, 'gs1'); career.profile.xp = xpFor(3); career.profile.level = 3; assert.equal(load({ map: 'kitzbuhel', mode: 'dh' }).map, 'kitzbuhel'); career.reset(); storage.set('last', null);
});
test('what is locked is refused with the way to open it; the first run is open, blue and free', () => {
  career.reset(); const l = D.lockOf({ ...D.DEFAULT_SEL, mode: 'dh' }); assert.equal(l.level, 3); assert.equal(D.lockText(l), `S’ouvre au niveau 3, encore ${xpFor(3)} points d’expérience`); assert.equal(D.lockOf({ ...D.DEFAULT_SEL, map: 'zermatt' }).name, 'Zermatt'); assert.equal(D.lockOf(D.DEFAULT_SEL), null); assert.equal(D.entries(maps.chamonix, 'free')[0].level, 'bleue');
  for (const m of MODES) if (m.unlock) assert.ok(D.lockOf({ ...D.DEFAULT_SEL, mode: m.id })); for (const s of SKI_SETS) if (s.unlock) assert.ok(D.lockOf({ ...D.DEFAULT_SEL, skis: s.id })); for (const mode of ['gs', 'sl', 'dh', 'park', 'free', 'duel']) assert.ok(career.isUnlocked('skis', D.suggestSkis(mode, 'gs')));
});
test('every entry of a mode exists and shows its goal', () => { for (const j of Object.values(maps)) for (const m of MODES) { const list = D.entries(j, m.id); assert.ok(list.length, `${j.id} ${m.id}`); for (const e of list) { assert.ok(j.pistes.some((p) => p.id === e.piste)); if (m.id === 'free') assert.deepEqual(e.medals, freeMedals(freeLength(j, j.pistes.find((p) => p.id === e.piste)))); if (m.id === 'avalanche') assert.ok(escapes(j).some((p) => p.id === e.piste)); } } });
test('the career screen lists every medal it counts', () => {
  career.reset(); const p = career.profile, put = (k, m) => { p.medals[k] = m; }; put('chamonix/gs1', 'gold'); put('chamonix/free-parsa', 'bronze'); put('chamonix/avalanche-nants', 'gold'); put('zermatt/park1', 'silver'); for (const r of RIVALS.slice(0, 3)) put(`kitzbuhel/duel-${r.id}-sl1`, r.medal); const n = { gold: 0, silver: 0, bronze: 0 }; for (const j of Object.values(maps)) for (const t of D.trophies(j)) { assert.ok(t.name && t.note); if (t.medal) n[t.medal]++; } assert.deepEqual(n, career.medalCount());
  const t = D.trophies(maps.chamonix).find((e) => e.sel.course === 'sl1'); assert.notEqual(t.sel.skis, 'descente'); career.reset();
});
test('at night the clear sky has another name', () => { assert.equal(weatherName('clear', 'night'), 'Ciel étoilé'); assert.equal(weatherName('clear', 'noon'), 'Grand beau'); assert.equal(weatherName('snow', 'night'), 'Neige'); });
test('results: what was won, in one line', async () => {
  const { headline } = await game('ui/screens/results.js'), u = (type, name) => ({ type, id: name, name }); assert.equal(headline({ levelUp: true, level: 3, title: 'x', unlocked: [u('skis', 'Slalom'), u('map', 'Zermatt'), u('mode', 'Slalom'), u('map', 'Kitzbühel')] }), 'Niveau 3 : Zermatt, Kitzbühel et 2 autres nouveautés'); assert.equal(headline({ levelUp: true, level: 4, unlocked: [u('skis', 'Poudreuse')] }), 'Niveau 4 : skis Poudreuse'); assert.equal(headline({ levelUp: true, level: 7, title: 'Compétiteur', unlocked: [] }), 'Niveau 7 : Compétiteur'); assert.equal(headline({ unlocked: [], challengesDone: [{ text: 'Atteindre 80 km/h' }] }), 'Défi réussi : Atteindre 80 km/h'); assert.equal(headline({}), '');
});
test('joystick response is odd, monotonic, soft at the centre and full at the rim', async () => {
  const { curve } = await import('../www/src/ui/touch.js'); let last = -2; for (let x = -1.2; x <= 1.2; x += 0.05) { const y = curve(x); assert.ok(y >= last - 1e-9); assert.ok(Math.abs(y + curve(-x)) < 1e-9); last = y; } assert.equal(curve(0.04), 0); assert.ok(curve(0.5) < 0.5); assert.equal(curve(1), 1);
});
test('resample keeps the ends and the spacing', () => { const p = resample([[0, 0], [10, 0], [10, 30]], 5); assert.deepEqual(p[0], [0, 0]); assert.deepEqual(p[4], [10, 30]); assert.ok(p.every((q, i) => !i || Math.abs(Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) - 10) < 3)); });

const file = new URL('profiles.json', UI);
if (existsSync(file)) for (const [id, baked] of Object.entries(JSON.parse(readFileSync(file)))) test(`menu data of ${id} match the map (else run tools/ui/bake.mjs)`, () => {
  const j = JSON.parse(readFileSync(new URL(`${id}/map.json`, MAPS))); assert.ok(existsSync(new URL(`relief-${id}.webp`, UI))); assert.equal(baked.view?.length, 5);
  for (const c of [...j.pistes.map((p) => ({ piste: p.id })), ...j.courses.map((q) => ({ course: q.id }))]) { const line = baked.lines[c.course ?? c.piste], p = linePoints(j, c); assert.ok(line, `${c.course ?? c.piste} is missing`); let len = 0; for (let i = 1; i < p.length; i++) len += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); assert.ok(Math.abs(len - line.len) < 60, `${c.course ?? c.piste} has changed`); }
});
for (const id of listMaps()) test(`the part of ${id} skied by the avalanche and the school is the one of the menus (else run tools/ui/bake.mjs --data)`, async () => {
  const map = await loadHeadlessMap(id), baked = JSON.parse(readFileSync(file))[id], sels = [{ mode: 'school' }, ...escapes(map.json).map((p) => ({ mode: 'avalanche', piste: p.id }))]; assert.deepEqual(Object.keys(baked.runs).sort(), sels.map(partKey).sort()); for (const s of sels) assert.deepEqual(baked.runs[partKey(s)], part(map, s)); const all = map.json.pistes.flatMap((p) => baked.lines[p.id].h); assert.equal(baked.drop, Math.round(Math.max(...all) - Math.min(...all)));
  const { createMode } = await game('modes/index.js'), { fakeGame } = await import('./support/fake-game.mjs'), g = await fakeGame(id, { trees: false }); for (const s of sels) { const m = createMode(g, s), r = baked.runs[partKey(s)]; assert.equal(m.piste.id, r.piste); assert.ok(Math.abs(m.top - r.from) < 1); if (s.mode === 'avalanche') assert.ok(Math.abs(m.end - r.to) < 1); }
});
