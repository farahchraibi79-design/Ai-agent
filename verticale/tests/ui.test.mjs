// Pure parts of the interface: number formats, joystick response, plan geometry, and the consistency of the baked menu data with the maps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import * as fmt from '../www/src/ui/format.js';
import { linePoints, resample } from '../www/src/ui/lines.js';

const UI = new URL('../www/assets/ui/', import.meta.url), MAPS = new URL('../www/assets/maps/', import.meta.url);

test('race times are truncated like official timing', () => {
  assert.equal(fmt.time(68.479), '1:08.47'); assert.equal(fmt.time(59.999), '59.99'); assert.equal(fmt.time(9.96, 1), '9.9'); assert.equal(fmt.time(120), '2:00.00'); assert.equal(fmt.time(null), '\u2013');
  assert.equal(fmt.delta(-0.32), '\u22120.32'); assert.equal(fmt.delta(1.7), '+1.70');
});
test('French number formats', () => { assert.equal(fmt.int(12480), '12\u202f480'); assert.equal(fmt.int(-4), '\u22124'); assert.equal(fmt.dist(1000), '1\u202fkm'); assert.equal(fmt.dist(3240), '3,2\u202fkm'); assert.equal(fmt.plural(1, 'porte'), '1 porte'); assert.equal(fmt.plural(2, 'porte'), '2 portes'); });
test('joystick response is odd, monotonic, soft at the centre and full at the rim', async () => {
  const { curve } = await import('../www/src/ui/touch.js'); let last = -2; for (let x = -1.2; x <= 1.2; x += 0.05) { const y = curve(x); assert.ok(y >= last - 1e-9); assert.ok(Math.abs(y + curve(-x)) < 1e-9); last = y; } assert.equal(curve(0.04), 0); assert.ok(curve(0.5) < 0.5); assert.equal(curve(1), 1);
});
test('resample keeps the ends and the spacing', () => { const p = resample([[0, 0], [10, 0], [10, 30]], 5); assert.deepEqual(p[0], [0, 0]); assert.deepEqual(p[4], [10, 30]); assert.ok(p.every((q, i) => !i || Math.abs(Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) - 10) < 3)); });

const file = new URL('profiles.json', UI);
if (existsSync(file)) for (const [id, baked] of Object.entries(JSON.parse(readFileSync(file)))) test(`menu data of ${id} match the map (else run tools/ui/bake.mjs)`, () => {
  const j = JSON.parse(readFileSync(new URL(`${id}/map.json`, MAPS))); assert.ok(existsSync(new URL(`relief-${id}.webp`, UI))); assert.equal(baked.view?.length, 5);
  for (const c of [...j.pistes.map((p) => ({ piste: p.id })), ...j.courses.map((q) => ({ course: q.id }))]) { const line = baked.lines[c.course ?? c.piste], p = linePoints(j, c); assert.ok(line, `${c.course ?? c.piste} is missing`); let len = 0; for (let i = 1; i < p.length; i++) len += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); assert.ok(Math.abs(len - line.len) < 60, `${c.course ?? c.piste} has changed`); }
});
