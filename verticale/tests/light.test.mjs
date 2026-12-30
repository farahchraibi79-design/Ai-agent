// Sky model, tone curve and presets: physical sanity and the promises made to the other areas (snow keeps its texture, shade is blue).
import test from 'node:test';
import assert from 'node:assert/strict';
import { game, listMaps, loadHeadlessMap } from '../tools/headless-map.mjs';
import { inSun, samples } from '../tools/sky/suns.mjs';
const { sunny, sunnyStart } = await game('player/camera/ground.js'), { rng } = await game('core/math.js');
const { Atmosphere, hemisphere, phaseMie, skyView } = await game('world/sky/atmosphere.js'), { gradePixel } = await game('core/post/grade.js'), { SUNS, TIMES, WEATHER, sunAt } = await game('world/sky/presets.js'), { bakeLight } = await game('world/sky/bake.js');
const RAD = Math.PI / 180, make = (T) => new Atmosphere({ sunElevation: T.el * RAD, aerosol: T.aerosol, sunIrradiance: [T.sun, T.sun, T.sun] });

test('clear sky: blue zenith, bright horizon, reddening sun', () => {
  const o = [0, 0, 0, 0, 0, 0], noon = make(TIMES.noon), dusk = make(TIMES.sunset); noon.sky(2.2, 1, noon.sinSun, o); assert.ok(o[2] > 3 * o[0] && o[1] > o[0]); const zenith = o[2]; noon.sky(2.2, 0.02, 0, o); assert.ok(o[2] > 2.5 * zenith);
  const a = noon.sun(2.2), b = dusk.sun(2.2); assert.ok(a[0] / a[2] < 1.5); assert.ok(b[0] / b[2] > 3); assert.ok(a[1] / Math.PI > 0.8 && a[1] / Math.PI < 1.2, 'unit: noon sun on a white card is about 1');
});
test('the Mie phase function is normalised', () => { let s = 0; for (let i = 0; i < 4000; i++) { const t = ((i + 0.5) / 4000) * Math.PI; s += phaseMie(0.78, Math.cos(t)) * Math.sin(t) * 2 * Math.PI * (Math.PI / 4000); } assert.ok(Math.abs(s - 1) < 0.01, s); });
test('sky table is finite and positive', () => { const v = skyView(make(TIMES.morning), 2, 16, 24); assert.ok([...v.base, ...v.mie].every((x) => Number.isFinite(x) && x >= 0)); });
/** Display value 0..255 of a white surface on a mountain: k = cosine of the sun on it, seen = radiance of the snow the exposure is made for. */
const ground = { valley: 1000, lo: 1500, mid: 2100, hi: 2500 }, luma = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const open = (stops) => stops * (stops < 0 ? 0.65 : Math.max(0.62 - 0.07 * stops, 0.45)); // FINAL_VERT of core/post/shaders.js
function shot(id, time, weather = 'clear') {
  const s = sunAt(id, time, () => 180), L = bakeLight({ time, weather, ground, ...s, json: null }), rgb = (k) => L.keyColor.map((c, i) => 0.92 * ((c / Math.PI) * k + 0.6 * L.sky[i] + 0.4 * L.bounce[i])), { key = 0.76, adapt = [0.88, 2.9], exposure, grade } = L.look;
  return (k, seen = luma(rgb(k))) => gradePixel(rgb(k).map((v) => v * exposure * Math.min(adapt[1], Math.max(adapt[0], 2 ** open(Math.log2(key / seen))))), grade).map((v) => v * 255);
}
test('sunlit snow is white, keeps its relief and never clips; snow in the shade is readable and blue, not navy', () => {
  for (const id of Object.keys(SUNS)) for (const time of ['morning', 'noon', 'afternoon']) {
    const px = shot(id, time), full = luma(px(0.8)), soft = luma(px(0.6, 0.76)), shade = px(0), sat = 1 - Math.min(...shade) / Math.max(...shade); assert.ok(full > 218 && full < 246, `${id} ${time} lit ${full}`);
    assert.ok(luma(px(0.8, 0.76)) - soft > 8, `${id} ${time} keeps relief`); assert.ok(luma(shade) > 95 && luma(shade) < 175, `${id} ${time} shade ${luma(shade)}`); assert.ok(shade[2] > shade[0] && sat < 0.48, `${id} ${time} shade is blue ${sat}`);
    const white = px(0.8); assert.ok(Math.max(...white) - Math.min(...white) < 14, `${id} ${time} white is white ${white}`);
  }
});
test('under fog and falling snow the day is white: the sky is as bright as the snow, what light has a direction comes from high above', () => {
  for (const id of Object.keys(SUNS)) for (const time of ['morning', 'noon', 'afternoon', 'sunset']) for (const [weather, near, most] of [['fog', 0.06, 0.35], ['snow', 0.1, 0.4]]) {
    const L = bakeLight({ time, weather, ground, ...sunAt(id, time, () => 180), json: null }), px = (c) => luma(gradePixel(c.map((v) => v * L.look.exposure), L.look.grade)) * 255, direct = L.keyColor.map((c, i) => 0.92 * (c / Math.PI) * L.key[1]), snow = direct.map((c, i) => c + 0.92 * 0.85 * L.sky[i]), a = px(snow), b = px(L.veil.low), c = px(L.veil.high);
    assert.ok(Math.abs(b / a - 1) < near && Math.abs(c / a - 1) < near, `${id} ${time} ${weather}: snow ${a}, horizon ${b}, zenith ${c}`); assert.ok(luma(direct) / luma(snow) < most, `${id} ${time} ${weather}: direct share ${luma(direct) / luma(snow)}`); assert.ok(L.key[1] > 0.9, 'a soft place under things, no long shadow'); if (time !== 'sunset') assert.ok(a > 200 && a < 232, `${id} ${time} ${weather} ${a}`);
  }
});
test('the grade takes its saturation into account', () => { const c = gradePixel([0.3, 0.3, 0.5], { saturation: 0, mix: 0 }); assert.ok(Math.max(...c) - Math.min(...c) < 1e-3, `${c}`); });
test('the menu film starts and stays on snow in the sun', async () => {
  for (const id of listMaps()) { const map = await loadHeadlessMap(id), n = { set(x, y, z) { const l = Math.hypot(x, y, z); Object.assign(this, { x: x / l, y: y / l, z: z / l }); return this; }, normalize() { return this; } };
    for (const time of ['morning', 'noon', 'afternoon', 'sunset']) { const { az, el } = sunAt(id, time), s = { x: Math.sin(az * RAD) * Math.cos(el * RAD), y: Math.sin(el * RAD), z: -Math.cos(az * RAD) * Math.cos(el * RAD) }, ctx = { map, env: { keyDir: s, weather: 'clear' } }, r = rng(5); let sum = 0;
      for (let k = 0; k < 20; k++) { const { piste, from, to } = sunnyStart(ctx, map.json.pistes, r), P = map.json.pistes.find((p) => p.id === piste).points; assert.ok(to > from + 200, `${id} ${time} ${piste} ${from}..${to}`); let L = 0, lit = 0, m = 0; for (let i = 1; i < P.length && L < Math.min(to, from + 420); i++) { L += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); if (L < from) continue; map.normal(P[i][0], P[i][1], n, 12); m++; if (n.x * s.x + n.y * s.y + n.z * s.z > 0.08) lit += sunny(ctx, P[i][0], map.height(P[i][0], P[i][1]), P[i][1]); } sum += lit / m / 20; }
      assert.ok(sum > 0.8, `${id} ${time}: ${sum}`); } }
});
test('floodlit snow is neutral', () => { const c = shot('chamonix', 'night')(0.7), s = 1 - Math.min(...c) / Math.max(...c); assert.ok(s < 0.05 && c[0] <= c[2] + 8, `${c}`); assert.ok(luma(c) > 170 && luma(c) < 235, luma(c)); });
test('every run has the sun on about half of its length at every hour', async () => {
  for (const id of listMaps()) { const map = await loadHeadlessMap(id); for (const run of samples(map)) for (const time of ['morning', 'noon', 'afternoon', 'sunset']) { const { az, el } = sunAt(id, time, () => assert.fail(`${id} has no sun in SUNS`)), { share, cos } = inSun(map, run, az, el); assert.ok(share > 0.48 && cos > 0.12, `${id} ${run.id} ${time}: ${share} ${cos}`); } }
});
test('tone curve is monotonic and neutral for greys', () => { let p = -1; for (let x = 0; x < 16; x += 0.05) { const c = gradePixel([x, x, x], {}); assert.ok(c[0] >= p - 1e-9); p = c[0]; assert.ok(Math.max(...c) - Math.min(...c) < 1e-6); } });
test('every weather states what particles need', () => { for (const w of Object.values(WEATHER)) assert.ok(w.visibility > 0 && w.snowfall >= 0 && w.snowfall <= 1 && w.wind.length === 3); });
