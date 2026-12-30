/**
 * The hand on the shoulder. Watches where the skier will be in about a second and leans him a little: into the opening of the next gate, back towards the piste,
 * round a trunk. The answer is a sideways acceleration (m/s2, + = to the right) added to what the player asks, so it moves the body like a small push of the
 * thumb would and is felt as skill, not as rails. It fades when the player insists on going the other way, and is gone at assist 0.
 * When the gate or the edge of the piste comes too fast for any turn he also checks his speed a little (p.check, 0..1).
 *   p.way = { path: Path (modes/path.js), gates: prepared gates of the referee, next(): index of the next one, keep: 0..1 how much the piste holds him }
 */
import { clamp, clamp01, damp, smoothstep } from '../../core/math.js';

const EVERY = 5, GATE = 3.4, EDGE = 3.6, TREE = 6.5;                     // steps between two looks; strongest help of each kind at assist 1, m/s2
const at = { x: 0, z: 0 }, hit = { s: 0, lateral: 0, width: 0, heading: 0, dist: 0, index: 0 };
let near = 0, side = 0, X = 0, Z = 0, TX = 0, TZ = 0, Y = 0, MAP = null;
/** Where he is after t seconds of the turn he is in. */
function ahead(p, t) { const s = p.state, v = s.speed, a = clamp(s.curve * v * t, -1.4, 1.4) * 0.5, c = Math.cos(a), n = Math.sin(a), l = v * t, k = 1 / Math.max(0.1, Math.hypot(s.vel.x, s.vel.z)), tx = s.vel.x * k, tz = s.vel.z * k; TX = tx * c - tz * n; TZ = tz * c + tx * n; at.x = s.pos.x + TX * l; at.z = s.pos.z + TZ * l; return at; }
function solid(o) { if (o.kind === 'gate' || o.kind === 'net' || (o.top !== undefined && o.top < 0.35)) return; if (o.top !== undefined && Y - MAP.height(o.x, o.z) > o.top) return; const l = -(o.x - X) * TZ + (o.z - Z) * TX, room = o.r + 1.05 - Math.abs(l); if (room > near) { near = room; side = l > 0 ? -1 : 1; } }

const ease = (p, dt) => { p.check = damp(p.check, p.checkTo, 6, dt); return (p.nudge = damp(p.nudge, p.nudgeTo, 9, dt)); };
export function help(p, dt) {
  if (p.helpT-- > 0) return ease(p, dt); p.helpT = EVERY; const s = p.state, A = p.assist, v = s.speed, w = p.way; let a = 0, slow = 0; p.nudgeTo = p.checkTo = 0; if (A <= 0 || v < 3 || !w) return ease(p, dt);
  const mine = p.steer, against = (dir) => 1 - clamp01((-dir * mine - 0.45) / 0.35);             // he insists on the other side: his choice
  const g = w.gates?.[w.next()];
  if (g) { // the line of his turn crosses the gate line here; is that inside?
    const d = -((s.pos.x - g.x) * g.fx + (s.pos.z - g.z) * g.fz), into = (s.vel.x * g.fx + s.vel.z * g.fz) / v, t = d / Math.max(1, v * Math.max(0.35, into)); if (t > 0.22 && t < 2 && into > 0.2) {
      ahead(p, t); const u = (at.x - g.x) * g.rx + (at.z - g.z) * g.rz, m = Math.max(0.2, g.half - 1), goal = clamp(u, -m, m), miss = goal - u; if (miss !== 0 && Math.abs(miss) < 14) { const dir = Math.sign(miss); const px = g.x + g.rx * goal - s.pos.x, pz = g.z + g.rz * goal - s.pos.z, vx = s.vel.x / v, vz = s.vel.z / v, l = -px * vz + pz * vx, bend = (2 * Math.abs(l)) / Math.max(9, px * px + pz * pz); slow = smoothstep(0.95, 1.5, bend / Math.max(1e-3, s.turnCap)) * smoothstep(7, 11, v);      // tighter than these skis can turn at this speed
        a += clamp((2 * miss) / (t * t), -GATE, GATE) * A * against(dir) * (1 - smoothstep(3.5, 6, Math.abs(miss))); }
    }
  } else if (w.path && w.keep > 0) {
    ahead(p, 1.15); w.path.project(at.x, at.z, p.wayAt ?? -1, hit); if (hit.dist > 45) { w.path.project(at.x, at.z, -1, hit); } p.wayAt = hit.dist > 60 ? -1 : hit.index; const over = Math.abs(hit.lateral) - (hit.width / 2 - 3); if (over > 0 && hit.dist < hit.width / 2 + 14) { const dir = -Math.sign(hit.lateral); slow = smoothstep(1.5, 5, over) * smoothstep(9, 15, v) * against(dir) * w.keep; a += dir * Math.min(EDGE, over * 0.8) * A * w.keep * against(dir); }
  }
  const T = clamp01((A - 0.25) / 0.45); if (T > 0 && p.obstacles) { near = 0; Y = s.pos.y; MAP = p.map; let when = 0; for (let i = 1; i <= 4 && !near; i++) { when = i * 0.27; ahead(p, when); X = at.x; Z = at.z; const r = v * 0.16 + 0.6; p.obstacles.query(X, Z, r, solid); } if (near > 0) a += side * Math.min(TREE, (2.2 * near) / (when * when)) * T * (0.35 + 0.65 * against(side)); }
  p.nudgeTo = clamp(a, -TREE, TREE); p.checkTo = slow * A; return ease(p, dt);
}
