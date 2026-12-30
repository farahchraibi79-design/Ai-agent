/** The baked prop models stay inside their budget and every model the code relies on exists with its anchors. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { game } from '../tools/headless-map.mjs';

const dir = new URL('../www/assets/props/', import.meta.url), raw = gunzipSync(readFileSync(new URL('models.bin', dir))), hl = raw.readUInt32LE(0), head = JSON.parse(raw.subarray(4, 4 + hl).toString());

test('asset weight', () => { const total = readdirSync(dir).reduce((s, f) => s + statSync(new URL(f, dir)).size, 0); assert.ok(total < 4e6, `${total} bytes`); });
test('models, levels of detail and anchors', () => {
  const need = { chalet0: ['smoke', 'glow'], chalet1: ['smoke'], chalet2: ['smoke'], restaurant: ['sign', 'seat', 'stand', 'smoke'], hut: ['sign', 'cross'], station: ['name', 'front', 'queue'], gstation: ['sign', 'queue'], mast: [], footing: [], head: ['plate'], chair: ['seat'], cabin: [], groomer: ['glow', 'beacon'],
    fangun: ['jet'], lance: ['jet'], flood: ['glow'], starthut: ['clock', 'sign', 'starter', 'coach'], startopen: ['clock'], finish: ['banner', 'pad'], board: ['screen', 'title'], cell: [], tower: ['side', 'stand'], signpost: ['slot'], flagpole: ['flag'], tent: ['sign', 'stand'] };
  for (const [n, anchors] of Object.entries(need)) { const m = head[`${n}@0`]; assert.ok(m, n); assert.ok(head[`${n}@1`], `${n}@1`); for (const a of anchors) assert.ok(m.a[a]?.length, `${n}.${a}`); assert.ok(head[`${n}@1`].i < m.i * 0.6, `${n}: far model too heavy`); }
  for (const n of ['stand', 'clap', 'cheer', 'flag', 'bell', 'photo', 'rake', 'starter', 'skier', 'sit', 'bench']) for (const l of [0, 1, 2]) { const m = head[`p_${n}@${l}`]; assert.ok(m, `p_${n}@${l}`); assert.equal(m.o.length, 7, 'second pose missing'); assert.ok(m.i / 3 < [3200, 900, 320][l], `p_${n}@${l}: ${m.i / 3} triangles`); }
});
test('indices stay inside the vertex range', async () => { const { unplane } = await game('world/nature/planes.js'); for (const [n, m] of Object.entries(head)) { const at = 4 + hl + m.o[5], I = unplane(raw.subarray(at, at + m.i * 2), new Uint16Array(m.i), m.i, 1); let hi = 0; for (const i of I) if (i > hi) hi = i; assert.ok(hi < m.n, n); } });
