/**
 * Exposure-referred linear light -> display, baked in a 32^3 table: filmic curve + colour grade in one texture fetch.
 * Curve: slight channel cross-talk (so that saturated lights roll off to white instead of a clipped hue), then a toe / long straight part / short shoulder
 * per channel: snow facing the sun lands at 230..245 of 255 with its texture, only glints and the sun itself burn out.
 * Input of the table: s = log2(64 x + 1) / 10, x = 0..16.
 */
export const LUT_SIZE = 32;
const clamp01 = (v) => Math.min(1, Math.max(0, v)), ss = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/** Toe / linear / shoulder (Uchimura). P display peak, a slope, m start of the straight part, l its length, c toe power. */
export function curve(x, { P = 1.02, a = 1.03, m = 0.18, l = 0.6, c = 1.28, b = 0 } = {}) {
  const l0 = ((P - m) * l) / a, S0 = m + l0, S1 = m + a * l0, C2 = (a * P) / (P - S1), w0 = 1 - ss(0, m, x), w2 = x < m + l0 ? 0 : 1, w1 = 1 - w0 - w2;
  return (m * (x / m) ** c + b) * w0 + (m + a * (x - m)) * w1 + (P - (P - S1) * Math.exp(-(C2 * (x - S0)) / P)) * w2;
}
const encode = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/** grade: { wb [rgb gain], mix (cross-talk), curve, contrast, saturation, deep (share of it lost in the darkest tones), cool (share of it lost by weak blues), shadows [rgb gain], highlights [rgb gain], lift [rgb] } -> display-encoded rgb of a linear rgb. */
export function gradePixel(rgb, g) {
  const wb = g.wb; if (wb) rgb = rgb.map((v, i) => v * wb[i]); const k = g.mix ?? 0.05, sum = rgb[0] + rgb[1] + rgb[2]; let c = rgb.map((v) => v * (1 - 3 * k) + sum * k);
  c = c.map((v) => curve(Math.max(0, v), g.curve)); const un = 0.8; // undo part of the cross-talk after the curve: keeps mid-tone saturation
  let s2 = c[0] + c[1] + c[2]; c = c.map((v) => (v - s2 * k * un) / (1 - 3 * k * un));
  let Y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; const sat = (g.saturation ?? 1) * (1 - 0.25 * ss(0.75, 1, Y)) * (1 - (g.deep ?? 0.22) * (1 - ss(0.01, 0.16, Y)));      // dark forests under a blue sky are not navy
  const top = Math.max(...c), blue = top > 1e-6 && c[2] > c[0] ? 1 - Math.min(...c) / top : 0, cool = 1 - (g.cool ?? 0.38) * clamp01(blue * 5) * (1 - ss(0.45, 0.82, blue)); // snow in the shade is a little blue, not slate: weak blues lose a third of their colour, those of the sky and of cloth none
  c = c.map((v) => Y + (v - Y) * sat * cool);
  const hi = ss(0.12, 0.75, Y), sh = g.shadows ?? [1, 1, 1], hl = g.highlights ?? [1, 1, 1], lift = g.lift ?? [0, 0, 0];
  c = c.map((v, i) => clamp01(v * (sh[i] * (1 - hi) + hl[i] * hi) + lift[i] * (1 - v)));
  c = c.map(encode); const ct = g.contrast ?? 1; return c.map((v) => { const p = 0.5; const d = v < p ? p * (v / p) ** ct : 1 - (1 - p) * ((1 - v) / (1 - p)) ** ct; return clamp01(d); });
}

/** RGBA bytes of the table. */
export function gradeTable(grade) {
  const N = LUT_SIZE, D = new Uint8Array(N * N * N * 4), x = Array.from({ length: N }, (_, i) => (2 ** ((i / (N - 1)) * 10) - 1) / 64), rgb = [0, 0, 0];
  for (let b = 0, k = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++) { rgb[0] = x[r]; rgb[1] = x[g]; rgb[2] = x[b]; const o = gradePixel(rgb, grade); D[k++] = o[0] * 255 + 0.5; D[k++] = o[1] * 255 + 0.5; D[k++] = o[2] * 255 + 0.5; D[k++] = 255; }
  return D;
}
