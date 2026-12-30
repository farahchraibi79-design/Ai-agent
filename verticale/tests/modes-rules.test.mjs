// Race referee, splits, tricks, scoring, pursuit, governor, ghosts and replay tape, fed with fake states. No browser, no mountain.
import test from 'node:test';
import assert from 'node:assert/strict';
import { game } from '../tools/headless-map.mjs';

const { Referee, prepareGate, cross, splitGates, paceTime, paceSplits, raceRule, rowLimit, PENALTY } = await game('modes/gates.js'), { judge, landing, AirTracker } = await game('modes/tricks.js'), { StyleScorer, Combo, TurnCounter, NearMiss, COMBO_LIFE } = await game('modes/scoring.js');
const { Path } = await game('modes/path.js'), { pickCourse, layCourse } = await game('modes/courses.js'), { Pursuit, frontLead } = await game('modes/pursuit.js'), { Governor, LEVELS } = await game('modes/governor.js');
const { GhostRecorder, GhostPlayer, GhostStore, ghostPenalties, decode, GHOST_HZ } = await game('modes/ghost.js'), { Recorder } = await game('modes/recorder.js'), { createSkierState } = await game('player/physics.js'), { GapMeter } = await game('modes/duel.js');
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} is not within ${e} of ${b}`);
const TAU = Math.PI * 2;
/** Straight course down +z: heading 180, right-hand side = -x. */
const course = (n = 6, gap = 20) => ({ start: [0, 0, 180], finish: [0, gap * (n + 1), 180], gates: Array.from({ length: n }, (_, i) => ({ x: 0, z: gap * (i + 1), heading: 180, width: 6, turn: i % 2 ? 1 : -1 })) });
function ride(ref, points, v = 20) { let t = 0, [px, pz] = points[0]; for (let i = 1; i < points.length; i++) { const [ax, az] = points[i - 1], [bx, bz] = points[i], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / (v / 120))), dt = L / n / v; for (let k = 1; k <= n; k++) { const qx = ax + ((bx - ax) * k) / n, qz = az + ((bz - az) * k) / n; ref.advance(px, pz, qx, qz, t, t + dt, v); t += dt; px = qx; pz = qz; } } return t; }

test('a gate is crossed inside, outside, and only downhill', () => {
  const g = prepareGate({ x: 10, z: 50, heading: 180, width: 6 }), o = {};
  assert.equal(cross(g, 10, 49, 10, 51, o), true); near(o.t, 0.5); near(o.margin, 3);
  assert.equal(cross(g, 14, 49.9, 14, 50.1, o), true); near(o.margin, -1); near(o.lateral, -4);
  assert.equal(cross(g, 10, 51, 10, 49, o), false, 'uphill does not count'); assert.equal(cross(g, 10, 40, 10, 45, o), false);
});
test('gate crossing time has sub-step precision', () => {
  const times = [], r = new Referee(course(3), { onGate: (i, ok, t) => times.push(t), onFinish: (t) => times.push(t) }); r.advance(0, 0, 0, 100, 0, 4); assert.deepEqual(times.map((t) => +t.toFixed(6)), [0.8, 1.6, 2.4, 3.2]); assert.equal(r.finished, true);
});
test('a clean run has no penalty', () => { const r = new Referee(course(6)); ride(r, [[0, 0], [0, 150]]); assert.deepEqual([r.passed, r.missed, r.penalty, r.finished], [6, 0, 0, true]); });
test('a missed gate costs its penalty and the race goes on', () => {
  const log = [], r = new Referee(course(6), { onGate: (i, ok) => log.push(ok) }); ride(r, [[0, 0], [0, 30], [5, 38], [5, 42], [0, 50], [0, 150]]); assert.deepEqual(log, [true, false, true, true, true, true]); assert.equal(r.penalty, PENALTY); assert.equal(r.finished, true);
});
test('three misses in a row disqualify, three scattered ones do not', () => {
  const a = new Referee(course(6)); ride(a, [[0, 0], [8, 15], [8, 150]]); assert.equal(a.disqualified, true); assert.equal(a.missed, 3); assert.equal(a.finished, false);
  const b = new Referee(course(6)); ride(b, [[0, 0], [5, 18], [5, 22], [0, 30], [0, 50], [5, 58], [5, 62], [0, 70], [0, 90], [5, 98], [5, 102], [0, 110], [0, 150]]); assert.deepEqual([b.missed, b.disqualified, b.finished, b.penalty], [3, false, true, 3 * PENALTY]);
});
test('a gate skipped by going round it is missed when the next one is reached', () => {
  const c = course(3); c.gates[1].heading = 90; c.gates[1].x = -30; const log = [], r = new Referee(c, { onGate: (i, ok) => log.push([i, ok]) }); r.advance(0, 0, 0, 25, 0, 1); r.advance(0, 25, 0, 65, 1, 2); assert.deepEqual(log, [[0, true], [1, false], [2, true]]);
});
test('poles: brushed inside, knocked over in a straddle, untouched in the middle', () => {
  const hits = [], gates = [], r = new Referee(course(4), { onHit: (i, side) => hits.push([i, side]), onGate: (i, ok, t, s) => gates.push([ok, s]) }); // right-hand side is -x
  ride(r, [[-2.85, 15], [-2.85, 25], [0, 30], [0, 45], [3.08, 55], [3.08, 65], [0, 70], [0, 85]]); assert.deepEqual(hits, [[0, 1], [2, -1]]); assert.deepEqual(gates, [[true, false], [true, false], [false, true], [true, false]]);
});
test('finish line is not triggered from the far side of the mountain', () => { const c = course(6); const r = new Referee(c); r.advance(60, 135, 60, 145, 0, 1); assert.equal(r.finished, false); });
test('intermediate gates and pace times', () => {
  assert.deepEqual(splitGates(4), []); assert.equal(splitGates(6).length, 1); assert.equal(splitGates(20).length, 2); assert.equal(splitGates(60).length, 3); for (const n of [6, 20, 60]) for (const i of splitGates(n)) assert.ok(i > 0 && i < n - 1);
  near(paceTime(1, 100), 100, 0.01); assert.ok(paceTime(0.5, 100) > 50); let p = 0; for (let f = 0.05; f <= 1; f += 0.05) { const t = paceTime(f, 80); assert.ok(t > p); p = t; }
});

test('path: projection, side and position agree', () => {
  const p = new Path([[0, 0, 40], [100, 0, 40], [100, 100, 20]]), o = { ...p.project(50, 5) }; near(o.s, 50); near(o.lateral, 5); near(p.project(105, 50).lateral, -5); near(p.project(-10, 0).s, -10); const a = {}; p.at(150, a); near(a.x, 100); near(a.z, 50); near(a.width, 30);
  const s = Path.smooth([[0, 0, 30], [50, 5, 30], [100, 60, 30], [100, 160, 30]], 5); for (let k = 0; k < s.length; k += 7) { s.at(k, a); near(s.project(a.x, a.z).s, k, 0.6); }
});
test('a course is laid on a piste when the mountain has none for the discipline', () => {
  const json = { pistes: [{ id: 'p', name: 'Test', level: 'rouge', points: Array.from({ length: 60 }, (_, i) => [i * 25, i * i * 0.3, 40]) }], courses: [] };
  for (const d of ['sl', 'gs', 'dh']) { const c = pickCourse(json, { discipline: d }); assert.equal(c.discipline, d); assert.ok(c.gates.length >= 6); assert.ok(c.medals.gold < c.medals.silver && c.medals.silver < c.medals.bronze); const r = new Referee(c); ride(r, [c.start, ...c.gates.map((g) => [g.x, g.z]), [c.finish[0] + (c.finish[0] - c.gates.at(-1).x) * 0.1, c.finish[1] + (c.finish[1] - c.gates.at(-1).z) * 0.1]]); assert.deepEqual([d, r.missed, r.finished], [d, 0, true]); }
  assert.equal(pickCourse({ ...json, courses: [{ id: 'a', discipline: 'gs' }] }, { discipline: 'gs' }).id, 'a'); assert.equal(layCourse(json, 'gs').gates[0].turn * layCourse(json, 'gs').gates[1].turn, -1);
});

test('tricks are named like skiers name them', () => {
  const n = (yaw, pitch = 0, roll = 0, grab = null, time = 1.2) => judge({ yaw: yaw * Math.PI / 180, pitch: pitch * Math.PI / 180, roll: roll * Math.PI / 180, grab, grabTime: 0.5, time }).name;
  assert.equal(n(182), '180'); assert.equal(n(-352), '360'); assert.equal(n(530), '540'); assert.equal(n(700), '720'); assert.equal(n(0, 355), 'Backflip'); assert.equal(n(0, -340), 'Frontflip'); assert.equal(n(0, 715), 'Double Backflip'); assert.equal(n(715, 60, 80), 'Cork 720'); assert.equal(n(360, 0, 0, 'mute'), '360 Mute'); assert.equal(n(10, 0, 0, 'japan'), 'Saut Japan'); assert.equal(n(90), 'Saut'); assert.equal(n(0, 0, 0, null, 0.4), '');
});
test('harder, held and cleaner is worth more', () => {
  const p = (yaw, o = {}, clean = 0.8) => judge({ yaw, pitch: 0, roll: 0, grab: null, grabTime: 0, time: 1.4, ...o }, clean).points; assert.ok(p(TAU) > p(Math.PI)); assert.ok(p(2 * TAU) > 2 * p(TAU) * 0.9); assert.ok(p(TAU, { grab: 'mute', grabTime: 0.8 }) > p(TAU)); assert.ok(p(TAU, {}, 0.95) > p(TAU, {}, 0.5)); assert.ok(landing(0) > 0); assert.ok(p(TAU, { time: 2.4 }) > p(TAU));
});
test('the air tracker keeps the longest grab', () => { const a = new AirTracker(), s = createSkierState(); s.airborne = true; for (let i = 0; i < 120; i++) { s.air.yaw = (i / 120) * TAU; s.grab = i > 20 && i < 30 ? 'tail' : i > 40 && i < 100 ? 'mute' : null; a.update(1 / 120, s); } assert.equal(a.grab, 'mute'); near(a.time, 1, 1e-6); near(a.yaw, TAU, 0.1); });

test('linked turns are counted, carving is measured, the combo grows and dies', () => {
  const ev = [], sc = new StyleScorer(null, { emit: (t, p) => ev.push([t, { ...p }]), nearMiss: false }), s = createSkierState(); s.speed = 16; s.vel.set(0, 0, 16); s.surface.powder = 0;
  for (let i = 0; i < 120 * 12; i++) { const w = Math.sin((i / 120) * Math.PI); s.edge = w * 0.9; s.heading += w * 0.9 * (1 / 120); s.carve = 0.95; s.load = 1 + Math.abs(w); sc.update(1 / 120, s); }
  assert.ok(sc.count >= 10 && sc.count <= 12, `turns ${sc.count}`); assert.ok(ev.filter((e) => e[0] === 'turn').at(-1)[1].linked >= 10); assert.ok(sc.combo.value > 1); assert.ok(sc.score > 500); assert.ok(sc.parts.turns > sc.parts.speed); assert.ok(sc.carved > 5, 'clean turns are counted');
  const before = sc.score; s.edge = 0; s.speed = 3; for (let i = 0; i < 120 * (COMBO_LIFE + 1); i++) sc.update(1 / 120, s); assert.equal(sc.combo.value, 1); assert.equal(sc.score, before); assert.ok(ev.some((e) => e[0] === 'combo:end'));
});
test('wiggling on the spot is not a turn', () => { let n = 0; const c = new TurnCounter(() => n++), s = createSkierState(); s.speed = 12; for (let i = 0; i < 600; i++) { s.edge = Math.sin(i * 0.3) * 0.5; s.heading += s.edge * 0.002; c.update(1 / 120, s); } assert.equal(n, 0); });
test('landing a trick banks it once, repeating it is worth less, a fall breaks the combo', () => {
  const sc = new StyleScorer(null, { nearMiss: false }), s = createSkierState(); const jump = () => { s.airborne = true; for (let i = 0; i < 150; i++) { s.air.yaw = (i / 150) * TAU; sc.update(1 / 120, s); } s.airborne = false; return sc.land({ airTime: 1.25, clean: 0.8, impact: 3 }); }; const a = jump(); assert.equal(a.name, '360'); sc.combo.reset(); const b = jump(); assert.ok(b.points < a.points); assert.equal(sc.tricks.length, 2); assert.equal(sc.land({ airTime: 0.2, clean: 1 }), null); sc.crash(); assert.equal(sc.combo.value, 1);
});
test('a close pass counts once, hitting does not', async () => {
  const { Obstacles } = await game('core/map.js'), o = new Obstacles(), log = []; o.add({ x: 1.2, z: 20, r: 0.3, kind: 'tree' }); o.add({ x: 9, z: 40, r: 0.3, kind: 'tree' }); const n = new NearMiss(o, (k, d) => log.push([k, d])), s = createSkierState(); s.speed = 20; s.vel.set(0, 0, 20); for (let z = 0; z < 60; z += 20 / 120) { s.pos.set(0, 0, z); n.update(1 / 120, s); } assert.equal(log.length, 1); assert.equal(log[0][0], 'tree'); near(log[0][1], 0.9, 0.05);
  log.length = 0; n.reset(); for (let z = 0; z < 40; z += 20 / 120) { s.pos.set(0, 0, z); s.crashed = z > 19; n.update(1 / 120, s); } assert.equal(log.length, 0);
});
test('combo multiplier is capped', () => { const c = new Combo(); for (let i = 0; i < 200; i++) c.hit(10); assert.equal(c.value, 8); assert.equal(c.hit(10), 80); });

test('avalanche: a steady skier escapes, a slow one and a fallen one do not, and it never teleports', () => {
  const run = (speed, { fall = 0, rest = 4.5, length = 2300 } = {}) => { const p = new Pursuit({ start: 33, length: length - 90 }); let s = 95, t = 0, low = 1e9, prev = p.v; p.release(); for (; t < 300 && !p.caught && s < length - 14; t += 1 / 60) { let v = speed(t); if (fall && t > fall && t < fall + rest) v = 0; s += v / 60; p.update(1 / 60, s, v); assert.ok(Math.abs(p.v - prev) <= 0.13, `jump of ${p.v - prev} m/s`); prev = p.v; if (t > 6) low = Math.min(low, p.gap); } return { t, caught: p.caught, low, s }; };
  const go = (v) => (t) => Math.min(v, 1 + t * 3); const good = run(go(20)); assert.equal(good.caught, false); assert.ok(good.low < 40, `never close: ${good.low}`); assert.equal(run(go(14)).caught, false); assert.equal(run(go(28)).caught, false); assert.equal(run(go(6)).caught, true); const varied = run((t) => Math.min(19 + 6 * Math.sin(t * 0.35), 1 + t * 3)); assert.equal(varied.caught, false);
  assert.equal(run(go(20), { fall: 34, rest: 4 }).caught, true); assert.equal(run(go(20), { fall: 44, rest: 2.5 }).caught, false, 'a short fall with a lead is survived'); assert.ok(run(go(6)).t > 12, 'even a beginner gets a chance');
});
test('the lobes flank the skier and leave his line free', () => { for (let t = 0; t < 20; t += 0.7) { assert.ok(Math.abs(frontLead(0, t)) < 5); assert.ok(frontLead(36, t) > 40); assert.ok(frontLead(-36, t) > 40); } });

test('governor: silent at first, steps down when slow, back up slowly, gives up on a capped display', () => {
  const feed = (g, dt, sec) => { let n = 0; for (let t = 0; t < sec; t += dt) if (g.sample(dt)) n++; return n; }; let g = new Governor(); assert.equal(feed(g, 1 / 30, 4.5), 0); assert.ok(feed(g, 1 / 38, 3) >= 1); assert.ok(g.level > 0);
  g = new Governor(); assert.equal(feed(g, 1 / 60, 120), 0, 'a smooth game is left alone'); g = new Governor(); for (let i = 0, t = 0; t < 40; i++) { const dt = [1 / 50, 1 / 55, 1 / 60.2, 1 / 60.2, 1 / 60.2][g.level]; g.sample(dt); t += dt; } assert.ok(g.level >= 1 && g.level <= 3, `level ${g.level}`); const down = g.level; feed(g, 1 / 60, 20); assert.ok(g.level <= down);
  g = new Governor(); feed(g, 1 / 30, 60); assert.ok(g.level === 0 && g.cap > 0.03, 'a 30 Hz cap is not worth a blurry picture'); assert.equal(LEVELS[0], 1);
  g.settle(); feed(g, 1 / 60, 30); assert.equal(g.cap, 0, 'the cap is forgotten when it goes'); assert.ok(g.clean > 15); feed(g, 1 / 38, 2); assert.ok(g.level > 0, 'and the governor works again');
  g = new Governor({ target: 1 / 30 }); assert.ok(g.hold(2)); feed(g, 1 / 60, 300); assert.equal(g.level, 2, 'a hot phone stays at half load'); g.hold(0); g.target = 1 / 60; feed(g, 1 / 60, 120); assert.equal(g.level, 0);
});

test('ghost: round trip, size and smooth playback', () => {
  const r = new GhostRecorder(), s = createSkierState(); let t = 0; for (; t < 100; t += 1 / 120) { s.pos.set(Math.sin(t * 0.8) * 12, 2300 - t * 7, t * 18); s.heading = Math.sin(t * 0.8 + 1.57) * 0.5 + 3.1; s.lean = Math.sin(t * 0.8) * 0.7; s.flex = 0.4 + 0.2 * Math.sin(t * 3); r.sample(t, s); }
  const text = r.encode(), d = decode(text); assert.equal(d.hz, GHOST_HZ); assert.ok(Math.abs(d.n - 2000) <= 1); assert.ok(text.length < 32000, `size ${text.length}`); const p = new GhostPlayer(d), o = createSkierState(); let worst = 0; for (let k = 0.5; k < 99; k += 0.0137) { p.sample(k, o); worst = Math.max(worst, Math.hypot(o.pos.x - Math.sin(k * 0.8) * 12, o.pos.y - (2300 - k * 7), o.pos.z - k * 18)); } assert.ok(worst < 0.2, `drift ${worst}`); near(o.speed, 20, 2.5); assert.equal(decode('garbage'), null); assert.equal(decode(''), null);
});
test('ghost store is bounded and drops the oldest', () => {
  const m = new Map(), store = { get: (k, d) => (m.has(k) ? m.get(k) : d), set: (k, v) => m.set(k, v) }, g = new GhostStore(store, 1000); for (let i = 0; i < 5; i++) g.put(`c${i}`, 'x'.repeat(300), 60 + i); assert.equal(g.has('c0'), false); assert.equal(g.has('c4'), true); assert.ok(m.get('ghosts').reduce((n, e) => n + e.size, 0) <= 1000); assert.equal(m.get('ghost.c0'), null); assert.equal(g.put('big', 'x'.repeat(2000)), false); m.set('ghosts', 'broken'); assert.equal(g.has('c4'), false);
});
test('tape: replays every field with interpolation, wraps in fixed memory', () => {
  const s = createSkierState(), r = new Recorder({ hz: 40, seconds: 5, extra: 2 }); r.bind(s); for (let i = 0; i < 120 * 8; i++) { const t = i / 120; s.pos.set(t * 10, 5, 0); s.heading = ((t * 2 + Math.PI) % TAU) - Math.PI; s.airborne = Math.floor(t) % 2 === 1; s.grab = s.airborne ? 'mute' : null; s.skis[1].load = t; r.sample(1 / 120, [t, 1]); }
  assert.ok(r.data.length <= 200 * 140); near(r.duration, 5, 0.05); const x = [0, 0]; r.read(2, x); near(s.pos.x, (r.offset + 2) * 10, 0.3); near(x[0], r.offset + 2, 0.03); assert.equal(s.grab, s.airborne ? 'mute' : null); near(s.skis[1].load, r.offset + 2, 0.03); r.read(99); assert.ok(Number.isFinite(s.heading));
});
test('the gold pace: measured shares when the course has them, null when it does not', () => { const c = course(4); assert.equal(paceSplits(c, [1], 100), null); c.pace = [2000, 4500, 7000, 9000]; assert.deepEqual(paceSplits(c, [1, 2], 80), [36, 56]); });
test('the rule told on the course screen is the rule applied', () => { for (const a of [0, 0.49, 0.5, 1]) assert.ok(raceRule(a).includes(rowLimit(a) === 5 ? 'Cinq portes manquées de suite' : 'Trois portes manquées de suite')); assert.match(raceRule(1), new RegExp(`coûte ${{ 2: 'deux' }[PENALTY]} secondes`)); });
test('a ghost keeps his penalties: found again on his path, as many as in his official time', () => {
  const c = course(6), rec = new GhostRecorder(), s = createSkierState(); let t = 0; for (let z = 0; z <= 140; z += 20 / 120, t += 1 / 120) { s.pos.set(z > 30 && z < 50 ? 9 : 0, 0, z); rec.sample(t, s); } const d = decode(rec.encode()), raw = (d.n - 1) / d.hz;
  const at = ghostPenalties(d, c, raw + PENALTY); assert.equal(at.length, 1); assert.ok(Math.abs(at[0] - 2) < 0.1, `gate 2 is passed at 2 s, not ${at[0]}`); assert.deepEqual(ghostPenalties(d, c, raw), [], 'the official time decides'); assert.equal(ghostPenalties(d, c, raw + 2 * PENALTY).length, 2);
});
test('duel gap in seconds', () => { const g = new GapMeter(500); let d = 0; for (let t = 0; t < 20; t += 1 / 60) d = g.update(t * 20, Math.max(0, t - 0.5) * 20, t); near(d, -0.5, 0.05); });
