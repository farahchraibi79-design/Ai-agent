/**
 * Numbers behind the light of one time of day and weather on one mountain: air model, sky tables, key light, overcast levels, white balance and grading
 * table. Pure function, run in a worker (core/jobs/light.js); world/sky.js only copies the result into lights, uniforms and textures.
 */
import { DEG } from '../../core/math.js';
import { gradeTable } from '../../core/post/gradetable.js';
import { Atmosphere, hemisphere, phaseMie, skyView } from './atmosphere.js';
import { billows } from './billows.js';
import { bakeFloodMap } from './flood.js';
import { TIMES, weatherAt } from './presets.js';

const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
export const dirOf = (az, el) => [Math.sin(az * DEG) * Math.cos(el * DEG), Math.sin(el * DEG), -Math.cos(az * DEG) * Math.cos(el * DEG)];

/** ground: { valley, lo, mid, hi } altitudes in m; az, el, tone: the sun (sunAt() of presets.js, degrees); runs + bounds: for the floodlights. Colours are linear RGB arrays. */
export function bakeLight({ time, weather, ground, az, el, tone = el, json, bounds }) {
  const T = TIMES[time] ?? TIMES.noon, w = weatherAt(weather, T.night), clear = weather === 'clear', night = !!T.night, sunDir = dirOf(az, el), low = dirOf(az, tone), h = ground.mid / 1000, base = ground.valley / 1000;
  const tint = T.tint ?? [1, 1, 1], haze = { b: T.haze.b, h: T.haze.h, base: (ground.valley + T.haze.rise * 1000) / 1000 }, atm = new Atmosphere({ sunElevation: tone * DEG, aerosol: T.aerosol, haze, sunIrradiance: tint.map((c) => c * T.sun) }), sun = atm.sun(h), view = skyView(atm, h, 48, 96, base);
  const o = new Float64Array(6), look = (d, q) => { const c = d[0] * low[0] + d[1] * low[1] + d[2] * low[2]; atm.sky(h, d[1], c, o, 16, base); const p = phaseMie(atm.g, c); for (let i = 0; i < 3; i++) q[i] = o[i] + o[3 + i] * p; };
  const dome = hemisphere(look, 8), snow = 0.86, lit = Math.max(0.2, Math.sin(el * DEG)) * 0.34, [gain, purity] = T.fill ?? [1, 1], Ys = lum(dome.irr), fill = dome.irr.map((s) => gain * (purity + (1 - purity) * Ys / Math.max(s, 1e-6))), shade = dome.irr.map((s, i) => s * fill[i]), bounce = shade.map((s, i) => snow * (s + (sun[i] / Math.PI) * lit)), slopes = sun.map((v) => 0.2 * snow * (v / Math.PI)), mean = dome.mean.map((m, i) => 0.5 * m + 0.5 * bounce[i]); // lit: average share of the slopes in the sun, seen from a slope in the shade
  const air = { sun: sun.slice(), ray: [5.802e-3, 13.558e-3, 33.1e-3].map((v) => v * (T.air ?? 1.3)), amb: mean, mie: [3.996e-3 * T.aerosol, 4.44e-3 * T.aerosol, 1 / 1.2, atm.g], haze: [haze.b, haze.base, 1 / haze.h, 0] };

  let key = sunDir.slice(), keyColor = sun.slice(), veil = null; const sky = shade.slice(); if (night) { key = dirOf(az - 62, 47); keyColor = [1.0, 0.815, 0.585].map((c) => c * T.flood * Math.PI); }
  if (!clear) { // the sun spreads into a bright veil, a soft key from high above keeps the relief readable. Levels are set from the exposure
    const Y = lum(sun), hue = sun.map((c) => c / Y), white = [0.945, 0.99, 1.06], L = (w.level * (T.dim ?? 1)) / T.look.exposure, b = night ? [0.86, 0.9, 1.0].map((c) => c * L) : white.map((c, i) => L * (c * (1 - w.warm) + hue[i] * w.warm));
    veil = { low: b.map((c) => c * w.low), high: b.map((c) => c * w.high), sun: night ? keyColor.map((c) => (c / Math.PI) * 0.36) : hue.map((c) => c * L * w.glow), density: [3.912 / w.visibility, w.banks, Math.min(260, w.visibility * 0.8), w.swirl] };
    for (let i = 0; i < 3; i++) { sky[i] = b[i] * w.ground; bounce[i] = b[i] * w.ground * (night ? 0.7 : 0.95); slopes[i] = 0; fill[i] = w.ground; if (!night) keyColor[i] = ((0.65 * b[i] + 0.35 * hue[i] * L) * w.key * Math.PI) / 0.94; }
    if (!night) { const l = Math.hypot(sunDir[0], sunDir[2]) || 1; key = [(sunDir[0] / l) * 0.34, 0.94, (sunDir[2] / l) * 0.34]; const m = Math.hypot(...key); key = key.map((v) => v / m); }
  }
  const far = [0, 0, 0]; look([Math.sqrt(1 - 0.0009), 0.03, 0], far);       // average colour of the distance
  const g = { curve: clear && !night ? { l: 0.8, P: 1.045 } : undefined, ...T.look.grade, ...(clear ? {} : { saturation: (T.look.grade.saturation ?? 1) * 0.94, contrast: 1.12, ...(night ? {} : { shadows: [0.975, 0.99, 1.045] }) }), ...w.look?.grade };
  // Camera white balance: half way to the colour of a white card in the key light.
  const card = keyColor.map((c, i) => c / Math.PI + sky[i]), Y = lum(card); g.wb = card.map((c) => (Y / Math.max(c, 1e-3)) ** (T.wb ?? 0.5));
  return { sunDir, az, sun, sky, fill, bounce, slopes, key, keyColor, veil, air, far: clear ? far : veil.low, view, look: { ...T.look, ...w.look, ...(veil && !night ? { key: veil.low[1] } : {}), grade: g }, lut: gradeTable(g), flood: night && json ? bakeFloodMap(json, bounds) : null, billows: T.sea && clear && json ? billows() : null };
}
