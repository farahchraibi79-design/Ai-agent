// Simulated people with a thumb (tools/feel) on the real mountain, through the real touch layer. What they need to have fun, with the help at its default.
import test from 'node:test';
import assert from 'node:assert/strict';
import { play, phone, load } from '../tools/feel/play.mjs';

const median = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];

test('first run: somebody who has never played links turns within twenty seconds, learns to brake, and does not get stuck', async () => {
  const R = []; for (const seed of [1, 2, 3, 4, 5]) R.push(await play('chamonix', { mode: 'free', piste: 'parsa' }, 'beginner', { seconds: 60, seed, coach: true }));
  for (const r of R) { assert.ok(r.linked !== null && r.linked < 20, `linked turns at ${r.linked} s`); assert.ok(r.turns > 14, `${r.turns} turns`); assert.ok(r.stallMax < 4, `stands still for ${r.stallMax.toFixed(1)} s`); assert.ok(r.crashes.length <= 1); assert.ok(r.off < 5, `${r.off.toFixed(0)} s off the piste`); }
  assert.ok(median(R.map((r) => r.d30)) > 100, `${median(R.map((r) => r.d30)).toFixed(0)} m in 30 s`); assert.ok(median(R.map((r) => r.coachDone ?? 99)) < 30, 'the four gestures are learnt');
});

test('a beginner finishes his first giant slalom; a good player skis it clean and is clearly faster', async () => {
  const G = await phone('chamonix'), run = (who, seed) => play('chamonix', { mode: 'gs', course: 'gs1' }, who, { G, seconds: 330, seed }), a = await run('beginner', 11), b = await run('good', 11), c = await run('expert', 11);
  assert.ok(a.results && !a.results.dnf, `beginner: ${a.results?.dnf ?? 'no result'}`); assert.equal(b.missed + b.crashes.length, 0, 'the good player is clean'); assert.ok(b.results.medal === 'silver' || b.results.medal === 'gold', `good: ${b.results.total.toFixed(1)} s, ${b.results.medal}`); assert.equal(c.results.medal, 'gold', `expert: ${c.results.total.toFixed(1)} s`); assert.ok(c.results.total < b.results.total && b.results.total < a.results.total * 0.75);
});

test('gold pace is the pace of the people who win gold: at that speed the gap stays under a second at every intermediate', async () => {
  const { splitGates, paceSplits } = await load('modes/gates.js'); for (const id of ['gs1', 'sl1', 'dh1']) { const G = await phone('chamonix'), c = G.map.json.courses.find((q) => q.id === id), r = (await play('chamonix', { mode: c.discipline, course: id }, 'good', { G, seconds: 330, seed: 7, attempt: 3 })).results, ref = paceSplits(c, splitGates(c.gates.length), c.medals.gold), k = c.medals.gold / r.total; assert.equal(r.missed, 0); r.splits.forEach((s, i) => assert.ok(Math.abs(s.time * k - ref[i]) < 0.6, `${id} inter ${i + 1}: ${(s.time * k - ref[i]).toFixed(2)} s`)); }
});

test('anybody can stop, and go again', async () => {
  for (const who of ['beginner', 'casual', 'good']) { let t0 = null, t1 = null, t2 = null; await play('chamonix', { mode: 'free', piste: 'charlanon', traffic: false }, who, { seconds: 60, seed: 3, each: (G, h) => { const s = G.state; if (t0 === null && G.t > 16 && !s.airborne && !s.crashed) { t0 = G.t; h.stopping = h.learned = true; } if (t0 !== null && t1 === null && s.speed < 0.6) t1 = G.t; if (t1 !== null && t2 === null && G.t > t1 + 1) { h.stopping = false; h.fearT = 0; if (s.speed > 3) t2 = G.t; } }, until: () => t2 !== null }); assert.ok(t1 - t0 < 7, `${who} stops in ${(t1 - t0).toFixed(1)} s`); assert.ok(t2 - t1 < 6, `${who} skis again after ${(t2 - t1).toFixed(1)} s`); }
});

test('the thumb is obeyed at once: the body moves within 120 ms, a full turn may be braked, a lost finger does not keep the stick', async () => {
  const G = await phone('chamonix'), s = G.state; G.start({ mode: 'free', piste: 'charlanon', traffic: false, skipCountdown: true }); const P = {}; G.mode.path.at(300, P); G.physics.reset(P.x, P.z, P.heading * 57.2958, 12); G.press(1, 150, 220); for (let i = 0; i < 60; i++) G.frame();
  const lean = s.lean; let t = 0; G.drag(1, 190, 220); while (Math.abs(s.lean - lean) < 0.026 && t < 0.5) { G.frame(); t += 1 / 60; } assert.ok(t <= 0.12, `${(t * 1000).toFixed(0)} ms`);
  G.drag(1, 214, 270); for (let i = 0; i < 20; i++) G.frame(); const i = G.ctx.input.state; assert.ok(i.steer > 0.9 && i.brake > 0.7, `steer ${i.steer.toFixed(2)}, brake ${i.brake.toFixed(2)}`); G.drag(1, 214, 232); for (let k = 0; k < 20; k++) G.frame(); assert.ok(i.brake < 0.02, 'the arc of the thumb in a hard turn does not brake');
  G.press(1, 150, 220); G.lift(1, 150, 220); G.press(2, 160, 220); G.drag(2, 120, 220); for (let k = 0; k < 12; k++) G.frame(); assert.ok(i.steer < -0.2, 'the new finger steers'); G.lift(2, 120, 220); for (let k = 0; k < 40; k++) G.frame(); assert.equal(i.steer, 0);
});

test('avalanche: a beginner is in danger, a casual player who keeps going gets away', async () => {
  const G = await phone('chamonix'), run = (who) => play('chamonix', { mode: 'avalanche', piste: 'nants' }, who, { G, seconds: 240, seed: 4 }), a = await run('casual'), b = await run('beginner'); assert.equal(a.results.survived, true); assert.ok(b.results.time > 25, `${b.results.time.toFixed(0)} s`);
});
