// Sky model, tone curve and presets: physical sanity and the promises made to the other areas (snow keeps its texture, shade is blue).
import test from 'node:test';
import assert from 'node:assert/strict';
import { game } from '../tools/headless-map.mjs';
const { Atmosphere, hemisphere, phaseMie, skyView } = await game('world/sky/atmosphere.js'), { gradePixel } = await game('core/post/grade.js'), { TIMES, WEATHER } = await game('world/sky/presets.js');
const RAD = Math.PI / 180, make = (T) => new Atmosphere({ sunElevation: T.el * RAD, aerosol: T.aerosol, sunIrradiance: [T.sun, T.sun, T.sun] });

test('clear sky: blue zenith, bright horizon, reddening sun', () => {
  const o = [0, 0, 0, 0, 0, 0], noon = make(TIMES.noon), dusk = make(TIMES.sunset); noon.sky(2.2, 1, noon.sinSun, o); assert.ok(o[2] > 3 * o[0] && o[1] > o[0]); const zenith = o[2]; noon.sky(2.2, 0.02, 0, o); assert.ok(o[2] > 2.5 * zenith);
  const a = noon.sun(2.2), b = dusk.sun(2.2); assert.ok(a[0] / a[2] < 1.5); assert.ok(b[0] / b[2] > 3); assert.ok(a[1] / Math.PI > 0.8 && a[1] / Math.PI < 1.2, 'unit: noon sun on a white card is about 1');
});
test('the Mie phase function is normalised', () => { let s = 0; for (let i = 0; i < 4000; i++) { const t = ((i + 0.5) / 4000) * Math.PI; s += phaseMie(0.78, Math.cos(t)) * Math.sin(t) * 2 * Math.PI * (Math.PI / 4000); } assert.ok(Math.abs(s - 1) < 0.01, s); });
test('sky table is finite and positive', () => { const v = skyView(make(TIMES.morning), 2, 16, 24); assert.ok([...v.base, ...v.mie].every((x) => Number.isFinite(x) && x >= 0)); });
test('exposed snow: bright, textured, never clipped; snow in the shade is clearly blue', () => {
  for (const [name, T] of Object.entries(TIMES)) {
    if (T.night) continue; const atm = make(T), sun = atm.sun(2.2), o = [0, 0, 0, 0, 0, 0], sky = hemisphere((d, q) => { const c = d[0] * Math.sqrt(1 - atm.sinSun ** 2) + d[1] * atm.sinSun; atm.sky(2.2, d[1], c, o, 16); for (let i = 0; i < 3; i++) q[i] = o[i] + o[3 + i] * phaseMie(0.78, c); }, 8).irr;
    const card = sun.map((c, i) => c / Math.PI + sky[i]), Y = 0.2126 * card[0] + 0.7152 * card[1] + 0.0722 * card[2], grade = { ...T.look.grade, wb: card.map((c) => (Y / c) ** T.wb) }, px = (k) => gradePixel(sun.map((c, i) => T.look.exposure * 0.9 * ((c / Math.PI) * k + sky[i])), grade);
    const full = px(0.85), soft = px(0.6), shade = px(0); if (T.el > 10) { assert.ok(full[1] > 0.8 && full[1] < 0.965, `${name} lit ${full}`); assert.ok(full[1] - soft[1] > 0.035, `${name} keeps relief ${full[1] - soft[1]}`); } assert.ok(shade[2] - shade[0] > 0.1, `${name} shade ${shade}`);
  }
});
test('tone curve is monotonic and neutral for greys', () => { let p = -1; for (let x = 0; x < 16; x += 0.05) { const c = gradePixel([x, x, x], {}); assert.ok(c[0] >= p - 1e-9); p = c[0]; assert.ok(Math.max(...c) - Math.min(...c) < 1e-6); } });
test('every weather states what particles need', () => { for (const w of Object.values(WEATHER)) assert.ok(w.visibility > 0 && w.snowfall >= 0 && w.snowfall <= 1 && w.wind.length === 3); });
