import test from 'node:test';
import assert from 'node:assert/strict';
import { PerformanceObserver } from 'node:perf_hooks';
import { game } from '../tools/headless-map.mjs';
import { slope, run } from './support/slope.mjs';
const { Vector3, Quaternion } = await import('three');

const { SkierPhysics, SKIS } = await game('player/physics.js'), { Obstacles } = await game('core/map.js'), { rng } = await game('core/math.js'), { icePatch } = await game('player/physics/snow.js');
const G = 9.81, KMH = 3.6, DEG = Math.PI / 180, dry = { ice: 0, slush: 0, fresh: 0.5 };
const skier = (grade, { ski = 'allmountain', assist = 1, obstacles = null, bus = null, snow = dry, ...o } = {}) => new SkierPhysics(slope(grade, o), obstacles, bus, { ski, assist, snow });
const near = (value, low, high, what) => assert.ok(value >= low && value <= high, `${what}: ${value.toFixed(3)} not in [${low}, ${high}]`);

test('terminal speeds in a tuck are those of real downhill racing', () => {
  const top = (grade, tuck, ski = 'descente') => { const p = skier(grade, { ski }); p.reset(0, 0, 180, 20); run(p, 70, { tuck }); return p.state.speed * KMH; };
  near(top(0.45, 1), 115, 135, 'tuck 45 %'); near(top(0.6, 1), 130, 152, 'tuck 60 %'); near(top(0.3, 1), 90, 115, 'tuck 30 %');
  near(top(0.45, 0), 80, 105, 'upright 45 %'); near(top(0.2, 0, 'allmountain'), 45, 70, 'upright 20 %');
});

test('gliding never creates energy, turning always costs some', () => {
  const r = rng(5);
  for (const steer of [() => 0, () => 0.6, (t) => Math.sin(t * 2.2), () => r() * 2 - 1]) {
    const p = skier(0.3); p.reset(0, 0, 180, 14); let window = null;
    run(p, 25, (t) => ({ steer: steer(t) }), (s) => {
      if (s.push > 0.02) { window = null; return; }
      const e = 0.5 * s.vel.lengthSq() + G * s.pos.y; if (!window) window = { e, n: 0 };
      if (++window.n === 60) { assert.ok(e < window.e + 0.5, `gained ${(e - window.e).toFixed(2)} J/kg in 0.5 s`); window = null; }
    });
  }
});

test('a clean carve follows R = Rsc cos(edge)', () => {
  for (const [ski, v, steer] of [['slalom', 10, 0.9], ['slalom', 8.5, 0.75], ['allmountain', 10.5, 1], ['allmountain', 9, 0.8], ['geant', 12.5, 1], ['geant', 12, 0.9], ['descente', 15.5, 1], ['descente', 15.5, 0.8]]) {
    const p = skier(0, { ski }); p.reset(0, 0, 0, v); let n = 0, sum = 0;
    run(p, 2, { steer }, (s, t) => { if (t > 0.7 && s.carve > 0.9 && Math.abs(s.skid) < 1.5 * DEG) { sum += 1 / Math.abs(s.curve) / (SKIS[ski].radius * Math.cos(s.edge)); n++; } });
    assert.ok(n > 18, `${ski} at ${v} m/s carves cleanly (${n} samples)`); near(sum / n, 0.78, 1.22, `${ski} at ${v} m/s, radius over theory`);
  }
});

test('a turn balances: load, lean and path agree', () => {
  const p = skier(0.05, { ski: 'geant' }); p.reset(0, 0, 0, 17); let lat = 0, n = 0, load = 0, lean = 0;
  run(p, 1.7, { steer: 0.8 }, (s, t) => { if (t > 1) { lat += s.curve * s.speed ** 2; load += s.load; lean += s.lean; n++; } });
  lat /= n; load /= n; lean /= n; near(Math.tan(lean) * G / lat, 0.8, 1.2, 'tan(lean) g over lateral acceleration'); near(load * Math.cos(lean), 0.8, 1.2, 'load along the leaning body');
});

test('the simulation washes out on ice, not on corduroy, and finds the edge again', () => {
  let spot = null; for (let x = 0; x < 400 && !spot; x += 4) for (let z = 200, run = 0; z < 700; z++) { run = icePatch(x, z) > 0.95 ? run + 1 : 0; if (run > 26) { spot = [x, z - run]; break; } }
  const turn = (ice, assist) => { const p = skier(0.55, { assist, snow: { ice, slush: 0, fresh: 0 } }); let worst = 0; p.reset(spot[0], spot[1] - 14, 180, 20); run(p, 3.5, { steer: 1 }, (s) => { worst = Math.max(worst, Math.abs(s.skid)); }); assert.ok(!p.state.crashed); return { worst: worst / DEG, end: Math.abs(p.state.skid) / DEG }; };
  const corduroy = turn(0, 0), icy = turn(1, 0), helped = turn(1, 1); assert.ok(corduroy.worst < 5, `corduroy ${corduroy.worst.toFixed(1)} deg`); assert.ok(icy.worst > 8, `ice ${icy.worst.toFixed(1)} deg`); assert.ok(icy.end < 6, `recovers (${icy.end.toFixed(1)} deg)`); assert.ok(helped.worst < icy.worst, 'the assistance eases off before the edge lets go');
});

test('hockey stop distances are realistic and it is always possible to stop', () => {
  const stop = (grade, v) => { const p = skier(grade); p.reset(0, 0, 180, v); const t = run(p, 30, { brake: 1 }, (s) => s.speed < 0.2); assert.ok(t < 29, `stops on ${grade * 100} %`); assert.ok(!p.state.crashed); return p.state.distance; };
  near(stop(0, 50 / KMH), 9, 22, 'flat, from 50 km/h'); near(stop(0.3, 50 / KMH), 12, 30, '30 %, from 50 km/h'); near(stop(0.5, 80 / KMH), 25, 75, '50 %, from 80 km/h'); near(stop(0.12, 4), 1, 9, 'snowplough');
  stop(0.8, 12);
  for (const [v, steer] of [[4, 0], [9, 0.4], [14, -1]]) { const q = skier(0.32, { assist: 0.7 }); q.reset(0, 0, 180, v); run(q, 7, (t) => ({ steer: t > 0.6 ? steer : 0, brake: t > 0.5 ? 1 : 0 })); near(Math.abs(q.state.heading) / DEG, 75, 105, `stops across the hill from ${v} m/s, never facing up it`); }
  const p = skier(0.45); p.reset(0, 0, 180, 12); run(p, 8, { brake: 1 }); const z = p.state.pos.z; run(p, 5, {}); assert.ok(Math.abs(p.state.pos.z - z) < 0.3, 'stays put on the edges once stopped');
});

test('deep snow is skiable: wide skis float, narrow ones labour, nobody gets stuck on a real slope', () => {
  const ride = (ski, grade, steer) => { const p = skier(grade, { ski, surface: { piste: 0 } }); p.reset(0, 0, 180, 8); run(p, 25, (t) => ({ steer: steer * (Math.sin((t * 2 * Math.PI) / 3.4) > 0 ? 1 : -1) })); return p.state.distance / 25; };
  const wide = ride('freeride', 0.45, 0.6), narrow = ride('slalom', 0.45, 0.6); assert.ok(wide > 9 && narrow > 3.5 && wide > narrow, `turns at 45 %: freeride ${wide.toFixed(1)}, slalom ${narrow.toFixed(1)} m/s`); near(ride('allmountain', 0.3, 0) * KMH, 35, 75, 'straight at 30 %');
});

test('restarts from standstill, on the flat and across the hill', () => {
  const flat = skier(0); flat.reset(0, 0, 0, 0); run(flat, 6, { tuck: 1 }); near(flat.state.speed, 3.5, 8, 'poling on the flat');
  const lazy = skier(0.01); lazy.reset(0, 0, 0, 0); run(lazy, 8, {}); assert.ok(lazy.state.speed > 1, 'shuffles by himself');
  const p = skier(0.3); p.reset(0, 0, 90, 0); run(p, 2.5, { brake: 1 }); assert.ok(p.state.speed < 0.2); let top = 0; run(p, 4, { steer: 1 }, (s) => { top = Math.max(top, s.speed); }); assert.ok(top > 2, `turns downhill and goes (${top.toFixed(1)} m/s)`);
  run(p, 8, { steer: 1 }); near(p.state.speed, 0.5, 6.5, 'with help a held turn ends in a slow traverse'); near(Math.abs(p.state.heading) / DEG, 60, 125, 'facing across');
  const raw = skier(0.35, { assist: 0 }); raw.reset(0, 0, 180, 13); let least = 99; run(raw, 6, { steer: 1 }, (s) => { least = Math.min(least, s.speed); }); assert.ok(least < 1.7, `without help it all but stops him (${least.toFixed(1)})`);
});

test('nobody stays stuck: stopped across the hill, letting go or touching the stick is enough to ski on', () => {
  for (const heading of [90, -90, 60]) for (const grade of [0.12, 0.3, 0.6]) { const p = skier(grade, { assist: 0.7 }); p.reset(0, 0, heading, 0); let t0 = null; run(p, 8, (t) => ({ steer: t < 0.2 ? 0.3 : 0 }), (s, t) => { if (s.speed > 3 && t0 === null) t0 = t; }); assert.ok(t0 !== null && t0 < 5, `${heading} deg on ${grade * 100} %: ${t0}`); }
});

test('holding a turn comes round across the slope and slows down', () => {
  const p = skier(0.35); p.reset(0, 0, 180, 13); let top = 0; run(p, 6, { steer: 1 }, (s) => { top = Math.max(top, s.speed); }); assert.ok(p.state.speed < 6.5, `slows to ${p.state.speed.toFixed(1)}`); assert.ok(top < 17);
});

test('snowplough: the tips stay apart, however wide', () => {
  const p = skier(0.12), A = new Vector3(), B = new Vector3(); p.reset(0, 0, 180, 3.5); let wide = 0; run(p, 4, (t) => ({ brake: Math.min(1, t) * 0.7, steer: Math.sin(t * 3) * 0.5 }), (s) => { wide = Math.max(wide, s.wedge); const [l, r] = s.skis.map((k, i) => (i ? B : A).set(0, 0, -0.92).applyQuaternion(k.quat).add(k.pos)); if (s.wedge > 0.02 && !s.airborne) assert.ok(r.clone().sub(l).dot(p.R) > 0.03, `tips ${r.clone().sub(l).dot(p.R).toFixed(2)} m apart at ${(s.wedge / DEG).toFixed(0)} deg`); }); assert.ok(wide > 15 * DEG);
});

test('the skis never jump to another attitude: over a lip on a side slope, past the flank of a kicker, among moguls', () => {
  const step = (p, seconds, input) => { const q = new Quaternion(), n = new Vector3(); let was = null, turn = 0, tilt = 0, air = 0; run(p, seconds, input, (s) => { if (was !== null && !s.crashed && was !== 2) { if (s.airborne || was === 1) turn = Math.max(turn, s.airborne ? q.angleTo(s.quat) : 0); else tilt = Math.max(tilt, n.angleTo(s.normal)); } if (s.airborne) air += 1 / 120; was = s.crashed ? 2 : s.airborne ? 1 : 0; q.copy(s.quat); n.copy(s.normal); }); return { turn: turn / DEG, tilt: tilt / DEG, air }; };
  for (const heading of [180, 165, 150]) { const p = skier(0.35, { bump: (x, z) => (z > 40 ? -1.6 : 0) + 0.45 * x }); p.reset(-20, 0, heading, 14); const r = step(p, 7, {}); assert.ok(r.air > 0.25, 'flies'); assert.ok(r.turn < 4, `take-off at ${heading}: ${r.turn.toFixed(1)} deg in a step`); }
  for (const x of [2.6, 3.1, 3.6]) for (const heading of [180, 160, 200, 110]) { const p = skier(0.2, { features: [{ ...KICKER, height: 2.2 }] }); p.reset(x - Math.sin(heading * DEG) * 30, 58 + Math.cos(heading * DEG) * 30, heading, 9); const r = step(p, 7, {}); assert.ok(r.tilt < 7 && r.turn < 8, `flank ${x} m, ${heading}: ground ${r.tilt.toFixed(1)}, air ${r.turn.toFixed(1)} deg in a step`); }
  const bumps = skier(0.4, { surface: { mogul: 1 }, bump: (x, z) => 0.35 * Math.sin(x * 1.4) * Math.sin(z * 1.4) }); bumps.reset(0.6, 0, 180, 6); assert.ok(step(bumps, 8, (t) => ({ steer: Math.sin(t * 4.5), brake: 0.25 })).tilt < 7);
});

test('the ground is still felt sharply: the normal follows a ramp, a lip throws at its own angle', () => {
  const p = skier(0.2, { features: [{ ...KICKER, height: 2, length: 10 }], bus: { emit: () => {} } }); p.reset(0, 20, 180, 12); let worst = 0, up = null; const n = new Vector3();
  run(p, 6, {}, (s) => { if (!s.airborne && s.pos.z > 51.5 && s.pos.z < 59) { p.map.normal(s.pos.x, s.pos.z, n, 0.2); worst = Math.max(worst, n.angleTo(s.normal) / DEG); } if (s.airborne && s.pos.z > 59 && up === null) up = Math.atan2(s.vel.y, s.vel.z) / DEG; return up !== null; }); assert.ok(worst < 2.5, `lags ${worst.toFixed(1)} deg behind the ramp`); near(up, 7, 16, 'angle of the take-off (the lip rises at 11 deg)');
});

const KICKER = { type: 'kicker', x: 0, z: 60, heading: 180, length: 9, height: 1.8, width: 6 };
test('jump distance matches ballistics', () => {
  for (const v0 of [9, 12, 15]) {
    const p = skier(0.25, { features: [KICKER] }); p.reset(0, 0, 180, v0); let from = null, prevAir = false, landed = null;
    run(p, 9, {}, (s) => { if (s.airborne && !prevAir && s.pos.z > 55 && !from) from = { y: s.com.y, z: s.com.z, vy: s.velCom.y, vz: s.velCom.z }; if (!s.airborne && prevAir && from && !landed) landed = s.pos.z; prevAir = s.airborne; return landed; });
    // vacuum ballistics of the centre of mass down to landing height above the 25 % plane
    let y = from.y, z = from.z, vy = from.vy; const dt = 1e-3; while (y - 0.95 > 5000 - 0.25 * z) { vy -= G * dt; y += vy * dt; z += from.vz * dt; }
    near((landed - from.z) / (z - from.z), 0.9, 1.05, `flight length from ${v0} m/s`);
  }
});

test('timing a jump is forgiving: early waits for the lip, late still springs, well timed goes furthest', () => {
  const fly = (off, assist) => { const ev = [], p = skier(0.2, { ski: 'freestyle', assist, features: [{ ...KICKER, height: 1.75, length: 12.5, width: 11 }], bus: { emit: (t, e) => ev.push({ t, ...e }) } }); p.reset(0, 0, 180, 13); const rel = off === null ? -1 : 60 + off * 14; run(p, 9, (t, s) => ({ jump: s.pos.z > rel - 9 && s.pos.z < rel }), () => ev.some((e) => e.t === 'land' && e.airTime > 0.3)); return ev.find((e) => e.t === 'land' && e.airTime > 0.3).airTime; };
  const none = fly(null, 0.7), best = fly(-0.13, 0.7); assert.ok(best > none + 0.3, `${none} -> ${best}`); for (const off of [-0.38, -0.25, -0.08]) assert.ok(fly(off, 0.7) > best * 0.95, `released ${-off} s early`); for (const off of [0, 0.1, 0.2]) near(fly(off, 0.7) / best, 0.82, 0.97, `released ${off} s late`); assert.ok(fly(0.1, 0) < none + 0.05, 'the simulation forgives nothing');
});

test('a loaded pop jumps higher than riding straight off, a pop on the flat gives a short hop', () => {
  const fly = (jump) => { const events = [], p = skier(0.25, { features: [KICKER], bus: { emit: (t, e) => events.push({ t, ...e }) } }); p.reset(0, 0, 180, 11); run(p, 9, (t, s) => ({ jump: jump && s.pos.z > 46 && s.pos.z < 59.4 }), () => events.some((e) => e.t === 'land')); return events.find((e) => e.t === 'land'); };
  const a = fly(false), b = fly(true); assert.ok(b.airTime > a.airTime + 0.06, `${a.airTime} -> ${b.airTime}`); assert.ok(a.clean > 0.5);
  const events = [], p = skier(0.1, { bus: { emit: (t, e) => events.push({ t, ...e }) } }); p.reset(0, 0, 180, 8); run(p, 3, (t) => ({ jump: t < 0.6 }));
  assert.ok(events.some((e) => e.t === 'takeoff')); near(events.find((e) => e.t === 'land').airTime, 0.3, 0.85, 'hop time');
});

test('spins and flips turn, get faster in a tuck, and are brought back square', () => {
  const big = { ...KICKER, height: 3, length: 12 };
  const trick = (input) => { const events = [], p = skier(0.35, { ski: 'freestyle', features: [big], bus: { emit: (t, e) => events.push({ t, ...e }) } }); p.reset(0, 0, 180, 13); let rate = 0; run(p, 9, (t, s) => ({ jump: s.pos.z > 45 && s.pos.z < 59.4, ...(s.pos.z > 46 && s.landIn !== 0 | !s.airborne && (!s.airborne || s.landIn > 0.6) ? input : {}) }), (s) => { rate = Math.max(rate, Math.abs(p.spinV)); return events.some((e) => e.t === 'land' || e.t === 'crash'); }); return { land: events.find((e) => e.t === 'land'), crash: events.find((e) => e.t === 'crash'), rate }; };
  const spin = trick({ spin: 1 }); assert.ok(!spin.crash); assert.ok(spin.land.rotation.yaw > 5.5, `yaw ${spin.land.rotation.yaw}`); const off = Math.abs(spin.land.rotation.yaw / Math.PI - Math.round(spin.land.rotation.yaw / Math.PI)); assert.ok(off < 0.17, `lands square (${off})`);
  const grab = trick({ spin: 1, grab: 'mute' }); assert.ok(grab.land.rotation.yaw >= spin.land.rotation.yaw - 0.1);
  const flip = trick({ flip: 1 }); assert.ok(!flip.crash); const turns = flip.land.rotation.pitch / (2 * Math.PI); near(turns - Math.round(turns), -0.1, 0.1, 'whole backflips'); assert.ok(turns > 0.9);
});

test('no tunnelling: trees stop the skier at any speed', () => {
  const r = rng(9);
  for (const v of [6, 15, 28, 42]) for (let k = 0; k < 12; k++) {
    const obstacles = new Obstacles(), tree = { x: (r() - 0.5) * 0.7, z: 25, r: 0.14 + r() * 0.3, kind: 'tree' }; obstacles.add(tree); let crash = null; const p = skier(0.3, { obstacles, bus: { emit: (t, e) => { if (t === 'crash') crash = e; } } }); p.reset(0, 0, 180, v);
    run(p, 4, {}, (s) => { if (!s.crashed && !s.airborne) assert.ok(Math.hypot(s.pos.x - tree.x, s.pos.z - tree.z) > tree.r, 'inside the trunk'); }); if (Math.abs(tree.x) < 0.2 && v > 10) assert.equal(crash?.cause, 'tree', `head-on at ${v} m/s`);
  }
});

test('gate poles do not stop the racer, a light brush with a tree only bumps', () => {
  const gate = new Obstacles(); gate.add({ x: 0, z: 25, r: 0.03, kind: 'gate' }); const a = skier(0.3, { obstacles: gate }), b = skier(0.3); for (const p of [a, b]) { p.reset(0, 0, 180, 14); run(p, 4, {}); } assert.ok(!a.state.crashed); near(a.state.speed / b.state.speed, 0.96, 1, 'speed kept');
  const wood = new Obstacles(); wood.add({ x: 0.52, z: 25, r: 0.3, kind: 'tree' }); const c = skier(0.2, { obstacles: wood }); c.reset(0, 0, 180, 8); run(c, 5, {}); assert.ok(!c.state.crashed, 'glancing');
});

test('a fall slides, and he is skiing again within two seconds and a half; a tap shortens it', () => {
  const fall = (v, grade, tap) => { const events = [], p = skier(grade, { assist: 0.7, bus: { emit: (t) => events.push(t) } }); p.reset(0, 0, 180, v); run(p, 0.2, {}); p.crash('balance'); assert.ok(p.state.crashed); const z = p.state.pos.z; const t = run(p, 14, (t) => ({ jump: tap && t > 0.6 && t < 0.75 }), () => events.includes('recover')); assert.ok(events.includes('recover')); near(p.state.pos.z - z, 3, 60, 'slide length'); run(p, 1.5, {}); assert.ok(!p.state.crashed && p.state.speed > 2); return t; };
  for (const grade of [0.2, 0.4, 0.6]) for (const v of [6, 14, 26]) assert.ok(fall(v, grade, false) < 2.5, `${v} m/s on ${grade * 100} %: ${fall(v, grade, false).toFixed(2)} s`); assert.ok(fall(8, 0.3, true) < fall(8, 0.3, false) - 0.25);
  const p = skier(0.3); p.reset(0, 0, 180, 12); p.crash('avalanche'); run(p, 8, { jump: true }); assert.ok(p.state.crashed, 'nobody stands up under an avalanche');
});

test('braking inside linked turns costs speed, not the line', () => {
  const go = (brake) => { const p = skier(0.35, { ski: 'geant', assist: 0.7 }); p.reset(0, 0, 180, 16); let slip = 0, width = 0; run(p, 7, (t) => ({ steer: Math.sin(t * 2.6) * 0.95, brake: t > 1 ? brake : 0 }), (s, t) => { if (t > 2) { slip = Math.max(slip, Math.abs(s.skid)); width = Math.max(width, Math.abs(s.pos.x)); } }); return { v: p.state.speed, slip, width }; };
  const free = go(0), light = go(0.45); assert.ok(light.v < free.v - 1.5, `${free.v.toFixed(1)} -> ${light.v.toFixed(1)}`); assert.ok(light.slip < 0.5, `skid ${light.slip.toFixed(2)}`);
});

test('the help leans him a little towards a gate, gives way to an insisting thumb, and is absent from the simulation', () => {
  const gate = { x: 5, z: 40, half: 2, fx: 0, fz: 1, rx: -1, rz: 0 }, ride = (assist, steer = 0) => { const p = skier(0.3, { assist }); p.reset(0, 0, 180, 12); p.way = { path: null, gates: [gate], next: () => (p.state.pos.z < 40 ? 0 : 1), keep: 0 }; let most = 0; run(p, 3.2, { steer }, (s) => { most = Math.max(most, Math.abs(p.nudge)); return s.pos.z >= 40; }); return { x: p.state.pos.x, most }; };
  const raw = ride(0), helped = ride(0.7), away = ride(0.7, 0.9); assert.equal(raw.most, 0); assert.ok(Math.abs(raw.x) < 0.3); assert.ok(helped.x > 1.2 && helped.x < 5, `drifts ${helped.x.toFixed(1)} m towards it`); assert.ok(helped.most < 3, `gentle: ${helped.most.toFixed(1)} m/s2`); assert.ok(away.x < -3, 'his own turn wins');
});

test('moguls are absorbed or thrown from, never explode', () => {
  const p = skier(0.4, { surface: { mogul: 1 }, bump: (x, z) => 0.35 * Math.sin(x * 1.4) * Math.sin(z * 1.4) }); p.reset(0.6, 0, 180, 6); let flexMin = 1, flexMax = 0; run(p, 8, (t) => ({ steer: Math.sin(t * 4.5), brake: 0.25 }), (s) => { flexMin = Math.min(flexMin, s.flex); flexMax = Math.max(flexMax, s.flex); }); assert.ok(flexMax - flexMin > 0.35, `leg travel ${flexMin.toFixed(2)}..${flexMax.toFixed(2)}`); assert.ok(Number.isFinite(p.state.speed));
});

/** Random but human-like: inputs held for a while, all of them used. */
function monkey(seed) { const r = rng(seed), i = { steer: 0, tuck: 0, brake: 0, jump: false, spin: 0, flip: 0, grab: null }; let next = 0; return (t) => { if (t >= next) { next = t + 0.1 + r() * 1.2; i.steer = r() < 0.2 ? Math.sign(r() - 0.5) : r() * 2 - 1; i.tuck = r() < 0.4 ? 1 : 0; i.brake = r() < 0.15 ? r() : 0; i.jump = r() < 0.2; i.spin = r() < 0.3 ? r() * 2 - 1 : 0; i.flip = r() < 0.15 ? r() * 2 - 1 : 0; i.grab = r() < 0.2 ? 'mute' : null; } return i; }; }
const finite = (s) => [s.pos, s.vel, s.com, s.velCom, s.normal].every((v) => Number.isFinite(v.x + v.y + v.z)) && [s.edge, s.lean, s.skid, s.flex, s.load, s.speed, s.spray, s.heading, s.wobble, s.curve, s.turnCap, s.quat.x + s.quat.y + s.quat.z + s.quat.w, ...s.skis.map((k) => k.pos.x + k.pos.y + k.edge + k.load + k.quat.w)].every(Number.isFinite);

test('no NaN and no absurd state over long random runs, every ski and assist', () => {
  let seed = 1; for (const ski of Object.keys(SKIS)) for (const assist of [0, 0.5, 1]) {
    const p = skier(0.35, { ski, assist, snow: { ice: 1, slush: 0.3, fresh: 1 }, features: [{ ...KICKER, z: 200 }], surface: { piste: seed % 2 }, bump: (x, z) => 0.3 * Math.sin(x * 0.7) * Math.sin(z * 0.5) }); p.reset(0, 0, 180, 10);
    run(p, 90, monkey(seed++), (s, t) => { assert.ok(finite(s), `finite at ${t.toFixed(2)} s, ${ski}`); assert.ok(s.speed < 60 && Math.abs(s.lean) < 1.3 && Math.abs(s.edge) < 1.35 && s.flex >= 0 && s.flex <= 1 && s.load < 9, `sane at ${t.toFixed(2)}: v ${s.speed} lean ${s.lean} edge ${s.edge} load ${s.load}`); });
  }
});

test('deterministic', () => {
  const go = () => { const p = skier(0.35, { features: [KICKER], snow: { ice: 1 } }); p.reset(0, 0, 180, 9); run(p, 40, monkey(77)); return [...p.state.pos.toArray(), p.state.speed, p.state.lean, p.state.distance]; }; assert.deepEqual(go(), go());
});

test('a step allocates next to nothing', async () => {
  let n = 0; const o = new PerformanceObserver((l) => { n += l.getEntries().length; }); o.observe({ entryTypes: ['gc'] });
  const p = skier(0.3), input = { steer: 0, tuck: 0, brake: 0, jump: false, spin: 0, flip: 0, grab: null }; p.reset(0, 0, 180, 12); for (let i = 0; i < 20000; i++) { input.steer = Math.sin(i * 0.015); p.step(1 / 120, input); }
  await new Promise((ok) => setTimeout(ok, 20)); n = 0; for (let i = 0; i < 200000; i++) { input.steer = Math.sin(i * 0.015); p.step(1 / 120, input); } await new Promise((ok) => setTimeout(ok, 20)); o.disconnect(); assert.ok(n <= 30, `${n} collections in 200 000 steps`);
});
