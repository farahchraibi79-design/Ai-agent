// Identifiers sent to Game Center: valid, stable, all listed in the guide; milestones reported once, never lost.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MAPS, game, listMaps } from '../tools/headless-map.mjs';
const { ACHIEVEMENTS, boards, boardId, report } = await game('modes/gamecenter.js'), { migrate } = await game('modes/career.js'), guide = readFileSync(new URL('../docs/IOS.md', import.meta.url), 'utf8'), all = listMaps().flatMap((id) => boards(JSON.parse(readFileSync(`${MAPS}${id}/map.json`))));

test('identifiers: letters, digits, points and underscores; every one is in docs/IOS.md (node tools/gamecenter.mjs)', () => {
  const ids = [...all, ...ACHIEVEMENTS].map((e) => e.id); assert.equal(new Set(ids).size, ids.length); for (const id of ids) { assert.match(id, /^[A-Za-z0-9._]{1,100}$/); assert.ok(guide.includes(`\`${id}\``), `${id} is missing in the guide`); } assert.ok(ACHIEVEMENTS.every((a) => a.points > 0 && a.points <= 100) && ACHIEVEMENTS.reduce((n, a) => n + a.points, 0) <= 1000);
});
test('a record goes to its board, a duel goes nowhere, milestones are sent when they move', () => {
  const sent = [], mem = new Map(), store = { get: (k, d) => mem.get(k) ?? d, set: (k, v) => mem.set(k, v) }, native = { isApp: true, gameCenter: { enabled: true, authenticated: true }, submitScore: (b, v) => sent.push([b, v]), achievement: (a, v) => sent.push([a, v]) }, p = migrate({ v: 3, xp: 500, totals: { runs: 1, drop: 4424.5, topSpeed: 60 }, medals: { 'chamonix/gs1': 'gold' }, lessons: [] });
  report({ key: 'chamonix/gs1', total: 97.123, newRecord: true }, p, native, store); assert.deepEqual(sent[0], ['chamonix.gs1', 9712]); assert.ok(all.some((b) => b.id === sent[0][0])); const got = Object.fromEntries(sent.slice(1)); assert.equal(got['verticale.premiere_descente'], 100); assert.equal(got['verticale.premier_or'], 100); assert.equal(got['verticale.everest'], 50); assert.equal(got['verticale.cent_kmh'], 60); assert.equal(got['verticale.trois_montagnes'], 33); assert.equal(got['verticale.ecole'], undefined);
  sent.length = 0; report({ key: 'chamonix/duel-facile-gs1', total: 97, newRecord: true }, p, native, store); assert.deepEqual(sent, [], 'nothing new, and no board for duels'); report({ key: 'chamonix/free-nants', scored: true, score: 4000, newRecord: true }, p, native, store); assert.deepEqual(sent, [['chamonix.free_nants', 4000]]); assert.ok(all.some((b) => b.id === boardId('chamonix/free-nants')));
  sent.length = 0; mem.clear(); report({ key: 'x/y' }, p, { ...native, gameCenter: { enabled: true, authenticated: false } }, store); assert.equal(mem.size, 0, 'not signed in: nothing counts as sent'); report({ key: 'chamonix/gs1', total: 90, newRecord: true }, p, { ...native, gameCenter: { enabled: false } }, store); assert.deepEqual(sent, [], 'switched off: silent');
});
