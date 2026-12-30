/**
 * Real runs for the animator: the game's modes, physics and autopilot in Node, sampled 60 times a second. Used by sequence.mjs (contact sheets) and tests/skier-animation.test.mjs.
 *   const run = await play({ map, mode, course, piste, seconds, countdown, from, act }, (state, info) => {})
 *   act(t, physics, game) may interfere (make him fall, grab...). info = { t, dt, game, events } ; events = [[type, payload]...] of this frame.
 */
import { game as load } from '../headless-map.mjs';
import { fakeGame } from '../../tests/support/fake-game.mjs';

const games = new Map(), DEG = Math.PI / 180;
/** One fake game per mountain, with the poles of the gates in the obstacle grid as in the real one. */
export async function mountain(id = 'chamonix') {
  if (games.has(id)) return games.get(id); const g = await fakeGame(id), { ctx } = g; let mine = [];
  const setCourse = (c) => {
    for (const o of mine) ctx.obstacles.remove(o); mine = []; const sl = c?.discipline === 'sl';
    (c?.gates ?? []).forEach((q, i) => { const a = q.heading * DEG, turn = q.turn || 1, ends = i === 0 || i === c.gates.length - 1 || q.outer === true; for (const side of [-1, 1]) { if (sl && side !== turn && !ends) continue; for (const off of sl ? [side * q.width / 2] : [side * q.width / 2, side * (q.width / 2 + 0.75)]) { const o = { x: q.x + Math.cos(a) * off, z: q.z + Math.sin(a) * off, r: 0.03, top: 1.8, kind: 'gate', gate: i, side }; ctx.obstacles.add(o); mine.push(o); } } });
  };
  ctx.props = new Proxy({ setCourse }, { get: (o, k) => (k in o ? o[k] : k === 'then' ? undefined : () => {}) }); games.set(id, g); return g;
}
const MODES = { free: ['free.js', 'FreeMode'], race: ['race.js', 'RaceMode'], park: ['park.js', 'ParkMode'], duel: ['duel.js', 'DuelMode'], avalanche: ['avalanche.js', 'AvalancheMode'], school: ['school.js', 'SchoolMode'] };

export async function play({ map = 'chamonix', mode = 'free', course, piste, seconds = 10, countdown = false, from, skill = 1, skis, at, input, act, discipline, rival, traffic = false } = {}, each) {
  const g = await mountain(map), [file, name] = MODES[mode], M = (await load(`modes/${file}`))[name], m = new M(g, { course, piste, from, skis, discipline, rival, traffic, skipCountdown: !countdown }, mode === 'race' ? 'race' : mode), off = [], list = [];
  g.start(m, input ? null : { skill }); if (input) g.ctx.input.override = (dt, i) => { const o = typeof input === 'function' ? input(time, g.physics.state) : input; Object.assign(i, { steer: 0, tuck: 0, brake: 0, jump: false, spin: 0, flip: 0, grab: null }, o); };
  if (at) g.physics.reset(...at); g.log.length = 0; let time = 0; const info = { t: 0, dt: 1 / 60, game: g, events: list };
  for (; time < seconds; time += 1 / 60) {
    act?.(time, g.physics, g); g.ended = null; g.run(1 / 60 - 1e-6); list.length = 0; for (const e of g.log) list.push(e); g.log.length = 0; info.t = time; if (each?.(g.physics.state, info) === false) break;
  }
  return g;
}

/** Named moments. `from`/`to` in seconds select what is drawn. */
export const SCENES = {
  carve: { map: 'chamonix', mode: 'free', piste: 'charlanon', from: 300, seconds: 12, t0: 5, t1: 8.4 },
  blue: { map: 'zermatt', mode: 'free', piste: 'soleil', from: 200, seconds: 12, t0: 5, t1: 9 },
  gs: { map: 'chamonix', mode: 'race', course: 'gs1', seconds: 16, t0: 11, t1: 14 },
  sl: { map: 'chamonix', mode: 'race', course: 'sl1', seconds: 14, t0: 9, t1: 11 },
  dh: { map: 'kitzbuhel', mode: 'race', course: 'dh1', seconds: 26, t0: 14, t1: 20 },
  bumps: { map: 'chamonix', mode: 'free', piste: 'bosses', from: 250, seconds: 10, t0: 5, t1: 7 },
  start: { map: 'chamonix', mode: 'race', course: 'gs1', countdown: true, seconds: 9, t0: 2.2, t1: 6.2 },
  park: { map: 'chamonix', mode: 'park', seconds: 40, t0: 0, t1: 40 },
  brake: { map: 'chamonix', mode: 'free', piste: 'charlanon', from: 300, seconds: 11, t0: 5.2, t1: 9, late: (t) => (t > 5.5 ? { brake: 1 } : null) },
  wedge: { map: 'zermatt', mode: 'free', piste: 'national', from: 2560, seconds: 9, input: (t) => ({ brake: t < 2 ? 0 : 0.7, steer: Math.sin(t * 0.9) * 0.4 }), act: (t, p) => { const v = p.state.vel, l = v.length(); if (t > 2 && l < 4 && l > 0.5) v.multiplyScalar(4 / l); }, t0: 2, t1: 7 },
  push: { map: 'zermatt', mode: 'free', piste: 'soleil', from: 700, seconds: 14, skis: 'geant', act: (t, p) => { if (t < 1.5) p.state.vel.multiplyScalar(0.8); if (t > 1.5 && t < 6) p.state.vel.multiplyScalar(0.993); }, input: (t) => (t < 1.5 ? { brake: 1 } : { tuck: 1 }), t0: 1.6, t1: 5.2 },
  finish: { map: 'chamonix', mode: 'race', course: 'gs1', seconds: 120, finish: true },
  idle: { map: 'zermatt', mode: 'free', piste: 'soleil', from: 200, seconds: 30, input: { brake: 1 }, t0: 8, t1: 30 },
  fall: { map: 'chamonix', mode: 'free', piste: 'charlanon', from: 300, seconds: 16, t0: 4.9, t1: 12, act: (t, p) => { if (t > 5 && t < 5.02) p.crash('balance'); } },
  crash: { map: 'kitzbuhel', mode: 'race', course: 'dh1', seconds: 30, t0: 14.9, t1: 24, act: (t, p) => { if (t > 15 && t < 15.02) p.crash('gate'); } },
  miss: { map: 'chamonix', mode: 'park', seconds: 24, t0: 14.6, t1: 22, act: (t, p) => { if (t > 15.4 && t < 15.42) p.flipV = 2.5; if (t > 16 && t < 16.5 && !p.state.airborne) p.crash('landing'); } },
};
export const pack = (s) => { const v = (a) => [a.x, a.y, a.z, ...(a.isQuaternion ? [a.w] : [])], o = {}; for (const [k, x] of Object.entries(s)) if (k === 'ski') o.skiId = x.id; else if (k === 'skis') o.skis = x.map((q) => ({ pos: v(q.pos), quat: v(q.quat), edge: q.edge, load: q.load, contact: q.contact })); else o[k] = x?.isVector3 || x?.isQuaternion ? v(x) : x && typeof x === 'object' ? { ...x } : x; return o; };
export function unpack(o, s) { for (const [k, x] of Object.entries(o)) if (k === 'skis') x.forEach((q, i) => { const t = s.skis[i]; t.pos.fromArray(q.pos); t.quat.fromArray(q.quat); t.edge = q.edge; t.load = q.load; t.contact = q.contact; }); else if (Array.isArray(x)) s[k].fromArray(x); else if (x && typeof x === 'object') Object.assign(s[k], x); else if (k !== 'skiId') s[k] = x; return s; }
