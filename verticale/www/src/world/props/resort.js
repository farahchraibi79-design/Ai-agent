/** The permanent resort: buildings, terminals, piste furniture. Everything is placed on the ground of ctx.map and registered as obstacles. */
import * as THREE from 'three';
import { DEG, headingOf, rng } from '../../core/math.js';
import { Kit, Scatter } from './scatter.js';
import { NetBuilder, resample, rightOf, curvature, runs, smooth, strokes } from './ribbons.js';

const V = new THREE.Vector3(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(1, 1, 1), E = new THREE.Euler();
export const matrixAt = (x, y, z, heading, out = new THREE.Matrix4()) => out.compose(V.set(x, y, z), Q.setFromEuler(E.set(0, -heading, 0)), S);
/** How the snow lies around the foot of the models that are seen up close (see nature/settle.js). */
const FEET = { signpost: { r: 1.1, core: 0.12, heap: 0.10, prints: 0.03 }, flagpole: { r: 0.5, core: 0.06, heap: 0.06 }, footing: { r: 1.9, core: 0.75, heap: 0.18 }, lance: { r: 0.8, core: 0.12, heap: 0.09 }, fangun: { r: 1.6, core: 0.5, heap: 0.10, prints: 0.03 }, flood: { r: 1.0, core: 0.25, heap: 0.12 }, cell: { r: 0.6, core: 0.12, heap: 0.06 } };
/** Shared toolbox given to every builder. settled: the marks in the snow of the present owner (resort or course). */
export class Yard {
  constructor(ctx, models, atlas, batch, people, prints, wires, halos, puffs, settled) { Object.assign(this, { ctx, models, atlas, batch, people, prints, wires, halos, puffs, settled }); this.map = ctx.map; this.night = ctx.env.time === 'night'; this.dim = this.night || ctx.env.time === 'sunset'; }
  /** Places a model; returns { it, matrix, anchors, at(name) -> world anchors [x, y, z, heading, w, h] }. */
  put(name, x, y, z, heading, opt = {}) {
    const matrix = matrixAt(x, y, z, heading), it = this.batch.add(name, matrix, opt), anchors = this.models[`${name}@0`]?.anchors ?? {};
    const at = (k) => (anchors[k] ?? []).map((a) => { V.set(a[0], a[1], a[2]).applyMatrix4(matrix); return [V.x, V.y, V.z, heading - a[5] * DEG, a[3], a[4]]; }); if (FEET[name]) this.settled.add(x, y, z, FEET[name]);
    return { it, matrix, anchors, at, x, y, z, heading };
  }
  person(name, x, y, z, heading, { color = null, speed = 2.4, far = 260, near = 10, mid = 32 } = {}) { if (Math.abs(y - this.map.ground(x, z)) < 0.25 && name !== 'p_bench') this.settled.add(x, y, z, { r: 0.62, core: 0.12, heap: 0.02, lumps: 0.012, prints: 0.04, shade: 0.9, long: 1.5, yaw: heading, far: 34 }); const c = color ? new THREE.Color(color) : null; return this.people.place(name, x, y, z, heading, { near, mid, far, scale: 0.94 + 0.12 * Math.abs(Math.sin(x * 12.7 + z * 7.3)), color: new THREE.Vector4(c ? c.r : -1, c ? c.g : -1, c ? c.b : -1, speed) }); }
  /** Rectangle of circles (obstacles reach at most 4 m in the hash). */
  block(x, z, heading, w, d, kind = 'building', top = undefined, dz = 0) {
    const c = Math.cos(heading), s = Math.sin(heading), r = Math.min(2.2, w / 2, d / 2), nx = Math.max(1, Math.ceil((w - 2 * r) / (r * 1.5)) + 1), nz = Math.max(1, Math.ceil((d - 2 * r) / (r * 1.5)) + 1), out = [];
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { if (i && j && i < nx - 1 && j < nz - 1) continue; const u = nx > 1 ? -w / 2 + r + ((w - 2 * r) * i) / (nx - 1) : 0, v = (nz > 1 ? -d / 2 + r + ((d - 2 * r) * j) / (nz - 1) : 0) + dz; out.push(this.ctx.obstacles.add({ x: x + c * u - s * v, z: z + s * u + c * v, r, kind, top })); }
    return out;
  }
  post(x, z, r, top, kind = 'post') { return this.ctx.obstacles.add({ x, z, r, top, kind }); }
  ground(x, z) { return this.map.height(x, z); }
  /** Local (right, back) offset of a heading -> world. */
  local(x, z, heading, right, back) { const c = Math.cos(heading), s = Math.sin(heading); return [x + c * right - s * back, z + s * right + c * back]; }
  trees(x, z, r) { let n = 0; this.ctx.obstacles.query(x, z, r, (o) => { if (o.kind === 'tree') n++; }); return n; }
}

// ---- buildings ---------------------------------------------------------------------------------------------------------
const SPEC = { chalet0: [9.6, 9.2, 5], chalet1: [12.8, 11.6, 6.4], chalet2: [5.8, 6.2, 3.6], restaurant: [15.2, 13.2, 7], hut: [4.4, 3.6, 2.4] };
const SHUTTERS = ['#ffffff', '#cfd8e0', '#e6c9a8', '#b9d0b4', '#f0b8a8'];
export function buildVillage(yard) {
  const { map, ctx } = yard, json = map.json, ends = (json.lifts ?? []).flatMap((l) => [l.from, l.to]), seed = rng(41); yard.sites = []; let smoke = 0;
  for (const b of json.buildings ?? []) {
    if (b.type === 'station') { if (!ends.some((e) => Math.hypot(e[0] - b.x, e[1] - b.z) < 90)) placeHall(yard, b); continue; }
    if (b.type === 'chalet' && inTheWay(json.lifts ?? [], b)) continue;
    const name = b.type === 'chalet' ? (b.variant !== undefined ? `chalet${b.variant}` : ['chalet0', 'chalet1', 'chalet0', 'chalet2', 'chalet1', 'chalet0'][Math.floor(seed() * 6)]) : b.type === 'restaurant' ? 'restaurant' : 'hut', [w, d, hw] = SPEC[name], h = (b.heading ?? 0) * DEG;
    // Floor at the level of the front door, but never leaving a gap under the lowest corner.
    const g = (r, k) => { const [x, z] = yard.local(b.x, b.z, h, r, k); return yard.ground(x, z); }, corners = [g(-w / 2, -d / 2), g(w / 2, -d / 2), g(-w / 2, d / 2), g(w / 2, d / 2)], deep = name === 'chalet2' || name === 'hut' ? 1.7 : 2.9;
    let y = Math.min(g(0, -d / 2 - 1), Math.min(...corners) + deep); if (name === 'restaurant') y = Math.min(Math.max(g(0, -hw - 9), g(-7, -hw - 4), g(7, -hw - 4), g(0, -hw - 2)) - 0.15, Math.min(g(0, -hw - 9), ...corners) + 2.4);
    const p = yard.put(name, b.x, y, b.z, h, { near: name === 'restaurant' ? 75 : 48, far: 2600, color: new THREE.Color(SHUTTERS[Math.floor(seed() * SHUTTERS.length)]) }); yard.sites.push({ ...p, name });
    yard.block(b.x, b.z, h, w, d); if (name === 'restaurant') { yard.block(...yard.local(b.x, b.z, h, 0, -hw - 5.2), h, 17, 9.5, 'building', 1.6); }
    for (const s of p.at('smoke')) if (smoke < 16 && (name === 'restaurant' || seed() < 0.6)) { smoke++; yard.puffs.add(s[0], s[1], s[2], 0); }
    if (yard.dim) for (const s of p.at('glow')) yard.halos.add(s[0], s[1], s[2], 1.5, '#ffc98a', 1.6);
    for (const s of p.at('sign')) yard.prints.anchor(p.matrix, p.anchors.sign[0], name === 'restaurant' ? 'resto' : 'patrol', { emit: yard.night && name === 'restaurant' ? 0.12 : 0 });
    if (p.anchors.cross) yard.prints.anchor(p.matrix, p.anchors.cross[0], 'cross'); if (p.anchors.menu) yard.prints.anchor(p.matrix, [...p.anchors.menu[0].slice(0, 1), 0.85, ...p.anchors.menu[0].slice(2)], 'menu', { both: true });
    for (const s of p.at('seat')) if (seed() < 0.62) yard.person('p_bench', s[0], s[1], s[2], s[3] + (seed() - 0.5) * 0.5, { speed: 0.9 });
    for (const s of p.at('stand')) yard.person('p_stand', s[0], s[1], s[2], s[3], { speed: 0.7 });
  }
}
/** Nothing is built under a ropeway or on the forecourt of its stations. */
function inTheWay(lifts, b) { return lifts.some((l) => { const dx = l.to[0] - l.from[0], dz = l.to[1] - l.from[1], L = Math.hypot(dx, dz), s = ((b.x - l.from[0]) * dx + (b.z - l.from[1]) * dz) / L, d = Math.abs((b.x - l.from[0]) * dz - (b.z - l.from[1]) * dx) / L; return s > -24 && s < L + 24 && d < (s < 45 || s > L - 45 ? 19 : 13); }); }
function placeHall(yard, b) { const h = (b.heading ?? 0) * DEG, y = yard.ground(b.x, b.z); const p = yard.put('gstation', b.x, y - 0.6, b.z, h, { near: 80, far: 2600 }); yard.block(b.x, b.z, h, 13.4, 20.4); yard.prints.anchor(p.matrix, p.anchors.sign[0], 'title'); }

// ---- pistes --------------------------------------------------------------------------------------------------------------
/** Piste centre line every `step` metres: [x, z, half width]. */
export function centreLine(p, step) {
  const pts = resample(p.points, step), W = p.points; let k = 0; return pts.map(([x, z]) => { while (k < W.length - 2 && Math.hypot(W[k + 1][0] - x, W[k + 1][1] - z) < Math.hypot(W[k][0] - x, W[k][1] - z)) k++; return [x, z, (W[k][2] ?? 40) / 2]; });
}
const surf = {};
export function buildPistes(yard, parent, printMat, nets) {
  const { map, ctx, atlas } = yard, pistes = map.json.pistes ?? [], seed = rng(77), clear = (x, z) => map.surface(x, z, surf).piste < 0.55 && yard.trees(x, z, 0.8) === 0;
  // Markers: a pole every 45 m on both edges in the colour of the piste, the right-hand one (going down) tipped with orange; numbered discs count down to the bottom.
  const mk = (lod) => { const k = new Kit(atlas), w = 0; k.pole(0, 0, -0.35, 1.95, 0.021, 'mk:noire:R', { seg: lod ? 4 : 8, rows: 1, part: 1 }); return k.build(); }, base = atlas.get('mk:noire:R');
  const markers = new Scatter(ctx, printMat, mk(0), mk(1), { lod: 30, cull: 420 }), n0 = pistes[0] ? atlas.get(`n:${pistes[0].level}:1`) : null, discs = n0 && new Scatter(ctx, printMat, new Kit(atlas).disc(0, 1.62, -0.03, 0.21, `n:${pistes[0].level}:1`, { part: 2 }).build(), null, { cull: 170 });
  for (const p of pistes) {
    const L = centreLine(p, 45), cellOf = (side) => { const c = atlas.get(`mk:${p.level}:${side}`); return [c.u0 - base.u0, c.v0 - base.v0]; }, cr = cellOf('R'), cl = cellOf('L'), total = Math.floor((L.length - 1) / 3) + 1; p.markers = L.length;
    L.forEach(([x, z, w], i) => {
      const [nx, nz] = rightOf(L, i), h = headingOf(nz, -nx); // travel heading: right rotated by -90 deg
      for (const s of [-1, 1]) {
        const ex = x + nx * s * (w + 0.9), ez = z + nz * s * (w + 0.9); if (!clear(ex + nx * s * 3, ez + nz * s * 3)) continue; const y = map.height(ex, ez), tilt = (seed() - 0.5) * 0.07;
        const c = s > 0 ? cr : cl, num = s > 0 && i % 3 === 1, k = Math.min(24, total - Math.floor(i / 3)); let cell = [c[0], c[1], 0, 0];
        markers.add(ex, y, ez, h, cell, { roll: tilt }); yard.settled.add(ex, y, ez, { r: 0.34, core: 0.03, heap: 0.045 }); yard.post(ex, ez, 0.03, 1.9, 'gate'); if (num && discs) { const d = atlas.get(`n:${p.level}:${k}`); discs.add(ex, y, ez, h + Math.PI, [0, 0, d.u0 - n0.u0, d.v0 - n0.v0], { roll: -tilt }); }
      }
    });
  }
  const list = [markers.build(parent)]; if (discs) list.push(discs.build(parent));

  // Safety netting where leaving the piste would hurt: drops, trees, outside of the bends.
  for (const p of pistes) {
    const L = smooth(centreLine(p, 2), 6).map((q, i) => [q[0], q[1], (centreLine.w = p.points[0][2] ?? 40) / 2]), src = centreLine(p, 2); L.forEach((q, i) => { q[2] = src[i][2]; });
    for (const s of [-1, 1]) {
      const pos = [], on = L.map(([x, z, w], i) => {
        const [nx, nz] = rightOf(L, i), d = w + 2.6, ex = x + nx * s * d, ez = z + nz * s * d; pos.push([ex, ez]); if (i < 12 || i > L.length - 12 || map.surface(ex, ez, surf).piste > 0.5) return false;
        const y = map.ground(ex, ez), f1 = (y - map.ground(ex + nx * s * 9, ez + nz * s * 9)) / 9, f2 = (y - map.ground(ex + nx * s * 22, ez + nz * s * 22)) / 22, k = -curvature(L, i, 8) * s; // k > 0: outside of the bend
        const slope = (map.ground(L[Math.max(0, i - 5)][0], L[Math.max(0, i - 5)][1]) - map.ground(L[Math.min(L.length - 1, i + 5)][0], L[Math.min(L.length - 1, i + 5)][1])) / 20;
        return Math.max(f1, f2) * 1.5 + Math.max(0, k) * 46 + Math.max(0, slope - 0.25) * 0.9 > 1.02;
      });
      for (const [a, b] of runs(on, 10, 14)) nets.add(pos.slice(Math.max(0, a - 3), b + 4), { color: seed() < 0.72 ? '#e23a16' : '#d6182c' });
    }
  }

  // Direction boards at the top of every piste, slow signs above the arrival.
  for (const p of pistes) {
    const L = centreLine(p, 5); if (L.length < 12) continue; const i = 3, [x, z, w] = L[i], [nx, nz] = rightOf(L, i), h = headingOf(nz, -nx), near = pistes.filter((q) => Math.hypot(q.points[0][0] - p.points[0][0], q.points[0][1] - p.points[0][1]) < 120).slice(0, 3);
    const s = clear(x + nx * (w + 5), z + nz * (w + 5)) ? 1 : -1, ex = x + nx * s * (w + 2.5), ez = z + nz * s * (w + 2.5), sign = yard.put('signpost', ex, yard.ground(ex, ez), ez, h + Math.PI + s * 0.35, { near: 30, far: 320 }); yard.post(ex, ez, 1.05, 3);
    let k = 0; for (const q of near) yard.prints.anchor(sign.matrix, sign.anchors.slot[k++], `dir:${q.id}:${-s}`, { back: 'c:steel' }); const r = (map.json.buildings ?? []).find((b) => b.type === 'restaurant' && Math.hypot(b.x - ex, b.z - ez) < 420); if (r) { const side = (r.x - ex) * nx + (r.z - ez) * nz > 0 ? 1 : -1; yard.prints.anchor(sign.matrix, sign.anchors.slot[k++], `dir:resto:${side}`, { back: 'c:steel' }); }
    const e = L.length - 9, [bx, bz, bw] = L[e], [mx, mz] = rightOf(L, e), sx = bx + mx * (bw + 1.6), sz = bz + mz * (bw + 1.6); // banner "RALENTIR" on two poles
    if (clear(sx + mx * 3, sz + mz * 3)) { const y = yard.ground(sx, sz), hh = headingOf(mz, -mx) + Math.PI, m = matrixAt(sx, y, sz, hh); yard.prints.anchor(m, [0, 1.25, 0, 2.4, 0.72, 0], 'slow', { both: true }); for (const q of [-1.2, 1.2]) { const [px, pz] = yard.local(sx, sz, hh, q, 0.02); yard.pegs.push([px, yard.ground(px, pz), pz]); yard.post(px, pz, 0.04, 1.6); } }
  }

  // Snow guns, some of them running when it is cold.
  const cold = yard.night || ctx.env.time === 'morning'; let running = 0;
  for (const p of pistes) { const L = centreLine(p, 10); for (let i = 9, n = 0; i < L.length - 6; i += 15, n++) {
    const s = n % 2 ? 1 : -1, [x, z, w] = L[i], [nx, nz] = rightOf(L, i), ex = x + nx * s * (w + 3.4), ez = z + nz * s * (w + 3.4); if (!clear(ex, ez) || !clear(ex + nx * s, ez + nz * s) || yard.trees(ex, ez, 2.5)) continue;
    const kind = n % 3 === 1 ? 'fangun' : 'lance', h = headingOf(-nx * s * 0.8 + nz * 0.6, -nz * s * 0.8 - nx * 0.6), g = yard.put(kind, ex, yard.ground(ex, ez), ez, h, { near: 34, far: 620 }); yard.post(ex, ez, 0.35, 3);
    if (cold && running < 9 && seed() < 0.4) { running++; const j = g.at('jet')[0], f = kind === 'lance' ? 0.55 : 1; yard.puffs.add(j[0], j[1], j[2], 1, [Math.sin(h) * f, kind === 'lance' ? 0.18 : 0.32, -Math.cos(h) * f]); }
  } }

  // Floodlight masts: exactly where the sky owner baked the pools of light.
  if (yard.night) for (const [x, z, dx, dz] of ctx.sky?.flood?.masts ?? []) {
    if (yard.trees(x, z, 0.6)) continue; const h = headingOf(dx, dz), m = yard.put('flood', x, yard.ground(x, z), z, h, { near: 45, far: 1700 }); yard.post(x, z, 0.32, 11); const g = m.at('glow')[0]; yard.halos.add(g[0] + dx * 0.4, g[1] - 0.2, g[2] + dz * 0.4, 3.6, '#ffe6bd', 1.0);
  }
  return list;
}

// ---- kickers ---------------------------------------------------------------------------------------------------------------
/** Dye on the lip and the edges, small flags at both ends of the lip, feathers at the first jump of a park. */
export function dressKickers(yard, dye, feathers) {
  const { map } = yard, parks = (map.json.courses ?? []).filter((c) => c.discipline === 'park').map((c) => map.json.pistes?.find((p) => p.id === c.piste)).filter(Boolean), inPark = (f) => parks.some((p) => p.points.some((q) => Math.hypot(q[0] - f.x, q[1] - f.z) < 25)); let n = 0;
  for (const f of map.features ?? []) {
    if (f.type && f.type !== 'kicker') continue; const h = f.heading * DEG, hw = f.width / 2 - 0.70, P = (r, b) => yard.local(f.x, f.z, h, r, b), ink = n % 2 ? 'red' : 'blue';      // one pass of the gun, by hand: never quite straight, lifted every metre or two, nothing in the corners
    const gun = (k, on0, on1) => strokes(n * 7 + k, on0, on1, 0.26, 0.42), pass = (len, at, m = Math.ceil(len / 0.25)) => Array.from({ length: m + 1 }, (_, i) => at((len * i) / m));
    dye.line(pass(2 * hw - 1, (d) => P(d + 0.5 - hw, 0.33 + 0.03 * Math.sin(d * 1.1 + n * 1.7))), 0.16, ink, gun(1, 1.5, 2.7)); for (const s of [-1, 1]) dye.line(pass(f.length * 0.8 - 0.8, (d) => P(s * (hw + 0.10 * Math.sin(d * 0.9 + n + s) + 0.05 * Math.sin(d * 2.3 + s)), 0.8 + d)), 0.12, ink, gun(2 + s, 1.5, 2.7));
    dye.line(pass(2 * hw, (d) => P(d - hw, f.length + 1.2)), 0.12, 'blue', gun(5, 1.4, 2.4));
    for (const s of [-1, 1]) { const [x, z] = P(s * (f.width / 2 + 1.2), 0.6), [x1, z1] = P(s * (f.width / 2 + 2.6), f.length * 0.55); yard.pegs.push([x, yard.map.ground(x, z), z]); if (yard.map.json.pistes?.length) feathers.push([x1, yard.map.height(x1, z1), z1, h + Math.PI, inPark(f) && (n + (s > 0 ? 1 : 0)) % 2 ? 2 : s > 0 ? 0 : 1]); } n++;
  }
}
