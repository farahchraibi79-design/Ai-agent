// The animated skier on the real mountains: boots on the skis, joints of a human being, no corner in the movement, hands and poles that touch what they should, falls he gets up from.
import test from 'node:test'; import assert from 'node:assert/strict'; import { PerformanceObserver } from 'node:perf_hooks';
import { play, SCENES } from '../tools/skier/scenes.mjs'; import { measure } from '../tools/skier/scan.mjs'; import { mannequin } from '../tools/skier/mannequin.mjs'; import { game as load } from '../tools/headless-map.mjs'; import { slope, run } from './support/slope.mjs';
const THREE = await import('three'), { SkierPhysics, createSkierState } = await load('player/physics.js'), V = (...a) => new THREE.Vector3(...a), below = (v, max, what) => assert.ok(v <= max, `${what}: ${typeof v === 'number' ? v.toFixed(4) : v} > ${max}`);
const bones = (k) => { k.bones.root.updateMatrixWorld(true); return k.bones; }, at = (b) => V().setFromMatrixPosition(b.matrixWorld);
const ride = (o = {}) => { const map = slope(o.grade ?? 0.3, o), p = new SkierPhysics(map, null, null, { ski: o.ski ?? 'allmountain' }); p.reset(0, 0, 180, o.speed ?? 12); return { map, p, k: mannequin({ map }, o.lod ?? 0) }; };

const RUNS = {
  'giant slalom': { map: 'chamonix', mode: 'race', course: 'gs1', countdown: true, seconds: 100 }, slalom: { map: 'zermatt', mode: 'race', course: 'sl1', countdown: true, seconds: 60 }, downhill: { map: 'kitzbuhel', mode: 'race', course: 'dh1', countdown: true, seconds: 60 },
  snowpark: { map: 'chamonix', mode: 'park', seconds: 45 }, 'red piste': { map: 'kitzbuhel', mode: 'free', piste: 'gansberg', seconds: 60 }, 'steep piste': { map: 'chamonix', mode: 'free', piste: 'mur', seconds: 60 }, avalanche: { map: 'zermatt', mode: 'avalanche', countdown: true, seconds: 30 },
};
for (const [name, scene] of Object.entries(RUNS)) test(`${name}: glued boots, human joints, no corner`, async () => {
  const r = await measure(scene), L = r.limits, range = (j, a, b) => { assert.ok(L[j][0] >= a && L[j][1] <= b, `${j} ${L[j].map((v) => v.toFixed(0))} outside [${a}, ${b}]`); }; assert.ok(r.frames > scene.seconds * 55, 'the run was skied');
  below(r.foot, 0.01, 'boot to binding, m'); below(r.stretch, 0.1, 'legs keep their length, m'); below(r.tip, 0.2, 'pole tip under the snow, m'); below(r.hand, 0.01, 'hand under the snow, m'); below(r.body, 0.05, 'hand inside the body, m');
  range('shin.x', -158, 1); range('thigh.x', -30, 150); range('thigh.z', -45, 62); range('forearm.x', 0, 150); range('spine1.x', -23, 9); range('spine1.y', -15, 15); range('spine1.z', -13, 13); range('neck.x', -21, 36); range('head.y', -40, 40); range('wrist.dev', -49, 49); range('wrist.roll', -79, 79);
  for (const [b, a] of Object.entries(r.acc)) below(a, b.startsWith('wrist') ? 700 : 3300, `angular acceleration of ${b}`);
});

test('a fall: the body stays on the snow, legs keep their length, he is back on his skis', async () => {
  for (const name of ['fall', 'crash']) {
    let k = null, low = 9, rest = null, up = 0; await play({ ...SCENES[name] }, (s, i) => { k ??= mannequin(i.game.ctx); k.pose.update(i.dt, s); const m = i.game.ctx.map; for (const n of ['pelvis', 'chest', 'head', 'shin_L', 'shin_R', 'hand_L', 'hand_R']) { const q = at(bones(k)[n]); low = Math.min(low, q.y - m.height(q.x, q.z)); } if (s.crashed) rest = Math.min(rest ?? 9, at(k.bones.chest).y - m.height(at(k.bones.chest).x, at(k.bones.chest).z)); if (rest && !s.crashed) up = Math.max(up, at(k.bones.head).y - s.pos.y); });
    assert.ok(low > -0.06, `${name}: nothing under the snow (${low.toFixed(2)})`); assert.ok(rest !== null && rest < 0.5, `${name}: lies down (${rest?.toFixed(2)})`); assert.ok(up > 1.0, `${name}: stands again (${up.toFixed(2)})`);
    const r = await measure(SCENES[name]); below(r.foot, 0.01, 'boot'); below(r.stretch, 0.08, 'legs'); below(r.tip, 0.15, 'pole tip');
  }
});

test('the same movement at 20, 60 and 240 pictures a second', () => {
  const film = (every) => { const { p, k } = ride(), out = []; let n = 0; run(p, 7, (t) => ({ steer: Math.sin(t * 2.4) * 0.8 }), (s) => { if (every < 1) { k.pose.update(1 / 240, s); k.pose.update(1 / 240, s); } else if (++n % every === 0) k.pose.update(every / 120, s); if (every < 1) n++; if (n % 60 === 0) { const b = bones(k); out.push(...['head', 'hand_L', 'hand_R', 'shin_L'].map((q) => at(b[q]).sub(s.pos))); } }); return out; };
  const smooth = film(0.5), usual = film(2), slow = film(6), gap = (a, b) => a.reduce((w, q, i) => (i < 4 ? w : Math.max(w, q.distanceTo(b[i]))), 0); below(gap(smooth, usual), 0.06, '240 against 60 pictures a second, m'); below(gap(usual, slow), 0.16, '60 against 20, m');
});

test('teleports, pauses, slow motion, scrubbing: finite, continuous, never a frozen past', () => {
  const { p, k } = ride(), ok = (what) => { const b = bones(k); for (const n of Object.keys(b)) assert.ok(b[n].quaternion.toArray().every(Number.isFinite), `${what}: ${n}`); below(at(b.head).distanceTo(p.state.pos), 2, `${what}: head near the skis`); };
  run(p, 3, (t) => ({ steer: Math.sin(t * 2) }), (s) => k.pose.update(1 / 120, s)); ok('skiing'); const before = at(bones(k).hand_R); k.pose.update(0, p.state); assert.equal(at(bones(k).hand_R).distanceTo(before), 0); for (let i = 0; i < 50; i++) k.pose.update(1e-5, p.state); below(at(bones(k).hand_R).distanceTo(before), 0.01, 'slow motion');
  p.reset(400, 900, 90, 0); k.pose.update(1 / 60, p.state); ok('teleport'); const hand = at(bones(k).hand_R).sub(p.state.pos); for (let i = 0; i < 5; i++) k.pose.update(1 / 60, p.state); below(at(bones(k).hand_R).sub(p.state.pos).distanceTo(hand), 0.03, 'he is already in place after a cut');
  p.reset(0, 0, 180, 15); p.crash('balance'); run(p, 1, {}, () => {}); k.pose.first = true; k.pose.update(1 / 60, p.state); ok('dropped into the middle of a fall'); run(p, 14, {}, (s) => { k.pose.update(1 / 120, s); }); ok('and up again');
});

test('a ghost, a holiday skier and a light model only need the bare minimum', async () => {
  const { poseSkis } = await load('modes/companion.js'), map = slope(0.25), s = createSkierState(), k = mannequin({ map }, 1); let last = null, jerk = 0;
  for (let i = 0; i < 600; i++) { const t = i / 60; s.lean = Math.sin(t * 2) * 0.7; s.edge = s.lean * 1.05; s.heading = Math.PI + Math.cos(t * 2) * 0.5; s.speed = 11; s.vel.set(Math.sin(s.heading) * 11, -2.6, -Math.cos(s.heading) * 11); s.pos.addScaledVector(s.vel, 1 / 60); s.pos.y = map.height(s.pos.x, s.pos.z); s.airborne = i > 300 && i < 320; s.crashed = i > 420 && i < 480; s.flex = 0.35; s.load = 1; poseSkis(s, map); k.pose.update(1 / 60, s); const h = at(bones(k).head).sub(s.pos); assert.ok(Number.isFinite(h.x)); if (last && !s.crashed && i < 420) jerk = Math.max(jerk, h.distanceTo(last)); last = h; }
  below(jerk, 0.12, 'the head moves smoothly on the shoulders, m per picture');
});

test('grabs hold the ski, the other hand does not', async () => {
  const { GRABS } = await load('player/skier/anim/air.js'); for (const [name, g] of Object.entries(GRABS)) {
    const { p, k } = ride({ grade: 0, ski: 'freestyle' }), s = p.state; s.airborne = true; s.landIn = 1; s.flex = 0.73; s.grab = name; for (let i = 0; i < 80; i++) { s.airTime = 0.2 + i / 60; s.pos.y = 5004; s.com.copy(s.pos).add(V(0, 0.64, 0)); s.skis.forEach((q, j) => { q.pos.copy(s.pos).add(V(j ? 0.16 : -0.16, 0, 0)); q.quat.copy(s.quat); }); k.pose.update(1 / 60, s); }
    const b = bones(k), ski = k.skis[g.ski], edge = V((g.ski ? 1 : -1) * g.at[0], 0.03, g.at[1]).applyQuaternion(ski.quaternion).add(ski.position), palm = k.pose.rig.palm[g.hand]; below(palm.distanceTo(edge), 0.13, `${name}: palm to edge, m`); assert.ok(k.pose.rig.palm[1 - g.hand].distanceTo(edge) > 0.5, `${name}: free hand`); for (const i of [0, 1]) below(at(b[i ? 'foot_R' : 'foot_L']).distanceTo(V(0, 0.166, 0.07).applyQuaternion(k.skis[i].quaternion).add(k.skis[i].position)), 0.01, `${name}: boot`);
  }
});

test('weight over the skis: the body balances where the physics has its centre of mass', () => {
  const { p, k } = ride({ ski: 'geant', speed: 16 }); let worst = 0, n = 0, inside = 0; run(p, 8, (t) => ({ steer: Math.sin(t * 1.9) * 0.9 }), (s) => { k.pose.update(1 / 120, s); if (s.time < 1) return; const { body, rig, sense } = k.pose, c = body.upper.clone().applyQuaternion(sense.q).add(rig.pel).multiplyScalar(0.61); for (const i of [0, 1]) c.addScaledVector(rig.hip[i], 0.0498).addScaledVector(rig.knee[i], 0.0612).addScaledVector(rig.ankle[i], 0.0177).addScaledVector(body.skiPos[i], 0.0663); worst = Math.max(worst, c.distanceTo(sense.com)); if (Math.abs(s.lean) > 0.6) { n++; const up = V(0, 1, 0).applyQuaternion(rig.qChest), tilt = Math.atan2(up.dot(sense.R), up.dot(sense.U)) * Math.sign(s.lean); if (tilt < Math.abs(s.lean) * 0.8) inside++; } });
  below(worst, 0.12, 'centre of mass, m'); assert.ok(n > 50 && inside / n > 0.95, `the chest leans less than the legs (${inside} of ${n})`);
});

test('costs next to nothing and leaves no garbage', async () => {
  const { p, k } = ride(), states = []; run(p, 4, (t) => ({ steer: Math.sin(t * 2.2) }), (s) => { states.push(structuredClone({ lean: s.lean, edge: s.edge, flex: s.flex })); k.pose.update(1 / 120, s); }); let gc = 0; const o = new PerformanceObserver((l) => { gc += l.getEntries().length; }); const s = p.state;
  const loop = (n) => { const t0 = performance.now(); for (let i = 0; i < n; i++) { const q = states[i % states.length]; s.lean = q.lean; s.edge = q.edge; s.flex = q.flex; k.pose.update(1 / 60, s); } return (performance.now() - t0) / n; }; loop(20000); await new Promise((r) => setTimeout(r, 50)); o.observe({ entryTypes: ['gc'] }); const ms = Math.min(loop(20000), loop(20000), loop(20000)); await new Promise((r) => setTimeout(r, 50)); o.disconnect();
  below(ms, 0.25, 'milliseconds per picture'); below(gc, 45, 'garbage collections in 60000 pictures (V8 boxes the numbers that functions return; no object is created)');
});

test('skis lie on the snow: their lower edge neither hovers nor goes under, flat, on edge, left and right', async () => {
  const P = V(), X = V(), N = V(); for (const [name, scene] of Object.entries({ blue: { map: 'zermatt', mode: 'free', piste: 'soleil', seconds: 22 }, red: { map: 'chamonix', mode: 'free', piste: 'charlanon', from: 300, seconds: 22 }, slalom: { map: 'chamonix', mode: 'race', course: 'sl1', seconds: 20 }, giant: { map: 'kitzbuhel', mode: 'race', course: 'gs1', seconds: 20 } })) {
    let k = null; const C = { flat: [], left: [], right: [], steep: [] }; await play(scene, (s, i) => {
      const map = i.game.ctx.map; k ??= mannequin(i.game.ctx); k.pose.update(i.dt, s); if (i.t < 1 || s.airborne || s.crashed || s.surface.powder > 0.2) return; const L = s.ski.length / 1.77; for (const j of [0, 1]) {
        const g = k.skis[j], bow = k.pose.body.bow[j], at = (z, m) => { P.set(m * (s.ski.waist / 2000 + (z * z) / (2 * s.ski.radius)), 0.5 * bow * z * z, z).applyQuaternion(g.quaternion).add(g.position); return P.y - map.height(P.x, P.z); }, roll = Math.asin(X.set(1, 0, 0).applyQuaternion(g.quaternion).dot(map.normal(g.position.x, g.position.z, N))), m = roll > 0 ? -1 : 1, h = [-0.55, -0.25, 0, 0.25, 0.5].map((z) => at(z * L, m)), e = Math.abs(roll) * 57.3;
        C[e < 6 ? 'flat' : e > 45 ? 'steep' : roll > 0 ? 'left' : 'right'].push([Math.min(...h), Math.max(...h)]); } });
    for (const [c, list] of Object.entries(C)) { if (list.length < 60) continue; const q = (n, p) => list.map((v) => v[n]).sort((a, b) => a - b)[Math.floor((list.length - 1) * p)] * 1000; assert.ok(q(0, 0.05) > -16, `${name}, ${c}: ${q(0, 0.05).toFixed(0)} mm under the snow`); assert.ok(q(0, 0.5) > -9 && q(0, 0.5) < 9, `${name}, ${c}: usually ${q(0, 0.5).toFixed(0)} mm`); assert.ok(q(1, 0.9) < 20, `${name}, ${c}: hovers ${q(1, 0.9).toFixed(0)} mm above it`); }
  }
});

test('the fists hold the poles: the shaft stays in the closed fingers', async () => {
  const D = V(); for (const scene of [{ map: 'chamonix', mode: 'race', course: 'gs1', seconds: 25 }, { map: 'kitzbuhel', mode: 'race', course: 'dh1', seconds: 25 }, { map: 'zermatt', mode: 'free', piste: 'soleil', seconds: 20 }]) { let k = null; const a = []; await play(scene, (s, i) => { k ??= mannequin(i.game.ctx); k.pose.update(i.dt, s); if (s.crashed) return; const r = k.pose.rig; for (const j of [0, 1]) a.push(D.set(0, Math.sin(24 * Math.PI / 180), Math.cos(24 * Math.PI / 180)).applyQuaternion(r.qHa[j]).angleTo(r.shaft[j]) * 57.3); }); a.sort((x, y) => x - y); below(a[Math.floor(a.length * 0.5)], 14, 'usual angle between pole and grip'); below(a[Math.floor(a.length * 0.98)], 30, 'worst angle between pole and grip'); }
});
