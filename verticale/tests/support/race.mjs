// Runs the autopilot down a course headless and referees it: gates passed between their poles, falls, time.
import { game } from '../../tools/headless-map.mjs';
const { SkierPhysics, skiForDiscipline } = await game('player/physics.js'), { createAutopilot } = await game('player/autopilot.js');
const DEG = Math.PI / 180, STEP = 1 / 120;

export function race(map, obstacles, course, { skill = 1, assist = 1, ski = skiForDiscipline(course.discipline), limit = 400, each = null, snow, speed = 2 } = {}) {
  const events = [], bus = { emit: (type, e) => { if (type !== 'pole') events.push({ type, t: +time.toFixed(2), gate: next, ...e }); } }; let time = 0, next = 0, top = 0, maxG = 0; const missed = [], splits = [];
  const p = new SkierPhysics(map, obstacles, bus, { ski, assist, snow }), s = p.state, input = { steer: 0, tuck: 0, brake: 0, jump: false, spin: 0, flip: 0, grab: null };
  p.reset(course.start[0], course.start[1], course.start[2], speed);
  const piste = map.json.pistes.find((q) => q.id === course.piste) ?? map.json.pistes[0], pilot = createAutopilot(() => s, course, piste, { skill, map }), lines = [...course.gates.map((g) => ({ ...g })), { x: course.finish[0], z: course.finish[1], heading: course.finish[2], width: 24 }];
  const side = (g) => { const a = g.heading * DEG, dx = s.pos.x - g.x, dz = s.pos.z - g.z; return [dx * Math.sin(a) - dz * Math.cos(a), dx * Math.cos(a) + dz * Math.sin(a)]; };
  while (time < limit && next < lines.length) {
    pilot(STEP, input); p.step(STEP, input); time += STEP; top = Math.max(top, s.speed); maxG = Math.max(maxG, s.load); each?.(s, time, p, pilot, next);
    const [along, across] = side(lines[next]);
    if (along > 0 && along < 25) { if (Math.abs(across) > lines[next].width / 2) missed.push({ gate: next, by: +(Math.abs(across) - lines[next].width / 2).toFixed(2), kmh: Math.round(s.speed * 3.6) }); splits.push(time); next++; }
  }
  return { time, finished: next >= lines.length, missed, crashes: events.filter((e) => e.type === 'crash'), events, top: top * 3.6, avg: (s.distance / time) * 3.6, maxG, splits, distance: s.distance };
}

/** Skis without gates; `course` null for a piste, a park course otherwise. */
export function freeRun(map, obstacles, piste, { skill = 1, assist = 1, ski = 'allmountain', limit = 700, course = null, style = 'free', seed = 3, start = null, each = null } = {}) {
  const events = [], bus = { emit: (type, e) => events.push({ type, t: +time.toFixed(2), ...e }) }; let time = 0, top = 0, maxG = 0, turns = 0, side = 0;
  const p = new SkierPhysics(map, obstacles, bus, { ski, assist }), s = p.state, input = { steer: 0, tuck: 0, brake: 0, jump: false, spin: 0, flip: 0, grab: null }, [a, b] = piste.points;
  p.reset(...(start ?? [a[0], a[1], Math.atan2(b[0] - a[0], -(b[1] - a[1])) / DEG]), 3); const pilot = createAutopilot(() => s, course, piste, { skill, map, style, seed });
  while (time < limit && !pilot.finished) { pilot(STEP, input); p.step(STEP, input); time += STEP; top = Math.max(top, s.speed); maxG = Math.max(maxG, s.load); if (Math.abs(s.lean) > 0.2 && Math.sign(s.lean) !== side) { side = Math.sign(s.lean); turns++; } each?.(s, time, p, pilot); }
  return { time, finished: pilot.finished, crashes: events.filter((e) => e.type === 'crash'), events, top: top * 3.6, avg: (s.distance / time) * 3.6, maxG, turns, distance: s.distance };
}
export const parkRun = (map, obstacles, course, o = {}) => freeRun(map, obstacles, map.json.pistes.find((q) => q.id === course.piste) ?? map.json.pistes[0], { ski: 'freestyle', ...o, course, style: 'park', start: course.start });
