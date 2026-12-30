/**
 * Skis by itself: races a course on a racing line, free-skis a piste with linked turns, throws tricks in the park. Demo mode, rivals, medals, tests.
 *   createAutopilot(getState, course, piste, { skill 0..1, map, style: 'race'|'free'|'park', seed }) -> pilot(dt, input), called once per physics step
 * `map` defaults to the mountain of the skier; it is used to read slopes, jumps and kickers. Deterministic for a given seed.
 * pilot.path (see physics/line.js), pilot.progress 0..1, pilot.finished.
 */
import { clamp, clamp01, damp, lerp, noise2, smoothstep, wrapAngle } from '../core/math.js';
import { STEER_EXP, rollFreq, rollRate, steerRate } from './physics/skis.js';
import { RACE, freeLine, mapOf, parkLine, racingLine } from './physics/line.js';

const G = 9.81;
const TRICKS = [{ spin: 1 }, { spin: -1 }, { flip: 1 }, { spin: 1, grab: 'mute' }, { flip: -1 }, { spin: -1, grab: 'tail' }, { grab: 'safety' }];

const STEPS = 10, model = { x: 0, z: 0, tx: 0, tz: 0 };
/**
 * Reduced skier (roll dynamics, balance, feet swinging under the body, see physics.js) holding its steering for STEPS * m.h seconds:
 * where will the feet be, and going where? Reads and writes `model`.
 */
function predict(m) {
  const { roll, w, gn, v, cap, h } = m; let f = m.lean, fv = m.leanV, st = m.st, x = m.x, z = m.z, tx = m.tx, tz = m.tz, up = m.up;
  for (let k = 0; k < STEPS; k++) {
    st += (m.u - st) * Math.min(1, m.quick * h); const gP = -G * (tz * m.nx - tx * m.nz), goal = Math.atan2(clamp(st * cap * v * v - gP, -28, 28), gn);
    const acc = clamp(w * w * (goal - f) - 1.72 * w * fv, -roll * 6.5, roll * 6.5); fv = clamp(fv + acc * h, -roll, roll); f = clamp(f + fv * h, -1.25, 1.25); up += (1 - up) * Math.min(1, 7 * h);
    let a = gn * Math.tan(f) * (up < 1 ? up : 0.65 + 0.35 * up); if (m.scrub > 0) a = lerp(a, clamp(a, -0.95 * gn, 0.95 * gn), m.scrub);
    a += gP - m.swing * lerp(0.12, 0.85, smoothstep(0, 0.3, -Math.sign(acc) * f)) * 0.86 * (acc * Math.cos(f) - fv * fv * Math.sin(f));
    const y = clamp(a / v, -4, 4) * h, c = Math.cos(y), n = Math.sin(y), ox = tx; tx = tx * c - tz * n; tz = tz * c + ox * n; x += tx * v * h; z += tz * v * h;
  }
  m.x = x; m.z = z; m.tx = tx; m.tz = tz;
}
/** Index of the path point abreast of (x,z), walking forward from `j`. */
const abreast = (p, x, z, j) => { while (j < p.n - 1 && (p.x[j + 1] - x) * p.tx[j] + (p.z[j + 1] - z) * p.tz[j] < 0) j++; return j; };

export function createAutopilot(getState, course, piste, { skill = 1, map = mapOf.get(getState()) ?? null, style = null, seed = 1 } = {}) {
  const kind = style ?? (course?.gates?.length ? 'race' : course?.discipline === 'park' ? 'park' : 'free'), racing = kind === 'race', check = (RACE[course?.discipline] ?? RACE.gs).check;
  let path = null, i = 0, last = 0, lost = false, still = 0, clock = seed * 10;      // i: where we are on the path
  let steer = 0, share = 0, lag = 0, lean0 = 0, leanV = 0;                           // steering sent, the same as a share of the tightest turn, and as the body has it
  let kicker = -1, trick = TRICKS[0];

  function plan() {
    const s = getState(), o = { skill, map, seed, from: { x: s.pos.x, z: s.pos.z } }; i = 0; last = 0;
    path = racing ? racingLine(course, piste, { skill, map, lean: (s.ski?.lean ?? 1.05) - 0.02 }) : (kind === 'park' && map && parkLine(piste, map, o)) || freeLine(piste, o); last = path.n - 1; pilot.path = path;
  }
  /** Moves i to the nearest path point, searched around the last one, or everywhere after a fall or a teleport. Returns the distance. */
  function locate(x, z, wide) {
    let best = 1e18, at = i; for (let j = wide ? 0 : Math.max(0, i - 4), to = wide ? last : Math.min(last, i + 40); j <= to; j++) { const d = (path.x[j] - x) ** 2 + (path.z[j] - z) ** 2; if (d < best) { best = d; at = j; } } i = at; return Math.sqrt(best);
  }
  const speedAt = (j) => path.v[Math.min(last, j)], bendAt = (j) => path.kc[clamp(j, 0, last)];

  function pilot(dt, input) {
    const s = getState(); if (!path) plan(); clock += dt; input.jump = false; input.spin = input.flip = input.brake = 0; input.grab = null;
    if (s.crashed) { input.steer = input.tuck = 0; lost = true; return; }
    let off = locate(s.pos.x, s.pos.z, false); if (off > 25 || lost) { off = locate(s.pos.x, s.pos.z, true); lost = false; }
    pilot.progress = Math.min(1, i / path.end); pilot.finished = i >= path.end;
    if (pilot.finished && (!racing || i > path.end + 8)) { input.steer = input.tuck = 0; input.brake = 1; return; }
    if (s.airborne) { fly(s, input); input.tuck = racing ? 1 : 0; input.steer = 0; return; }
    const v = Math.max(s.speed, 0.5), moving = s.speed > 1.5, hx = moving ? s.vel.x : Math.sin(s.heading), hz = moving ? s.vel.z : -Math.cos(s.heading), hl = Math.hypot(hx, hz) || 1;
    turn(dt, s, v, hx / hl, hz / hl); input.steer = steer; pace(s, v, off, input); if (path.kickers) approach(s, input);
  }

  /** Command = curvature of the line where the feet will be once the body has answered what it is already doing, corrected by the distance and angle to it. */
  function turn(dt, s, v, ux, uz) {
    const ski = s.ski ?? { roll: 5 }, roll = rollRate(ski, 1) * (1 - 0.3 * (s.tuck ?? 0)), quick = steerRate(ski, 1), cap = s.turnCap || 0.1, tau = 0.12 + 0.95 / roll, m = model; leanV = damp(leanV, clamp((s.lean - lean0) / Math.max(dt, 1e-4), -7, 7), 40, dt); lean0 = s.lean;
    m.tx = ux; m.tz = uz; m.x = s.pos.x; m.z = s.pos.z; m.v = Math.max(s.speed, 1.5); m.cap = cap; m.lean = s.lean; m.leanV = leanV; m.st = lag; m.u = share; m.roll = roll; m.quick = quick; m.w = rollFreq(ski, 1); m.h = tau / STEPS; m.nx = s.normal.x; m.nz = s.normal.z; m.gn = G * s.normal.y;
    m.up = clamp((s.load * Math.cos(s.lean)) / s.normal.y, 0.12, 2.2); m.scrub = smoothstep(0.3, 0.6, s.brake); m.swing = (1 - m.scrub) * smoothstep(3, 6, s.speed); predict(m);
    const j = abreast(path, m.x, m.z, i), tx = path.tx[j], tz = path.tz[j], e = -(m.x - path.x[j]) * tz + (m.z - path.z[j]) * tx, th = Math.atan2(tx * m.tz - tz * m.tx, tx * m.tx + tz * m.tz);     // + = right of the line
    const L = Math.max(4, v * lerp(0.55, 0.36, skill)), q = j + Math.round(v * 0.02), d = Math.max(1, Math.round(v * 0.12)), sharpen = 0.02 * (bendAt(q + d) + bendAt(q - d) - 2 * bendAt(q)) * (v / d) ** 2;  // makes up for the sluggish body
    let k = bendAt(q) - sharpen - clamp(e, -L, L) / (L * L) - (1.8 * Math.sin(clamp(th, -1.4, 1.4))) / L; if (racing && skill < 0.95) k += (1 - skill) * 0.16 * cap * (noise2(clock * 0.9, seed) - 0.5);
    let want = Math.sign(k) * Math.min(1, Math.abs(k) / cap) ** (1 / STEER_EXP); still = s.speed < 0.7 ? still + dt : Math.max(0, still - dt * 2);
    if (s.speed < 2.2) { const a = Math.min(last, i + 7 + Math.round(Math.max(0, still - 1.5) * 9)); want = clamp(wrapAngle(Math.atan2(path.x[a] - s.pos.x, -(path.z[a] - s.pos.z)) - s.heading) * 1.6, -1, 1); }   // stuck: aim further down
    steer = damp(steer, want, lerp(14, 30, skill), dt); share = Math.sign(steer) * Math.abs(steer) ** STEER_EXP; lag += (share - lag) * Math.min(1, quick * dt);
  }

  /** Speed control: drifts the turns when a little fast, skids where the line asks little of the edges, throws the skis across when much too fast. */
  function pace(s, v, off, input) {
    let allow = speedAt(i + 1), bend = 0; for (let j = i + 3, to = i + Math.round(v * 0.75); j < to; j += 2) allow = Math.min(allow, speedAt(j)); for (let j = i, to = Math.min(last, i + Math.round(v * 0.9)); j < to; j += 2) bend = Math.max(bend, Math.abs(path.k[j]));
    const fast = s.speed - allow, late = racing ? 1 - 0.3 * clamp01((off - 0.6) / 1.4) : 1, over = s.speed - allow * late;                          // off the line: ease off until back on it
    const open = 1 - smoothstep(0.25, 0.7, (bend * v * v) / G), b = Math.min(last, i + Math.round(v * 0.16)), busy = Math.abs(path.kc[b] * v * v + G * (path.tz[b] * s.normal.x - path.tx[b] * s.normal.z)) / G;     // open: straight ahead; busy: side load in g the line is about to ask for
    let brake = over > 0.3 ? clamp(0.32 + (over - 0.6) * lerp(check, racing ? Math.max(check, 0.2) : 0.45, open), 0, lerp(0.5, 0.9, open)) * (1 - smoothstep(0.55, 0.95, busy)) : 0; if (racing) brake = Math.max(brake, clamp(over * 0.35, 0, 0.32));
    const excess = fast - (racing ? 3.2 + 3 * (1 - open) - 4 * clamp01((off - 0.8) / 1.2) : 1.6); if (excess > 0) brake = Math.max(brake, racing ? lerp(0.45, 1, clamp01(excess / 3)) * (1 - smoothstep(0.7, 1.1, busy) * clamp01(1.6 - excess * 0.3)) : lerp(0.5, 1, clamp01(excess / 2.4)));
    input.brake = brake * Math.max(smoothstep(0.35, 0.65, s.load), smoothstep(15, 11, s.speed));                                                  // never sideways over a roll at speed
    const roomy = speedAt(i + Math.round(v * 0.6)) > s.speed + 0.8; input.tuck = racing ? (roomy && (bend * v * v < lerp(2.2, 6.5, skill) + 4 * skill * clamp01((speedAt(i + Math.round(v)) - s.speed - 2) / 3) || s.speed < 7) ? 1 : 0) : over < 0 && (s.speed < 4 || (kind === 'park' && roomy && bend * v * v < 2)) ? (s.speed < 4 ? 0.7 : 1) : 0;
  }

  function approach(s, input) {
    for (let q = 0; q < path.kickers.length; q++) {
      const f = path.kickers[q], dx = s.pos.x - f.x, dz = s.pos.z - f.z, u = dx * f.sx + dz * f.sz, w = Math.abs(dz * f.sx - dx * f.sz); if (w > f.width / 2 + 1 || u > 0 || u < -s.speed * 0.8) continue;
      if (kicker !== q) { kicker = q; trick = TRICKS[(q + seed) % TRICKS.length]; }
      input.jump = u < -s.speed * 0.035 - 0.3; input.spin = trick.spin ?? 0; input.flip = trick.flip ?? 0; input.tuck = 0; input.brake = 0;
    }
  }
  function fly(s, input) {
    if (!path.kickers || kicker < 0) return; const go = s.landIn > 0.55, turns = Math.max(1, Math.floor((s.airTime + s.landIn) / 1.25));
    if (trick.spin && go && Math.abs(s.air.yaw) < 2 * Math.PI * turns - 1.6) input.spin = trick.spin; if (trick.flip && go && Math.abs(s.air.pitch) < 2 * Math.PI - 1.7) input.flip = trick.flip; if (trick.grab && s.airTime > 0.15 && s.landIn > 0.35) input.grab = trick.grab;
  }
  pilot.path = null; pilot.progress = 0; pilot.finished = false; return pilot;
}
