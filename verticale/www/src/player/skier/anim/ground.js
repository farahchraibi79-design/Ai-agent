/**
 * What a very good skier does on the snow, as layers over a basic stance: turns, tuck, plough, hockey stop, loss of balance, standing,
 * start, double poling and skating, finish. Each layer moves the targets `t` of channels.js; the springs of the animator make it flesh.
 */
import { clamp, clamp01, lerp, smoothstep, DEG } from '../../../core/math.js';
import { ARM, SKI, CX, CY, CZ, PP, PY, PR, TP, TY, TR, GY, GP, F, D, O, EO, ED, EB, CU, CP, PB, PO, SX, SY, SZ, SW, SR, COUNT, pose, blend, mix } from './channels.js';

const BASE = { com: [0, 0, 0], elbow: [0.62, 0.72, 0.30], shrug: [0, 6] };
/** Basic stance per ski. */
export const STANCE = {
  allmountain: pose({ ...BASE, pelvis: 19, chest: 35, arm: [0.35, 0.26, 0.15], pole: [48, 11] }),
  freeride: pose({ ...BASE, pelvis: 17, chest: 33, arm: [0.35, 0.21, 0.22], elbow: [0.75, 0.62, 0.2], pole: [50, 15] }),
  freestyle: pose({ ...BASE, pelvis: 15, chest: 31, arm: [0.31, 0.30, 0.17], pole: [46, 13] }),
  slalom: pose({ ...BASE, pelvis: 27, chest: 47, arm: [0.42, 0.18, 0.13], elbow: [0.72, 0.68, 0.12], shrug: [2, 12], pole: [58, 10] }),
  geant: pose({ ...BASE, pelvis: 29, chest: 51, arm: [0.42, 0.17, 0.17], elbow: [0.78, 0.62, 0.12], shrug: [2, 12], pole: [66, 12] }),
  descente: pose({ ...BASE, pelvis: 33, chest: 58, arm: [0.40, 0.16, 0.20], elbow: [0.82, 0.58, 0.12], shrug: [2, 12], pole: [76, 14] }),
};
const TUCK = pose({ pelvis: 46, chest: 79, arm: [0.45, 0.02, -0.125], elbow: [0.30, 0.95, 0.02], shrug: [4, 21], pole: [86, 8], com: [0, 0, 0.01] });
const EASY = pose({ pelvis: 11, chest: 21, arm: [0.29, 0.31, 0.13], elbow: [0.6, 0.75, 0.35], pole: [40, 11] });               // gliding slowly
const STAND = pose({ pelvis: 3, chest: 9, arm: [0.26, 0.29, 0.10], elbow: [0.62, 0.72, 0.42], shrug: [0, 2], pole: [2, 9], com: [0, 0.10, -0.01] });   // waiting, hands on the poles
const PLOUGH = pose({ pelvis: 17, chest: 30, arm: [0.36, 0.23, 0.24], elbow: [0.7, 0.65, 0.25], pole: [44, 22], com: [0, 0, 0.01] });
const STOP = pose({ pelvis: 24, chest: 38, arm: [0.38, 0.17, 0.27], elbow: [0.78, 0.55, 0.2], pole: [42, 20] });
const FLAIL = pose({ pelvis: 8, chest: 20, arm: [0.20, 0.00, 0.40], elbow: [0.6, 0.6, 0.3], pole: [70, 45], shrug: [14, 4] });
const BENT = pose({ pelvis: 34, chest: 58, arm: [0.30, 0.34, 0.02], elbow: [0.72, 0.6, 0.35], pole: [6, 10], com: [0, 0.02, 0.0] });            // out of breath, leaning on the poles
// start gate and double poling, by phase
const READY = pose({ pelvis: 35, chest: 57, arm: [0.44, 0.12, 0.13], elbow: [0.66, 0.74, 0.1], shrug: [6, 16], pole: [-14, 4], com: [0, 0, 0.03] });
const REACH = pose({ pelvis: 24, chest: 40, arm: [0.48, 0.02, 0.10], elbow: [0.72, 0.68, 0.1], shrug: [12, 16], pole: [14, 7], com: [0, 0.03, -0.045] });
const DRIVE = pose({ pelvis: 40, chest: 68, arm: [0.17, 0.40, 0.16], elbow: [0.62, 0.35, 0.72], shrug: [0, 6], pole: [58, 9], com: [0, -0.03, 0.02] });
const THROW = pose({ pelvis: 42, chest: 72, arm: [-0.38, 0.34, 0.17], elbow: [0.55, -0.35, 0.75], shrug: [2, -10], pole: [84, 8], com: [0, -0.02, 0.03] });
const SWING = pose({ pelvis: 29, chest: 50, arm: [0.13, 0.47, 0.19], elbow: [0.6, 0.6, 0.5], shrug: [0, 4], pole: [66, 12] });
const CROUCH = pose({ pelvis: 28, chest: 52, arm: [0.02, 0.46, 0.24], elbow: [0.6, 0.35, 0.75], pole: [72, 14], shrug: [0, -4] });
const CYCLE = [REACH, DRIVE, THROW, SWING];

/** Repeatable dice, -0.5..0.5. */
const chance = (i) => { const x = Math.sin(i * 127.1) * 43758.5; return x - Math.floor(x) - 0.5; };
/** Raises an arm: wrist forward, down, outward of the shoulder, elbow out, pole over the hand. */
function raise(t, k, a, f, d, o, w) { if (w <= 0) return; mix(t, a + F, f, w); mix(t, a + D, d, w); mix(t, a + O, o, w); mix(t, a + EO, 0.8, w); mix(t, a + ED, 0.35, w); mix(t, a + EB, -0.1, w); mix(t, a + CU, 24 * DEG, w); mix(t, a + CP, 4 * DEG, w); mix(t, a + PB, -112 * DEG, w); mix(t, a + PO, 18 * DEG, w); k[a + F] = k[a + D] = 1.1; }
const during = (T, a, b, x, y) => smoothstep(a, b, T) * (1 - smoothstep(x, y, T));

export class Ground {
  constructor() { this.ref = new Float64Array(COUNT); }

  /** t: targets, k: stiffness multipliers, S: Sense, s: state, b: Gestures. */
  apply(t, k, S, s, b) {
    const { h, lean, entry, edge, load, facing, speed, race } = S, m = Math.abs(lean), side = lean < 0 ? -1 : 1; blend(t, STANCE[S.ski] ?? STANCE.allmountain, 1);
    const slowly = 1 - smoothstep(2.5, race ? 9 : 7, S.fast); blend(t, EASY, slowly * 0.8);
    // ---- tuck: folds when he gets low, opens a little to carve
    const tuck = smoothstep(0.04, 0.96, s.tuck ?? 0) * (1 - 0.6 * smoothstep(0.35, 0.95, m)) * smoothstep(3, 9, S.fast); blend(t, TUCK, tuck); t[CY] += 0.21 * Math.max(0, (s.tuck ?? 0) - tuck);
    // ---- legs do the work, the back follows a little
    const low = 0.86 - 0.21 * (s.tuck ?? 0) - h; t[TP] += (low > 0 ? 1.0 : 0.55) * low + clamp(load - 1.1, 0, 2.4) * 3.5 * DEG * (1 - tuck); t[PP] += low * 0.42 - smoothstep(0.68, 0.5, h + 0.21 * ((s.tuck ?? 0) - tuck)) * 26 * DEG;

    // ---- turn. Legs lean with the physics; the trunk stays between them and the vertical, more so when the edges are pushed beyond the lean
    const angle = clamp((edge - lean) * side, 0, 0.5) * side; t[TR] = lean * (0.42 + 0.13 * Math.max(0, entry)) - angle * 0.35; t[PR] = lean * 0.66 - angle * 0.1; t[CZ] += -0.028 * Math.max(0, entry) * smoothstep(3, 8, speed) + 0.022 * Math.max(0, -entry);
    const across = smoothstep(0.45, 1.0, S.skid) * smoothstep(1.5, 4, speed), loyal = lerp(S.ski === 'slalom' ? 0.95 : race ? 0.55 : 0.75, 1, across) * (1 - 0.6 * tuck);
    t[TY] = clamp(facing * loyal, -1.15, 1.15) - 0.13 * Math.sin(lean) * (1 - tuck); t[PY] = t[TY] * 0.42 - 0.16 * Math.sin(lean) * (1 - 0.5 * tuck);
    for (let i = 0; i < 2; i++) { // inside hand leads, a little higher; outside hand stays low and wide
      const a = ARM[i], inner = clamp01((i ? 1 : -1) * lean * 1.3), outer = clamp01((i ? -1 : 1) * lean * 1.3), free = 1 - tuck; t[a + F] += (0.055 * inner - 0.05 * outer) * free; t[a + D] += (-0.115 * inner + 0.085 * outer) * free; t[a + O] += (-0.03 * inner + 0.07 * outer) * free; t[a + PB] += (12 * inner - 6 * outer) * DEG * free; t[a + PO] += 9 * outer * DEG * free;
    }
    t[GY] = 0; t[GP] = 0;

    // ---- braking
    const plough = smoothstep(0.02, 0.2, S.wedge); blend(t, PLOUGH, plough * 0.9); const spread = 0.92 * Math.sin(S.wedge) - 0.135; if (spread > 0) for (const g of SKI) t[g + SX] = spread;   // tips a hand apart
    const bumps = (s.surface?.mogul ?? 0) * (1 - plough) * smoothstep(1, 5, speed); if (bumps > 0) for (const g of SKI) t[g + SX] -= 0.055 * bumps;       // feet together in the bumps
    if (across > 0) { blend(t, STOP, across * 0.85); t[TP] += 6 * DEG * across * Math.min(1, speed / 10); }
    if (S.crouch > 0.02) blend(t, CROUCH, smoothstep(0.02, 0.8, S.crouch) * 0.9);
    this.pole(t, k, S, s, b); this.balance(t, k, S, s); this.idle(t, k, S, s, b); this.poling(t, k, S, s, b); if (b.gate) this.block(t, k, S, b.gate); if (S.sinceUp < 2.2) this.shake(t, S);
  }

  /** Pole plant: the hand of the next turn reaches out before the edges change, the wrist swings the tip forward, then the arm rolls over it. */
  pole(t, k, S, s, b) {
    const able = smoothstep(1.8, 3, S.speed) * (1 - smoothstep(16, 19, S.speed)) * (1 - smoothstep(0.2, 0.5, s.tuck ?? 0)) * (1 - smoothstep(0.2, 0.5, s.brake ?? 0)) * (1 - S.crouch), next = S.lean > 0 ? 0 : 1;
    for (let i = 0; i < 2; i++) {
      const a = ARM[i], me = s.pole?.side === (i ? 1 : -1), p = me ? s.pole.phase * 0.55 : 9; let w = me ? 1 - smoothstep(0.02, 0.16, p) : i === next && Math.abs(S.lean) > 0.12 ? smoothstep(0.36, 0.10, S.next) * 0.95 : 0; w *= able * (S.ski === 'geant' ? 0.8 : S.ski === 'descente' ? 0 : 1); b.plant[i] = w; if (w < 0.001 && !me) continue;
      t[a + F] += w * (0.47 - t[a + F]); t[a + D] += w * (0.17 - t[a + D]); t[a + O] += w * (0.17 - t[a + O]); t[a + PB] += w * (-20 * DEG - t[a + PB]); t[a + PO] += w * (6 * DEG - t[a + PO]); k[a + PB] = 1 + 1.1 * w; k[a + F] = k[a + D] = 1 + 0.5 * w;
      if (me) { const after = smoothstep(0.06, 0.2, p) * (1 - smoothstep(0.25, 0.55, p)) * able; t[a + PB] += after * 16 * DEG; t[a + D] += after * 0.03; k[a + PB] = 1.7; }
    }
  }

  /** Close to falling: arms windmill, the trunk swings to catch the feet. */
  balance(t, k, S, s) {
    const w = smoothstep(0.12, 0.75, S.wobble); if (w <= 0) return; blend(t, FLAIL, w * 0.75); const p = S.t * 2 * Math.PI * 1.9, side = Math.sign(S.lean || 1);
    t[TR] += w * (0.16 * Math.sin(p * 0.5) - 0.18 * side * Math.min(1, Math.abs(S.lean) * 2)); t[TP] += w * 0.13 * Math.sin(p * 0.5 + 1.3); t[TY] += w * 0.16 * Math.sin(p * 0.5 + 2.1); t[CX] += w * 0.03 * Math.sin(p * 0.5 + 0.8);
    for (let i = 0; i < 2; i++) { const a = ARM[i], q = p + i * 2.4; t[a + F] += w * 0.24 * Math.cos(q); t[a + D] += w * 0.26 * Math.sin(q); t[a + O] += w * 0.05 * Math.sin(q + 1); t[a + PB] += w * 0.5 * Math.sin(q); for (const c of [F, D, O, PB]) k[a + c] = 1 + 0.5 * w; }
  }

  /** Standing still: weight from one foot to the other, eyes on the valley, a hand to the goggles now and then. */
  idle(t, k, S, s, b) {
    const w = b.standing = S.cut && S.speed < 0.35 ? 1 : smoothstep(0.25, 1.3, S.still) * (1 - b.gateW); b.goggles = 0; if (w <= 0) return; blend(t, STAND, w); const T = S.t, sway = Math.sin(T * 0.62) + 0.5 * Math.sin(T * 0.27 + 1); t[CX] += w * 0.030 * sway; t[PR] += w * 0.035 * sway; t[TR] -= w * 0.018 * sway; t[PY] += w * 0.05 * Math.sin(T * 0.41);
    const n = Math.floor(T / 3.4), u = T / 3.4 - n, e = smoothstep(0, 0.28, u); t[GY] += w * lerp(chance(n), chance(n + 1), e) * 1.5; t[GP] += w * lerp(chance(n + 20), chance(n + 21), e) * 0.22; t[TY] += w * lerp(chance(n), chance(n + 1), smoothstep(0.1, 0.7, u)) * 0.35; k[GY] = k[GP] = 1 - 0.35 * w;
    const c = T % 17 - 9, g = w * smoothstep(0, 0.7, c) * (1 - smoothstep(2.0, 2.7, c)) * smoothstep(1.5, 3, S.still); b.goggles = S.still > 1.5 ? g : 0; if (g > 0) { t[GY] *= 1 - g; t[GP] = lerp(t[GP], 0.10, g); const a = ARM[1]; mix(t, a + EO, 0.85, g); mix(t, a + ED, 0.6, g); mix(t, a + PB, -25 * DEG, g); mix(t, a + PO, 14 * DEG, g); }
  }

  /** Start gate, start push, double poling and skating. */
  poling(t, k, S, s, b) {
    const ready = b.gateW; if (ready > 0) { blend(t, READY, ready); const sink = clamp01((s.flex - 0.3) / 0.3) * ready; t[CZ] += 0.05 * sink; t[TP] += 5 * DEG * sink; t[GP] += 0.05; t[TY] += 0.05 * Math.sin(S.t * 0.9) * ready * (1 - sink); t[CX] += 0.012 * Math.sin(S.t * 1.7) * ready * (1 - sink); }
    const p = b.pushPhase; let w = b.pushW; if (w <= 0.001) return; const q = ((p + 0.07) % 1) * 4, i = Math.floor(q), u = smoothstep(0, 1, q - i), A = CYCLE[i & 3], B = CYCLE[(i + 1) & 3], r = this.ref; w *= 1 - (s.tuck ?? 0) * smoothstep(6, 8, S.fast); r.set(t); blend(r, A, 1); blend(r, B, u); for (let c = 0; c < SKI[0]; c++) mix(t, c, r[c], w);
    for (const a of ARM) for (const c of [F, D, O, PB]) k[a + c] = 1 + 0.7 * w; for (const c of [TP, PP, CY, CZ]) k[c] = 1 + 0.4 * w;
    // skating: one leg pushes out and back on its inside edge while the other glides, then it swings home above the snow
    const a = w * smoothstep(1.4, 3.2, S.fast) * (1 - smoothstep(6.6, 7.6, S.fast)) * (S.race ? 1 : 0.6); if (a <= 0) return; const leg = b.pushCycle & 1, g = SKI[leg], o = SKI[1 - leg], drive = Math.sin(clamp01(p / 0.55) * Math.PI) * (p < 0.55 ? 1 : 0), back = p > 0.45 ? Math.sin(clamp01((p - 0.45) / 0.5) * Math.PI) : 0, out = smoothstep(0, 0.5, p) * (1 - smoothstep(0.55, 0.95, p)), dir = leg ? 1 : -1;
    t[g + SW] += a * (11 * DEG * smoothstep(-0.1, 0.12, p) * (1 - smoothstep(0.6, 0.95, p))); t[g + SX] += a * 0.17 * out; t[g + SZ] += a * 0.13 * out; t[g + SR] -= a * 13 * DEG * drive; t[g + SY] += a * 0.07 * back; t[o + SW] += a * 4 * DEG; t[CX] -= a * dir * 0.055 * out; t[PR] -= a * dir * 0.05 * out; t[PY] += a * dir * 0.10 * out;
  }

  /** Slalom: the outside hand knocks the pole away in front of the chest. Giant: the inside shoulder brushes the panel, arm folded. */
  block(t, k, S, g) {
    const w = g.w, i = g.arm, a = ARM[i]; if (g.slalom) { mix(t, a + EO, 0.75, w); mix(t, a + ED, 0.45, w); mix(t, a + CU, 10 * DEG, w); mix(t, a + CP, 22 * DEG, w); t[TY] += (i ? -1 : 1) * 0.16 * w; mix(t, a + PB, 80 * DEG, w * 0.7); mix(t, a + PO, 26 * DEG, w * 0.7); k[a + F] = k[a + D] = k[a + O] = 1 + 0.9 * w; }
    else { mix(t, a + F, 0.34, w); mix(t, a + D, 0.05, w); mix(t, a + O, -0.10, w); mix(t, a + EO, 0.55, w); mix(t, a + ED, 0.8, w); mix(t, a + CU, 9 * DEG, w); mix(t, a + PB, 84 * DEG, w); t[TR] += (i ? 1 : -1) * 0.07 * w; k[a + F] = k[a + D] = k[a + O] = 1 + 0.3 * w; }
  }

  /** Back on his feet: shakes the snow off. */
  shake(t, S) { const u = S.sinceUp - 0.75, w = smoothstep(0, 0.2, u) * (1 - smoothstep(0.7, 1.3, u)) * (1 - smoothstep(4, 9, S.speed)); if (w <= 0) return; const p = Math.sin(u * 2 * Math.PI * 2.7); t[GY] += 0.42 * p * w; t[TY] += 0.13 * Math.sin(u * 17 - 0.9) * w; t[GP] -= 0.12 * w; for (let i = 0; i < 2; i++) t[ARM[i] + O] += 0.05 * w * (1 + p); }

  /** The clock is over: what he does with his arms while he comes to a stop. p: { t, kind }. A cheer is a fist in the air without stopping. */
  celebrate(t, k, S, p) {
    const T = p.t, L = ARM[0], R = ARM[1]; if (p.kind === 'cheer') { const w = during(T, 0.05, 0.3, 1.2, 1.7); raise(t, k, R, 0.24, -0.20 + 0.13 * Math.max(0, Math.sin(T * 13)), 0.10, w); return; }
    blend(t, EASY, 0.6 * during(T, 0.5, 1, 4.6, 5.6));
    if (p.kind === 'gold' || p.kind === 'record') { // one fist, then both arms
      const one = during(T, 0.6, 1.1, 2.7, 3.2), pump = Math.max(0, Math.sin((T - 1.15) * 2 * Math.PI * 1.9)) * during(T, 1.1, 1.3, 2.5, 2.8), both = during(T, 2.7, 3.2, 4.5, 5.1); raise(t, k, R, 0.13 + 0.05 * pump, -0.47 + 0.20 * pump, 0.12, one); mix(t, L + D, 0.36, one * 0.8); raise(t, k, R, 0.06, -0.42, 0.24, both); raise(t, k, L, 0.06, -0.42, 0.24, both);
      t[TP] -= (12 * one + 17 * both) * DEG; t[TR] -= 0.05 * one; t[PP] -= 5 * DEG * both; t[GP] += 0.16 * one + 0.26 * both; t[CY] += 0.03 * both;
    } else { // a clenched fist, a wave
      const w = during(T, 0.6, 1.0, 2.6, 3.1), jerk = Math.max(0, Math.sin((T - 1) * 2 * Math.PI * 1.7)) * during(T, 1, 1.2, 2.3, 2.6); mix(t, R + F, 0.24 - 0.07 * jerk, w); mix(t, R + D, 0.02 + 0.17 * jerk, w); mix(t, R + O, 0.05, w); mix(t, R + EO, 0.7, w); mix(t, R + PB, 60 * DEG, w); t[GP] -= 0.12 * w * jerk; raise(t, k, L, 0.20, -0.36, 0.16 + 0.05 * Math.sin(T * 11), during(T, 3.0, 3.5, 4.6, 5.0));
    }
    const tired = during(T, 5.0, 5.9, 10, 12) * smoothstep(2.0, 0.6, S.speed); blend(t, BENT, tired); t[GP] -= 0.25 * tired;
  }
}
