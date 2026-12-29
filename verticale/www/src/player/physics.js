/** Skier dynamics. (bootstrap version: point mass that carves; replaced by the full model) */
import * as THREE from 'three';
import { clamp, damp, wrapAngle, DEG } from '../core/math.js';
const G = 9.81, N = new THREE.Vector3(), F = new THREE.Vector3(), R = new THREE.Vector3(), M = new THREE.Matrix4();

export function createSkierState() {
  return { pos: new THREE.Vector3(), vel: new THREE.Vector3(), quat: new THREE.Quaternion(), normal: new THREE.Vector3(0, 1, 0), heading: 0, speed: 0, edge: 0, lean: 0, skid: 0, flex: 0.35, tuck: 0, brake: 0, load: 1,
    airborne: false, airTime: 0, air: { yaw: 0, pitch: 0, roll: 0 }, grab: null, spray: 0, spraySide: 1, surface: { piste: 1, mogul: 0, rock: 0, powder: 0 }, crashed: false, crashTime: 0, pole: { side: 0, phase: 0 }, distance: 0, time: 0,
    skis: [-1, 1].map(() => ({ pos: new THREE.Vector3(), quat: new THREE.Quaternion(), edge: 0, load: 0.5, contact: true })) };
}
export class SkierPhysics {
  constructor(map, obstacles, bus, params = {}) { this.map = map; this.obstacles = obstacles; this.bus = bus; this.state = createSkierState(); }
  reset(x, z, headingDeg, speed = 0) {
    Object.assign(this.state, createSkierState()); const s = this.state; s.heading = headingDeg * DEG; s.pos.set(x, this.map.height(x, z), z); s.vel.set(Math.sin(s.heading) * speed, 0, -Math.cos(s.heading) * speed); this.step(1e-4, { steer: 0, tuck: 0, brake: 0 });
  }
  step(dt, input) {
    const s = this.state; this.map.normal(s.pos.x, s.pos.z, N); s.normal.copy(N);
    s.edge = damp(s.edge, input.steer * 55 * DEG, 6, dt); s.tuck = damp(s.tuck, input.tuck, 5, dt); s.brake = damp(s.brake, input.brake, 6, dt);
    const v = Math.max(s.vel.length(), 0.5), radius = 16 * Math.cos(s.edge) + 3; s.heading = wrapAngle(s.heading + Math.sign(s.edge) * Math.min(1.6, (v / radius) * Math.min(1, Math.abs(s.edge) * 2.4)) * dt);
    F.set(Math.sin(s.heading), 0, -Math.cos(s.heading)); F.addScaledVector(N, -F.dot(N)).normalize(); R.crossVectors(F, N);
    s.vel.y -= G * dt; s.vel.addScaledVector(N, -s.vel.dot(N)); const lat = s.vel.dot(R), grip = clamp(14 * (1 - 0.7 * s.brake) * dt, 0, Math.abs(lat)); s.vel.addScaledVector(R, -Math.sign(lat) * grip);
    const drag = (0.0042 - 0.0022 * s.tuck) * v * v + 0.35 + s.brake * 6; s.vel.multiplyScalar(Math.max(0, 1 - (drag * dt) / v));
    s.pos.addScaledVector(s.vel, dt); s.pos.y = this.map.height(s.pos.x, s.pos.z); s.speed = s.vel.length(); s.distance += s.speed * dt; s.time += dt; s.lean = Math.atan2(Math.sign(s.edge) * (v * v) / (radius * G) * Math.min(1, Math.abs(s.edge) * 2), 1); s.lean = clamp(s.lean, -1, 1); s.spray = clamp(Math.abs(s.edge) * v / 22, 0, 1); s.spraySide = -Math.sign(s.edge) || 1;
    M.makeBasis(R, N, F.clone().negate()); s.quat.setFromRotationMatrix(M);
    for (let i = 0; i < 2; i++) { const k = s.skis[i]; k.pos.copy(s.pos).addScaledVector(R, i ? 0.17 : -0.17); k.quat.copy(s.quat); k.edge = s.edge; }
    return s;
  }
}
