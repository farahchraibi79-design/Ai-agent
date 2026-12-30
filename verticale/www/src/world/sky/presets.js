/**
 * Art direction of the 5 times x 3 weathers. Units (docs/ARCHITECTURE.md "Light"): 1.0 = radiance of a white surface facing the clear
 * noon sun, so irradiance of that sun = pi. Everything stays in that scale (night is lifted to fit), `look.exposure` does the rest.
 * az, el: azimuth range and elevation of the sun (degrees) on a mountain that is not in SUNS; tone: elevation that gives the air and the light their colours.
 * fill: gain and saturation of the light of the sky in the shade. look.exposure is the exposure of a picture whose snow has the radiance look.key; the
 * camera makes up for part of the difference, within look.adapt (core/post.js).
 */
const DAY = 3.5; // extraterrestrial irradiance in game units

export const TIMES = {
  morning: { el: 17, az: [104, 146], aerosol: 0.9, air: 1.6, haze: { b: 0.12, h: 0.4, rise: 0.15 }, sun: DAY, fill: [1.15, 0.88], clouds: { file: 'morning', cover: 0.8, light: 0.85, white: [0.415, 0.413, 0.407] }, sea: true,
    wb: 0.8,
    look: { exposure: 1.14, bloom: 0.05, shafts: 0.05, streak: 0.05, grain: 0.011, grade: { saturation: 1.05, contrast: 1.05, shadows: [0.95, 1, 1.035] } } },
  noon: { el: 43, az: [160, 200], aerosol: 0.9, air: 1.3, haze: { b: 0.085, h: 0.6, rise: 0.2 }, sun: DAY, fill: [1.1, 0.82], clouds: { file: 'noon', cover: 1, light: 0.85, warp: 0.5, white: [0.36, 0.365, 0.376] },
    wb: 1.0,
    look: { exposure: 1.09, bloom: 0.045, shafts: 0, streak: 0.05, grain: 0.009, grade: { saturation: 1.05, contrast: 1.05, shadows: [0.95, 1, 1.03] } } },
  afternoon: { el: 25, az: [206, 238], aerosol: 1, air: 1.5, haze: { b: 0.1, h: 0.6, rise: 0.2 }, sun: DAY, fill: [1.15, 0.88], clouds: { file: 'afternoon', cover: 1, light: 0.75, warp: 0.35, white: [1, 1, 1] },
    wb: 0.82,
    look: { exposure: 1.12, bloom: 0.05, shafts: 0.04, streak: 0.05, grain: 0.01, grade: { saturation: 1.05, contrast: 1.05, shadows: [0.95, 1, 1.035] } } },
  sunset: { dim: 0.95, el: 5.4, az: [232, 256], aerosol: 0.75, air: 1.7, haze: { b: 0.06, h: 0.55, rise: 0.2 }, sun: DAY * 1.1, fill: [1.7, 0.82], clouds: { file: 'sunset', cover: 1, light: 1.1, white: [0.441, 0.399, 0.353] },
    wb: 0.5,
    look: { adapt: [0.85, 2.6], exposure: 1.3, veil: 0.7, bloom: 0.07, shafts: 0.1, streak: 0.05, grain: 0.012, grade: { saturation: 0.98, contrast: 1.05, shadows: [0.94, 1, 1.04], highlights: [1.01, 0.98, 0.99] } } },
  night: { dim: 0.085, el: 38, az: [140, 205], aerosol: 0.4, air: 1.6, haze: { b: 0.03, h: 0.35, rise: 0.15 }, sun: 0.3, tint: [0.78, 0.86, 1.0], fill: [1, 0.55], clouds: { file: 'afternoon', cover: 0.7, light: 0.5, warp: 0.35, white: [1, 1, 1], turn: 0.3 }, night: true, flood: 0.88,
    wb: 0.84,
    look: { adapt: [0.75, 1.8], key: 0.48, exposure: 1.4, bloom: 0.085, shafts: 0, streak: 0.05, grain: 0.016, vignette: 0.5, veil: 0.12, grade: { saturation: 0.92, contrast: 1.05, shadows: [0.95, 0.99, 1.07], lift: [0.002, 0.0035, 0.007] } } },
};

/**
 * Where the sun stands on each mountain [azimuth, elevation, tone?]. The runs of a mountain face one way, so one low sun for all of them would leave most of them in
 * the shade: these positions rake across the slopes, and at least about half of every run lies in direct sunlight. Measured by tools/sky/suns.mjs, checked by tests/light.test.mjs.
 */
export const SUNS = {
  chamonix: { morning: [100, 15], noon: [188, 35, 43], afternoon: [203, 31, 23], sunset: [200, 21.5, 7.5] },
  zermatt: { morning: [150, 27, 18], noon: [180, 36, 43], afternoon: [225, 24], sunset: [230, 8, 6] },
  kitzbuhel: { morning: [102, 14], noon: [160, 41, 43], afternoon: [243, 31], sunset: [255, 25, 7.5] },
};
/** { az, el, tone } of the sun; pick(el, [az0, az1]) chooses the azimuth where the table says nothing. */
export function sunAt(id, time, pick) {
  const T = TIMES[time] ?? TIMES.noon, s = SUNS[id]?.[time]; return s ? { az: s[0], el: s[1], tone: s[2] ?? s[1] } : { az: pick(T.el, T.az), el: T.el, tone: T.el };
}

/**
 * Weather on top. visibility (m, 2 % contrast), banks 0..1 how uneven the veil is, swirl its brightness contrast, level = brightness of the veil after exposure (1 = white),
 * low and high = share of it at the horizon and overhead, warm = share of the colour of the sun, glow around the sun, key and ground = radiance of level snow from the soft key and
 * from the whole sky, as shares of the veil. By day the sky is as bright as the snow and gives nearly all of the light: under a white sky the ridges melt away, and what is
 * left of a shadow is a soft dark place under things. By night the floodlights do the rest of the work (`night` replaces the values of the day).
 */
export const WEATHER = {
  clear: { visibility: 60000, snowfall: 0, wind: [2.2, 0, 1.0] },
  snow: { visibility: 900, snowfall: 0.8, wind: [3.4, 0, 1.6], banks: 0.65, swirl: 0.1, level: 0.69, low: 0.96, high: 1.0, key: 0.34, ground: 0.77, warm: 0.12, glow: 0.05, night: { swirl: 0.2, level: 0.56, low: 0.74, high: 1.12, key: 0.85, ground: 0.6, glow: 0.12 }, look: { adapt: [0.9, 1.4], clarity: 0.5, grain: 0.012, bloom: 0.07, shafts: 0, vignette: 0.3, lens: 0 } },
  fog: { visibility: 220, snowfall: 0.06, wind: [1.5, 0, 0.7], banks: 1, swirl: 0.12, level: 0.71, low: 1.0, high: 1.01, key: 0.3, ground: 0.83, warm: 0.2, glow: 0.22, night: { visibility: 260, swirl: 0.26, level: 0.6, low: 0.84, high: 1.12, key: 0.9, ground: 0.6, warm: 0.3, glow: 0.75 }, look: { adapt: [0.9, 1.4], clarity: 0.5, grain: 0.012, bloom: 0.09, shafts: 0, vignette: 0.3, lens: 0 } },
};
/** The same with what changes at night. */
export const weatherAt = (weather, night) => { const w = WEATHER[weather] ?? WEATHER.clear; return night && w.night ? { ...w, ...w.night } : w; };
