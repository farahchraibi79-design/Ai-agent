/**
 * Light of the world: clear-sky model -> sky dome, sun or moon, aerial perspective, image-based light, shadow cascades, weather veil,
 * night floodlights, and the photographic look handed to core/post.js. Owns ctx.env and the light uniforms of ctx.u.
 */
import * as THREE from 'three';
import { DEG, clamp } from '../core/math.js';
import { run } from '../core/pool.js';
import { TIMES, sunAt, weatherAt } from './sky/presets.js';
import { Dome, loadClouds } from './sky/dome.js';
import { Shadows } from './sky/shadows.js';
import { CloudSea } from './sky/cloudsea.js';
import { Beams } from './sky/beams.js';
import { equatorial, milkyWay, stars, valleyLights } from './sky/night.js';

const dirOf = (az, el, out = new THREE.Vector3()) => out.set(Math.sin(az * DEG) * Math.cos(el * DEG), Math.sin(el * DEG), -Math.cos(az * DEG) * Math.cos(el * DEG));
/** Stands for the environment map until the sky has been rendered: same layout, so that programs compiled with it stay valid. */
const ENV_SLOT = Object.assign(new THREE.Texture(), { mapping: THREE.CubeUVReflectionMapping, isRenderTargetTexture: true, image: { width: 768, height: 1024 } });

/** Azimuth in [a,b] that lights the runs best: sun on the snow, but raking and across the direction of travel, so that the relief shows. */
export function bestAzimuth(map, el, [a, b]) {
  const runs = [], json = map?.json; for (const p of json?.pistes ?? []) for (let i = 4; i < p.points.length; i += 8) runs.push([p.points[i - 4], p.points[i]]);
  if (!runs.length) return (a + b) / 2;
  // Slopes seen from the runs (2..9 km ahead): at least they should catch the light when the run itself lies in the shade.
  const far = [], d = new THREE.Vector3(), H = (x, z) => map.farHeight(x, z);
  for (let i = 0; i < runs.length; i += Math.ceil(runs.length / 12)) { const [p, q] = runs[i], h = Math.atan2(q[1] - p[1], q[0] - p[0]); for (const da of [-0.7, -0.25, 0.25, 0.7]) for (const r of [2200, 4200, 6500, 9000]) { const x = p[0] + Math.cos(h + da) * r, z = p[1] + Math.sin(h + da) * r; far.push(new THREE.Vector3(H(x - 70, z) - H(x + 70, z), 140, H(x, z - 70) - H(x, z + 70)).normalize()); } }
  let best = (a + b) / 2, top = -1e9; const normals = runs.map(([, q]) => map.normal(q[0], q[1], new THREE.Vector3(), 12));
  for (let az = a; az <= b; az += 3) {
    dirOf(az, el, d); let s = -0.0006 * (az - (a + b) / 2) ** 2; for (const f of far) s += (Math.max(0, f.dot(d)) * 7) / far.length;
    for (let i = 0; i < runs.length; i++) { const [p, q] = runs[i], lit = normals[i].dot(d), len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, side = Math.abs(((q[0] - p[0]) * d.z - (q[1] - p[1]) * d.x) / len); s += (side * 1.1 - Math.abs(lit - 0.45) * 1.4 - Math.max(0, 0.14 - lit) * (el < 10 ? 1 : 6)) / runs.length * 4; }
    if (s > top) { top = s; best = az; }
  }
  return best;
}

/** Pictures and data that a sky downloads (under assets/). */
export const skyFiles = (time, weather) => { const T = TIMES[time] ?? TIMES.noon; return weather !== 'clear' ? [] : [`sky/${T.clouds.file}.webp`, ...(T.night ? ['sky/stars.bin'] : [])]; };

export class Sky {
  constructor(ctx) { this.ctx = ctx; }
  async init() {
    const { scene, env, u, quality, materials, post, renderer, load } = this.ctx, T = TIMES[env.time] ?? TIMES.noon, w = weatherAt(env.weather, TIMES[env.time]?.night), clear = env.weather === 'clear', night = !!T.night;
    this.T = T; this.W = w; this.night = night; this.group = new THREE.Group(); scene.add(this.group);
    // Everything the programs of the other systems depend on, before the first of them compiles: number of lights, defines, fog, layout of the environment map.
    this.sun = new THREE.DirectionalLight(); this.sun.intensity = 1; this.group.add(this.sun, this.sun.target); if (night) { this.moon = new THREE.DirectionalLight(); this.group.add(this.moon, this.moon.target); }
    scene.fog = new THREE.Fog(0xffffff); scene.environment = ENV_SLOT; scene.environmentIntensity = 1; this.#define('KEY_FLOOD', night); const clouds = clear ? loadClouds(renderer, T.clouds.file) : null;
    this.dome = new Dome(u, null, { moon: night, radius: (night ? 0.42 : 0.2665) * DEG, clouds }); this.group.add(this.dome.mesh); this.ctx.warm?.([this.dome.mesh]); const milky = night && clear ? milkyWay() : null;

    const map = await load.map, ground = this.ground = this.#altitudes(map), { az, el, tone } = sunAt(map.json.id, env.time, (e, range) => bestAzimuth(map, e, range)); dirOf(az, el, env.sunDir); env.azimuth = az; env.elevation = el; load.sunKnown?.();
    const L = await run('light', { time: env.time, weather: env.weather, ground, az, el, tone, json: { pistes: map.json.pistes }, bounds: map.bounds }, { urgent: true }), key = this.keyDir = new THREE.Vector3(...L.key), { sun, sky } = L; this.keyColor = L.keyColor; this.sky = sky;
    u.uAirSun.value.fromArray(L.air.sun); u.uAirRay.value.fromArray(L.air.ray); u.uAirAmb.value.fromArray(L.air.amb); u.uAirMie.value.fromArray(L.air.mie); u.uAirHaze.value.fromArray(L.air.haze);
    if (L.veil) { u.uVeilLow.value.fromArray(L.veil.low); u.uVeilHigh.value.fromArray(L.veil.high); u.uVeilSun.value.fromArray(L.veil.sun); u.uVeilDir.value.copy(env.sunDir); u.uVeil.value.fromArray(L.veil.density); u.uTerrainSun.value = 0; } else { u.uVeil.value.set(0, 0, 0, 0); u.uTerrainSun.value = 1; }
    u.uSunDir.value.copy(key); u.uSunColor.value.fromArray(L.keyColor); u.uSkyColor.value.fromArray(sky); this.sun.color.setRGB(...L.keyColor); if (night) this.moon.color.setRGB(...sun).multiplyScalar(clear ? 1 : 0.25);
    if (L.flood) { const { data, size, masts, box } = L.flood, t = new THREE.DataTexture(data, size, size, THREE.RedFormat, THREE.UnsignedByteType); t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; this.flood = { texture: t, masts, box }; u.uFloodMap.value = t; u.uFloodBox.value.fromArray(box); }
    if (this.flood && !clear) { this.beams = new Beams(this.ctx, this.flood.masts, L.keyColor.map((c) => (c / Math.PI) * (env.weather === 'fog' ? 0.75 : 0.32))); this.group.add(this.beams.mesh); }
    this.shadows = new Shadows(this.ctx, key, { soft: !clear && !night });

    // Sky dome and image-based light
    this.dome.setView(L.view); const D = this.dome.uniforms; D.uBody.value.copy(env.sunDir); D.uBodyColor.value.fromArray(night ? [2.6, 2.7, 2.8] : sun.map((s) => (s / Math.PI) * 130)); D.uFill.value.fromArray(L.fill); D.uSlopes.value.fromArray(L.slopes); D.uBounce.value.fromArray(L.bounce);
    const C = T.clouds; if (C.warp) D.uCloudWarp.value.multiplyScalar(C.warp); D.uCloud.value = C.cover; D.uCloudMap.value.set(0.5 - az / 360 + (C.turn ?? 0), 1 / (C.stretch ?? 1), 0.8, 0.045); D.uCloudSun.value.set(...C.white.map((w, i) => (C.light * (0.82 * sun[i] / Math.PI + 0.5 * sky[i])) / w));
    if (milky) {
      const eq = equatorial((map.json.lat ?? 46) * DEG, 5.4 * 15 * DEG), px = renderer.getPixelRatio() * 0.8 + 0.25; D.uEquator.value.copy(eq.matrix); D.uMilky.value = 0.035; D.tMilky.value = await milky; // a January evening, Orion in the south
      this.points = [await stars(u, eq, px), valleyLights(u, map, ground.valley, px)]; this.group.add(...this.points);
    }
    if (L.billows) { this.sea = new CloudSea(this.ctx, Math.max(ground.valley + 330, Math.min(ground.lo - 130, ground.valley + 700)), { sun, sky, noise: L.billows }); this.group.add(this.sea.mesh); }
    if (clouds) await clouds.ready; this.env = this.dome.environment(renderer); scene.environment = this.env.texture;

    u.uFogColor.value.fromArray(L.far); u.uFogDensity.value = 3.912 / w.visibility;       // average colour of the distance, for particles and sprites that do not use applyAerial
    Object.assign(env, { visibility: w.visibility, wind: u.uWind.value.fromArray(w.wind), snowfall: w.snowfall, keyDir: key, keyColor: this.sun.color, skyColor: u.uSkyColor.value, night });
    env.look = L.look; post.setLook?.(env.look, L.lut); this.time = 0;
  }
  /** Valley floor, mid slope and summit of the skiable area (m). */
  #altitudes(map) {
    let lo = 1e9, hi = -1e9, valley = 1e9;
    for (const p of map.json.pistes ?? []) for (const q of p.points) { const y = map.height(q[0], q[1]); lo = Math.min(lo, y); hi = Math.max(hi, y); }
    if (hi < lo) { lo = map.height(0, 0) - 300; hi = lo + 600; }
    for (let x = -6000; x <= 6000; x += 400) for (let z = -6000; z <= 6000; z += 400) valley = Math.min(valley, map.farHeight(x, z)); return { valley, lo, hi, mid: lo + (hi - lo) * 0.6 };
  }
  #define(name, on) {
    const { materials } = this.ctx, set = (m) => { m.defines ??= {}; if (on === (name in m.defines)) return; if (on) m.defines[name] = 1; else delete m.defines[name]; m.needsUpdate = true; };
    for (const m of materials.all) set(m); this.hook = set; materials.onPatch.push(set);
  }
  update(dt) {
    const { focus, env, u } = this.ctx; this.time += dt; const s = this.sun; s.target.position.copy(focus); s.position.copy(focus).addScaledVector(this.keyDir, 200);
    if (this.moon) { this.moon.target.position.copy(focus); this.moon.position.copy(focus).addScaledVector(env.sunDir, 200); }
    if (env.weather === 'fog' && !this.night) { // the banks above him are now thicker, now thinner
      const t = this.time * 0.11 + focus.x * 0.004, k = clamp(0.95 + 0.25 * Math.sin(t) * Math.sin(t * 1.7 + 1) + 0.1 * Math.sin(t * 3.1), 0.7, 1.25); s.intensity = k; u.uSunColor.value.fromArray(this.keyColor).multiplyScalar(k);
    }
  }
  dispose() {
    const { scene, materials, u } = this.ctx; scene.remove(this.group); scene.environment = null; const i = materials.onPatch.indexOf(this.hook); if (i >= 0) materials.onPatch.splice(i, 1);
    this.shadows?.dispose(); this.dome?.dispose(); this.env?.dispose(); this.flood?.texture.dispose(); this.sea?.dispose(); this.beams?.dispose(); this.points?.forEach((p) => { p.geometry.dispose(); p.material.dispose(); }); u.uFloodMap.value = null; this.sun?.dispose(); this.moon?.dispose();
  }
}
