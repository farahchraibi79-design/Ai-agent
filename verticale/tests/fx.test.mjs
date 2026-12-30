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
