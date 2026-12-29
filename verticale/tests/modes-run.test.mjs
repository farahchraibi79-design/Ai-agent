// Whole runs of every mode on a real mountain, skied by the autopilot, without a picture.
import test from 'node:test';
import assert from 'node:assert/strict';
import { game } from '../tools/headless-map.mjs';
import { fakeGame } from './support/fake-game.mjs';
const { createMode } = await game('modes/index.js'), { Path } = await game('modes/path.js'), { decode } = await game('modes/ghost.js'), g = await fakeGame('chamonix'), count = (type) => g.log.filter((e) => e[0] === type).length;
const start = (opts, pilot = { skill: 0.7 }) => { const m = createMode(g, { ...opts }); g.start(m, pilot); return m; };

test('race: countdown holds the skier, then every gate is judged, the run-out stops him, results are complete', () => {
  const m = start({ mode: 'gs' }); assert.equal(g.phase, 'countdown'); assert.equal(m.holding, true); const y = g.physics.state.pos.y; g.run(1); assert.equal(g.physics.state.pos.y, y); assert.equal(m.hud().time, 0);
  g.run(300, () => { const h = m.hud(); assert.ok(h.progress >= 0 && h.progress <= 1 && Number.isFinite(h.total)); }); const r = g.ended; assert.ok(r, 'run:end'); assert.equal(count('run:countdown'), 3); assert.equal(count('run:go'), 1); assert.equal(r.mode, 'gs'); assert.ok(r.reward.xp >= 0);
  if (!r.dnf) { assert.equal(count('gate'), m.course.gates.length); assert.equal(r.splits.length, 3); assert.ok(r.splits.every((s, i, a) => !i || s.time > a[i - 1].time)); assert.ok(r.time > 40 && r.time < 200); assert.equal(r.total, r.time + r.penalty); assert.ok(r.drop > 150); } assert.ok(g.physics.state.speed < 6, `still at ${g.physics.state.speed}`); m.exit();
});
test('race: ghost of the best run is kept and can be raced', async () => {
  const m = start({ mode: 'gs' }); g.run(4.2); const s = g.physics.state; m.splits = m.reference.at.map((t, index) => ({ index, label: `Inter ${index + 1}`, time: t, delta: 0 })); g.run(6); m.complete(); await new Promise((ok) => setTimeout(ok, 5)); const text = g.ctx.storage.get(`ghost.${m.key}`, null); assert.ok(decode(text).n > 50); assert.ok(s); m.exit();
});
test('duel against a rival: same course, gap in seconds, a winner', () => {
  const m = start({ mode: 'duel', rival: 'facile' }); assert.ok(m.other); g.run(12); const h = m.hud(); assert.equal(h.rival.name, 'Lucas'); assert.ok(Math.abs(h.position.delta) < 6); assert.ok(m.other.state.distance > 30, 'the rival skis'); m.time = 60; m.complete(); g.run(6); assert.ok(g.ended); assert.equal(typeof g.ended.won, 'boolean'); assert.ok(Number.isFinite(g.ended.gapToRival)); const late = m.other.state.pos.clone(); m.replayFrame(1 / 60, null, g.physics.state, true, m.tapeAt + 3); assert.ok(m.other.state.pos.distanceTo(late) > 15, 'the rival is replayed too'); m.exit();
});
test('free skiing: turns and points, ends on demand', () => { const m = start({ mode: 'free', piste: g.ctx.map.json.pistes[0].id }); g.run(60); const h = m.hud(); assert.ok(h.score > 100, `score ${h.score}`); assert.ok(count('turn') > 4); m.finishNow(); g.run(1); assert.ok(g.ended.scored && g.ended.parts.length && g.ended.turns > 4); m.exit(); });
test('park: jumps are recognised and marked', () => { const m = start({ mode: 'park' }, { skill: 1 }); g.run(120); m.finishNow(); g.run(1); assert.ok(g.ended.tricks.length >= 2, `tricks ${g.ended.tricks.length}`); assert.ok(g.ended.score > 0); m.exit(); });
test('avalanche: the opening shot releases the slab, a motionless skier is buried', () => { const m = start({ mode: 'avalanche' }); assert.equal(m.holding, true); g.run(5); assert.equal(m.holding, false); assert.equal(count('avalanche:start'), 1); g.ctx.input.override = (dt, i) => { i.brake = 1; i.tuck = 0; i.steer = 0; }; g.run(60); assert.equal(count('avalanche:buried'), 1); assert.equal(g.ended.survived, false); assert.ok(g.ended.time > 8); m.exit(); });
test('avalanche: reaching the valley saves', () => { const m = start({ mode: 'avalanche', skipCountdown: true }); g.run(3); m.end = m.where.s + 5; g.run(12); assert.equal(g.ended.survived, true); assert.equal(g.ended.medal, 'gold'); m.exit(); });
test('school: a gentle slope, five steps, each announced', () => {
  const m = start({ mode: 'school' }, { skill: 0.5 }), P = new Path(m.piste.points); assert.ok(P.project(g.physics.state.pos.x, g.physics.state.pos.z).dist < 5); assert.equal(m.hud().lesson.step, 1); for (let k = 0; k < 5; k++) { m.out.progress = 1; m.out.done = true; m.pauseT = 0; g.run(0.05); } g.run(3); assert.ok(g.ended); assert.equal(g.ended.lesson.steps, 5); assert.equal(count('lesson') >= 5, true); m.exit();
});
test('leaving a mode removes everything it installed', async () => { const settle = () => new Promise((ok) => setTimeout(ok, 60)); await settle(); const before = g.ctx.scene.children.length; for (const mode of ['free', 'duel', 'avalanche', 'park', 'school']) { const m = start({ mode }); assert.ok(m.title && m.hud().title, mode); g.run(0.5); m.exit(); } await settle(); assert.equal(g.ctx.scene.children.length, before); });
