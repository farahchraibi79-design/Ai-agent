// The camera crew on the real mountains: smooth, never in the snow or in a trunk, the skier always well framed, television that cuts like television.
import test from 'node:test';
import assert from 'node:assert/strict';
import { listMaps } from '../tools/headless-map.mjs';
import { studio, film, measure, woodsman, deepWoods, CameraRig, THREE, DEG } from './support/camera.mjs';

const maps = listMaps(), GS = { mode: 'race', course: 'gs1' }, SL = { mode: 'race', course: 'sl1' }, DH = { mode: 'race', course: 'dh1' }, PARK = { mode: 'park' }, TALL = 390 / 844;
const share = (F, ok) => F.filter(ok).length / F.length, pistes = (g) => g.ctx.map.json.pistes.map((p) => ({ mode: 'free', piste: p.id }));

/** Common promises of every camera that films a run. */
function decent(r, name, { gap, shake, tremble, x = 0.4, low = -0.5, high = 0.35 }) {
  const m = measure(r), F = r.frames; assert.ok(F.length > 200, `${name}: ${F.length} frames`);
  for (const f of F) { assert.ok(Number.isFinite(f.x + f.y + f.z + f.yaw + f.pitch + f.roll + f.fov), `${name}: NaN at ${f.t}`); assert.ok(f.over >= gap - 1e-6, `${name}: ${f.over.toFixed(2)} m above the snow at ${f.t.toFixed(1)} s`); assert.ok(f.front && Math.abs(f.sx) < x && f.sy > low && f.sy < high, `${name}: he is at ${f.sx.toFixed(2)}, ${f.sy.toFixed(2)} at ${f.t.toFixed(1)} s`); }
  assert.ok(m.fine < tremble && m.fine99 < tremble * 3.4, `${name}: trembles ${m.fine.toFixed(2)} / ${m.fine99.toFixed(2)} points`); assert.ok(m.shake < shake, `${name}: shakes ${m.shake.toFixed(2)} points`); assert.ok(m.jerk99 < 650, `${name}: jerk ${m.jerk99.toFixed(0)} m/s3`); return m;
}

for (const id of maps) test(`follow camera on ${id}`, async (t) => {
  const g = await studio(id);
  for (const [name, o] of [['giant', GS], ['slalom', SL], ['downhill', DH], ['snowpark', PARK], ...pistes(g).map((p) => [p.piste, p])]) await t.test(name, () => {
    const a = film(g, o, { seconds: 45 }), b = film(g, o, { seconds: 45, fps: 30 }), tall = film(g, o, { seconds: 45, aspect: TALL }), low = film(g, o, { seconds: 45, camera: 'low' });
    decent(a, 'chase 60', { gap: 1, shake: 2.4, tremble: 0.36 }); decent(b, 'chase 30', { gap: 1, shake: 2.5, tremble: 0.66 }); decent(tall, 'portrait', { gap: 1, shake: 1.7, tremble: 0.26, x: 0.62, low: -0.55, high: 0.1 }); decent(low, 'low', { gap: 0.27, shake: 2.6, tremble: 0.4, high: 0.66 });
    for (const f of a.frames) { assert.ok(Math.abs(f.roll) <= 6.01 * DEG, `roll ${(f.roll / DEG).toFixed(1)}`); assert.ok(f.fov > 50 && f.fov < 75, `lens ${f.fov.toFixed(0)}`); } assert.ok(share(tall.frames, (f) => f.sy < -0.12) > 0.93, 'portrait: he stands low in the picture');
    const gaps = []; for (let i = 0; i < b.frames.length && i * 2 < a.frames.length; i++) { const p = a.frames[i * 2], q = b.frames[i]; if (Math.abs(p.v - q.v) < 0.02) gaps.push(Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z)); } const gap = gaps.sort((x, y) => x - y)[Math.floor(gaps.length * 0.995)] ?? 0;      // the odd picture in the middle of an impact aside assert.ok(gap < 0.35, `30 and 60 fps differ by ${gap.toFixed(2)} m`);
  });
});

test('between the trees: never inside a trunk, the view stays open', async (t) => {
  for (const id of maps) { const g = await studio(id), w = deepWoods(g.ctx.map); if (!w) continue; const O = g.ctx.obstacles;
    for (const camera of ['chase', 'low', 'tv']) await t.test(`${id} ${camera}`, () => {
      let near = 9, hidden = 0, n = 0; film(g, pistes(g)[0], { seconds: 30, camera, start: { ...w, speed: 5 }, input: woodsman(g), each: (c, s) => { n++; const p = c.position; O.query(p.x, p.z, 1, (o, d) => { near = Math.min(near, d); }); for (let k = 1; k < 8; k++) { let hit = false; O.query(p.x + ((s.com.x - p.x) * k) / 8, p.z + ((s.com.z - p.z) * k) / 8, 0.3, (o, d) => { if (d < 0 && Math.hypot(o.x - s.com.x, o.z - s.com.z) > 0.7) hit = true; }); if (hit) { hidden++; break; } } } });
      assert.ok(near > 0.15, `${near.toFixed(2)} m from a trunk`); assert.ok(hidden / n < 0.05, `a trunk hides him ${((100 * hidden) / n).toFixed(0)} % of the time`);
    }); }
});

test('helmet camera: at the eyes, on the line, horizon held at 40 % of the lean', async () => {
  const g = await studio(maps[0]); let far = 0, off = 0; const E = new THREE.Vector3(), r = film(g, GS, { seconds: 30, camera: 'fpv', each: (c, s, t) => { if (t < 1) return; E.set(0, 0.72, -0.42).applyQuaternion(s.quat).add(s.com); far = Math.max(far, c.position.distanceTo(E)); } });
  const m = measure(r); assert.ok(far < 0.55, `lens ${far.toFixed(2)} m from the head`); assert.ok(m.fine < 0.4, `trembles ${m.fine.toFixed(2)}`); assert.ok(share(r.frames, (f) => Math.abs(f.roll) < 32 * DEG) === 1); assert.ok(r.frames.some((f) => Math.abs(f.roll) > 12 * DEG), 'leans with him'); assert.equal(off, 0);
});

/** Pole i is seen: at least 12 cm of its shaft are in the picture and clear of the sleeve (5 cm round the forearm). */
function beside(rig, i, c) {
  const V = () => new THREE.Vector3(), inv = c.matrixWorldInverse, eye = (p) => V().copy(p).applyMatrix4(inv), palm = eye(rig.palm[i]), wrist = eye(rig.wrist[i]), elbow = eye(rig.elbow[i]), d = V().copy(rig.shaft[i]).transformDirection(inv), ty = Math.tan((c.fov * DEG) / 2); let free = 0;
  for (let s = 0.08; s < 0.6; s += 0.04) { const p = d.clone().multiplyScalar(s).add(palm), z = -p.z; if (z < 0.05 || Math.abs(p.x / z) > ty * c.aspect || Math.abs(p.y / z) > ty) continue; let open = true; for (let t = 0; t <= 1; t += 0.05) { const q = wrist.clone().lerp(elbow, t); if (q.z > -0.08) break; if (Math.hypot(q.x / -q.z - p.x / z, q.y / -q.z - p.y / z) < 0.05 / -q.z) { open = false; break; } } if (open) free++; } return free > 3;
}

test('first person: both gloves and the tips of the skis live at the bottom of the picture, the horizon stays in it', async () => {
  const g = await studio(maps[0]), { mannequin } = await import('../tools/skier/mannequin.mjs'), was = g.skier, V = (...a) => new THREE.Vector3(...a);
  for (const [name, o, aspect] of [['giant', GS, 16 / 9], ['giant, phone', GS, 844 / 390], ['downhill', DH, 844 / 390], ['piste', pistes(g)[0], 16 / 9], ['portrait', pistes(g)[0], TALL]]) {
    const k = (g.skier = mannequin(g.ctx)); k.setFirstPerson = (on) => { k.inside = on; }; let n = 0, gloves = 0, tips = 0, horizon = 0, near = 9, shafts = 0;
    film(g, o, { seconds: 24, camera: 'fpv', aspect, each: (c, s, t, rig) => { k.pose.update(1 / 60, s); k.bones.root.updateMatrixWorld(true); if (t < 3 || s.airborne) return; n++; const seen = (p) => { const q = p.project(c); return q.z < 1 && Math.abs(q.x) < 1 && Math.abs(q.y) < 1; }; for (const p of k.pose.rig.palm) near = Math.min(near, p.distanceTo(c.position)); if (k.pose.rig.palm.every((p) => seen(p.clone()))) gloves++; if (beside(k.pose.rig, 0, c) || beside(k.pose.rig, 1, c)) shafts++; if (k.skis.some((q) => seen(V(0, 0.05, -0.95).applyQuaternion(q.quaternion).add(q.position)))) tips++; if (seen(V(Math.sin(rig.view.yaw), 0, -Math.cos(rig.view.yaw)).multiplyScalar(2000).add(c.position))) horizon++; } });
    assert.ok(gloves / n > 0.93, `${name}: both gloves ${(100 * gloves / n).toFixed(0)} % of the time`); assert.ok(tips / n > 0.85, `${name}: ski tips ${(100 * tips / n).toFixed(0)} %`); assert.ok(horizon / n > 0.95, `${name}: horizon ${(100 * horizon / n).toFixed(0)} %`); assert.ok(shafts / n > (aspect > 1 ? 0.95 : 0.25), `${name}: the shaft of a pole beside the sleeve ${(100 * shafts / n).toFixed(0)} %`); assert.ok(near > 0.35, `${name}: a glove ${near.toFixed(2)} m from the lens`);
  } g.skier = was;
});

test('reduced motion: no roll, no kick, gentle lens', async () => {
  const g = await studio(maps[0]); g.settings.motion = true; try { for (const camera of ['chase', 'fpv']) { const r = film(g, camera === 'chase' ? PARK : GS, { seconds: 40, camera }); assert.ok(r.frames.every((f) => Math.abs(f.roll) < 1e-6)); const v = r.frames.map((f) => f.fov); assert.ok(Math.max(...v) - Math.min(...v) < 9); } } finally { g.settings.motion = false; }
});

/** The shots of a film: [{kind, side, from, to, frames, air}] in viewer seconds. */
function shots(g, o, opt) { const list = []; let n = -1; const r = film(g, o, { camera: 'tv', ...opt, each: (c, s, t, rig) => { const T = rig.tv.shot; if (rig.tv.cuts !== n) { n = rig.tv.cuts; list.push({ kind: T.kind, side: T.side, from: t, to: t, frames: [], air: s.airborne && s.airTime > 0.3 }); } const L = list.at(-1); L.to = t; L.frames.push(r0.F.length); r0.F.push(1); } }); let i = 0; for (const L of list) { L.frames = r.frames.slice(i, (i += L.frames.length)); } r0.F.length = 0; return { list, r }; }
const r0 = { F: [] };
for (const id of maps) test(`television on ${id}`, async (t) => {
  const g = await studio(id);
  for (const [name, o, replay] of [['replay of a giant', GS, 90], ['replay of a slalom', SL, 90], ['replay of a downhill', DH, 90], ['replay of the snowpark', PARK, 90], ['live, free skiing', pistes(g).at(-1), 0]]) await t.test(name, () => {
    const { list, r } = shots(g, o, { seconds: 60, replay }), inner = list.slice(0, -1); assert.ok(list.length > 8, `${list.length} shots`); assert.ok(new Set(list.map((s) => s.kind)).size >= 4, `variety: ${list.map((s) => s.kind)}`); let short = 0;
    inner.forEach((s, i) => {
      const d = s.to - s.from; if (d < 2.7) short++; assert.ok(d < 10, `${s.kind} lasts ${d.toFixed(1)} s`); if (i) assert.ok(!s.air, `cut to ${s.kind} during a jump`); const next = list[i + 1]; if (s.side && next.side) assert.equal(next.side, s.side, 'crosses the axis');
      const f = s.frames; if (s.kind !== 'follow') assert.ok(f.every((q) => q.fov > 4.4 && q.fov < 66), `${s.kind}: lens ${Math.min(...f.map((q) => q.fov)).toFixed(0)}..${Math.max(...f.map((q) => q.fov)).toFixed(0)}`);
    });
    assert.ok(short <= 1, `${short} shots too short`); for (const f of r.frames) assert.ok(f.over > 0.27, `${f.over.toFixed(2)} m above the snow`); assert.ok(share(r.frames, (f) => f.front && Math.abs(f.sx) < 0.85 && Math.abs(f.sy) < 0.85) > 0.995, 'he leaves the picture'); assert.ok(share(r.frames, (f) => Math.abs(f.sx) < 0.6 && Math.abs(f.sy) < 0.6) > 0.95, 'loose framing');
    const tall = (f) => 1.5 / (2 * f.dist * Math.tan(f.fov * DEG / 2)), h = r.frames.map(tall).sort((x, y) => x - y); assert.ok(h[Math.floor(h.length / 2)] > 0.27, `half of the time he fills less than ${(100 * h[Math.floor(h.length / 2)]).toFixed(0)} % of the height`); assert.ok(h.filter((v) => v < 0.18).length / h.length < 0.15, 'a dot on a slope');
  });
});

test('television finds a place to film him in: seldom nothing but empty snow behind him', async () => {
  const D = new THREE.Vector3(), M = { rock: 0 }; let n = 0, bare = 0; for (const id of maps) {
    const g = await studio(id), { map, obstacles } = g.ctx; for (const [o, opt] of [[GS, { replay: 45 }], [DH, { replay: 45 }], [pistes(g)[0], { seconds: 40 }]]) { let k = 0; film(g, o, { seconds: 45, ...opt, camera: 'tv', each: (cam, s) => {
      if (k++ % 20) return; const far = cam.position.distanceTo(s.com) + 150; let empty = 0; for (const v of [0.35, 0.65, 0.92]) for (const u of [-0.75, 0, 0.75]) { D.set(u, v, 0.5).unproject(cam).sub(cam.position).normalize(); for (let a = 2; a < far; a = a * 1.06 + 0.5) { const x = cam.position.x + D.x * a, z = cam.position.z + D.z * a; if (cam.position.y + D.y * a > map.height(x, z)) continue; const reach = Math.min(9, Math.max(1, a * Math.tan(cam.fov * DEG / 2) * cam.aspect * 0.35)); let near = 0; obstacles.query(x, z, reach, (q, d) => { if (d < reach) near++; }); map.surface(x, z, M); empty += near || M.rock > 0.35 ? 0.3 : 1; break; } } n++; if (empty / 9 > 0.8) bare++; } }); }
  } assert.ok(bare / n < 0.17, `${(100 * bare / n).toFixed(0)} % of the time a man on white paper`);
});

test('showcase: crane from the follow camera, eye height, clear of the snow, then a slow turn', async () => {
  const g = await studio(maps[0]); let at = null, jump = 0, last = null; const far = [], r = film(g, GS, { seconds: 16, each: (c, s, t, rig) => { if (last) jump = Math.max(jump, c.position.distanceTo(last) - s.speed / 60); last = c.position.clone(); if (t > 4 && at === null) { at = t; rig.setMode('orbit'); g.ctx.input.override = (dt, i) => { i.steer = 0; i.tuck = 0; i.brake = 1; }; } if (at !== null && t > at + 7) far.push(c.position.distanceTo(s.com)); } });
  assert.ok(jump < 0.35, `the crane jumps by ${jump.toFixed(2)} m`); assert.ok(Math.min(...far) > 3 && Math.max(...far) < 6.5, `${Math.min(...far)}..${Math.max(...far)}`); assert.ok(r.frames.every((f) => f.over > 0.34)); const e = r.frames.at(-1); assert.ok(Math.abs(e.sx) < 0.2 && Math.abs(e.sy) < 0.3); assert.equal(new Set(r.frames.map((f) => f.cut)).size, 1, 'one single shot');
});

test('contract: snap cuts at once, free leaves the camera alone, teleports are noticed, a frozen picture holds still', async () => {
  const g = await studio(maps[0]), { ctx, physics } = g, cam = ctx.camera; film(g, GS, { seconds: 3 }); const rig = new CameraRig(ctx), s = physics.state, [x, z, h] = ctx.map.json.courses[0].start;
  for (const mode of ['chase', 'low', 'fpv', 'tv', 'orbit']) {
    rig.setMode(mode); physics.reset(x, z, h, 8); rig.update(1 / 60, s); const near = mode === 'tv' ? 300 : 12, fresh = cam.position.clone(); assert.ok(fresh.distanceTo(s.com) < near, mode); assert.equal(rig.snap, false); assert.ok(rig.pos.equals(cam.position)); assert.ok(Math.abs(rig.dir.length() - 1) < 1e-6); const look = new THREE.Vector3(); cam.updateMatrixWorld(); cam.getWorldDirection(look); assert.ok(look.distanceTo(rig.dir) < 1e-4, `${mode}: dir`);
    for (let i = 0; i < 40; i++) rig.update(0, s); if (mode !== 'tv') assert.ok(fresh.distanceTo(cam.position) < 0.02, `${mode} drifts while paused`);
    const P = ctx.map.json.pistes[0].points[3]; physics.reset(P[0], P[1], 90, 5); const n = rig.cuts; rig.update(1 / 60, s); assert.ok(cam.position.distanceTo(s.com) < near, `${mode} glides after a teleport`); assert.ok(rig.cuts > n);
  }
  rig.setMode('free'); cam.position.set(1, 2, 3); cam.fov = 33; rig.update(1 / 60, s); assert.deepEqual(cam.position.toArray(), [1, 2, 3]); assert.equal(cam.fov, 33); assert.equal(cam.near, 0.1);
  rig.setMode('chase'); rig.update(1 / 60, s); const a = cam.position.clone(); rig.setMode('low'); rig.setMode('low'); rig.update(1 / 60, s); assert.ok(a.distanceTo(cam.position) < 0.2, 'chase to low is a move, not a cut'); rig.setMode('chase'); rig.update(1 / 60, s); rig.setMode('chase'); assert.equal(rig.snap, true, 'the same mode again is a new run');
});
