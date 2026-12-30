/** What the course crew leaves on the snow and round the finish: sprayed dye that reads as dye, boards that never fold back on themselves. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { game, listMaps, loadHeadlessMap } from '../tools/headless-map.mjs';

const { DyeBuilder, brows, resample, runOut, smooth, strokes } = await game('world/props/ribbons.js');
const lineOf = (c) => smooth(smooth(resample([c.start, ...c.gates.map((g) => [g.x, g.z]), c.finish].map((p) => [p[0], p[1]]), 3), 3), 11);

test('a sprayed line is a hand wide, starts and ends in a mist and never hangs over a jump', async () => {
  for (const id of listMaps()) {
    const map = await loadHeadlessMap(id);
    for (const c of map.json.courses.filter((q) => q.gates.length)) {
      const dye = new DyeBuilder(map); dye.line(lineOf(c), 0.17, 'blue', strokes(3, 9, 38, 0.9, 3.4)); const D = dye.D, n = D.length / 4; assert.ok(n > 400);
      const first = new Set(); for (let i = 0; i < dye.I.length; i += 6) first.add(dye.I[i]);
      for (let i = 0; i < n; i += 2) { assert.ok(D[i * 4 + 2] * 2 <= 0.2, 'jet too wide'); if (!first.has(i)) assert.ok(D[i * 4 + 3] < 1e-6, 'a stroke must fade out'); }
      for (const f of map.features) for (let i = 0; i < dye.I.length; i += 6) { // no quad joins the lip of a jump and the ground below it
        const a = dye.I[i], b = dye.I[i + 2], h = f.heading * Math.PI / 180, u = (k) => (dye.P[k * 3] - f.x) * Math.sin(h) - (dye.P[k * 3 + 2] - f.z) * Math.cos(h), v = Math.abs((dye.P[a * 3] - f.x) * Math.cos(h) + (dye.P[a * 3 + 2] - f.z) * Math.sin(h));
        if (v < f.width / 2 && Math.abs(u(a)) < 3) assert.ok(!(u(a) <= 0 && u(b) > 0) || dye.P[a * 3 + 1] - dye.P[b * 3 + 1] < f.height * 0.6 + 0.5, `${id} ${c.id}: paint over the lip`);
      }
    }
  }
});

test('marks across the line before every jump and brow of the downhills', async () => {
  for (const id of listMaps()) {
    const map = await loadHeadlessMap(id), c = map.json.courses.find((q) => q.discipline === 'dh'), L = lineOf(c), B = brows(map, L, 'dh'), jumps = map.features.filter((f) => L.some((p) => Math.hypot(p[0] - f.x, p[1] - f.z) < 30));
    assert.ok(jumps.length >= 2 && B.length >= jumps.length * 3 + 6, `${id}: ${B.length} marks`); for (const f of jumps) assert.ok(B.filter((b) => { const d = Math.hypot(b.x - f.x, b.z - f.z); return d > f.length && d < f.length + 24; }).length >= 3, `${id}: jump without marks`);
    for (const b of B) { const p = L[Math.max(0, b.i - 1)], q = L[Math.min(L.length - 1, b.i + 1)], h = Math.atan2(q[0] - p[0], p[1] - q[1]); assert.ok(Math.cos(h - b.heading) > 0.85, `${id}: a mark along the line`); }
  }
});

test('the boards of the run-out turn one way only, whatever its length', () => {
  for (let len = 34; len <= 105; len++) { const P = runOut(len); for (let i = 0; i < P.length / 2 - 1; i++) assert.ok(P[i + 1][1] > P[i][1], `${len} m: the fence folds back`); for (let i = 0; i < P.length; i++) assert.equal(Math.abs(P[i][0]), Math.abs(P[P.length - 1 - i][0])); }
});

test('the dye on the jumps is broken, thin and leaves the corners alone', async () => {
  const { dressKickers } = await game('world/props/resort.js'); let jumps = 0;
  for (const id of listMaps()) {
    const map = await loadHeadlessMap(id), dye = new DyeBuilder(map), yard = { map, pegs: [], local: (x, z, h, r, b) => [x + Math.cos(h) * r - Math.sin(h) * b, z + Math.sin(h) * r + Math.cos(h) * b] }; dressKickers(yard, dye, []); const D = dye.D;
    for (const f of map.features) {
      jumps++; const h = f.heading * Math.PI / 180, hw = f.width / 2 - 0.7, runs = []; let last = null;
      for (let i = 0; i < D.length / 4; i += 2) { const x = (dye.P[i * 3] + dye.P[i * 3 + 3]) / 2 - f.x, z = (dye.P[i * 3 + 2] + dye.P[i * 3 + 5]) / 2 - f.z, r = x * Math.cos(h) + z * Math.sin(h), b = -x * Math.sin(h) + z * Math.cos(h); if (Math.abs(r) > f.width / 2 + 0.3 || b < 0 || b > f.length) { last = null; continue; } if (D[i * 4 + 3] < 1e-6 && (!last || last.end)) { last = { r0: r, b0: b, l: 0, s: D[i * 4], w: D[i * 4 + 2] * 2 }; runs.push(last); } else if (last) { last.l = D[i * 4] - last.s; last.end = D[i * 4 + 3] < 1e-6; }
        assert.ok(Math.hypot(Math.abs(r) - hw, b - 0.33) > 0.4, `${id}: paint in a corner`); }
      assert.ok(runs.length > 7, `${id}: ${runs.length} strokes`); for (const q of runs) { assert.ok(q.l < 3.2, `${id}: a stroke of ${q.l} m`); assert.ok(q.w <= 0.16); }
    }
  } assert.ok(jumps > 4);
});
