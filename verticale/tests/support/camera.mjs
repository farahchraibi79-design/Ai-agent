// A run filmed without a picture: real mountain, real physics, real modes, the real rig. Measures what a viewer would feel.
import { game as load } from '../../tools/headless-map.mjs';
import { fakeGame } from './fake-game.mjs';
const { CameraRig } = await load('player/cameraRig.js'), { createMode } = await load('modes/index.js'), { Obstacles } = await load('core/map.js'), { rng, wrapAngle } = await load('core/math.js'), THREE = await import('three');
const { Recorder } = await load('modes/recorder.js'), { Replay } = await load('modes/replay.js'), DEG = Math.PI / 180;

/** Trees, young trees between them, gates: like the props and the vegetation register them, with their height. */
export function forest(map) {
  const O = new Obstacles(), t = {}, r = rng(4711), S = {}; O.trees = [];
  const add = (x, z, h) => { const o = O.add({ x, z, r: 0.05 + h * 0.0125, top: h, kind: 'tree' }); O.trees.push(o); };
  for (let i = 0; i < map.trees.count; i++) { map.tree(i, t); add(t.x, t.z, t.height); if (r() > 0.42) continue; const a = r() * 6.28, d = 2.4 + 5 * r(), x = t.x + Math.cos(a) * d, z = t.z + Math.sin(a) * d, h = 3.2 + 5 * r(); if (map.surface(x, z, S).piste < 0.03) add(x, z, h); }
  return O;
}
const maps = new Map();
export async function studio(id) {
  if (maps.has(id)) return maps.get(id); const g = await fakeGame(id, { trees: false }); g.ctx.obstacles = g.physics.obstacles = forest(g.ctx.map); g.settings.motion = false; maps.set(id, g); return g;
}
const V = new THREE.Vector3();
/** `replay`: records the run, then films up to that many seconds of its replay instead. */
/** Films `seconds` of a run at `fps`. each(camera, state, t, rig) every frame. `start` {x, z, heading, speed}, `input(dt, i, state)` replace the autopilot. */
export function film(g, opts, { seconds = 30, fps = 60, camera = 'chase', aspect = 16 / 9, skill = 0.9, start = null, input = null, each = null, before = null, replay = 0, rig: Rig = CameraRig } = {}) {
  const { ctx, physics } = g, cam = ctx.camera; cam.aspect = aspect; cam.fov = 60; cam.updateProjectionMatrix(); const mode = createMode(g, { skipCountdown: true, traffic: false, ...opts }); g.start(mode, input ? null : { skill }); if (input) ctx.input.override = (dt, i) => input(dt, i, physics.state);
  if (start) physics.reset(start.x, start.z, start.heading, start.speed ?? 8); const gates = (mode.course?.gates ?? []).flatMap((q) => [-1, 1].map((side) => ctx.obstacles.add({ x: q.x + Math.cos(q.heading * DEG) * side * q.width / 2, z: q.z + Math.sin(q.heading * DEG) * side * q.width / 2, r: 0.03, top: 1.8, kind: 'gate' })));
  const rig = (g.rig = new Rig(ctx)); rig.setMode(camera); before?.(rig); const n = Math.round(120 / fps), dt = n / 120, F = [], tape = replay ? new Recorder({ hz: 40, seconds: 240, extra: 6 }) : null, off = []; let t = 0;
  if (tape) { tape.bind(physics.state); for (const type of ['takeoff', 'land', 'crash']) off.push(ctx.bus.on(type, (p) => { if (!g.replay) tape.event(type, p); })); }
  const shoot = (k) => {
    ctx.focus.copy(physics.state.pos); rig.update(k, physics.state); cam.updateMatrixWorld(); const e = cam.matrixWorld.elements, s = physics.state, c = s.com, q = V.set(c.x, c.y, c.z).project(cam);
    F.push({ t, x: cam.position.x, y: cam.position.y, z: cam.position.z, yaw: Math.atan2(-e[8], e[10]), pitch: Math.asin(-e[9]), roll: Math.asin(Math.max(-1, Math.min(1, e[1] / Math.max(1e-6, Math.hypot(e[1], e[5]))))), fov: cam.fov, sx: q.x, sy: q.y, front: q.z < 1, over: cam.position.y - ctx.map.height(cam.position.x, cam.position.z), dist: cam.position.distanceTo(c), v: s.speed, air: s.airborne, crashed: s.crashed, cut: rig.cuts, step: k }); each?.(cam, s, t, rig);
  };
  for (let k = 0; k < seconds * fps && !mode.over; k++) {
    if (k) { for (let i = 0; i < n; i++) { physics.step(1 / 120, ctx.input.update(1 / 120)); mode.fixedUpdate(1 / 120, physics.state); tape?.sample(1 / 120, null); } mode.update(dt); t += dt; }
    if (!tape) shoot(k ? dt : 0);
  }
  if (tape) { g.recorder = tape; g.replay = new Replay(g); rig.snap = true; t = 0; for (let k = 0; k < replay * fps && g.replay.t < g.replay.duration - 0.05; k++) { shoot(g.replay.update(k ? dt : 0)); t += dt; } g.replay = null; for (const f of off) f?.(); }
  for (const o of gates) ctx.obstacles.remove(o); mode.exit(); return { frames: F, dt, fps, mode, aspect };
}
/** Third differences of the camera path and of its angles (m/s3, deg/s3), and what remains of its motion above ~4 Hz, seen on a 390-point high screen. */
export function measure({ frames: F, dt, aspect = 16 / 9 }) {
  const P = [], A = [], pct = (a, p) => { const b = a.slice().sort((x, y) => x - y); return b.length ? b[Math.min(b.length - 1, Math.floor(b.length * p))] : 0; }, rms = (a) => Math.sqrt(a.reduce((n, x) => n + x * x, 0) / Math.max(1, a.length)); const cutAt = (i) => F[i].cut !== F[i - 1].cut;
  const seg = []; let from = 0; for (let i = 1; i <= F.length; i++) if (i === F.length || cutAt(i)) { if (i - from > 12) seg.push([from, i]); from = i; }
  const J = [], AJ = [], shake = [], bob = [], accel = [], fine = [];
  for (const [a, b] of seg) {
    const un = (k) => { const o = [F[a][k]]; for (let i = a + 1; i < b; i++) o.push(o[o.length - 1] + wrapAngle(F[i][k] - F[i - 1][k])); return o; }, yaw = un('yaw'), pitch = un('pitch'), roll = un('roll'), n = b - a;
    for (let i = 3; i < n; i++) { const d3 = (f) => (f(i) - 3 * f(i - 1) + 3 * f(i - 2) - f(i - 3)) / dt ** 3; J.push(Math.hypot(d3((q) => F[a + q].x), d3((q) => F[a + q].y), d3((q) => F[a + q].z))); AJ.push(Math.hypot(d3((q) => yaw[q]), d3((q) => pitch[q]), d3((q) => roll[q])) / DEG); }
    // residue of a 0.25 s moving average = everything faster than ~4 Hz: this is what the eye calls jitter. In points of a 390-point high picture.
    const h0 = Math.max(1, Math.round(0.125 / dt)), high = (f, h = h0) => { const o = []; for (let i = h; i < n - h; i++) { let m = 0; for (let k = -h; k <= h; k++) m += f(i + k) * (Math.abs(k) === h ? 0.5 : 1); o.push(f(i) - m / (2 * h)); } return o; };
    const h = h0, Y = high((q) => yaw[q]), Q = high((q) => pitch[q]), H = high((q) => F[a + q].sy * 195), W = high((q) => F[a + q].sx * 195 * aspect); for (let i = 0; i < Y.length; i++) { const k = 195 / Math.tan((F[a + i + h].fov * DEG) / 2); shake.push(Math.hypot(Y[i], Q[i]) * k); bob.push(Math.hypot(H[i], W[i])); }
    const g = Math.max(1, Math.round(0.05 / dt)), Y2 = high((q) => yaw[q], g), Q2 = high((q) => pitch[q], g); for (let i = 0; i < Y2.length; i++) fine.push(Math.hypot(Y2[i], Q2[i]) * 195 / Math.tan((F[a + i + g].fov * DEG) / 2)); // faster than ~10 Hz: pure trembling
    const hy = high((q) => F[a + q].y); accel.push(...hy);
  }
  return { jerk: pct(J, 0.5), jerk99: pct(J, 0.99), ajerk: pct(AJ, 0.5), ajerk99: pct(AJ, 0.99), shake: rms(shake), shake99: pct(shake, 0.99), fine: rms(fine), fine99: pct(fine, 0.99), bob: rms(bob), bob99: pct(bob, 0.99), heave: rms(accel) * 1000 };
}
export { CameraRig, THREE, DEG, createMode, load };
