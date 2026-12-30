// What draws lines in the snow: the passes of the groomers, the tracks of earlier skiers, the marks of the skiers on the run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { game, listMaps, loadHeadlessMap } from '../tools/headless-map.mjs';

const THREE = await import('three'), { lateral } = await game('world/terrain/build.js'), { centreline } = await game('world/terrain/pisteframe.js'), { FLOATS, oldTracks } = await game('world/terrain/oldtracks.js');
const { Tracks } = await game('world/tracks.js'), { Traffic } = await game('modes/companion.js'), { Path } = await game('modes/path.js');
const wrap = (a) => a - 2 * Math.PI * Math.floor((a + Math.PI) / (2 * Math.PI)), mix = (a, b, t) => a + (b - a) * t, sst = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, maps = new Map(), mapOf = async (id) => maps.get(id) ?? maps.set(id, await loadHeadlessMap(id)).get(id);

/** groomed() of snow.glsl.js. */
function groomed({ data: D, w, h, cell }, near) {
  return (x, z) => {
    const u = (x - near.x0) / cell, v = (z - near.z0) / cell, i = Math.max(0, Math.min(w - 2, Math.floor(u))), j = Math.max(0, Math.min(h - 2, Math.floor(v))), fx = u - i, fy = v - j; let V = 0, S = 0, X = 0, Z = 0, A = 0;
    const far = fx + fy > 1, o = far ? 1 : 0; for (const [a, b, W] of [[o, o, Math.abs(1 - fx - fy)], [1, 0, far ? 1 - fy : fx], [0, 1, far ? 1 - fx : fy]]) { const k = ((j + b) * w + i + a) * 2, q = D[k], g = D[k + 1], gx = (g & 4095) / 2047.5 - 1, gz = ((g >>> 12) & 4095) / 2047.5 - 1; V += W * (((q & 262143) - 131072) * 0.0005 + 0.5 * cell * (gx * (fx - a) + gz * (fy - b))); S += W * (q >>> 18) * 0.25; X += W * gx; Z += W * gz; A += (W * (g >>> 24)) / 255; }
    const l = Math.hypot(X, Z) || 1; return { v: V, s: S, x: X / l, z: Z / l, alive: A };
  };
}

for (const id of listMaps()) test(`corduroy of ${id}: ridges 4 cm apart, smooth arcs, never two runs mixed`, async () => {
  const map = await mapOf(id), n = map.near, G = groomed(lateral({ x0: n.x0, z0: n.z0, w: n.w, h: n.h, res: n.res }, map.json.pistes, 4), n), E = 0.05; let all = 0, on = 0;
  for (const p of map.json.pistes) { const L = centreline(p.points, 2, 15); for (let i = 1; i < L.length - 1; i++) { const dx = L[i + 1][0] - L[i - 1][0], dz = L[i + 1][1] - L[i - 1][1], l = Math.hypot(dx, dz);
    for (let o = -L[i][2] / 2; o <= L[i][2] / 2; o += 1.7) {
      const x = L[i][0] - (dz / l) * o, z = L[i][1] + (dx / l) * o, a = G(x, z); all++; if (a.alive > 0.9) on++; if (a.alive < 0.02) continue; const gx = (G(x + E, z).v - a.v) / E, gz = (G(x, z + E).v - a.v) / E, g = Math.hypot(gx, gz), where = `${p.id} ${x | 0} ${z | 0}`;
      assert.ok(Math.abs(g - 1) < 0.02, `ridges squeezed or stretched: ${where} ${g}`); assert.ok((gx * a.x + gz * a.z) / g > 0.999, `slope of the ridges turned away from them: ${where}`);
      const b = G(x + a.x * 0.3 - a.z * 0.7, z + a.z * 0.3 + a.x * 0.7); if (a.alive > 0.3 && b.alive > 0.3) { assert.ok(a.x * b.x + a.z * b.z > 0.9985, `kink: ${where}`); assert.ok(Math.abs(b.s - a.s) < 2, `jump along the run: ${where}`); }
    } } }
  assert.ok(on / all > 0.93, `only ${on / all} of the runs are groomed`);
});

for (const id of listMaps()) test(`earlier skiers of ${id} make turns that people make`, async () => {
  const map = await mapOf(id), { data: d, count } = oldTracks(map, 40000); assert.ok(count > 15000 && count < 40000); let line = null;
  for (let n = 0, o = 0; n < count; n++, o += FLOATS) {
    const x = d[o], z = d[o + 1], l = Math.hypot(d[o + 2] - x, d[o + 3] - z), h0 = Math.atan2(-d[o + 4], d[o + 5]), h1 = Math.atan2(-d[o + 6], d[o + 7]), k = wrap(h1 - h0) / l, where = `${x | 0} ${z | 0}`; assert.ok(Math.abs(k) < 1 / 9, `turn of ${1 / Math.abs(k)} m at ${where}`); assert.ok(d[o + 19] >= 0 && d[o + 19] <= 1);
    const gx = (map.ground(x + 6, z) - map.ground(x - 6, z)) / 12, gz = (map.ground(x, z + 6) - map.ground(x, z - 6)) / 12; if (Math.hypot(gx, gz) > 0.13) assert.ok(Math.abs(wrap(h0 - Math.atan2(-gz, -gx))) < 0.98, `across the slope or uphill at ${where}`);
    if (!line || Math.hypot(line.x - x, line.z - z) > 0.01) { assert.ok(d[o + 10] < 0.002, `a track starts on an edge at ${where}`); if (line) assert.ok(line.d < 0.002, 'a track ends on an edge'); line = { s: 0, sign: 0, last: -99 }; }
    line.s += l; const g = Math.abs(k) > 1 / 60 ? Math.sign(k) : 0; if (g && g !== line.sign) { if (line.sign) { assert.ok(line.s - line.last > 11, `zigzag at ${where}`); line.last = line.s; } line.sign = g; } line.x = d[o + 2]; line.z = d[o + 3]; line.d = d[o + 11];
  }
});

/** Height left at a point by pieces of track in the order in which they were made: STAMP_FRAGMENT of track.glsl.js without its noise. */
function height(d, ids, px, pz) {
  let H = 0; for (const n of ids) {
    const [ax, az, bx, bz, n0x, n0z, n1x, n1z, w0, w1, d0, d1, s0, k0, p0, kind, s1, k1, p1, to] = d.subarray(n * FLOATS, n * FLOATS + FLOATS), l = Math.hypot(bx - ax, bz - az); if (kind > 0.5 || l < 1e-4) continue; const ux = (bx - ax) / l, uz = (bz - az) / l; let t = ((px - ax) * ux + (pz - az) * uz) / l, v = 0;
    for (let q = 0; q < 6; q++) { const nx = mix(n0x, n1x, t), nz = mix(n0z, n1z, t), cx = mix(ax, bx, t), cz = mix(az, bz, t); v = ((px - cx) * nx + (pz - cz) * nz) / (nx * nx + nz * nz); t += ((px - cx - nx * v) * ux + (pz - cz - nz * v) * uz) / l; } if (t < 0 || t > 1) continue;
    const hw = Math.max(0.038, mix(w0, w1, t)), dep = mix(d0, d1, t), skid = mix(k0, k1, t), P = mix(p0, p1, t), x = v / hw, o = x * mix(s0, s1, t), soft = Math.max(0.2, 0.0234 / hw), inside = 1 - sst(1 - soft, 1 + soft, Math.abs(x)), rw = 0.039 + 0.09 * skid + 0.1 * P, ro = (Math.abs(v) - hw - rw * 0.8) / rw;
    const rim = Math.exp(-ro * ro * 1.6) * sst(-soft, soft, Math.abs(x) - 0.95) * mix(0.3, 1, sst(-0.15, 0.15, o)), h = mix(mix(-dep * mix(1, 0.45, Math.min(1, Math.max(0, o * 0.5 + 0.5))), -dep, skid), -dep * Math.max(0, 1 - x * x * 0.8) ** 0.65, P) * inside + rim * mix(mix(dep * 0.45, Math.min(dep * 1.6, 0.04), skid), dep * 0.42, P) * 0.95;
    const reach = hw * 1.25 + 0.088 + Math.max(k0, k1) * 0.16 + Math.max(p0, p1) * 0.16, a = Math.max(inside, sst(0.02, 0.3, rim)) * (1 - sst(0.86, 1, Math.abs(v) / reach)) * sst(0, 0.003, dep) * (1 - 2.5 * mix(kind, to, t)); H = h * a + H * (1 - a);
  } return H;
}

test('a holiday skier who skids leaves one scraped band, not a ladder', () => {
  const flat = { height: (x, z) => z * -0.3, normal: (x, z, out) => out.set(0, 1, 0.3).normalize(), surface: (x, z, o) => Object.assign(o, { piste: 1, mogul: 0, rock: 0 }), nearWeight: () => 1 };
  for (const seed of [1, 4, 5, 6, 7]) {
    const ctx = { map: flat, focus: new THREE.Vector3(), quality: { tier: 'high' }, storage: { get: (k, v) => v }, obstacles: { add() {}, remove() {} }, player: null }, T = (ctx.tracks = new Tracks(ctx)); Object.assign(T, { data: new Float32Array(40000 * FLOATS), count: 0, fixed: 0, grid: new Map(), maps: [], surface: {} });
    const traffic = new Traffic({ ctx }, new Path(Array.from({ length: 60 }, (_, i) => [20 * Math.sin(i * 0.2), i * 12, 40])), { count: 1, seed }), s = traffic.list[0].state, P = []; let bands = 0, across = 0;
    for (let i = 0; i < 1300; i++) { ctx.focus.copy(s.pos); traffic.update(1 / 60, traffic.list[0].s); if (i) P.push([s.pos.x, s.pos.z, Math.sin(Math.abs(s.skid))]); }
    const d = T.data, cells = new Map(), key = (x, z) => Math.floor(x / 2) * 4096 + Math.floor(z / 2); for (let n = 0; n < T.count; n++) { const o = n * FLOATS, x = (d[o] + d[o + 2]) / 2, z = (d[o + 1] + d[o + 3]) / 2; if (d[o + 8] > 0.28) bands++; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const k = key(x + i * 2, z + j * 2); (cells.get(k) ?? cells.set(k, []).get(k)).push(n); } }
    // Along his way, at any distance from it, no bar stands out against the snow a hand and a half before and behind it.
    const W = []; let l = 0, next = 2; for (let i = 1; i < P.length - 40; i++) { const [ax, az] = P[i - 1], [bx, bz, q] = P[i], m = Math.hypot(bx - ax, bz - az); across = Math.max(across, q); for (; next < l + m; next += 0.08) { const f = (next - l) / m; W.push([ax + (bx - ax) * f, az + (bz - az) * f, -(bz - az) / m, (bx - ax) / m]); } l += m; }
    let worst = 0; for (let o = -0.6; o <= 0.6; o += 0.1) { const h = W.map(([x, z, nx, nz]) => height(d, cells.get(key(x + nx * o, z + nz * o)) ?? [], x + nx * o, z + nz * o)); for (let k = 4; k < h.length - 4; k++) { const a = h[k] - h[k - 4], b = h[k] - h[k + 4]; if (a * b > 0) worst = Math.max(worst, Math.min(Math.abs(a), Math.abs(b))); } }
    assert.ok(worst < 0.008, `bars of ${(worst * 1000).toFixed(1)} mm across the track, seed ${seed}`); if (across > 0.2) assert.ok(bands > 10, `only ${bands} pieces of band, seed ${seed}`);
  }
});

for (const id of listMaps()) test(`holiday skiers of ${id} make turns that people make, lively ones, and stay out of the way`, async () => {
  const map = await mapOf(id), skiers = (path, seed, player, each) => { // a minute of five skiers
    const ctx = { map, focus: new THREE.Vector3(1e6, 0, 0), quality: { tier: 'high' }, storage: { get: (k, v) => v }, obstacles: { add() {}, remove() {} }, player }, traffic = new Traffic({ ctx }, path, { count: 5, seed }); let s = 0, v = 0; const A = {};
    for (let i = 0; i < 3600; i++) { if (player) { v = 16 + seed; s += v / 60; if (s > path.length - 60) break; path.at(s, A); const l = seed * 2 - 5, x = A.x + Math.cos(A.heading) * l, z = A.z + Math.sin(A.heading) * l; if (i) player.vel.set((x - player.pos.x) * 60, 0, (z - player.pos.z) * 60); player.pos.set(x, 0, z); } traffic.update(1 / 60, s); traffic.list.forEach((k, q) => k.gone || each(k.state.pos, q)); }
  };
  let met = 0, hit = 0; for (const p of map.json.pistes) {
    const path = Path.smooth(p.points, 5), trail = []; let n = 0, swing = 0, wide = 0;
    skiers(path, 1 + p.id.length % 3, null, (at, q) => {
      const L = (trail[q] ??= []), l = L[L.length - 1], far = l ? Math.hypot(at.x - l[0], at.z - l[1]) : 0; if (far > 12) L.length = 0; if (l && far < 1) return; L.push([at.x, at.z]); if (L.length < 5) return; if (L.length > 5) L.shift(); const [a, , b, , c] = L, where = `${p.id} ${b[0] | 0} ${b[1] | 0}`;
      const turn = Math.abs(wrap(Math.atan2(c[0] - b[0], b[1] - c[1]) - Math.atan2(b[0] - a[0], a[1] - b[1]))), r = Math.hypot(c[0] - a[0], c[1] - a[1]) / 2 / Math.max(turn, 1e-6); assert.ok(r > 9, `turn of ${r.toFixed(1)} m at ${where}`);
      const h = Math.atan2(c[0] - a[0], a[1] - c[1]), w = path.project(b[0], b[1]), gx = (map.ground(b[0] + 6, b[1]) - map.ground(b[0] - 6, b[1])) / 12, gz = (map.ground(b[0], b[1] + 6) - map.ground(b[0], b[1] - 6)) / 12, fall = Math.atan2(-gx, gz), off = wrap(h - w.heading); assert.ok(w.dist < w.width / 2, `off the run at ${where}`); n++; swing += off * off;
      if (Math.hypot(gx, gz) > 0.13 && Math.abs(wrap(w.heading - fall)) < 0.6 && Math.abs(wrap(h - fall)) > 1.05) wide++;
    }); assert.ok(wide / n < 0.004, `${p.id}: across the slope ${wide} times in ${n}`); assert.ok(Math.sqrt(swing / n) > 0.2, `${p.id}: no turns, ${Math.sqrt(swing / n)}`);
    for (const seed of [1, 2, 3, 4]) { const me = { pos: new THREE.Vector3(), vel: new THREE.Vector3() }, near = []; skiers(path, seed, me, (at, q) => { const d = Math.hypot(at.x - me.pos.x, at.z - me.pos.z); if (d < 9) near[q] = Math.min(near[q] ?? 9, d); else if (near[q] !== undefined) { met++; if (near[q] < 0.7) hit++; near[q] = undefined; } }); }
  }
  assert.ok(met > 15 && hit / met < 0.08, `a skier who holds his line runs into ${hit} of the ${met} he overtakes`);
});
