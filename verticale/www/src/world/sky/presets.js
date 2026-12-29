/**
 * Art direction of the 5 times x 3 weathers. Units (docs/ARCHITECTURE.md "Light"): 1.0 = radiance of a white surface facing the clear
 * noon sun, so irradiance of that sun = pi. Everything stays in that scale (night is lifted to fit), `look.exposure` does the rest.
 * az: plausible sun azimuth range (degrees), the best one for the slopes of the mountain is chosen in sky.js.
 */
const DAY = 3.5; // extraterrestrial irradiance in game units

export const TIMES = {
  morning: { el: 17, az: [104, 146], aerosol: 0.65, air: 2.0, haze: { b: 0.1, h: 0.4, rise: 0.15 }, sun: DAY, clouds: { file: 'morning', cover: 0.8, light: 0.85, white: [0.415, 0.413, 0.407] }, sea: true,
    wb: 0.55,
    look: { exposure: 1.12, bloom: 0.05, shafts: 0.05, streak: 0.05, grain: 0.011, grade: { saturation: 1.12, contrast: 1.05, shadows: [0.95, 0.99, 1.07] } } },
  noon: { el: 43, az: [160, 200], aerosol: 0.55, air: 1.6, haze: { b: 0.075, h: 0.6, rise: 0.2 }, sun: DAY, clouds: { file: 'noon', cover: 1, light: 0.85, warp: 0.5, white: [0.36, 0.365, 0.376] },
    wb: 0.8,
    look: { exposure: 0.95, bloom: 0.045, shafts: 0, streak: 0.05, grain: 0.009, grade: { saturation: 1.12, contrast: 1.07, shadows: [0.96, 0.99, 1.05] } } },
  afternoon: { el: 25, az: [206, 238], aerosol: 0.6, air: 1.9, haze: { b: 0.09, h: 0.6, rise: 0.2 }, sun: DAY, clouds: { file: 'afternoon', cover: 1, light: 0.75, warp: 0.35, white: [1, 1, 1] },
    wb: 0.6,
    look: { exposure: 1.08, bloom: 0.05, shafts: 0.04, streak: 0.05, grain: 0.01, grade: { saturation: 1.12, contrast: 1.06, shadows: [0.95, 0.99, 1.06] } } },
  sunset: { dim: 0.84, el: 5.4, az: [232, 256], aerosol: 0.75, air: 1.7, haze: { b: 0.06, h: 0.55, rise: 0.2 }, sun: DAY * 1.1, clouds: { file: 'sunset', cover: 1, light: 1.1, white: [0.441, 0.399, 0.353] },
    wb: 0.3,
    look: { adapt: [0.85, 1.9], exposure: 1.9, bloom: 0.07, shafts: 0.1, streak: 0.05, grain: 0.012, grade: { saturation: 0.96, contrast: 1.05, shadows: [0.91, 0.99, 1.06], highlights: [1.01, 0.985, 0.99] } } },
  night: { dim: 0.085, el: 38, az: [140, 205], aerosol: 0.4, air: 1.6, haze: { b: 0.03, h: 0.35, rise: 0.15 }, sun: 0.3, tint: [0.62, 0.8, 1.25], clouds: { file: 'afternoon', cover: 0.7, light: 0.5, warp: 0.35, white: [1, 1, 1], turn: 0.3 }, night: true, flood: 0.88,
    wb: 0.0,
    look: { adapt: [0.8, 1.2], key: 0.15, exposure: 1.4, bloom: 0.085, shafts: 0, streak: 0.05, grain: 0.016, vignette: 0.5, veil: 0.12, grade: { saturation: 1.05, contrast: 1.03, shadows: [0.92, 0.98, 1.1], lift: [0.002, 0.004, 0.009] } } },
};

/**
 * Weather on top. visibility (m, 2 % contrast), banks 0..1 how uneven the veil is, swirl its brightness contrast, level = brightness of the veil
 * after exposure (1 = white), key and ground = share of the soft key and of the ambient, warm = share of the colour of the sun, glow around the sun.
 */
export const WEATHER = {
  clear: { visibility: 60000, snowfall: 0, wind: [2.2, 0, 1.0] },
  snow: { visibility: 860, snowfall: 0.8, wind: [3.4, 0, 1.6], banks: 0.4, swirl: 0.1, level: 0.62, key: 0.42, ground: 0.92, warm: 0.12, glow: 0.12, look: { grain: 0.012, bloom: 0.09, shafts: 0, vignette: 0.25, lens: 0 } },
  fog: { visibility: 170, snowfall: 0.06, wind: [1.5, 0, 0.7], banks: 0.9, swirl: 0.26, level: 0.64, key: 0.6, ground: 0.94, warm: 0.3, glow: 0.75, look: { grain: 0.012, bloom: 0.12, shafts: 0, vignette: 0.25, lens: 0 } },
};
