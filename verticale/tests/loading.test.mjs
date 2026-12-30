// Mountains that load, fail, are given up and load again: the real jobs in real threads (tests/support/browser.mjs).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { game } from '../tools/headless-map.mjs';
import { Worker, boot, net } from './support/browser.mjs';
globalThis.Worker = Worker;
const { giveUp, openMountain, release } = await game('core/mountain.js'), { cancel, closePool, resetPool, run } = await game('core/pool.js'), { bytes } = await game('core/bytes.js'), { LoadError } = await game('core/errors.js');
const Q = { tier: 'low' }, kind = (k) => (e) => e instanceof LoadError && e.kind === k; after(() => resetPool());
const whole = async (m) => { const [map, nature, shade] = await Promise.all([m.map, m.nature, m.shade, m.files]); assert.equal(map.id, m.id); assert.ok(nature.obstacles.keys.length > 100); assert.equal(shade.normals.length, map.near.w * map.near.h * 2); return map; };

test('opening another mountain gives up the first one, and the second is complete', async () => {
  const a = openMountain('kitzbuhel', Q), b = openMountain('chamonix', Q); assert.notEqual(a, b); await assert.rejects(a.map, kind('aborted')); await assert.rejects(a.shade, kind('aborted')); const map = await whole(b); assert.ok(map.trees.count > 1000);
  assert.equal(openMountain('chamonix', Q), b, 'asked again: the work in progress'); giveUp(b); assert.ok(closePool()); assert.equal(boot.alive, 0);
});
test('a first mountain that is already half way does not disturb the second', async () => {
  const a = openMountain('zermatt', Q); await a.map; const b = openMountain('chamonix', Q); await assert.rejects(a.shade, kind('aborted')); await whole(b); release(b); giveUp(b); assert.ok(closePool());
});
test('a file that never arrives: a network error, then the same mountain loads', async () => {
  net.fail = (url) => url.endsWith('chamonix/far_color.webp'); const a = openMountain('chamonix', Q); await assert.rejects(a.files, kind('network')); giveUp(a); net.fail = null; const b = openMountain('chamonix', Q); assert.notEqual(a, b); await whole(b); giveUp(b); closePool();
});
test('a download that fails once is tried again', async () => {
  let n = 0; net.fail = (url) => url.endsWith('stars.bin') && ++n < 3; const url = new URL('../www/assets/sky/stars.bin', import.meta.url).href; assert.ok((await bytes(url)).byteLength > 1000); assert.equal(n, 3); net.fail = null; const stop = new AbortController(); stop.abort(); await assert.rejects(bytes(url, stop.signal), kind('aborted')); await assert.rejects(bytes(`${url}x`), kind('network'));
});
test('a worker whose script is lost is replaced; when none starts, the jobs reject and later ones work', async () => {
  resetPool(); boot.made = 0; boot.fail = (n) => n === 1; const json = { near: { x0: 0, z0: 0, w: 64, h: 64, res: 2 }, pistes: [] }, job = () => run('lateral', { json, cell: 4 }); assert.ok((await job()).w > 0); assert.equal(boot.made, 2);
  resetPool(); boot.fail = () => true; await assert.rejects(job(), kind('worker')); boot.fail = null; assert.ok((await job()).w > 0);
});
test('a message that cannot be sent, a job that throws and a cancelled group leave the pool usable', async () => {
  const gone = new ArrayBuffer(8); structuredClone(gone, { transfer: [gone] }); await assert.rejects(run('lateral', { gone }, { transfer: [gone] }), kind('internal')); await assert.rejects(run('lateral', null), kind('internal'));
  const group = {}, l = [run('shade', { dir: 'x' }, { lane: 'a', group }), run('shade', { dir: 'x' }, { lane: 'a', group })]; cancel(group); for (const p of l) await assert.rejects(p, kind('aborted')); await assert.rejects(run('shade', { dir: 'x' }, { lane: 'a', last: true }), /not in this worker/); assert.ok(closePool());
});
