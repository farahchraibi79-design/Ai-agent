/** Falls: the skier tumbles, slides on his side down the slope, stops, gets up. */
import * as THREE from 'three';
import { clamp, damp, lerp, smoothstep, wrapAngle, DEG } from '../../core/math.js';
import { collide } from './collide.js';

const G = 9.81, A = new THREE.Vector3(), N = new THREE.Vector3(), U = new THREE.Vector3(), W = new THREE.Vector3(), Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), M = new THREE.Matrix4();

export function startCrash(p, cause) {
  const s = p.state, speed = Math.max(s.speed, s.vel.length()); p.idleHand = false; p.fallHeading = speed > 2 ? Math.atan2(s.vel.x, -s.vel.z) : s.heading; p.w = p.w ?? new THREE.Vector3();
  if (!s.airborne) { s.com.y = Math.max(s.com.y, p.map.height(s.com.x, s.com.z) + 0.5); s.velCom.copy(s.vel); }
  s.crashed = true; s.crashTime = 0; s.crashKind = cause; s.airborne = false; s.grab = null; s.landIn = 0; s.pole.side = 0; s.carve = 0; s.push = 0; s.crouch = 0; s.wedge = 0; s.tuck = 0; s.rise = 0; p.rest = 0; p.legF = 0; p.tapped = false;
  // thrown over the skis: the top of the body keeps going; the yaw part comes from the side he was leaning to
  p.map.normal(s.com.x, s.com.z, N, 0.6); A.copy(s.velCom).normalize(); const hard = clamp(speed / 18, 0.25, 1), twist = Math.sin(s.time * 37.7 + s.pos.x);
  p.w.crossVectors(N, A).multiplyScalar(lerp(2.2, 7.5, hard) * (cause === 'landing' ? 0.8 : 1)).addScaledVector(N, (twist * 2.2 - Math.sign(s.lean || twist) * 1.4) * hard).addScaledVector(A, twist * 2.4 * hard);
  if (cause !== 'landing' && cause !== 'impact') s.velCom.addScaledVector(N, 0.6 + 1.6 * hard);
  p.bus?.emit('crash', { speed, cause });
}

/** Seconds he needs to gather himself; speed under which he starts to; the longest he waits before trying. The help makes the snow dig in sooner. */
const RISE = 0.65, SLOW = 3.6, LONG = 1.7;

export function tumble(p, dt, input) {
  const s = p.state, w = p.w, v = s.velCom, c = s.com; s.crashTime += dt;
  v.multiplyScalar(1 - 0.0045 * v.length() * dt); v.y -= G * dt; c.addScaledVector(v, dt);
  const calm = smoothstep(0.5, 2.6, s.crashTime + 3 / (v.length() + 1)), radius = lerp(0.44, 0.17, calm), g = p.map.height(c.x, c.z); let touch = false;
  p.map.normal(c.x, c.z, N, 0.6); s.normal.copy(N);
  if (c.y < g + radius) {
    touch = true; c.y = g + radius; const vn = v.dot(N), jolt = Math.max(0, -vn); v.addScaledVector(N, -vn); if (jolt > 1.6) v.addScaledVector(N, jolt * 0.24 * (1 - 0.7 * calm));
    p.map.surface(c.x, c.z, s.surface); const speed = v.length(), soft = 1 - s.surface.piste;
    // skis, elbows and snow in the collar: friction grows as he digs in
    const mu = 0.34 + 0.2 * soft + lerp(0.3, 1.25, p.assist) * s.crashTime + (s.rise > 0 ? 0.3 : 0), loss = mu * (G * N.y * dt + 0.35 * jolt) + (0.1 + 0.25 * soft) * speed * dt; if (speed > 1e-4) v.multiplyScalar(Math.max(0, 1 - loss / speed));
    U.crossVectors(N, v).multiplyScalar(0.95 * (1 - calm)); w.lerp(U, 1 - Math.exp(-(2 + jolt * 1.5) * dt)); w.multiplyScalar(1 - Math.min(1, 1.2 * calm * dt * 5));
    s.spray = damp(s.spray, clamp(speed / 14 + jolt / 6, 0, 1), 12, dt); s.wobble = 1;
  } else s.spray = damp(s.spray, 0, 5, dt);
  const rate = w.length(); if (rate > 1e-4) s.quat.premultiply(Q.setFromAxisAngle(A.copy(w).multiplyScalar(1 / rate), rate * dt));
  if (touch && calm > 0.2) {                     // ends lying on his side or back, along whatever direction he was pointing
    U.set(0, 1, 0).applyQuaternion(s.quat); U.addScaledVector(N, 0.12 - U.dot(N)); if (U.lengthSq() < 1e-3) U.set(1, 0, 0); U.normalize();
    W.set(0, 0, 1).applyQuaternion(s.quat); W.addScaledVector(U, -W.dot(U)).normalize(); A.crossVectors(U, W); M.makeBasis(A, U, W); Q2.setFromRotationMatrix(M); s.quat.slerp(Q2, 1 - Math.exp(-6 * calm * dt));
  }
  s.vel.copy(v); A.set(0, 0.8, 0).applyQuaternion(s.quat); s.pos.copy(c).sub(A); const f = p.map.height(s.pos.x, s.pos.z); if (s.pos.y < f) s.pos.y = f;
  collide(p); v.x = s.vel.x; v.z = s.vel.z; s.load = 0; s.edge = damp(s.edge, 0, 4, dt); s.lean = damp(s.lean, 0, 4, dt); s.flex = damp(s.flex, 0.55, 3, dt); s.skid = 0;
  // He gets up while still sliding a little, sooner when the player taps or pushes the stick: nobody watches a fall for long. Under an avalanche nobody gets up.
  const ask = Boolean(input && (input.jump || Math.abs(input.steer) > 0.5 || input.tuck > 0.5)); if (!ask) p.idleHand = true; else if (p.idleHand && s.crashTime > 0.45) p.tapped = true; if (!p.autoRecover || s.crashKind === 'avalanche') return;
  const slow = v.length(); if (s.rise > 0) s.rise = Math.min(1, s.rise + dt / RISE); else if ((touch && (slow < SLOW || s.crashTime > LONG || (p.tapped && slow < 9))) || s.crashTime > 6) { s.rise = 1e-3; s.riseTo = facing(p, c.x, c.z); }
  if (s.rise >= 1) standUp(p, undefined, undefined, undefined, clamp(slow, 2.7, 5));
}

const free = (p, x, z) => { let ok = true; p.obstacles?.query(x, z, 1.7, (o) => { if (o.kind !== 'gate') ok = false; }); return ok && p.map.surface(x, z, {}).rock < 0.5; };
/** Where he will point: back towards the next gate or along the piste when the run is known, else the way he fell; never far from the fall line. */
function facing(p, X, Z) {
  const w = p.way, g = w?.gates?.[w.next()]; let h = p.fallHeading ?? p.state.heading, tx = X, tz = Z, most = 0.75; if (g) { tx = g.x; tz = g.z; if ((X - g.x) * g.fx + (Z - g.z) * g.fz > -6) { tx = X + g.fx * 20; tz = Z + g.fz * 20; } } else if (w?.path) { const a = w.path.project(X, Z, -1, {}), q = w.path.at(Math.min(w.path.length, a.s + Math.max(22, a.dist * 1.2)), {}); tx = q.x; tz = q.z; }
  if (Math.hypot(tx - X, tz - Z) > 3) { h = Math.atan2(tx - X, Z - tz); most = 1.25; } p.map.normal(X, Z, N, 2); if (Math.hypot(N.x, N.z) > 0.1) { const down = Math.atan2(N.x, -N.z); h = down + clamp(wrapAngle(h - down), -most, most); } return h;
}
/** Back on the skis, clear of obstacles, pointing down but not straight down. */
export function standUp(p, x, z, headingDeg, speed = 1.6) {
  const s = p.state, given = x !== undefined && z !== undefined; let X = x ?? s.com.x, Z = z ?? s.com.z;
  if (!given) search: for (let r = 0; r <= 9; r += 1.5) for (let i = 0; i < 8; i++) { const a = i * 0.785 + 0.3, u = s.com.x + Math.sin(a) * r, w = s.com.z - Math.cos(a) * r; if (free(p, u, w)) { X = u; Z = w; break search; } }
  const h = headingDeg !== undefined ? headingDeg * DEG : s.rise > 0 ? s.riseTo : facing(p, X, Z);
  s.crashed = s.airborne = false; s.crashTime = 0; s.rise = 0; s.crashKind = null; s.wobble = 0; s.edge = s.lean = s.skid = s.spray = s.airTime = s.landIn = 0; s.load = 1; s.air.yaw = s.air.pitch = s.air.roll = 0;
  p.leanV = p.edgeV = p.yawV = p.hv = p.steer = p.slip = p.force = p.popT = 0; p.h = 0.86; p.tone = p.an = p.legF = G; p.hold = false; p.brakeSide = 0; p.idle = 0; p.caught = 0; s.surface.rock = 0;
  p.place(X, Z, h, speed); p.settle(); p.bus?.emit('recover', {});
}
