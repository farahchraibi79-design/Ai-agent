/**
 * The body as a list of numbers. Angles in rad, lengths in m, all in the frame of the body (Sense): + = forward bend, to the right, leaning right.
 *   cx cy cz   centre of mass, right / up / back of where the physics has it     gy gp    eyes, extra yaw (+ right) and pitch (+ up)
 *   pp py pr   pelvis pitch, yaw, roll                                           tp ty tr chest pitch, yaw, roll (absolute, not relative to the pelvis)
 *   per arm    f d o   wrist forward, down, outward of its shoulder              eo ed eb direction of the elbow: out, down, back
 *              cu cp   collar bone up, forward                                   pb po    pole: angle from straight down towards the back, and outwards
 *   per ski    sx sy sz sp sw sr   offset outward, up, back; tip up, toe out, edge out (visual only: skating, plough, air)
 */
import { DEG } from '../../../core/math.js';

let n = 0; const id = () => n++;
export const CX = id(), CY = id(), CZ = id(), PP = id(), PY = id(), PR = id(), TP = id(), TY = id(), TR = id(), GY = id(), GP = id();
/** First channel of an arm (0 left, 1 right) and of a ski, then offsets. */
export const ARM = [n, n + 10], F = 0, D = 1, O = 2, EO = 3, ED = 4, EB = 5, CU = 6, CP = 7, PB = 8, PO = 9; n += 20;
export const SKI = [n, n + 6], SX = 0, SY = 1, SZ = 2, SP = 3, SW = 4, SR = 5; n += 12;
export const COUNT = n;

/** Stiffness of every channel, rad/s: a trunk is slower than a hand. */
export const RATE = new Float64Array(COUNT).fill(10); for (const c of [PP, PR]) RATE[c] = 13; RATE[PY] = 12; for (const c of [TP, TR]) RATE[c] = 10; RATE[TY] = 8.5; RATE[GY] = RATE[GP] = 7;
for (const a of ARM) { for (const c of [F, D, O]) RATE[a + c] = 11.5; for (const c of [EO, ED, EB]) RATE[a + c] = 9; RATE[a + PB] = RATE[a + PO] = 10; } for (const s of SKI) for (let c = 0; c < 6; c++) RATE[s + c] = 13;

/**
 * Compiles { pelvis: [pitch, yaw, roll]° or just the pitch, chest: the same, com: [x, y, z], arm: [f, d, o], elbow: [out, down, back], pole: [back°, out°], shrug: [up°, forward°], arms: {L: {...}, R: {...}} }
 * into a list of (channel, value). Whatever is not named keeps what the layers below want.
 */
export function pose(o) {
  const at = [], to = [], put = (c, v) => { at.push(c); to.push(v); }; if (o.com) o.com.forEach((v, i) => put(CX + i, v)); for (const [v, c] of [[o.pelvis, PP], [o.chest, TP]]) if (v !== undefined) [v].flat().forEach((x, i) => put(c + i, x * DEG));
  for (const i of [0, 1]) { const p = { ...o, ...o.arms?.[i ? 'R' : 'L'] }, a = ARM[i]; if (p.arm) p.arm.forEach((v, k) => put(a + F + k, v)); if (p.elbow) p.elbow.forEach((v, k) => put(a + EO + k, v)); if (p.shrug) { put(a + CU, p.shrug[0] * DEG); put(a + CP, p.shrug[1] * DEG); } if (p.pole) { put(a + PB, p.pole[0] * DEG); put(a + PO, p.pole[1] * DEG); } }
  return { at: Int32Array.from(at), to: Float64Array.from(to) };
}
/** Blends the targets `t` towards a pose. */
export function blend(t, p, w) { if (w <= 0.0005) return; if (w > 1) w = 1; const { at, to } = p; for (let i = 0; i < at.length; i++) t[at[i]] += (to[i] - t[at[i]]) * w; }
export const mix = (t, c, v, w) => { if (w > 0) t[c] += (v - t[c]) * (w > 1 ? 1 : w); };
