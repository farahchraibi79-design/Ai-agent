// Snow in the air, measured without a picture: quiet skiing throws no puffs, the avalanche is made of snow, the camera shows it once.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { game as load, listMaps, loadHeadlessMap, treeObstacles } from '../tools/headless-map.mjs';
import { freeRun, race } from './support/race.mjs';
import { film, studio } from './support/camera.mjs';
const THREE = await import('three'), { Particles } = await load('fx/particles.js'), { AvalancheFx } = await load('modes/avalancheFx.js');
const STRIDE = 16, PLUME = 0, CLINGS = 1, SOLID = 2, THIN = 4;

/** The particles without a graphics card: same emission, same pool. */
function snowMaker(map) {
  const v3 = () => ({ value: new THREE.Vector3() }), ctx = { quality: { particles: 1, tier: 'high' }, camera: new THREE.PerspectiveCamera(), focus: new THREE.Vector3(), map, env: { snowfall: 0, weather: 'clear', time: 'noon', sunDir: new THREE.Vector3(0.5, 0.6, 0.3).normalize() }, u: { uWind: v3(), uSunColor: v3(), uSkyColor: v3() }, renderer: { domElement: { height: 540 } } };
  const p = new Particles(ctx), U = p.u = { uSnowSunDir: { value: ctx.env.sunDir }, uPatchC: { value: new THREE.Vector2() } }; for (const k of ['uAir', 'uDrift', 'uSweep', 'uSwept', 'uFlakeVel', 'uCamVel', 'uSnowSun', 'uSnowAmb', 'uSnowLow', 'uSnowBounce', 'uBody']) U[k] = v3(); for (const k of ['uNow', 'uPixel', 'uCrystal']) U[k] = { value: 0 }; U.uLocalSun = { value: 1 };
  Object.assign(p, { q: 1, n: 4600, head: 0, lastDeath: 0, data: new Float32Array(4600 * STRIDE), patch: new Float32Array(128 * 128), patchTex: {}, pcx: NaN, pcz: NaN, camVel: U.uCamVel.value, camLast: new THREE.Vector3(), driftAmount: { value: 0 }, drift: {}, plume: {}, ridgePoints: [], shade: null, lightAge: 0, sunVis: 1, ready: true }); p.clear(); return p;
}

for (const [id, piste] of [['chamonix', 'parsa'], ['zermatt', 'soleil'], ['kitzbuhel', 'sapins']]) test(`a ski that runs quietly leaves no puff behind: ${id}`, async () => {
  const map = await loadHeadlessMap(id), p = snowMaker(map); let n = 0, quiet = 0, pictures = 0, dust = 0, lone = 0, plumes = 0;
  const each = (s) => {
    if (++n % 2) return; p.ctx.focus.copy(s.pos); p.ctx.camera.position.copy(s.pos).y += 2; p.update(1 / 60, s); const flow = Math.max(...p.main.skis.map((k) => k.flow)); quiet = flow < 0.15 && s.speed > 5 && !s.airborne && !s.crashed ? quiet + 1 / 60 : 0; if (n % 12) return;
    const near = []; for (let i = 0; i < p.n; i++) { const o = i * STRIDE, d = p.data, age = p.now - d[o + 3]; if (age >= 0 && age < d[o + 7] && Math.hypot(d[o] - s.pos.x, d[o + 2] - s.pos.z) < 9) near.push({ kind: d[o + 15], op: d[o + 13], x: d[o], y: d[o + 1], z: d[o + 2], age }); }
    const puffs = near.filter((q) => (q.kind === PLUME || q.kind === THIN) && q.op > 0.08);
    if (quiet > 2.6) { pictures++; assert.equal(puffs.length, 0, `${puffs.length} puffs hang behind a gliding skier`); if (near.some((q) => q.kind === CLINGS)) dust++; assert.ok(near.every((q) => q.kind !== SOLID || q.op <= 1)); }
    else if (flow > 0.6) { plumes++; const young = puffs.filter((q) => q.age < 0.1 && q.op > 0.4); lone += young.filter((a) => young.filter((b) => b !== a && Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 0.6).length < 2).length / Math.max(1, young.length); }
  };
  freeRun(map, await treeObstacles(map), map.json.pistes.find((q) => q.id === piste), { each, limit: 60 }); assert.ok(pictures > 20, `${pictures} quiet pictures`); assert.ok(dust / pictures > 0.98, 'the band of dust has holes'); if (plumes) assert.ok(lone / plumes < 0.08, `puffs are born alone: ${(lone / plumes).toFixed(2)}`);
});

test('the avalanche is made of snow: small lumps, soft shadow, powder on the lens', async () => {
  const g = await studio(listMaps()[0]), patched = []; const ctx = { ...g.ctx, quality: { tier: 'low', particles: 0.35 }, materials: { patch: (m, o) => { patched.push([m, o]); return m; } }, scene: new THREE.Scene(), warm() {}, terrain: { heightUniforms: {} }, u: { uSunDir: { value: new THREE.Vector3(0, 1, 0) } } };
  const fx = new AvalancheFx(ctx, {}); fx.r = Math.random; THREE.TextureLoader.prototype.loadAsync = async () => null; await fx.init(); for (const k of fx.B) assert.ok(k.size * 2 <= 0.61, `a lump of ${(k.size * 2).toFixed(2)} m`);
  for (const m of [fx.blocks, fx.runners]) { const p = m.geometry.attributes.position, N = m.geometry.attributes.normal; let far = 0, low = 9; for (let i = 0; i < p.count; i++) { const r = Math.hypot(p.getX(i), p.getY(i), p.getZ(i)); far = Math.max(far, r); low = Math.min(low, r); assert.ok(Math.abs(Math.hypot(N.getX(i), N.getY(i), N.getZ(i)) - 1) < 1e-3 && N.getX(i) * p.getX(i) + N.getY(i) * p.getY(i) + N.getZ(i) * p.getZ(i) > 0, 'normals point outwards'); } assert.ok(far < 1.5 && low > 0.35, `${low.toFixed(2)} to ${far.toFixed(2)}`); }
  assert.ok(fx.border && !/gl_FragCoord/.test(fx.gobo.fragmentShader), 'no grain in the shadow map: it turns into dashes on a small one'); fx.dispose();
  const css = fs.readFileSync(new URL('../www/css/ui.css', import.meta.url), 'utf8').match(/\.danger\{[^}]*\}/)[0]; assert.ok(/frost\.webp/.test(css) && !/228|--red/.test(css), css); assert.ok(fs.statSync(new URL('../www/assets/ui/frost.webp', import.meta.url)).size < 20000);
});

test('the camera looks back at the avalanche once, when it first comes within forty metres', async () => {
  for (const id of listMaps()) {
    const g = await studio(id); let looks = 0, back = false, since = 0, first = null; const ahead = (c, s) => (c.position.x - s.com.x) * Math.sin(s.heading) - (c.position.z - s.com.z) * Math.cos(s.heading);
    const each = (c, s, t) => { const a = ahead(c, s) > 2.5; if (a && !back) { looks++; first = g.mode?.pursuit?.gap ?? null; } if (a) since += 1 / 60; back = a; assert.ok(Number.isFinite(c.position.x + c.position.y + c.position.z)); };
    film(g, { mode: 'avalanche' }, { seconds: 45, each }); assert.equal(looks, 1, `${id}: ${looks} looks back`); assert.ok(since > 0.35 && since < 1.4, `${id}: ${since.toFixed(2)} s`); if (first !== null) assert.ok(first < 41, `${id}: at ${first.toFixed(0)} m`);
    g.settings.motion = true; looks = 0; back = false; film(g, { mode: 'avalanche' }, { seconds: 30, each }); g.settings.motion = false; assert.equal(looks, 0, 'not when the player asked for calm pictures');
  }
});

test('a plume stays in one piece while it dies, and is never darker than the piste', async () => {
  const map = await loadHeadlessMap('zermatt'), p = snowMaker(map), n = p.n, GRID = 64, cam = p.ctx.camera; let k = 0, puffs = 0, alone = 0;
  Object.assign(p, { sorted: new Float32Array(n * STRIDE), alive: new Uint16Array(n), key: new Uint16Array(n), where: new Float32Array(n * 6), crowd: new Float32Array(GRID * GRID), sunMap: new Float32Array(GRID * GRID * 3), count: new Uint32Array(1025), buffer: { updateRanges: [] }, range: {}, plume: { geometry: {} } }); p.u.uPixelSize = { value: 0 };
  const each = (s) => {
    if (++k % 2) return; p.ctx.focus.copy(s.pos); cam.position.copy(s.pos).y += 2; p.update(1 / 60, s); if (k % 24) return; cam.updateMatrixWorld(); cam.matrixWorldInverse.copy(cam.matrixWorld).invert(); p.plume.geometry.instanceCount = 0; p.arrange(null, cam);
    // Where each puff is now, as the vertex shader works it out; only those that can be seen: young enough and not faint.
    const seen = []; for (let i = 0; i < p.plume.geometry.instanceCount; i++) { const o = i * STRIDE, d = p.sorted, kind = Math.floor(d[o + 15]), age = p.now - d[o + 3], t = age / d[o + 7]; if ((kind !== PLUME && kind !== THIN) || t > 0.6 || d[o + 13] < 0.12) continue; const q = d[o + 10], f = (1 - Math.exp(-q * age)) / q, g = 9.81 / q; seen.push([d[o] + d[o + 4] * f, d[o + 1] - g * age + (d[o + 5] + g) * f, d[o + 2] + d[o + 6] * f]); }
    puffs += seen.length; for (const a of seen) { let near = 0; for (const b of seen) if (b !== a && Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 0.6) near++; if (near < 2) alone++; }
  };
  freeRun(map, await treeObstacles(map), map.json.pistes.find((q) => q.id === 'national'), { each, limit: 60 }); assert.ok(puffs > 2000, `${puffs} puffs`); assert.ok(alone / puffs < 0.01, `${alone} of ${puffs} puffs hang alone`);
  // The two lines of the shader that decide it: the mean tone of a cloud, in times the light of the piste, and the least that a dark spot of it may have.
  const { PLUME_VERTEX, PLUME_FRAGMENT } = await load('fx/shaders.js'), mean = new Function('LIFT', 'SIDE', 'sky', 'G', 'R', 'return ' + PLUME_VERTEX.match(/vTone = ([^;]*R \+ [^;]*);/)[1]), spot = new Function('tone', 'vTie', 'exp', 'return ' + PLUME_FRAGMENT.match(/; tone = (tone > [^;]*);/)[1]), lifts = [...PLUME_VERTEX.matchAll(/LIFT = ([\d.]+), SIDE = ([\d.]+)/g)]; assert.equal(lifts.length, 2, 'night and day');
  for (const [, lift, side] of lifts) for (const R of [0, 1, 3, 10]) for (const share of [0, 0.5, 1]) { const v = mean(+lift, +side, share / 0.86, 1, R); assert.ok(v > 1.02 && v < 1.9, `${v}`); }      // by day the piste is almost white: what is brighter by more than a few hundredths burns out
  for (let x = 0; x < 2; x += 0.05) assert.ok(spot(x, { x: 1 }, Math.exp) >= 0.92, `a spot at ${spot(x, { x: 1 }, Math.exp).toFixed(2)} of the piste`);
});

test('the burst of a fall is not put out because its pieces fly apart', async () => {
  const map = await loadHeadlessMap('zermatt'), GRID = 64, a = map.json.pistes[0].points[4], at = new THREE.Vector3(a[0], map.height(a[0], a[1]), a[1]);
  for (const q of [1, 0.35]) for (const kind of ['crash', 'land']) {
    const p = snowMaker(map), n = p.n, cam = p.ctx.camera, still = { pos: at, vel: new THREE.Vector3(), normal: new THREE.Vector3(0, 1, 0), speed: 0, quat: new THREE.Quaternion(), tuck: 0, flex: 0, lean: 0, surface: { powder: 0, rock: 0 }, skis: [0, 1].map(() => ({ pos: at, contact: false })), crashed: false, airborne: false }; p.q = q;
    Object.assign(p, { sorted: new Float32Array(n * STRIDE), alive: new Uint16Array(n), key: new Uint16Array(n), where: new Float32Array(n * 6), crowd: new Float32Array(GRID * GRID), sunMap: new Float32Array(GRID * GRID * 3), count: new Uint32Array(1025), buffer: { updateRanges: [] }, range: {}, plume: { geometry: {} } }); p.u.uPixelSize = { value: 0 };
    p.ctx.focus.copy(at); cam.position.copy(at).add(new THREE.Vector3(0, 3, 8)); cam.lookAt(at); cam.updateMatrixWorld(); cam.matrixWorldInverse.copy(cam.matrixWorld).invert(); p.update(1 / 60, still); p.burst(at, kind, 1.5, new THREE.Vector3(6, -2, 0)); for (let i = 0; i < 36; i++) p.update(1 / 60, still); p.arrange(null, cam);
    let left = 0, all = 0; for (let i = 0; i < p.plume.geometry.instanceCount; i++) { const o = i * STRIDE, k = Math.floor(p.sorted[o + 15]); if (k === PLUME || k === THIN || k === 5) left += p.sorted[o + 13]; } for (let i = 0; i < n; i++) { const o = i * STRIDE, k = Math.floor(p.data[o + 15]), age = p.now - p.data[o + 3]; if (age >= 0 && age < p.data[o + 7] && (k === PLUME || k === THIN || k === 5)) all += p.data[o + 13]; }
    assert.ok(all > 1, `${kind}: nothing in the air`); assert.ok(left / all > 0.85, `${kind}: ${(100 * left / all).toFixed(0)} % of the snow is left after 0.6 s`);
  }
});
