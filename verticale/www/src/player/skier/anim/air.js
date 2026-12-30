/** In the air: the pop, a quiet compact flight, spins led by the shoulders, tucked flips, five grabs that really hold the ski, legs reaching for the landing. */
import { clamp, clamp01, lerp, smoothstep, DEG } from '../../../core/math.js';
import { ARM, SKI, CZ, PP, PY, PR, TP, TY, TR, F, D, O, EO, PB, PO, SP, SY, pose, blend, mix } from './channels.js';

const FLIGHT = pose({ com: [0, 0, 0], pelvis: [24, 0, 0], chest: [43, 0, 0], arm: [0.31, 0.15, 0.33], elbow: [0.72, 0.62, 0.22], shrug: [6, 6], pole: [64, 24] });
const POP = pose({ pelvis: [10, 0, 0], chest: [22, 0, 0], arm: [0.42, -0.02, 0.24], elbow: [0.75, 0.6, 0.1], shrug: [14, 10], pole: [48, 18] });
const BALL = pose({ pelvis: [40, 0, 0], chest: [80, 0, 0], arm: [0.36, 0.33, 0.03], elbow: [0.7, 0.6, 0.2], shrug: [6, 18], pole: [80, 10] });
const LAYBACK = pose({ pelvis: [-4, 0, 0], chest: [-6, 0, 0], arm: [0.20, -0.36, 0.20], elbow: [0.75, 0.4, -0.1], shrug: [22, 6], pole: [30, 20] });
const REACHING = pose({ pelvis: [22, 0, 0], chest: [38, 0, 0], arm: [0.38, 0.15, 0.31], elbow: [0.75, 0.6, 0.2], shrug: [5, 8], pole: [56, 24] });

/**
 * hand: which one, ski: which one it holds, at: point of the ski (m, outward of its middle, towards the tail) ; legs [left, right]: hip flexion, spread, turn out, knee, ankle in degrees;
 * the skis follow the legs, the hand follows the ski.
 */
export const GRABS = {
  safety: { hand: 1, ski: 1, at: [0.050, 0.02], legs: [[92, 4, -4, 106, 20], [118, 19, -17, 121, 24]], body: pose({ pelvis: [27, -8, 7], chest: [77, 8, 30] }), arm: [0.10, -0.16, 0.42], pole: [96, 40] },
  mute: { hand: 0, ski: 1, at: [0.048, -0.30], legs: [[96, 2, -4, 112, 24], [122, 0, 3, 107, 38]], body: pose({ pelvis: [24, 14, 7], chest: [87, 42, 6] }), arm: [-0.08, -0.12, 0.44], pole: [104, 34] },
  japan: { hand: 1, ski: 1, at: [0.050, -0.10], legs: [[60, 2, -6, 116, 24], [82, 13, -28, 134, 36]], body: pose({ pelvis: [6, 9, 3], chest: [61, 31, 33] }), arm: [0.18, -0.34, 0.34], pole: [88, 40] },
  nose: { hand: 1, ski: 1, at: [0.046, -0.62], legs: [[82, 4, -4, 104, 22], [122, -1, -5, 54, 40]], body: pose({ pelvis: [45, 6, 3], chest: [88, -13, 8] }), arm: [-0.10, -0.14, 0.42], pole: [104, 36] },
  tail: { hand: 1, ski: 1, at: [0.046, 0.52], legs: [[66, 3, -4, 88, 20], [44, 15, -15, 134, 10]], body: pose({ pelvis: [19, 11, 13], chest: [42, 35, 24] }), arm: [0.30, -0.22, 0.32], pole: [86, 34] },
};

export class Air {
  constructor() { this.grab = null; this.grabW = 0; }
  apply(t, k, S, s, b) {
    const w = b.airW, T = S.sinceAir, spin = Math.abs(S.yawRate), dir = S.yawRate < 0 ? -1 : 1, flip = S.flipRate, turning = smoothstep(1.6, 5, spin), rolling = smoothstep(1.4, 4, Math.abs(flip)), soon = smoothstep(0.46, 0.12, S.landIn), open = 1 - soon;
    if (w <= 0) return; const tr = t[TR], pr = t[PR]; blend(t, FLIGHT, w); t[TR] = lerp(tr, 0, w); t[PR] = lerp(pr, 0, w); t[TY] = lerp(t[TY], 0, w); t[PY] = lerp(t[PY], 0, w); t[TP] += w * (0.86 - S.h) * 0.9;
    const pop = w * (1 - smoothstep(0.10, 0.34, T)) * (S.popped ? 1 : 0.35); blend(t, POP, pop); for (const a of ARM) { k[a + D] = k[a + F] = 1 + 0.5 * pop; } k[TP] = k[PP] = 1 + 0.4 * pop;
    // arms work like a tightrope walker's
    for (let i = 0; i < 2; i++) { const a = ARM[i], m = i ? 1 : -1, q = S.t * 7.1 + i * 2.2; t[a + D] += w * open * (0.045 * Math.sin(q) + clamp(m * (s.air?.roll ?? 0), -0.3, 0.3) * 0.5); t[a + F] += w * open * 0.05 * Math.cos(q * 0.8); t[a + O] += w * 0.03 * Math.sin(q * 0.6); }
    // spin: shoulders go first, the far arm wraps, the near elbow pulls back
    const wind = w * turning * open; if (wind > 0) { const far = ARM[dir > 0 ? 0 : 1], near = ARM[dir > 0 ? 1 : 0]; t[TY] += dir * lerp(0.42, 0.2, smoothstep(0.1, 0.7, T)) * wind; t[PY] += dir * 0.10 * wind; mix(t, far + F, 0.30, wind); mix(t, far + D, 0.20, wind); mix(t, far + O, -0.13, wind); mix(t, far + EO, 0.75, wind); mix(t, near + F, 0.04, wind); mix(t, near + D, 0.27, wind); mix(t, near + O, 0.07, wind); mix(t, near + EO, 0.3, wind); t[TR] += dir * 0.10 * wind; }
    // flips: throw, ball, open
    const ball = w * rolling * open; if (ball > 0) { const start = flip > 0 ? 1 - smoothstep(0.12, 0.38, T) : 0; blend(t, BALL, ball * (1 - start)); blend(t, LAYBACK, ball * start); for (const g of SKI) t[g + SY] += 0.26 * ball * (1 - start); }
    // reaching for the snow
    const down = w * soon * smoothstep(0.12, 0.3, T); blend(t, REACHING, down * 0.9); t[CZ] += 0.03 * down; if (spin > 1) t[TY] -= dir * 0.18 * down * turning;
    for (const g of SKI) { t[g + SP] += w * (5 * DEG * open - 1.5 * DEG * soon); t[g + SY] += w * open * 0.06 * smoothstep(0.15, 0.4, T); }
    this.hold(t, k, S, s, b, w);
  }
  /** Grabs. The hand leaves for the ski at once and gives it back before the landing. */
  hold(t, k, S, s, b, w) {
    const g = GRABS[s.grab] ?? null; if (g && s.grab !== this.name && this.grabW < 0.35) { this.name = s.grab; } const on = g && s.grab === this.name ? 1 : 0; this.grabW = S.cut ? on : clamp01(this.grabW + (on ? 1 : -1) * S.dt * (on ? 4.2 : 5)); if (!this.name) return; const e = (b.grabW = smoothstep(0, 1, this.grabW) * w); if (e <= 0) { if (!on) this.name = null; return; } const G = (b.grab = GRABS[this.name]);
    blend(t, G.body, e); const o = ARM[1 - G.hand]; mix(t, o + F, G.arm[0], e); mix(t, o + D, G.arm[1], e); mix(t, o + O, G.arm[2], e); mix(t, o + PB, G.pole[0] * DEG, e); mix(t, o + PO, G.pole[1] * DEG, e); t[o + D] += 0.03 * e * Math.sin(S.t * 6); for (const c of [TP, PP, TR, TY]) k[c] = 1 + 0.3 * e;
  }
}
