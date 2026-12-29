/**
 * Light of the world: clear-sky model -> sky dome, sun or moon, aerial perspective, image-based light, shadow cascades, weather veil,
 * night floodlights, and the photographic look handed to core/post.js. Owns ctx.env and the light uniforms of ctx.u.
 */
import * as THREE from 'three';
import { DEG, clamp } from '../core/math.js';
import { Atmosphere, hemisphere, phaseMie, skyView } from './sky/atmosphere.js';
import { TIMES, WEATHER } from './sky/presets.js';
import { Dome, loadClouds } from './sky/dome.js';
import { Shadows } from './sky/shadows.js';
import { bakeFloodMap } from './sky/flood.js';
import { CloudSea } from './sky/cloudsea.js';
import { equatorial, milkyWay, stars, valleyLights } from './sky/night.js';

const dirOf = (az, el, out = new THREE.Vector3()) => out.set(Math.sin(az * DEG) * Math.cos(el * DEG), Math.sin(el * DEG), -Math.cos(az * DEG) * Math.cos(el * DEG));

/** Azimuth in [a,b] that lights the runs best: sun on the snow, but raking and across the direction of travel, so that the relief shows. */
export function bestAzimuth(map, el, [a, b]) {
  const runs = [], json = map?.json; for (const p of json?.pistes ?? []) for (let i = 4; i < p.points.length; i += 8) runs.push([p.points[i - 4], p.points[i]]);
  if (!runs.length) return (a + b) / 2;
  // Slopes seen from the runs (2..9 km ahead): at least they should catch the light when the run itself lies in the shade.
  const far = [], n = new THREE.Vector3(), d = new THREE.Vector3(), H = (x, z) => map.farHeight(x, z);
  for (let i = 0; i < runs.length; i += Math.ceil(runs.length / 12)) { const [p, q] = runs[i], h = Math.atan2(q[1] - p[1], q[0] - p[0]); for (const da of [-0.7, -0.25, 0.25, 0.7]) for (const r of [2200, 4200, 6500, 9000]) { const x = p[0] + Math.cos(h + da) * r, z = p[1] + Math.sin(h + da) * r; far.push(new THREE.Vector3(H(x - 70, z) - H(x + 70, z), 140, H(x, z - 70) - H(x, z + 70)).normalize()); } }
  let best = (a + b) / 2, top = -1e9;
  for (let az = a; az <= b; az += 3) {
    dirOf(az, el, d); let s = -0.0006 * (az - (a + b) / 2) ** 2; for (const f of far) s += (Math.max(0, f.dot(d)) * 7) / far.length;
    for (const [p, q] of runs) { map.normal(q[0], q[1], n, 12); const lit = n.dot(d), len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, side = Math.abs(((q[0] - p[0]) * d.z - (q[1] - p[1]) * d.x) / len); s += (side * 1.1 - Math.abs(lit - 0.45) * 1.4 - Math.max(0, 0.14 - lit) * (el < 10 ? 1 : 6)) / runs.length * 4; }
    if (s > top) { top = s; best = az; }
  }
  return best;
}

export class Sky {
  constructor(ctx) { this.ctx = ctx; }
  async init() {
    const { scene, env, u, map, quality, materials, post } = this.ctx, T = TIMES[env.time] ?? TIMES.noon, w = WEATHER[env.weather] ?? WEATHER.clear, clear = env.weather === 'clear', night = !!T.night;
    this.T = T; this.W = w; this.night = night; this.group = new THREE.Group(); scene.add(this.group);
    const b = map?.bounds, ground = this.ground = this.#altitudes(), h = ground.mid / 1000, az = bestAzimuth(map, T.el, T.az);
    dirOf(az, T.el, env.sunDir); env.azimuth = az; env.elevation = T.el;

    // Air
    const tint = T.tint ?? [1, 1, 1], E0 = tint.map((c) => c * T.sun), haze = { b: T.haze.b, h: T.haze.h, base: (ground.valley + T.haze.rise * 1000) / 1000 };
    const atm = this.atm = new Atmosphere({ sunElevation: T.el * DEG, aerosol: T.aerosol, haze, sunIrradiance: E0 }), sun = atm.sun(h), view = skyView(atm, h, 48, 96, ground.valley / 1000);
    const o = new Float64Array(6), cosSun = Math.cos(T.el * DEG), look = (d, q) => { const c = d[0] * env.sunDir.x + d[1] * env.sunDir.y + d[2] * env.sunDir.z; atm.sky(h, d[1], c, o, 16, ground.valley / 1000); const p = phaseMie(atm.g, c); for (let i = 0; i < 3; i++) q[i] = o[i] + o[3 + i] * p; };
    const dome = hemisphere(look, 8), snow = 0.86, lit = Math.max(0.2, Math.sin(T.el * DEG)) * 0.34; // average share of the slopes in the sun, seen from a slope in the shade
    const bounce = dome.irr.map((s, i) => snow * (s + (sun[i] / Math.PI) * lit));
    u.uAirSun.value.fromArray(sun); u.uAirRay.value.set(5.802e-3, 13.558e-3, 33.1e-3).multiplyScalar(T.air ?? 1.3); u.uAirAmb.value.fromArray(dome.mean.map((m, i) => 0.7 * m + 0.3 * bounce[i])); u.uAirMie.value.set(3.996e-3 * T.aerosol, 4.44e-3 * T.aerosol, 1 / 1.2, atm.g); u.uAirHaze.value.set(haze.b, haze.base, 1 / haze.h, 0);

    // Key light
    const key = this.keyDir = env.sunDir.clone(), keyColor = sun.slice(); let sky = dome.irr.slice();
    if (night) { dirOf(az - 62, 47, key); [1.0, 0.85, 0.62].forEach((c, i) => { keyColor[i] = c * T.flood * Math.PI; }); }
    if (!clear) this.#overcast(w, T, sun, sky, bounce, key, keyColor, night); else { u.uVeil.value.set(0, 0, 0, 0); u.uTerrainSun.value = 1; }
    this.keyColor = keyColor; u.uSunDir.value.copy(key); u.uSunColor.value.fromArray(keyColor); u.uSkyColor.value.fromArray(sky); this.sky = sky;
    this.sun = new THREE.DirectionalLight(); this.sun.color.setRGB(...keyColor); this.sun.intensity = 1; this.group.add(this.sun, this.sun.target);
    if (night) { this.moon = new THREE.DirectionalLight(); this.moon.color.setRGB(...sun).multiplyScalar(clear ? 1 : 0.25); this.group.add(this.moon, this.moon.target); this.flood = bakeFloodMap(map); u.uFloodMap.value = this.flood.texture; u.uFloodBox.value.copy(this.flood.box); }
    this.#define('KEY_FLOOD', night); this.shadows = new Shadows(this.ctx, key, { soft: !clear && !night });

    // Sky dome and image-based light
    this.dome = new Dome(u, view, { moon: night, radius: (night ? 0.42 : 0.2665) * DEG, clouds: clear ? await loadClouds(T.clouds.file) : null }); const D = this.dome.uniforms;
    D.uBody.value.copy(env.sunDir); D.uBodyColor.value.fromArray(night ? [2.6, 2.7, 2.8] : sun.map((s) => (s / Math.PI) * 130)); D.uBounce.value.fromArray(clear ? bounce : sky.map((v, i) => 0.8 * v + 0.1 * keyColor[i])); 
    const C = T.clouds; if (C.warp) D.uCloudWarp.value.multiplyScalar(C.warp); D.uCloud.value = C.cover; D.uCloudMap.value.set(0.5 - az / 360 + (C.turn ?? 0), 1 / (C.stretch ?? 1), 0.8, 0.045); D.uCloudSun.value.set(...C.white.map((w, i) => (C.light * (0.82 * sun[i] / Math.PI + 0.5 * sky[i])) / w));
    if (night && clear) {
      const eq = equatorial((map?.json.lat ?? 46) * DEG, 5.4 * 15 * DEG), px = this.ctx.renderer.getPixelRatio() * 0.8 + 0.25; D.uEquator.value.copy(eq.matrix); D.uMilky.value = 0.035; D.tMilky.value = await milkyWay(); // a January evening, Orion in the south
      this.points = [await stars(u, eq, px)]; if (map) this.points.push(valleyLights(u, map, ground.valley, px)); this.group.add(...this.points);
    }
    if (T.sea && clear && map) { this.sea = new CloudSea(this.ctx, Math.max(ground.valley + 330, Math.min(ground.lo - 130, ground.valley + 700)), { sun, sky }); this.group.add(this.sea.mesh); }
    this.group.add(this.dome.mesh); this.env = this.dome.environment(this.ctx.renderer); scene.environment = this.env.texture; scene.environmentIntensity = 1;
    this.restore = () => { this.env.dispose(); this.env = this.dome.environment(this.ctx.renderer); scene.environment = this.env.texture; this.shadows.dirty = true; }; this.ctx.renderer.domElement.addEventListener('webglcontextrestored', this.restore); // render targets do not survive a lost context
    scene.fog = new THREE.Fog(0xffffff); // switches the aerial perspective chunk on

    // Average colour of the distance, for particles and sprites that do not use applyAerial.
    const far = [0, 0, 0]; look([Math.sqrt(1 - 0.0009), 0.03, 0], far); u.uFogColor.value.fromArray(clear ? far : u.uVeilLow.value.toArray()); u.uFogDensity.value = 3.912 / w.visibility;
    Object.assign(env, { visibility: w.visibility, wind: u.uWind.value.fromArray(w.wind), snowfall: w.snowfall, keyDir: key, keyColor: this.sun.color, skyColor: u.uSkyColor.value, night });
    const g = { ...T.look.grade, ...(clear ? {} : { saturation: (T.look.grade.saturation ?? 1) * 0.94, contrast: 1.12 }), ...w.look?.grade };
    // Camera white balance: half way to the colour of a white card in the key light.
    const card = keyColor.map((c, i) => c / Math.PI + sky[i]), Y = 0.2126 * card[0] + 0.7152 * card[1] + 0.0722 * card[2]; g.wb = card.map((c) => (Y / Math.max(c, 1e-3)) ** (T.wb ?? 0.5));
    env.look = { ...T.look, ...w.look, grade: g }; post.setLook?.(env.look); this.time = 0;
  }
  /** Valley floor, mid slope and summit of the skiable area (m). */
  #altitudes() {
    const { map } = this.ctx; let lo = 1e9, hi = -1e9, valley = 1e9; if (!map) return { valley: 1000, lo: 1200, mid: 2000, hi: 2600 };
    for (const p of map.json.pistes ?? []) for (const q of p.points) { const y = map.height(q[0], q[1]); lo = Math.min(lo, y); hi = Math.max(hi, y); }
    if (hi < lo) { lo = map.height(0, 0) - 300; hi = lo + 600; }
    for (let x = -6000; x <= 6000; x += 400) for (let z = -6000; z <= 6000; z += 400) valley = Math.min(valley, map.farHeight(x, z)); return { valley, lo, hi, mid: lo + (hi - lo) * 0.6 };
  }
  /** Overcast or fog: the sun spreads into a bright veil, a soft key from high above keeps the relief readable. Levels are set from the exposure. */
  #overcast(w, T, sun, sky, bounce, key, keyColor, night) {
    const u = this.ctx.u, Y = 0.2126 * sun[0] + 0.7152 * sun[1] + 0.0722 * sun[2], tint = sun.map((c) => c / Y), white = [0.945, 0.99, 1.06], L = (w.level * (T.dim ?? 1)) / T.look.exposure;
    const base = night ? [0.86, 0.9, 1.0].map((c) => c * L) : white.map((c, i) => L * (c * (1 - w.warm) + tint[i] * w.warm));
    u.uVeilLow.value.fromArray(base).multiplyScalar(0.96); u.uVeilHigh.value.fromArray(base).multiplyScalar(1.1); u.uVeilSun.value.fromArray(night ? [0.5, 0.6, 0.8] : tint).multiplyScalar(L * w.glow); u.uVeilDir.value.copy(this.ctx.env.sunDir);
    u.uVeil.value.set(3.912 / w.visibility, w.banks, Math.min(260, w.visibility * 0.8), w.swirl); u.uTerrainSun.value = 0;
    for (let i = 0; i < 3; i++) { sky[i] = base[i] * w.ground; bounce[i] = base[i] * 0.9; if (night) keyColor[i] *= 0.8; else keyColor[i] = (0.35 * base[i] + 0.65 * tint[i] * L) * w.key * Math.PI; }
    if (!night) { const s = this.ctx.env.sunDir; key.set(s.x, 0, s.z).normalize().multiplyScalar(0.62).setY(0.78).normalize(); }
  }
  #define(name, on) {
    const { materials } = this.ctx, set = (m) => { m.defines ??= {}; if (on === (name in m.defines)) return; if (on) m.defines[name] = 1; else delete m.defines[name]; m.needsUpdate = true; };
    for (const m of materials.all) set(m); this.hook = set; materials.onPatch.push(set);
  }
  update(dt) {
    const { focus, env, u } = this.ctx; this.time += dt; const s = this.sun; s.target.position.copy(focus); s.position.copy(focus).addScaledVector(this.keyDir, 200);
    if (this.moon) { this.moon.target.position.copy(focus); this.moon.position.copy(focus).addScaledVector(env.sunDir, 200); }
    if (env.weather === 'fog' && !this.night) { // the sun comes and goes behind the banks
      const t = this.time * 0.11 + focus.x * 0.004, k = clamp(0.75 + 0.45 * Math.sin(t) * Math.sin(t * 1.7 + 1) + 0.2 * Math.sin(t * 3.1), 0.35, 1.3); s.intensity = k; u.uSunColor.value.fromArray(this.keyColor).multiplyScalar(k);
    }
  }
  dispose() {
    const { scene, materials, u } = this.ctx; scene.remove(this.group); scene.environment = null; const i = materials.onPatch.indexOf(this.hook); if (i >= 0) materials.onPatch.splice(i, 1);
    this.ctx.renderer.domElement.removeEventListener('webglcontextrestored', this.restore); this.shadows?.dispose(); this.dome?.dispose(); this.env?.dispose(); this.flood?.texture.dispose(); this.sea?.dispose(); this.points?.forEach((p) => { p.geometry.dispose(); p.material.dispose(); }); u.uFloodMap.value = null; this.sun?.dispose(); this.moon?.dispose();
  }
}
