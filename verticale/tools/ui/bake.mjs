// Bakes what the menus show of a mountain before its 3D world is loaded, from the same data and code as the game:
//   www/assets/ui/relief-<id>.webp   shaded relief with contour lines, forest and pistes (north up; covers profiles.json `area`)
//   www/assets/ui/profiles.json      elevation profile of every piste and course, part of a piste skied by the avalanche and the school (`runs`), height of the
//                                    whole ski area (`drop`, m), area of the relief picture, viewpoint of the home screen
// Run again after any change of assets/maps: node tools/ui/bake.mjs [id…] [--data]   (needs ffmpeg with libwebp; --data: only the figures, pictures and viewpoint stay)
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadHeadlessMap, listMaps } from '../headless-map.mjs';
import { linePoints, part, partKey, resample } from '../../www/src/ui/lines.js';
import { escapes } from '../../www/src/modes/courses.js';

const OUT = fileURLToPath(new URL('../../www/assets/ui/', import.meta.url)), MAX = 1400;
const args = process.argv.slice(2), named = args.filter((a) => !a.startsWith('--')), data = args.includes('--data'), ids = named.length ? named : listMaps(), file = `${OUT}profiles.json`, profiles = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
/** Light from the upper left of the picture once the map is turned with the fall line downwards: relief then reads as relief, not as its negative. */
const light = (j) => { let x = 0, z = 0; for (const p of j.pistes) { const a = p.points[0], b = p.points[p.points.length - 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; x += (b[0] - a[0]) / l; z += (b[1] - a[1]) / l; } const a = Math.atan2(-z, -x) - 0.75; return [Math.cos(a) * 0.72, 0.6, Math.sin(a) * 0.72].map((v, _, q) => v / Math.hypot(...q)); };
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t), clamp01 = (x) => Math.min(1, Math.max(0, x));
const SHADE = [17, 34, 51], LIGHT = [150, 176, 198], WOOD = [23, 52, 61], ROCK = [92, 100, 110], PISTE = [186, 206, 222];

/** Best place for the home screen: above a piste, the slope falling away in front, the great summits really in sight, some trees in the middle distance. */
function belvedere(map) {
  const j = map.json, pois = (j.pois ?? []).filter((p) => p.elev && Math.hypot(p.x, p.z) > 2500), t = {}, trees = []; for (let i = 0; i < map.trees.count; i += 3) { map.tree(i, t); trees.push([t.x, t.z]); }
  const sees = (x, y, z, p) => { const dx = p.x - x, dz = p.z - z, dy = Math.max(p.elev - 40, map.farHeight(p.x, p.z)) - y, d = Math.hypot(dx, dz); for (let s = 14; s < d - 500; s += 8 + s * 0.05) { const k = s / d; if (map.height(x + dx * k, z + dz * k) > y + dy * k + 3) return false; } return true; };
  let best = { score: -1e9 };
  for (const p of j.pistes) for (let i = 2; i < p.points.length - 8; i += 5) for (const off of [0, 14, -14]) {
    const q = p.points[i], r = p.points[i + 1], l = Math.hypot(r[0] - q[0], r[1] - q[1]) || 1, x = q[0] - ((r[1] - q[1]) / l) * off, z = q[1] + ((r[0] - q[0]) / l) * off, y = map.height(x, z) + 6, seen = pois.filter((o) => sees(x, y, z, o));
    for (const o of seen) {
      const a = Math.atan2(o.x - x, -(o.z - z)), d = Math.hypot(o.x - x, o.z - z), e = Math.atan2(o.elev - y, d); let score = 16 * Math.min(0.3, e) + (y - 1200) / 400 + (o.name === j.peak ? 5 : 0);
      for (const u of seen) if (u !== o) { let b = Math.atan2(u.x - x, -(u.z - z)) - a; b -= 2 * Math.PI * Math.round(b / (2 * Math.PI)); if (Math.abs(b) < 0.42) score += 1.1 - Math.abs(b); }
      const g = (m, s = 0) => y - map.height(x + Math.sin(a) * m + Math.cos(a) * s, z - Math.cos(a) * m + Math.sin(a) * s); const low = Math.max(g(38) / 38, g(48, 9) / 48, g(48, -9) / 48); if (low > 0.27) score -= 5 + 20 * (low - 0.27); if (g(38) < 4 || g(12) < 2.5) score -= 8; score += Math.min(3, g(260) / 45); /* snow at the bottom of the frame, emptiness behind it */ let mid = 0, close = 0; for (const [tx, tz] of trees) { const ax = tx - x, az = tz - z, f = ax * Math.sin(a) - az * Math.cos(a), sd = Math.abs(ax * Math.cos(a) + az * Math.sin(a)); if (f > 0 && f < 26 && sd < 6 + f * 0.6) close++; else if (f > 40 && f < 320 && sd < f * 0.5) mid++; }
      score += Math.min(2.5, mid / 12) - 3 * close; if (score > best.score) best = { score, v: [x, 6, z, a, e].map((n) => Math.round(n * 1000) / 1000), name: o.name, piste: p.id };
    }
  }
  console.log('  belvedere', best.piste, 'facing', best.name, 'score', best.score?.toFixed(1), JSON.stringify(best.v)); return best.v ?? null;
}

for (const id of ids) {
  const map = await loadHeadlessMap(id), j = map.json, n = j.near, NW = (n.w - 1) * n.res, NH = (n.h - 1) * n.res, pad = 0.5 * Math.max(NW, NH) + 200, W = NW + 2 * pad, H = NH + 2 * pad, X0 = n.x0 - pad, Z0 = n.z0 - pad, k = MAX / Math.max(W, H), w = Math.round(W * k), h = Math.round(H * k), step = 1 / k;
  if (!data || !profiles[id]) picture(); figures(); writeFileSync(file, JSON.stringify(profiles));
  function picture() {
  const elev = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) elev[y * w + x] = map.ground(X0 + x * step, Z0 + y * step);
  // Tree cover on a coarse grid, then smoothed by the bilinear read.
  const C = 24, cw = Math.ceil(NW / C) + 2, ch = Math.ceil(NH / C) + 2, cover = new Float32Array(cw * ch), t = {}; for (let i = 0; i < map.trees.count; i++) { map.tree(i, t); const a = Math.floor((t.x - n.x0) / C), b = Math.floor((t.z - n.z0) / C); if (a >= 0 && b >= 0 && a < cw && b < ch) cover[b * cw + a] += 0.22; }
  const wood = (x, z) => { const u = Math.max(0, (x - n.x0) / C - 0.5), v = Math.max(0, (z - n.z0) / C - 0.5), i = u | 0, q = v | 0, a = u - i, b = v - q, g = (p, r) => Math.min(1, cover[Math.min(ch - 1, r) * cw + Math.min(cw - 1, p)]); return (g(i, q) * (1 - a) + g(i + 1, q) * a) * (1 - b) + (g(i, q + 1) * (1 - a) + g(i + 1, q + 1) * a) * b; };
  const rgb = Buffer.alloc(w * h * 3), s = {}, L = light(j);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, e = elev[i], ex = elev[i + (x < w - 1 ? 1 : 0)] - elev[i - (x > 0 ? 1 : 0)], ez = elev[i + (y < h - 1 ? w : 0)] - elev[i - (y > 0 ? w : 0)], l = 1 / Math.hypot(ex, 2 * step, ez), lit = clamp01((-ex * L[0] + 2 * step * L[1] - ez * L[2]) * l), X = X0 + x * step, Z = Z0 + y * step, inside = map.nearWeight(X, Z);
    if (inside > 0) map.surface(X, Z, s); else s.piste = s.rock = 0; let c = mix(SHADE, LIGHT, 0.06 + 0.94 * lit ** 1.25); c = mix(c, mix(SHADE, WOOD, 0.4 + lit), 0.72 * inside * wood(X, Z) * (1 - s.piste)); c = mix(c, ROCK.map((v) => v * (0.35 + 0.75 * lit)), 0.6 * inside * s.rock); c = mix(c, PISTE, 0.3 * s.piste * (0.4 + 0.6 * lit));
    for (const [gap, a] of [[20, 0.1], [100, 0.3]]) { const g = Math.hypot(ex, ez) / 2 + 1e-4, d = Math.abs(((e / gap + 0.5) % 1) - 0.5) * gap; if (d < g * 0.6) c = mix(c, [226, 236, 244], a * (1 - d / (g * 0.6))); }
    for (let b = 0; b < 3; b++) rgb[i * 3 + b] = c[b];
  }
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${w}x${h}`, '-i', '-', '-c:v', 'libwebp', '-quality', '72', '-compression_level', '6', `${OUT}relief-${id}.webp`], { input: rgb });
  profiles[id] = { view: belvedere(map), area: [Math.round(X0), Math.round(Z0), Math.round(W), Math.round(H)] };
  }
  function figures() {
    const lines = {}, runs = {}, add = (key, sel) => { const p = linePoints(j, sel, runs); let len = 0; for (let i = 1; i < p.length; i++) len += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); lines[key] = { len: Math.round(len), h: resample(p, 72).map(([x, z]) => Math.round(map.ground(x, z) * 10) / 10) }; };
    for (const p of j.pistes) add(p.id, { piste: p.id }); for (const c of j.courses) add(c.id, { course: c.id }); for (const sel of [{ mode: 'school' }, ...escapes(j).map((p) => ({ mode: 'avalanche', piste: p.id }))]) { runs[partKey(sel)] = part(map, sel); add(partKey(sel), sel); }
    const all = j.pistes.flatMap((p) => lines[p.id].h); Object.assign(profiles[id], { drop: Math.round(Math.max(...all) - Math.min(...all)), lines, runs }); console.log(id, data ? 'figures only' : `${w}x${h}`, profiles[id].drop, 'm', Object.keys(lines).join(' '), JSON.stringify(runs));
  }
}
