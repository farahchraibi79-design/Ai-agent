/** Relief of the sea of clouds. Pure function, run in a worker. */
export const N = 256;
/** Tileable cauliflower relief: billowed gradient noise. RGBA8 = height, slope x, slope z, cavity. */
export function billows() {
  const h = new Float32Array(N * N), rnd = (x, y, s) => { const v = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453; return v - Math.floor(v); };
  for (let o = 0, f = 4, a = 1; o < 5; o++, f *= 2, a *= 0.52) {
    const G = new Float32Array(f * f * 2); for (let i = 0; i < f * f; i++) { const t = rnd(i % f, (i / f) | 0, o) * 6.2832; G[i * 2] = Math.cos(t); G[i * 2 + 1] = Math.sin(t); }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = (i / N) * f, y = (j / N) * f, xi = Math.floor(x), yi = Math.floor(y), u = x - xi, v = y - yi, su = u * u * u * (u * (u * 6 - 15) + 10), sv = v * v * v * (v * (v * 6 - 15) + 10);
      const g = (dx, dy) => { const k = (((yi + dy) % f) * f + ((xi + dx) % f)) * 2; return G[k] * (u - dx) + G[k + 1] * (v - dy); };
      const n = (g(0, 0) * (1 - su) + g(1, 0) * su) * (1 - sv) + (g(0, 1) * (1 - su) + g(1, 1) * su) * sv; h[j * N + i] += a * (o ? 1 - Math.min(1, Math.abs(n) * 2.6) : 0.5 + n * 1.4);
    }
  }
  let lo = 1e9, hi = -1e9; for (const v of h) { lo = Math.min(lo, v); hi = Math.max(hi, v); } for (let i = 0; i < h.length; i++) h[i] = (h[i] - lo) / (hi - lo);
  const D = new Uint8Array(N * N * 4), at = (i, j) => h[((j + N) % N) * N + ((i + N) % N)];
  for (let j = 0, k = 0; j < N; j++) for (let i = 0; i < N; i++) { let m = 0; for (const [a, b] of [[5, 0], [-5, 0], [0, 5], [0, -5], [9, 9], [-9, -9], [9, -9], [-9, 9]]) m += at(i + a, j + b) / 8;
    D[k++] = at(i, j) * 255; D[k++] = Math.min(255, Math.max(0, 127.5 + (at(i - 1, j) - at(i + 1, j)) * 900)); D[k++] = Math.min(255, Math.max(0, 127.5 + (at(i, j - 1) - at(i, j + 1)) * 900)); D[k++] = Math.min(255, Math.max(0, 128 + (at(i, j) - m) * 420)); }
  return { D, h };
}
