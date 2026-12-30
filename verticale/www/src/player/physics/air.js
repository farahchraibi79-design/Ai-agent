/** Flight: ballistic centre of mass, body rotating about it with angular momentum, help to come down flat, landing. */
import * as THREE from 'three';
import { DEG, clamp, clamp01, damp, lerp, smoothstep } from '../../core/math.js';

const G = 9.81, TAU = 2 * Math.PI, AIR = 0.5 * 1.04 / 85, HELD = 5;       // HELD: 1/s, how fast the help squares a trick that is still being turned
const A = new THREE.Vector3(), F = new THREE.Vector3(), R = new THREE.Vector3(), C = new THREE.Vector3(), VV = new THREE.Vector3(), M = new THREE.Matrix4(), Q = new THREE.Quaternion();
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

/** The skis leave the snow. s.pos already sits at the point of separation. */
export function launch(p, popped) {
  const s = p.state, c = Math.cos(s.lean), n = Math.sin(s.lean); A.copy(p.N).multiplyScalar(c).addScaledVector(p.R, n);
  s.com.copy(s.pos).addScaledVector(A, p.h); s.velCom.copy(s.vel).addScaledVector(A, clamp(p.hv, 0, 4.2)); const go = p.F.dot(s.velCom); if (go < 1.7) s.velCom.addScaledVector(p.F, 1.7 - go);     // stepping off slowly: a hop clears the edge
  s.vel.copy(s.velCom); s.airborne = true; s.airTime = 0; s.air.yaw = s.air.pitch = s.air.roll = 0; s.grab = null; s.carve = 0; p.slip = 0; p.force = 0; p.legF = 0; p.an = 0; s.skid = 0; s.wedge = 0; s.push = 0;
  p.up.copy(p.N); p.air0 = s.heading; p.sweep = 0; p.brakeSide = 0;
  const k = popped ? p.popK * p.ski.spin : 0;
  p.spinV = p.windYaw * 6 * k + clamp(p.yawV, -2, 2) * lerp(0.5, 0.15, p.assist); p.flipV = p.windPitch * 5.2 * k; p.windYaw = p.windPitch = 0; p.popT = 0; s.crouch = 0;
  p.announced = false; if (popped || s.velCom.dot(p.N) > 1.6) announce(p); predict(p);
}
function announce(p) { if (!p.announced) { p.announced = true; p.bus?.emit('takeoff', { speed: p.state.velCom.length() }); } }

/** Time to touchdown and slope there, by coarse ballistics. */
function predict(p) {
  const s = p.state, m = p.map; C.copy(s.com); VV.copy(s.velCom); const reach = 0.93, h = 0.05; let gap = C.y - reach - m.height(C.x, C.z), t = 0;
  for (; t < 6; t += h) {
    VV.y -= G * h; C.addScaledVector(VV, h); const g = C.y - reach - m.height(C.x, C.z);
    if (s.airTime + t < 0.12) { gap = Math.max(gap, g); continue; }                     // still over the lip
    if (g <= 0) { t += h * clamp(gap / (gap - g || 1), 0, 1); break; } gap = g;
  }
  s.landIn = t; const vh = Math.hypot(VV.x, VV.z) || 1; m.normal(C.x + (VV.x / vh) * 0.9, C.z + (VV.z / vh) * 0.9, p.landN, 0.6);      // a little further on, clear of the lip
}

/** Angular speed that brings `a` to a multiple of `period` at touchdown. */
const square = (a, v, period, t) => { const to = Math.round((a + v * t * 0.8) / period) * period; return clamp((to - a) / Math.max(0.12, t - 0.06), -11, 11); };

export function fly(p, dt, input) {
  const s = p.state, a = s.air, assist = p.assist; s.airTime += dt; if (s.airTime > 0.16) announce(p);
  if (++p.sweep % 6 === 0) predict(p); else s.landIn = Math.max(0, s.landIn - dt);
  s.grab = s.airTime > 0.12 && s.landIn > 0.12 ? input.grab || null : null;
  // ---- centre of mass
  const v = s.velCom.length(), compact = Math.max(s.tuck, s.grab ? 0.85 : 0, input.jump ? 0.5 : 0);
  s.velCom.multiplyScalar(1 - AIR * lerp(0.62, 0.25, s.tuck) * v * dt); s.velCom.y -= G * dt; s.com.addScaledVector(s.velCom, dt); s.vel.copy(s.velCom);
  // ---- rotation: L is conserved, a compact body turns faster; the arms can add or remove a little
  const inertia = lerp(1.12, 0.62, compact), near = smoothstep(0.55, 0.2, s.landIn), sp = clamp(input.spin || 0, -1, 1), fp = clamp(input.flip || 0, -1, 1), period = p.ski.twin ? Math.PI : TAU;
  const maxY = 7.6 * p.ski.spin, maxP = 6.4 * p.ski.spin;
  if (sp) p.spinV += sp * dt * 15 * p.ski.spin * clamp01(1 - (p.spinV * Math.sign(sp)) / maxY);
  if (fp) p.flipV += fp * dt * 14 * p.ski.spin * clamp01(1 - (p.flipV * Math.sign(fp)) / maxP);
  let wy = p.spinV / inertia, wp = p.flipV / inertia; const cool = lerp(0.5, 1, assist);
  // letting go in time lets the help bring the skis square; whoever holds the trick to the ground lands it as it comes
  if (assist > 0 || !sp) wy = lerp(wy, square(a.yaw, wy, period, s.landIn), clamp01(assist * (sp ? HELD * near * dt : 7 * dt + near)));
  if (assist > 0 || !fp) wp = lerp(wp, square(a.pitch, wp, TAU, s.landIn), clamp01(assist * (fp ? HELD * near * dt : 7 * dt + near)));
  p.spinV = wy * inertia; p.flipV = wp * inertia; if (!sp) p.spinV *= 1 - 0.35 * cool * dt; if (!fp) p.flipV *= 1 - 0.35 * cool * dt;
  a.yaw += wy * dt; a.pitch += wp * dt; a.roll = damp(a.roll, clamp(p.steer, -1, 1) * 0.16 * (1 - near) + 0.12 * Math.sin(a.yaw) * clamp(wy / 6, -1, 1), 4, dt);
  // ---- skis brought parallel to the landing
  p.up.lerp(p.landN, 1 - Math.exp(-lerp(1.4, 3.2, assist) * (1 + 2.5 * near) * dt)).normalize();
  const n = p.up, hx = Math.sin(p.air0), hz = -Math.cos(p.air0); F.set(hx, -(hx * n.x + hz * n.z) / Math.max(0.2, n.y), hz).normalize(); R.crossVectors(F, n); const cy = Math.cos(a.yaw), sy = Math.sin(a.yaw); s.heading = Math.atan2(F.x * cy + R.x * sy, -F.z * cy - R.z * sy); M.makeBasis(R, n, F.negate()); s.quat.setFromRotationMatrix(M);      // the compass heading of the take-off is kept while the body tilts to the landing
  s.quat.multiply(Q.setFromAxisAngle(Y, -a.yaw)).multiply(Q.setFromAxisAngle(X, a.pitch)).multiply(Q.setFromAxisAngle(Z, -a.roll));
  // ---- legs and feet
  const upright = 0.5 + 5 * smoothstep(0.05, 0.4, s.airTime); s.lean = damp(s.lean, 0, upright, dt); s.edge = damp(s.edge, 0, upright + 1, dt);      // thrown out of a turn he first rises, then straightens: his feet must not go back into the snow
  p.leanV = p.edgeV = 0; p.yawV = wy * 0.3;
  const rest = near > 0.05 ? 0.97 : s.grab ? 0.64 : lerp(0.88, 0.66, compact); p.h = damp(p.h, rest, 7, dt); p.hv = 0;
  s.flex = clamp01((1.02 - p.h) / 0.52); s.load = damp(s.load, 0, 20, dt); s.spray = damp(s.spray, 0, 8, dt);
  A.set(Math.sin(s.lean) * p.h, Math.cos(s.lean) * p.h, 0).applyQuaternion(s.quat); s.pos.copy(s.com).sub(A); s.normal.copy(p.up);
  const g = p.map.height(s.pos.x, s.pos.z);
  if (s.pos.y <= g) land(p, g); else if (s.com.y - p.map.height(s.com.x, s.com.z) < 0.34) { if (stumble(s)) { const m = p.map, x = s.com.x + Math.sin(s.heading) * 0.7, z = s.com.z - Math.cos(s.heading) * 0.7; if (m.height(x, z) < m.height(s.com.x, s.com.z) - 0.2) s.pos.set(x, 0, z); else s.pos.copy(s.com); land(p, m.height(s.pos.x, s.pos.z)); } else p.crash('landing'); }
}

/** A hop, or slow and upright: stepping off a lip or skimming a bump is not a fall. */
const stumble = (s) => s.airTime < 0.2 || (s.velCom.length() < 5 && Math.abs(s.air.yaw) < 0.8 && Math.abs(s.air.pitch) < 0.8);

function land(p, ground) {
  const s = p.state, assist = p.assist, up = A.set(0, 1, 0).applyQuaternion(s.quat); C.copy(up);
  p.F.set(0, 0, -1).applyQuaternion(s.quat); p.sampleNormal(s.pos.x, s.pos.z); p.map.surface(s.pos.x, s.pos.z, s.surface); s.surface.powder = clamp01(1 - s.surface.piste) * (1 - 0.85 * s.surface.rock);
  const vn = Math.max(0, -s.velCom.dot(p.N)), tilt = Math.acos(clamp(C.dot(p.N), -1, 1)), soft = 1 - 0.3 * s.surface.powder * p.conditions.fresh * 2;
  VV.copy(s.velCom).addScaledVector(p.N, -s.velCom.dot(p.N)); const vt = VV.length(); let beta = vt > 2 ? Math.atan2(-p.R.dot(VV), p.F.dot(VV)) : 0;
  const off = Math.abs(beta), miss = p.ski.twin ? Math.min(off, Math.PI - off) + (off > Math.PI / 2 ? 0.12 : 0) : off, hit = vn * soft;
  const clean = clamp01(1 - Math.max(0, tilt - 0.16) / 0.9 - Math.max(0, miss - 0.14) / 1.15 - Math.max(0, hit - 4.2) / 9), rotation = { yaw: s.air.yaw, pitch: s.air.pitch }, airTime = s.airTime;
  const bad = hit > lerp(8.6, 12.5, assist) || !stumble(s) && (tilt > lerp(36, 58, assist) * DEG || miss > (lerp(42, 72, assist) + 45 * smoothstep(0.95, 0.45, airTime)) * DEG);
  if (p.announced) p.bus?.emit('land', { impact: vn, airTime, clean: bad ? 0 : clean, rotation });
  s.pos.y = ground; s.airborne = false; s.landIn = 0; s.grab = null; s.air.yaw = s.air.pitch = s.air.roll = 0; s.vel.copy(VV);
  if (bad) { p.crash('landing'); return; }
  s.vel.multiplyScalar(1 - 0.012 * hit - 0.12 * s.surface.powder * clamp01(hit / 8)); p.hv = -vn; p.tone = G; p.legF = 0; p.an = G; p.leanV = 0; p.spinV = p.flipV = 0; p.yawV = 0; p.slow = s.vel.length() < 1.7;
  if (p.announced || hit > 2) s.wobble = Math.min(0.95, s.wobble + (1 - clean) * lerp(1.0, 0.6, assist)); p.frame();
}
