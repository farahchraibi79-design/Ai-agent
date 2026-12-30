// How much of every run lies in direct sunlight, for the suns of www/src/world/sky/presets.js.
//   node tools/sky/suns.mjs                                   the table of the game
//   node tools/sky/suns.mjs kitzbuhel 225,265 20,32 [step=5]  best azimuths and elevations of a mountain in a range
import { pathToFileURL } from 'node:url';
import { listMaps, loadHeadlessMap } from '../headless-map.mjs';
const RAD = Math.PI / 180;

/** Points every 15 m or so along the pistes and the courses, with the normal of the snow. */
export function samples(map) {
  const { pistes, courses } = map.json, lines = [...pistes.map((p) => [p.id, p.points]), ...courses.map((c) => [c.id, [c.start, ...c.gates.map((g) => [g.x, g.z]), c.finish]])], n = { set(x, y, z) { const l = Math.hypot(x, y, z); this.v = [x / l, y / l, z / l]; return this; }, normalize() { return this; } };
  return lines.map(([id, P]) => {
    let len = 0; for (let i = 1; i < P.length; i++) len += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); const step = Math.max(15, len / 60), at = []; let next = step / 2;
    for (let i = 1, s = 0; i < P.length; i++) { const [a, b] = P[i - 1], [c, d] = P[i], l = Math.hypot(c - a, d - b); for (; next <= s + l; next += step) { const t = (next - s) / l, x = a + (c - a) * t, z = b + (d - b) * t; map.normal(x, z, n, 12); at.push([x, z, ...n.v]); } s += l; }
    return { id, at };
  });
}
/** Share of a run in the sun (0..1) and mean cosine of the light on the snow there. */
export function inSun(map, run, az, el) {
  const { x0, x1, z0, z1 } = map.bounds, H = (x, z) => (x > x0 + 4 && x < x1 - 4 && z > z0 + 4 && z < z1 - 4 ? map.height(x, z) : map.farHeight(x, z)), dx = Math.sin(az * RAD), dz = -Math.cos(az * RAD), up = Math.tan(el * RAD), cy = Math.sin(el * RAD), ch = Math.cos(el * RAD); let lit = 0, cos = 0;
  for (const [x, z, nx, ny, nz] of run.at) { const c = (nx * dx + nz * dz) * ch + ny * cy; if (c < 0.02) continue; const y = H(x, z) + 1.5; let clear = true; for (let d = 12; d < 22000 && clear; d *= 1.06) clear = H(x + dx * d, z + dz * d) - y < up * d; if (clear) { lit++; cos += c; } }
  return { share: lit / run.at.length, cos: lit ? cos / lit : 0 };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { game } = await import('../headless-map.mjs'), { SUNS } = await game('world/sky/presets.js'), [id, A, E, step = 5] = process.argv.slice(2), cell = (r) => `${Math.round(r.share * 100)}/${Math.round(r.cos * 100)}`.padStart(7);
  for (const m of id ? [id] : listMaps()) {
    const map = await loadHeadlessMap(m), runs = samples(map); console.log(`\n${m.padEnd(22)}${runs.map((r) => r.id.slice(0, 6).padStart(7)).join('')}   share of the run in the sun % / cosine %`);
    if (!A) { for (const [t, [az, el]] of Object.entries(SUNS[m] ?? {})) console.log(`${t.padEnd(12)}${String(az).padStart(4)} ${String(el).padStart(5)}${runs.map((r) => cell(inSun(map, r, az, el))).join('')}`); continue; }
    const [a0, a1] = A.split(',').map(Number), [e0, e1] = E.split(',').map(Number), all = [];
    for (let az = a0; az <= a1; az += +step) for (let el = e0; el <= e1; el += 1) { const f = runs.map((r) => inSun(map, r, az, el)); all.push([Math.min(...f.map((r) => r.share)) + f.reduce((s, r) => s + Math.min(r.share, 0.7), 0) / f.length - el * 0.01, az, el, f]); }
    for (const [, az, el, f] of all.sort((a, b) => b[0] - a[0]).slice(0, 14)) console.log(`${''.padEnd(12)}${String(az).padStart(4)} ${String(el).padStart(5)}${f.map(cell).join('')}`);
  }
}
