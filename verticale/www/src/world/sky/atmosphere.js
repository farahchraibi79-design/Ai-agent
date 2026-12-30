/**
 * Physically based clear-sky model, evaluated once at load on the CPU (pure functions, no three, no DOM: testable in Node).
 * Rayleigh + Mie + ozone, transmittance and multiple scattering tables (Hillaire 2020), then a sky-view table, the sun colour
 * after its path through the air, and the few coefficients the aerial perspective shader needs. Kilometres, linear sRGB.
 */
const RG = 6360, RT = 6460, PI = Math.PI;
const RAY = [5.802e-3, 13.558e-3, 33.1e-3], OZO = [0.65e-3, 1.881e-3, 0.085e-3], MIE_S = 3.996e-3, MIE_E = 4.44e-3;
export const H_RAY = 8, H_MIE = 1.2;

/** aerosol: multiplier of the standard Mie content (alpine winter air 0.3..0.6). haze: {b: extinction 1/km at `base` km, h: scale height km, base}. */
export class Atmosphere {
  constructor({ sunElevation, aerosol = 0.4, haze = { b: 0, h: 0.4, base: 1 }, sunIrradiance = [1, 1, 1], albedo = 0.55, g = 0.78, ozone = 1 }) {
    Object.assign(this, { aerosol, haze, albedo, g, ozone, E0: sunIrradiance, sinSun: Math.sin(sunElevation) });
    this.#transmittance(); this.#multiple();
  }
  /** Extinction (rgb) and scattering at altitude h (km). */
  medium(h, o) {
    const r = Math.exp(-h / H_RAY), m = Math.exp(-h / H_MIE) * this.aerosol, z = Math.max(0, 1 - Math.abs(h - 25) / 15) * this.ozone, hz = this.haze.b * Math.exp(-(h - this.haze.base) / this.haze.h);
    const ms = m * MIE_S + hz * 0.95, me = m * MIE_E + hz; o.m = ms;
    for (let i = 0; i < 3; i++) { o.r[i] = RAY[i] * r; o.e[i] = o.r[i] + me + OZO[i] * z; }
    return o;
  }
  #transmittance() {
    const W = 96, H = 48, T = this.T = new Float32Array(W * H * 3), o = { r: [0, 0, 0], e: [0, 0, 0], m: 0 }; this.TW = W; this.TH = H;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const h = ((j / (H - 1)) ** 2) * (RT - RG), x = i / (W - 1), mu = Math.sign(x * 2 - 1) * (x * 2 - 1) ** 2, r = RG + h, tau = [0, 0, 0], k = (j * W + i) * 3; // more entries near the horizon
      if (r * r * (1 - mu * mu) < RG * RG && mu < 0) continue; // below the horizon: black
      const L = -r * mu + Math.sqrt(Math.max(0, r * r * (mu * mu - 1) + RT * RT)), N = 40; let prev = 0;
      for (let s = 1; s <= N; s++) { const t = L * (s / N) ** 2, m = (t + prev) / 2, dt = t - prev; prev = t; this.medium(Math.max(0, Math.sqrt(r * r + m * m + 2 * r * mu * m) - RG), o); for (let c = 0; c < 3; c++) tau[c] += o.e[c] * dt; }
      for (let c = 0; c < 3; c++) T[k + c] = Math.exp(-tau[c]);
    }
  }
  /** Transmittance from altitude h toward a direction of zenith cosine mu. */
  trans(h, mu, out) {
    const W = this.TW, H = this.TH, x = (Math.sign(mu) * Math.sqrt(Math.abs(mu)) + 1) * 0.5 * (W - 1), y = Math.sqrt(Math.max(0, Math.min(1, h / (RT - RG)))) * (H - 1);
    const i = Math.min(W - 2, x | 0), j = Math.min(H - 2, y | 0), a = x - i, b = y - j, k = (j * W + i) * 3, T = this.T;
    for (let c = 0; c < 3; c++) out[c] = (T[k + c] * (1 - a) + T[k + 3 + c] * a) * (1 - b) + (T[k + W * 3 + c] * (1 - a) + T[k + W * 3 + 3 + c] * a) * b;
    return out;
  }
  #multiple() {
    const N = 16, D = 48, S = 16, M = this.M = new Float32Array(N * N * 3), o = { r: [0, 0, 0], e: [0, 0, 0], m: 0 }, ts = [0, 0, 0]; this.MN = N;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const h = 0.01 + (j / (N - 1)) ** 2 * (RT - RG - 0.02), mus = (i / (N - 1)) * 2 - 1, r = RG + h, L2 = [0, 0, 0], F = [0, 0, 0];
      for (let d = 0; d < D; d++) {
        const mu = 1 - (2 * (d + 0.5)) / D, ph = d * 2.399963, sn = Math.sqrt(1 - mu * mu), cs = mu * mus + sn * Math.cos(ph) * Math.sqrt(1 - mus * mus), th = [1, 1, 1];
        const disc = r * r * (mu * mu - 1) + RG * RG, ground = mu < 0 && disc > 0, L = ground ? -r * mu - Math.sqrt(disc) : -r * mu + Math.sqrt(r * r * (mu * mu - 1) + RT * RT);
        for (let s = 0; s < S; s++) {
          const t = L * ((s + 0.5) / S), dt = L / S, q = Math.sqrt(r * r + t * t + 2 * r * mu * t), hh = Math.max(0, q - RG); this.medium(hh, o); this.trans(hh, (r * mus + t * cs) / q, ts);
          for (let c = 0; c < 3; c++) { const e = Math.max(o.e[c], 1e-9), a = Math.exp(-e * dt), sc = o.r[c] + o.m, w = (1 - a) / e; L2[c] += th[c] * sc * ts[c] * w / (4 * PI); F[c] += th[c] * sc * w; th[c] *= a; }
        }
        if (ground) { const q = RG, n = (r * mus + L * cs) / q; this.trans(0, n, ts); for (let c = 0; c < 3; c++) L2[c] += th[c] * ts[c] * Math.max(0, n) * this.albedo / PI; }
      }
      for (let c = 0; c < 3; c++) M[(j * N + i) * 3 + c] = L2[c] / D / (1 - F[c] / D);
    }
  }
  ms(h, mus, out) {
    const N = this.MN, x = (mus * 0.5 + 0.5) * (N - 1), y = Math.sqrt(Math.max(0, Math.min(1, h / (RT - RG)))) * (N - 1), i = Math.min(N - 2, Math.max(0, x | 0)), j = Math.min(N - 2, y | 0), a = x - i, b = y - j, k = (j * N + i) * 3, M = this.M;
    for (let c = 0; c < 3; c++) out[c] = (M[k + c] * (1 - a) + M[k + 3 + c] * a) * (1 - b) + (M[k + N * 3 + c] * (1 - a) + M[k + N * 3 + 3 + c] * a) * b;
    return out;
  }
  /**
   * Radiance seen from altitude h (km) in direction (elevation sine mu, cosine of the angle to the sun cs). out[0..2] = Rayleigh and
   * multiple scattering, out[3..5] = single Mie scattering WITHOUT its phase function (so that the glare stays sharp in the shader).
   */
  sky(h, mu, cs, out, steps = 28, groundKm = 1) {
    const r = RG + h, rg = RG + Math.min(groundKm, h - 0.01), disc = r * r * (mu * mu - 1) + rg * rg, ground = mu < 0 && disc > 0, mus = this.sinSun, E = this.E0;
    const L = ground ? -r * mu - Math.sqrt(disc) : -r * mu + Math.sqrt(r * r * (mu * mu - 1) + RT * RT), o = { r: [0, 0, 0], e: [0, 0, 0], m: 0 }, ts = [0, 0, 0], ps = [0, 0, 0], th = [1, 1, 1], pr = (3 / (16 * PI)) * (1 + cs * cs);
    out.fill(0); let prev = 0;
    for (let s = 1; s <= steps; s++) {
      const t1 = L * (s / steps) ** 2, dt = t1 - prev, t = prev + dt * 0.5, q = Math.sqrt(r * r + t * t + 2 * r * mu * t), hh = Math.max(0, q - RG); prev = t1;
      this.medium(hh, o); this.trans(hh, (r * mus + t * cs) / q, ts); this.ms(hh, (r * mus + t * cs) / q, ps);
      for (let c = 0; c < 3; c++) { const e = Math.max(o.e[c], 1e-9), a = Math.exp(-e * dt), w = (th[c] * (1 - a) / e) * E[c]; out[c] += w * (o.r[c] * ts[c] * pr + (o.r[c] + o.m) * ps[c]); out[3 + c] += w * o.m * ts[c]; th[c] *= a; }
    }
    if (ground) { const n = (r * mus + L * cs) / rg; this.trans(rg - RG, n, ts); this.ms(rg - RG, n, ps); for (let c = 0; c < 3; c++) out[c] += th[c] * E[c] * this.albedo * (ts[c] * Math.max(0, n) / PI + ps[c]); }
    return out;
  }
  /** Direct normal irradiance of the sun at altitude h (km). */
  sun(h) { const t = this.trans(h, this.sinSun, [0, 0, 0]); return t.map((v, c) => v * this.E0[c]); }
}

export const phaseMie = (g, c) => ((1 - g * g) * 3 * (1 + c * c)) / (8 * PI * (2 + g * g) * (1 + g * g - 2 * g * c) ** 1.5);

/**
 * Sky-view table: W columns = azimuth from the sun 0..pi (square-root spacing, dense near the sun), H rows = elevation, dense at the
 * horizon: v = 0.5 + 0.5 sign(e) sqrt(|e| / 90deg). Returns two RGBA float arrays { base, mie } (alpha unused).
 */
export function skyView(atm, h, W = 48, H = 96, groundKm = 1) {
  const base = new Float32Array(W * H * 4), mie = new Float32Array(W * H * 4), o = new Float64Array(6), cosSun = Math.sqrt(1 - atm.sinSun ** 2);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const v = ((j + 0.5) / H) * 2 - 1, el = Math.sign(v) * v * v * (PI / 2), az = ((i + 0.5) / W) ** 2 * PI, mu = Math.sin(el), k = (j * W + i) * 4;
    atm.sky(h, mu, Math.min(1, mu * atm.sinSun + Math.cos(el) * cosSun * Math.cos(az)), o, 28, groundKm);
    for (let c = 0; c < 3; c++) { base[k + c] = o[c]; mie[k + c] = o[3 + c]; } base[k + 3] = mie[k + 3] = 1;
  }
  return { base, mie, W, H };
}

/** Hemispherical means of a radiance function f(dir[3], out[3]): cosine-weighted irradiance/pi of the upper half, and the plain mean radiance. */
export function hemisphere(f, n = 12) {
  const irr = [0, 0, 0], mean = [0, 0, 0], o = [0, 0, 0]; let w = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n * 3; i++) {
    const u = (j + 0.5) / n, y = u, s = Math.sqrt(1 - y * y), a = ((i + 0.5) / (n * 3)) * 2 * PI; f([Math.cos(a) * s, y, Math.sin(a) * s], o); w++;
    for (let c = 0; c < 3; c++) { irr[c] += o[c] * y * 2; mean[c] += o[c]; }
  }
  return { irr: irr.map((v) => v / w), mean: mean.map((v) => v / w) };
}
