/** Contact with trees, rocks, posts, nets, people. Gate poles bend away and only cost a little speed. */
import { lerp } from '../../core/math.js';

const BODY = 0.24;                       // half-width of the skier at hip height, m
let P = null, hitO = null, hitD = 0, hitNx = 0, hitNz = 0;
// One reused visitor, so a step allocates nothing.
function visit(o) {
  const s = P.state, foot = s.pos, com = s.com;
  if (o.top !== undefined && Math.min(foot.y, com.y - 0.5) - P.map.height(o.x, o.z) > o.top) return;   // flown over
  // the body is a leaning segment from the feet to the centre of mass: test both ends
  for (let i = 0; i < 2; i++) {
    const px = i ? com.x : foot.x, pz = i ? com.z : foot.z, dx = px - o.x, dz = pz - o.z, d = Math.hypot(dx, dz) || 1e-6, pen = o.r + BODY - d;
    if (pen > hitD) { hitD = pen; hitO = o; hitNx = dx / d; hitNz = dz / d; }
  }
}
/** Returns the cause of a crash, or null. Pushes the skier out and applies the bump. */
export function collide(p) {
  if (!p.obstacles) return null;
  const s = p.state; P = p; hitO = null; hitD = 0;
  p.obstacles.query(s.com.x, s.com.z, 1.6, visit);
  if (!hitO) return null;
  const o = hitO, closing = -(s.vel.x * hitNx + s.vel.z * hitNz);
  if (o.kind === 'gate') { if (p.gateHit !== o) { p.gateHit = o; if (closing > 0) s.vel.multiplyScalar(1 - Math.min(0.012, 0.15 / (s.speed + 1))); } return null; }
  s.pos.x += hitNx * hitD; s.pos.z += hitNz * hitD; s.com.x += hitNx * hitD; s.com.z += hitNz * hitD;
  if (closing <= 0) return null;
  const soft = o.kind === 'net', person = o.kind === 'person', limit = soft ? 13 : person ? lerp(6, 10, p.assist) : lerp(3.4, 5.4, p.assist), e = soft ? 1.05 : 1.25;   // 1 + restitution
  s.vel.x += hitNx * closing * e; s.vel.z += hitNz * closing * e;
  if (soft) s.vel.multiplyScalar(0.86);
  if (closing > limit && !s.crashed) return o.kind;
  if (closing > 0.8 && !s.crashed) { s.wobble = Math.min(1, s.wobble + closing * (person ? 0.08 : 0.16)); s.vel.multiplyScalar(1 - Math.min(0.3, closing * 0.05)); }
  return null;
}
