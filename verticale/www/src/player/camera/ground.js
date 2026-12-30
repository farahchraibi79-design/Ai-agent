/** What a camera knows about the mountain: smoothed snow, clearance, trees and buildings around it, lines of sight, sun and scenery. No allocation per call. */
import { clamp, clamp01, smoothstep } from '../../core/math.js';

const N = 4, W = Array.from({ length: N + 1 }, (_, k) => 0.5 + 0.5 * Math.cos((Math.PI * k) / (N + 1))), SUM = W[0] + 2 * W.slice(1).reduce((a, b) => a + b, 0);

/** The snow as a camera crosses it: a jump becomes a hump of the same height without its cliff, which lets the lens down again like a flight does. */
export function swell(map, x, z) {
  let h = map.ground(x, z); const F = map.features;
  if (F) for (let i = 0; i < F.length; i++) {
    const f = F[i], dx = x - f.x, dz = z - f.z, L = f.length, over = 7 + f.height * 4; if (dx * dx + dz * dz > (L + over + f.width) ** 2) continue; const u = dx * f.sx + dz * f.sz; if (u < -L * 1.2 || u > over) continue;
    const v = Math.abs(dz * f.sx - dx * f.sz); h += f.height * (u < 0 ? smoothstep(-L * 1.2, 0, u) : 1 - smoothstep(0, over, u)) * (1 - smoothstep(f.width / 2 - 1.5, f.width / 2 + 2.5, v));
  }
  return h;
}
/**
 * The same averaged over `half` metres on both sides along (dx, dz). The mountain is known in advance, so bumps, moguls and corduroy vanish
 * without the delay a filter in time would add.
 */
export function smoothHeight(map, x, z, dx, dz, half) {
  let h = swell(map, x, z) * W[0]; const q = half / (N + 1);
  for (let k = 1; k <= N; k++) h += (swell(map, x + dx * q * k, z + dz * q * k) + swell(map, x - dx * q * k, z - dz * q * k)) * W[k];
  return h / SUM;
}

/** Radius a lens must keep from the axis of obstacle o, `h` metres above its foot. Conifers are cones: wide low down, thin at the top. */
export function girth(o, h) {
  const top = o.top ?? 99, over = clamp01((top + 0.3 - h) * 2.5); if (!over) return 0;
  if (o.kind === 'tree') return over * (top > 2.5 && top < 60 ? o.r + (o.crown ?? top * 0.2) * clamp01(1 - h / top) : o.r + 0.2);
  return over * (o.kind === 'gate' || o.kind === 'person' ? 0.35 : o.kind === 'net' ? 0.3 : o.r);
}

// ---- pushing a lens out of trees, posts and walls -----------------------------------------------------------------------------------
const Z = { map: null, x: 0, z: 0, y: 0, ux: 0, uz: 0, len: 1, left: 0, right: 0, soft: 0 };
function crowd(o) {
  const dx = o.x - Z.x, dz = o.z - Z.z, along = dx * Z.ux + dz * Z.uz, on = clamp(along, 0, Z.len * 0.75), lat = dx * -Z.uz + dz * Z.ux, d = Math.hypot(lat, (along - on) * 0.3); if (d > 4.5) return;   // lat > 0: on the right; felt from far away along the way
  const g = girth(o, Z.y - Z.map.height(o.x, o.z)); if (!g) return; const core = Math.min(g, o.r + 0.15), need = core + (g - core) * Z.soft + Math.min(0.65, g * 2); if (d >= need) return;
  const push = (need - d) * (1 - 0.6 * (on / Z.len)) * (Math.abs(lat) / (Math.abs(lat) + 0.15)); if (lat > 0) Z.right = Math.max(Z.right, push); else Z.left = Math.max(Z.left, push);
}
/**
 * How far a lens at (x, y, z) looking along the unit vector (ux, uz) at a subject `len` metres away should move to its right (+) or left (-)
 * to keep clear of what stands around it and in front of it.
 */
export function sidestep(ctx, x, y, z, ux, uz, len, soft = 0.7) {
  if (!ctx.obstacles) return 0; Z.map = ctx.map; Z.x = x; Z.y = y; Z.z = z; Z.ux = ux; Z.uz = uz; Z.len = Math.max(1, len); Z.left = Z.right = 0; Z.soft = soft;
  ctx.obstacles.query(x + ux * len * 0.35, z + uz * len * 0.35, 6 + len * 0.35, crowd); return Z.left - Z.right;
}

// ---- room around a standing man ------------------------------------------------------------------------------------------------------
const A = { map: null, x: 0, y: 0, z: 0, r: 0, up: 0, bins: null };
function stands(o) {
  const dx = o.x - A.x, dz = o.z - A.z, d = Math.hypot(dx, dz), own = Math.min(o.r, 4); if (d < own + 0.2 || d > A.r + 0.8) return; const y = A.y + (A.up * Math.min(d, A.r)) / A.r; if (o.top !== undefined && A.map.height(o.x, o.z) + o.top < y - 0.45) return;
  const n = A.bins.length, wide = Math.asin(Math.min(1, (own + 0.45) / d)), a = Math.atan2(dx, -dz); for (let i = Math.floor(((a - wide) / (2 * Math.PI)) * n); i <= Math.ceil(((a + wide) / (2 * Math.PI)) * n); i++) A.bins[((i % n) + n) % n] = 1;
}
/** Marks in `bins` (one per slice of compass angle, 0 = north) where a camera r metres away and `up` above the eyes (x, y, z) would have something in front of it. */
export function panorama(ctx, x, y, z, r, up, bins) { bins.fill(0); if (!ctx.obstacles) return bins; A.map = ctx.map; A.x = x; A.y = y; A.z = z; A.r = r; A.up = up; A.bins = bins; ctx.obstacles.query(x, z, r + 0.8, stands); return bins; }

const H = { map: null, x: 0, y: 0, z: 0, gap: 0, ox: 0, oz: 0 };
function solid(o) {
  if (o.kind === 'person' || o.kind === 'gate') return; const dx = H.x - o.x, dz = H.z - o.z, d = Math.hypot(dx, dz) || 1e-3, r = Math.min(o.r, 4) + 0.3; if (d >= r || H.y - H.map.height(o.x, o.z) > (o.top ?? 99) + 0.25) return;
  if (r - d > H.gap) { H.gap = r - d; H.ox = (dx / d) * (r - d); H.oz = (dz / d) * (r - d); }
}
/** Last resort: a lens inside a trunk or a wall is moved out at once. Writes into p, returns true if it moved. */
export function expel(ctx, p) {
  if (!ctx.obstacles) return false; let moved = false; H.map = ctx.map;
  for (let i = 0; i < 3; i++) { H.x = p.x; H.y = p.y; H.z = p.z; H.gap = 0; ctx.obstacles.query(p.x, p.z, 0.35, solid); if (!H.gap) break; p.x += H.ox; p.z += H.oz; moved = true; }
  return moved;
}

// ---- lines of sight -----------------------------------------------------------------------------------------------------------------
const S = { map: null, x: 0, y: 0, z: 0, ux: 0, uz: 0, half: 0, hit: false };
function blocks(o) {
  if (S.hit || o.kind === 'gate' || o.kind === 'person' || o.kind === 'net') return; const dx = o.x - S.x, dz = o.z - S.z, a = clamp(dx * S.ux + dz * S.uz, -S.half, S.half), d = Math.hypot(dx - S.ux * a, dz - S.uz * a); if (d > 5) return;
  const g = girth(o, S.y - S.map.height(o.x, o.z)); if (g && d < g * (o.kind === 'tree' ? 0.85 : 1) + 0.15) S.hit = true;
}
/** Share of the line from a camera at (x, y, z) to a subject at (tx, ty, tz) that is free, 0..1: 1 = he is in full view. Snow, trees, rocks, buildings. */
export function sight(ctx, x, y, z, tx, ty, tz, woods = true) {
  const { map, obstacles } = ctx, dx = tx - x, dy = ty - y, dz = tz - z, L = Math.hypot(dx, dz), n = Math.min(28, Math.max(3, Math.ceil(L / 5))); S.map = map; S.ux = dx / (L || 1); S.uz = dz / (L || 1); S.half = L / n / 2;
  for (let i = 1; i < n; i++) {
    const t = i / n; S.x = x + dx * t; S.y = y + dy * t; S.z = z + dz * t; const over = S.y - map.height(S.x, S.z); if (over < 0.12) return t;
    if (woods && obstacles && over < 34) { S.hit = false; obstacles.query(S.x, S.z, Math.min(6, 1.5 + S.half), blocks); if (S.hit) return t; }
  }
  return 1;
}

// ---- light and scenery, for the cameras that choose their own place --------------------------------------------------------------------
/** 1 in the sun .. 0 in the shadow of a mountain, 1 m above the snow. Without a sun (night, snowfall, fog) every place is as good as another: 1. */
export function sunny(ctx, x, y, z) {
  const { map, env } = ctx, s = env?.keyDir ?? env?.sunDir; if (!s || env.night || (env.weather && env.weather !== 'clear')) return 1; if (s.y < 0.01) return 0; let v = 1;
  for (let d = 9; d < 16000 && v > 0; d *= 1.36) { const up = y + 1 + s.y * d; if (up > 4900) break; v = Math.min(v, clamp01(0.5 + (up - map.height(x + s.x * d, z + s.z * d)) / (1 + d * 0.02))); } return v;
}
/** How far one sees past the subject P, just over his head, from the lens C: metres, Infinity for the sky. Where the look ends is written into `at`. */
export function vista(ctx, C, P, at) {
  const dx = P.x - C.x, dy = P.y + 1.2 - C.y, dz = P.z - C.z, l = Math.hypot(dx, dy, dz) || 1; for (let d = 7; d < 9000; d *= 1.5) { at.x = P.x + (dx / l) * d; at.y = P.y + 1.2 + (dy / l) * d; at.z = P.z + (dz / l) * d; if (at.y > 4900) break; if (at.y < ctx.map.height(at.x, at.z)) return d; } return Infinity;
}

const F = { x: 0, z: 0, ux: 0, uz: 0, far: 0, half: 0, frame: 0, block: 0 };
function near(o) {
  const dx = o.x - F.x, dz = o.z - F.z, a = dx * F.ux + dz * F.uz; if (a < 1.2 || a > F.far * 0.85) return; const t = Math.abs(dx * F.uz - dz * F.ux) / (a * F.half);
  if (o.kind === 'net') { if (t < 0.5) F.block++; return; } if (o.kind === 'building') { if (t < 0.6) F.block += 2; return; } if (t > 0.3 && t < 1.05) F.frame++;
}
/** What stands between the lens C and the subject P: `frame` things at the sides of the picture (gates, trees, people), `block` nets and walls across the middle. half: tangent of half the width of the picture. */
export function foreground(ctx, C, P, half) {
  F.frame = F.block = 0; if (!ctx.obstacles) return F; F.x = C.x; F.z = C.z; const dx = P.x - C.x, dz = P.z - C.z, l = (F.far = Math.hypot(dx, dz) || 1); F.ux = dx / l; F.uz = dz / l; F.half = half; const r = Math.min(14, l * 0.45); ctx.obstacles.query(C.x + F.ux * r, C.z + F.uz * r, r, near); return F;
}

/**
 * Where the menu film should begin, and where it should cut: a stretch of a piste where the snow itself is lit (the sun is not behind a mountain and does not just graze a slope that turns
 * away) from the first picture on for `metres`, at random among the good ones. Returns { piste: id, from, to: metres from the top }; `to` is where the light is lost.
 */
export function sunnyStart(ctx, pistes, random = Math.random, metres = 420) {
  const STEP = 30, all = [], n = { x: 0, y: 1, z: 0, set(x, y, z) { const l = Math.hypot(x, y, z) || 1; this.x = x / l; this.y = y / l; this.z = z / l; return this; }, normalize() { return this; } }, { map, env } = ctx, key = env?.night || (env?.weather && env.weather !== 'clear') ? null : env?.keyDir ?? env?.sunDir; let top = 0;
  for (const p of pistes) {
    const P = p.points, lit = []; let L = 0, at = 0; for (let i = 1; i < P.length; i++) { const [a, b] = P[i - 1], [c, d] = P[i], l = Math.hypot(c - a, d - b); for (; at <= L + l; at += STEP) { const t = l ? (at - L) / l : 0, x = a + (c - a) * t, z = b + (d - b) * t; if (key) map.normal(x, z, n, 12); lit.push(key ? sunny(ctx, x, map.height(x, z), z) * smoothstep(0.06, 0.26, n.x * key.x + n.y * key.y + n.z * key.z) : 1); } L += l; }
    const W = Math.max(3, Math.min(Math.round(metres / STEP), Math.floor(lit.length * 0.6))), mean = (i, k) => { let s = 0; for (let j = i; j < i + k; j++) s += lit[j] ?? 0; return s / k; };
    for (let i = 1; i + W < lit.length; i++) { const v = 0.5 * mean(i, W) + 0.5 * mean(i, 4); let e = i + W; while (e < lit.length && mean(e, 4) > 0.5) e++; top = Math.max(top, v); all.push({ v, piste: p.id, from: i * STEP, to: Math.min(L, e * STEP) }); }
  }
  if (!all.length) return { piste: pistes[0].id }; const good = all.filter((c) => c.v >= Math.min(0.9, top * 0.85)), some = [...new Set(good.map((c) => c.piste))], id = some[Math.floor(random() * some.length)], mine = good.filter((c) => c.piste === id), { piste, from, to } = mine[Math.floor(random() * mine.length)]; return { piste, from, to };
}
