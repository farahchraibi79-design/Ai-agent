/**
 * Measures the animation over whole runs: boots on the skis, joint ranges, corners in the movement (angular acceleration), things that go through the snow or the body, balance, cost.
 *   node tools/skier/scan.mjs [filter] [seconds]      prints one line per run and the worst moments; `measure(scene)` is what the tests call.
 */
import { play, mountain, SCENES } from './scenes.mjs';
import { mannequin } from './mannequin.mjs';
const THREE = await import('three'), V = () => new THREE.Vector3(), DEG = 180 / Math.PI, A = V(), B = V(), C = V(), Q = new THREE.Quaternion(), E = new THREE.Euler();

/** Degrees, right side; the left is mirrored. Slightly wider than docs/SKIER.md: these are Euler angles, those are what a joint feels like. */
export const LIMITS = { thigh: { x: [-30, 128], y: [-48, 48], z: [-34, 48] }, shin: { x: [-150, 3] }, spine1: { x: [-24, 10], y: [-16, 16], z: [-14, 14] }, neck: { x: [-24, 38], y: [-38, 38], z: [-24, 24] }, head: { x: [-24, 40], y: [-42, 42], z: [-28, 28] }, forearm: { x: [-2, 152] } };
const PARTS = ['pelvis', 'spine1', 'neck', 'head', 'upperarm_L', 'upperarm_R', 'forearm_L', 'forearm_R', 'hand_L', 'hand_R', 'thigh_L', 'thigh_R', 'shin_L', 'shin_R'];
const seg = (p, a, b) => { B.subVectors(b, a); const t = Math.min(1, Math.max(0, C.subVectors(p, a).dot(B) / B.lengthSq())); return C.subVectors(p, a).addScaledVector(B, -t).length(); };

let TR0 = true; const TRACE = process.env.TRACE?.split(',').map(Number), n2 = (v) => v.toArray().map((x) => x.toFixed(2)).join(' ');
/** TRACE=from,to prints the solution picture by picture, in the frame of the body around the centre of mass. */
function trace(t, s, p) { const S = p.sense, R = p.rig, inv = S.q.clone().invert(), at = (v) => n2(v.clone().sub(S.com).applyQuaternion(inv)), up = (q) => n2(new THREE.Vector3(0, 1, 0).applyQuaternion(q).applyQuaternion(inv)); console.log(t.toFixed(3), ['snow', 'air', 'fall'][S.mode], `${(s.speed * 3.6).toFixed(0)} km/h h ${S.h.toFixed(2)} lean ${(s.lean * DEG).toFixed(0)}/${(S.lean * DEG).toFixed(0)} edge ${(s.edge * DEG).toFixed(0)} load ${s.load.toFixed(1)}`, '| ski', at(p.body.skiPos[0]), '/', at(p.body.skiPos[1]), 'up', up(p.body.skiQuat[0]), '/', up(p.body.skiQuat[1]), '| pelvis', at(R.pel), 'knees', at(R.knee[0]), '/', at(R.knee[1]), 'gap', [...R.gap].map((x) => x.toFixed(3)).join(' '), '| wrists', at(R.wrist[0]), '/', at(R.wrist[1]), 'planted', [...p.hands.contact].map((x) => x.toFixed(2)).join(' '), p.hands.reason.join(''), 'gate', (p.busy.gate?.w ?? 0).toFixed(2)); }
export async function measure(scene, { seconds, hz = 60, watch = null } = {}) {
  let k = null, n = 0, ms = 0, last = 0; const prev = {}, w = {}, r = { frames: 0, foot: 0, tip: 0, hand: 0, body: 0, com: 0, stretch: 0, limits: {}, acc: {}, worst: [], falls: 0, cuts: 0, ms: 0 }, note = (what, v, t, s) => { r.worst.push([what, v, t, s.crashed ? 'crash' : s.airborne ? 'air' : 'snow', (s.speed * 3.6) | 0]); }, wrist = [V(), V()], wv = [V(), V()], com0 = V(), knee = V(), hip = V();
  await play({ ...scene, ...(seconds ? { seconds } : {}) }, (s, i) => {
    const map = i.game.ctx.map, dt = i.dt; k ??= mannequin(i.game.ctx, scene.lod ?? 0); if (i.events.some(([t, e]) => t === 'run:finish' && !e?.dnf)) k.pose.celebrate('gold'); const t0 = performance.now(); k.pose.update(dt, s); const t1 = performance.now(); if (n > 60) { ms += t1 - t0; r.ms = ms / (n - 60); } n++;
    const { bones, pose } = k, cut = pose.sense.cut; bones.root.updateMatrixWorld(true); for (const g of k.skis) g.updateMatrixWorld(true); r.frames++; if (cut) { r.cuts++; last = 0; } else last++; if (s.crashed && s.crashTime < 0.02) r.falls++;
    if (TRACE && TR0 && i.t >= TRACE[0] && i.t <= TRACE[1]) trace(i.t, s, k.pose);
    for (const side of [0, 1]) {
      const S = side ? 'R' : 'L', g = k.skis[side], foot = A.setFromMatrixPosition(bones[`foot_${S}`].matrixWorld), want = B.set(0, 0.166, 0.07).applyQuaternion(g.quaternion).add(g.position), d = foot.distanceTo(want); if (!pose.fall.on || !pose.fall.free[side].on) { if (d > r.foot) r.foot = d; if (d > 0.01) note(`foot_${S}`, d, i.t, s); } const st = Math.max(Math.abs(pose.rig.gap[side]), Math.abs(pose.rig.shin[side] - pose.rig.L2)); r.stretch = Math.max(r.stretch, st); { const z = (r.limits['wrist.dev'] ??= [1e9, -1e9]), u = (r.limits['wrist.roll'] ??= [1e9, -1e9]), a = pose.rig.dev[side].x * DEG, b = pose.rig.tau[side].x * DEG; z[0] = Math.min(z[0], a); z[1] = Math.max(z[1], a); u[0] = Math.min(u[0], b); u[1] = Math.max(u[1], b); } if (st > 0.025) note(`stretch_${S}`, st, i.t, s);
      const tip = pose.rig.tip[side], low = map.height(tip.x, tip.z) - tip.y; if (low > 0.10) note(`tip_${S}`, low, i.t, s); r.tip = Math.max(r.tip, low); const h = A.setFromMatrixPosition(bones[`hand_${S}`].matrixWorld), in0 = map.height(h.x, h.z) - h.y; r.hand = Math.max(r.hand, in0); if (in0 > 0.0) note(`hand_in_snow_${S}`, in0, i.t, s);
      const trunk = 0.17 - seg(h, pose.rig.pel, pose.rig.neck); r.body = Math.max(r.body, trunk); if (trunk > 0) note(`hand_in_trunk_${S}`, trunk, i.t, s); for (const o of [0, 1]) { const th = 0.10 - seg(h, pose.rig.hip[o], pose.rig.knee[o]); if (th > 0.0) note(`hand_in_thigh_${S}`, th, i.t, s); r.body = Math.max(r.body, th); }
      // hands seen from the body: linear acceleration
      if (last > 0) { const rel = B.subVectors(h, pose.sense.com), vel = C.subVectors(rel, wrist[side]).multiplyScalar(1 / dt), a = vel.distanceTo(wv[side]) / dt; if (last > 2 && a > (watch?.hand ?? 260)) note(`jerk_hand_${S}`, a, i.t, s); r.acc[`wrist_${S}`] = Math.max(r.acc[`wrist_${S}`] ?? 0, last > 2 ? a : 0); wv[side].copy(vel); wrist[side].copy(rel); } else { wrist[side].subVectors(h, pose.sense.com); wv[side].set(0, 0, 0); }
    }
    for (const b of PARTS) { // world orientation of trunk and head, relative ones for limbs
      const o = bones[b], q = b === 'pelvis' ? Q.copy(o.quaternion) : Q.copy(o.quaternion), p = (prev[b] ??= new THREE.Quaternion()), v = (w[b] ??= V()); if (last > 0) { const d = p.clone().invert().premultiply(q); if (d.w < 0) d.set(-d.x, -d.y, -d.z, -d.w); const l = Math.hypot(d.x, d.y, d.z), a = l > 1e-9 ? (2 * Math.atan2(l, d.w)) / l / dt : 0, vx = d.x * a, vy = d.y * a, vz = d.z * a, acc = Math.hypot(vx - v.x, vy - v.y, vz - v.z) / dt; if (last > 2) { r.acc[b] = Math.max(r.acc[b] ?? 0, acc); if (acc > (watch?.joint ?? 900)) note(`pop_${b}`, acc, i.t, s); } v.set(vx, vy, vz); } else v.set(0, 0, 0); p.copy(q);
      const [name, S] = b.split('_'), L = LIMITS[name]; if (!L || cut) continue; E.setFromQuaternion(q, 'XYZ'); const m = S === 'L' ? -1 : 1, e = { x: E.x * DEG, y: E.y * DEG * m, z: E.z * DEG * m }; for (const ax of Object.keys(L)) { const key = `${name}.${ax}`, z = (r.limits[key] ??= [1e9, -1e9]); z[0] = Math.min(z[0], e[ax]); z[1] = Math.max(z[1], e[ax]); if (!s.crashed && !pose.fall.on && (e[ax] < L[ax][0] || e[ax] > L[ax][1])) note(`limit_${key}_${S ?? ''}`, e[ax], i.t, s); }
    }
  }); r.events = undefined; return r;
}

if (process.argv[1]?.endsWith('scan.mjs')) {
  const [filter = '.', seconds] = process.argv.slice(2), runs = { ...SCENES }; for (const map of ['chamonix', 'zermatt', 'kitzbuhel']) { const g = await mountain(map); for (const c of g.ctx.map.json.courses) runs[`${map}-${c.id}`] = { map, mode: c.discipline === 'park' ? 'park' : 'race', course: c.id, countdown: true, seconds: 160 }; for (const p of g.ctx.map.json.pistes) runs[`${map}-${p.id}`] = { map, mode: 'free', piste: p.id, seconds: 90 }; runs[`${map}-avalanche`] = { map, mode: 'avalanche', seconds: 40, countdown: true }; }
  for (const [name, scene] of Object.entries(runs)) { if (process.env.ONLY && new RegExp(filter).test(name)) { if (name !== process.env.ONLY) { TR0 = false; await measure(scene, {}); continue; } TR0 = true; }
    if (!new RegExp(filter).test(name)) continue; const r = await measure(scene, { seconds: seconds ? +seconds : undefined }), a = Object.entries(r.acc).sort((x, y) => y[1] - x[1]).slice(0, 5).map(([b, v]) => `${b} ${v | 0}`).join(', ');
    console.log(`\n${name}: ${r.frames} pictures, ${r.falls} falls, ${r.cuts} cuts, ${r.ms.toFixed(3)} ms | boot ${(r.foot * 1000).toFixed(1)} mm, stretch ${(r.stretch * 1000).toFixed(0)} mm, tip ${(r.tip * 100).toFixed(0)} cm, hand ${(r.hand * 100).toFixed(0)} cm in snow, ${(r.body * 100).toFixed(0)} cm in body | rad/s2 ${a}`);
    if (process.env.LIMITS) console.log('  ', Object.entries(r.limits).map(([j, [x, y]]) => `${j} ${x | 0}..${y | 0}`).join('  ')); const seen = {}; for (const [what, v, t, where, kmh] of r.worst.sort((x, y) => Math.abs(y[1]) - Math.abs(x[1]))) { seen[what] = (seen[what] ?? 0) + 1; if (seen[what] <= (process.env.N ?? 2)) console.log(`   ${what} ${v.toFixed(3)} at ${t.toFixed(2)} s (${where}, ${kmh} km/h)`); } for (const [w, c] of Object.entries(seen)) if (c > 2) process.stdout.write(`   ${w} x${c};`);
  }
  console.log(); process.exit(0);
}
