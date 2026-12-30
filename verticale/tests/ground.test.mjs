// The WebAssembly that prepares a mountain gives exactly what the JavaScript gives.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { game, MAPS } from '../tools/headless-map.mjs';
const { open } = await game('core/jobs/ground.js'), { buildGround, decodeHeights, decodeMasks } = await game('core/mapdecode.js'), { farNodes, meshes } = await game('world/terrain/build.js'), { extents } = await game('world/terrain/tiers.js');
const wasm = () => WebAssembly.compile(readFileSync(new URL('../www/src/core/jobs/ground.wasm', import.meta.url))), same = (a, b, what) => { assert.equal(a.length, b.length, what); let n = 0; for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) n++; assert.equal(n, 0, `${what}: ${n} of ${a.length} differ`); };

for (const id of ['chamonix', 'zermatt', 'kitzbuhel']) test(`${id}: same ground, masks and far mesh`, async () => {
  const dir = `${MAPS}${id}/`, json = JSON.parse(readFileSync(`${dir}map.json`)), rd = (f) => new Uint8Array(readFileSync(dir + f)), fast = await open(wasm), g = json.near;
  const masks = decodeMasks(rd(g.masks), g.maskSize), a = buildGround(decodeHeights(rd(g.file), g), g, masks, json.pistes), b = fast.near(rd(g.file), rd(g.masks), g, json.pistes); same(b.masks.data, masks.data, 'masks'); same(b.data, a.data, 'ground'); assert.deepEqual([b.w, b.h, b.res], [a.w, a.h, a.res]);
  const far = await open(wasm), f = decodeHeights(rd(json.far.file), json.far), o = decodeHeights(rd(json.outer.file), json.outer); same(far.heights(rd(json.far.file), json.far), f, 'far'); same(far.heights(rd(json.outer.file), json.outer), o, 'outer');
  const O = { ...json.outer, data: o }, nodes = farNodes({ ...json.far, data: f }, O), { rect } = extents(json), m = (w) => meshes(json.far, O, nodes, rect, 16, 0.004, 2700, w), p = m(null), q = m(far); assert.deepEqual(q.tris, p.tris); same(q.pos, p.pos, 'vertices'); same(q.idx, p.idx, 'triangles');
});
