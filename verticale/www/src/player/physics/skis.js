/**
 * Ski models and the geometry of a carved turn.
 * radius  sidecut radius, m            length  ski length, m          waist   width under foot, mm (looks only)
 * roll    fastest edge-to-edge body roll, rad/s    lean    deepest inclination, rad    hold    extra edge hold on hard snow, rad
 * glide   base friction multiplier     float   0..1 flotation in deep snow
 * drag    m2, how the skier stands to the wind on these skis when he is not in a tuck (a racer never stands up)
 * damp    0..1 stability at speed (chatter, forgiveness on rough snow) pivot  how freely the ski is steered flat, rad/s
 * pop     take-off impulse multiplier  spin    swing-weight multiplier of air rotation         twin  can land backwards
 */
import { DEG, clamp } from '../../core/math.js';

export const SKIS = {
  slalom:      { id: 'slalom', name: 'Slalom', radius: 13, length: 1.65, waist: 67, roll: 7.8, lean: 70 * DEG, hold: 4 * DEG, glide: 1.06, float: 0.05, damp: 0.45, drag: 0.48, pivot: 5.4, pop: 1.05, spin: 1.05, twin: false },
  geant:       { id: 'geant', name: 'Géant', radius: 30, length: 1.93, waist: 65, roll: 4.8, lean: 70 * DEG, hold: 4.5 * DEG, glide: 0.95, float: 0.08, damp: 0.75, drag: 0.40, pivot: 3.6, pop: 0.9, spin: 0.8, twin: false },
  descente:    { id: 'descente', name: 'Descente', radius: 50, length: 2.18, waist: 69, roll: 3.7, lean: 65 * DEG, hold: 4 * DEG, glide: 0.86, float: 0.12, damp: 1, drag: 0.50, pivot: 2.8, pop: 0.8, spin: 0.65, twin: false },
  allmountain: { id: 'allmountain', name: 'All-mountain', radius: 17, length: 1.77, waist: 82, roll: 4.9, lean: 58 * DEG, hold: 2 * DEG, glide: 1.02, float: 0.4, damp: 0.6, drag: 0.60, pivot: 4.8, pop: 1, spin: 1, twin: false },
  freeride:    { id: 'freeride', name: 'Freeride', radius: 22, length: 1.86, waist: 108, roll: 4.1, lean: 54 * DEG, hold: 0, glide: 1.08, float: 1, damp: 0.7, drag: 0.62, pivot: 4.2, pop: 1, spin: 0.9, twin: false },
  freestyle:   { id: 'freestyle', name: 'Freestyle', radius: 18, length: 1.75, waist: 88, roll: 4.9, lean: 55 * DEG, hold: 0, glide: 1.04, float: 0.45, damp: 0.5, drag: 0.60, pivot: 5.0, pop: 1.18, spin: 1.12, twin: true },
};
/** steer (-1..1) -> share |steer|^STEER_EXP of the tightest available curvature. The autopilot inverts it. */
export const STEER_EXP = 1.2;
/** How fast a thumb or a key becomes a muscle command, 1/s: quick, never a step. The autopilot counts with it. */
export const steerRate = (ski, assist) => ((32 - 8 * assist) * ski.roll) / 4.9;
/** The body rolls from one turn to the next: `max` rad/s and natural frequency `w` rad/s of physics.js #lean. A little quicker with help. */
export const rollRate = (ski, assist) => ski.roll * (1 + 0.14 * assist), rollFreq = (ski, assist) => 9.2 * Math.sqrt(ski.roll / 5.2) * (1 + 0.16 * assist);
/** Physics ski for a course discipline (map.json) or for free skiing. */
export const skiForDiscipline = (d) => ({ sl: 'slalom', gs: 'geant', dh: 'descente', park: 'freestyle', free: 'allmountain' })[d] ?? 'allmountain';

const BITE = 22 * DEG, U0 = 1 / Math.cos(BITE);   // below ~22 deg of edge the ski is not fully bent into its arc
/** Curvature (1/m) carved by a ski tipped `edge` radians (>= 0): R = Rsc cos(edge) once the ski is fully engaged. */
export const carveCurvature = (radius, edge) => (edge < BITE ? U0 * (edge / BITE) : 1 / Math.cos(edge)) / radius;
/** Inverse: edge angle that carves curvature k, up to `max`. */
export const carveEdge = (radius, k, max) => { const u = k * radius; return u < U0 ? (u / U0) * BITE : Math.min(max, Math.acos(clamp(1 / u, 0, 1))); };
