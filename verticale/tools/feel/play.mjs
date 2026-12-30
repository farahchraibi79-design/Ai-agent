/** Plays a run with a simulated person and writes down what a watcher would. See tools/feel/report.mjs. */
import { phone, load, DEG } from './phone.mjs';
import { Human } from './human.mjs';
const { TurnCounter } = await load('modes/scoring.js');

export async function play(id, opts, who, { seconds = 90, seed = 1, attempt = 1, assist = 0.7, coach = false, plan = null, each = null, G = null, until = null, ...rest } = {}) {
  G ??= await phone(id, { assist, coach, ...rest }); const mode = G.start({ traffic: true, ...opts }), h = new Human(G, who, { seed, attempt, plan }), s = G.state, surf = {};
  const r = { t: 0, linked: null, turns: 0, carved: 0, off: 0, slow: 0, stall: 0, stallMax: 0, crashes: [], recover: [], v10: 0, v20: 0, d30: 0, top: 0, wob: 0, air: 0, brakeT: 0, tuckT: 0, maxG: 1, coachDone: null, side: 0, still: 0, saves: 0 }; let still = 0, down = null, skiing = 0; const nTurns = [];
  const tc = new TurnCounter((t) => { r.turns++; nTurns.push(G.t); if (t.carve > 0.62) r.carved++; if (t.linked >= 3 && r.linked === null) r.linked = +G.t.toFixed(1); });
  while (G.t < seconds && !G.ended) {
    h.step(1 / 60); G.frame(1 / 60); each?.(G, h, r); if (mode.over) continue; if (mode.holding) continue; const dt = 1 / 60, t = G.t; skiing += dt; tc.update(dt, s);
    if (s.crashed) { if (!down) { down = { t, v: s.speed, cause: s.crashKind }; r.crashes.push({ t: +t.toFixed(1), kmh: Math.round(s.speed * 3.6), cause: s.crashKind }); } } else if (down && s.speed > 2.5 && !s.airborne) { r.recover.push(+(t - down.t).toFixed(2)); down = null; }
    if (!s.crashed) { G.map.surface(s.pos.x, s.pos.z, surf); if (surf.piste < 0.3) r.off += dt; if (s.speed < 1.2) { still += dt; r.stallMax = Math.max(r.stallMax, still); r.stall += dt; } else still = 0; r.top = Math.max(r.top, s.speed); r.brakeT += s.brake > 0.3 ? dt : 0; r.tuckT += s.tuck > 0.5 ? dt : 0; if (s.airborne) r.air += dt; }
    if (r.v10 === 0 && skiing > 10) r.v10 = s.speed * 3.6; if (r.v20 === 0 && skiing > 20) r.v20 = s.speed * 3.6; if (r.d30 === 0 && skiing > 30) r.d30 = s.distance; if (coach && r.coachDone === null && !G.coach.active) r.coachDone = +t.toFixed(1); if (until?.(G, h, r)) break;
  }
  r.t = skiing; r.avg = (mode.stats.distance / Math.max(1, mode.stats.time)) * 3.6; r.top *= 3.6; r.maxG = mode.stats.maxG; r.results = G.ended ?? mode.results ?? null; r.missed = mode.referee?.missed ?? 0; r.gates = mode.referee?.gates.length ?? 0; r.passed = mode.referee?.passed ?? 0; r.score = r.results?.score ?? Math.round(mode.style?.score ?? mode.score ?? 0); r.log = G.log.slice(); r.turnTimes = nTurns; r.medal = r.results?.medal ?? null; r.messages = G.log.filter((e) => e.type === 'message').map((e) => e.text); return r;
}
export const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN), pct = (a, p) => { const b = a.filter(Number.isFinite).sort((x, y) => x - y); return b.length ? b[Math.min(b.length - 1, Math.floor(b.length * p))] : NaN; };
export { phone, Human, load, DEG };
