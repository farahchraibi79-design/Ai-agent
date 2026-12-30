/**
 * First person: a camera on the goggles. It sits where the head of the model really is, follows the line with the eyes, keeps the horizon
 * mostly level the way the inner ear does, and lets the hands and the ski tips live at the bottom of the picture.
 */
import * as THREE from 'three';
import { clamp, headingOf, lerp, smoothstep, wrapAngle } from '../../core/math.js';
import { AngleSpring, Glide, Operator, Spring } from './spring.js';
import { smoothHeight } from './ground.js';
import { Line } from './line.js';

const DEG = Math.PI / 180, EYES = new THREE.Vector3(0, 0.05, -0.13), PALM = new THREE.Vector3(0, -0.07, 0), E = new THREE.Vector3(), H = new THREE.Vector3(), AHEAD = 0.07, ROOM = 0.29;   // m: eyes in the frame of the head bone, clearance of the lens, distance to keep from the gloves

export class Helmet extends Operator {
  constructor(ctx) {
    super(ctx); this.line = new Line(ctx); const S = () => new Spring(), G = () => new Glide(), A = () => new AngleSpring();
    this.x = G(); this.y = G(); this.z = G(); this.yaw = A(); this.pitch = S(); this.roll = S(); this.fov = S(); this.spin = A(); this.flip = A(); this.trust = S(); this.look = S(); this.fall = S(); this.up = S(); this.lift = S(); this.vx = S(); this.vz = S(); this.course = 0;
  }
  cut(s, out) { this.fresh = true; this.line.reset(); this.course = s.heading; this.update(0, s, out); this.fresh = false; }
  /** Eyes of the model, or their usual place when there is no model. */
  eyes(s) {
    const head = this.ctx.game?.skier?.bones?.head; if (head?.isObject3D) { head.updateWorldMatrix(true, false); E.copy(EYES).applyMatrix4(head.matrixWorld); if (E.distanceToSquared(s.com) < 4) return E; }
    E.set(0, lerp(0.72, 0.5, s.tuck ?? 0), -0.42).applyQuaternion(s.quat); return E.add(s.com);
  }
  /** Distance from the lens to the nearest glove: in a tuck they come up to the chin and would be cut open by the near plane. */
  gloves(x, y, z) {
    const b = this.ctx.game?.skier?.bones; let d = 9; if (!b?.hand_L?.isObject3D) return d; for (let i = 0; i < 2; i++) { const h = i ? b.hand_R : b.hand_L; h.updateWorldMatrix(true, false); H.copy(PALM).applyMatrix4(h.matrixWorld); d = Math.min(d, Math.hypot(H.x - x, H.y - y, H.z - z)); } return d;
  }
  update(dt, s, out) {
    const { map, camera } = this.ctx, cut = this.fresh, calm = this.calm; this.dt = dt;
    const v = s.airborne || s.crashed ? s.velCom : s.vel, e = this.eyes(s); if (cut) { this.x.set(e.x, v.x); this.z.set(e.z, v.z); this.y.set(e.y, v.y); }
    const x = this.track(this.x, e.x, 13), y = this.track(this.y, e.y, 9), z = this.track(this.z, e.z, 13), vx = this.go(this.vx, v.x, 14), vz = this.go(this.vz, v.z, 14), vh = Math.hypot(vx, vz), fall = this.go(this.fall, s.crashed ? 1 : 0, 5);
    const base = s.heading - (s.airborne ? s.air.yaw : 0); if (!s.crashed) this.course = vh > 0.3 ? base + wrapAngle(headingOf(vx, vz) - base) * smoothstep(0.3, 2.5, vh) : base;   // where he goes, whatever trick he spins
    // eyes on the line: into the turn first, then to the next gate
    const L = this.line.read(x, z, this.course, vh), trust = this.go(this.trust, L.trust, 2.5), lead = s.crashed ? 0 : clamp(s.curve * vh, -1.5, 1.5), look = this.go(this.look, clamp(wrapAngle(L.heading - this.course) * trust * 0.35 + lead * 0.24, -0.42, 0.42), 4.5), yaw = this.go(this.yaw, this.course, 9) + look;
    const ux = Math.sin(yaw), uz = -Math.cos(yaw), far = clamp(vh * 0.9, 9, 26), slope = Math.atan2(smoothHeight(map, x + ux * far, z + uz * far, ux, uz, 6) - smoothHeight(map, x, z, ux, uz, 6), far), portrait = smoothstep(1.25, 0.55, camera.aspect);
    const fast = smoothstep(4, 34, vh), pitch = this.go(this.pitch, slope * 0.92 - (lerp(18, 13, portrait) * (1 - 0.32 * fast) + 7 * this.go(this.up, s.airborne ? 1 : 0, 3.5)) * DEG * (1 - fall), 5);
    const spin = this.go(this.spin, s.airborne && !calm ? s.air.yaw : 0, 18), flip = this.go(this.flip, s.airborne && !calm ? s.air.pitch : 0, 18), roll = this.go(this.roll, calm ? 0 : lerp(0.4 * s.lean + (s.airborne ? 0.6 * s.air.roll : 0), 0.35 * Math.sign(s.lean || 1), fall), 7);
    out.fov = 2 * Math.atan(Math.min(1.66 / camera.aspect, Math.tan(this.go(this.fov, lerp(82, 90, portrait) + (calm ? 1 : 4) * fast, 3) * DEG * 0.5))) / DEG; out.yaw = yaw + spin; out.pitch = clamp(pitch, -1.3, 1) + flip; out.roll = roll;
    const c = Math.cos(out.pitch) * AHEAD, lx = Math.sin(out.yaw) * c, ly = Math.sin(out.pitch) * AHEAD, lz = -Math.cos(out.yaw) * c, lift = this.go(this.lift, clamp((ROOM - this.gloves(e.x + lx, e.y + ly, e.z + lz)) * 1.1, 0, 0.2), 5); out.pos.set(x + lx, y + ly + lift, z + lz); out.near = 0.05; const low = map.height(out.pos.x, out.pos.z) + 0.32; if (out.pos.y < low) out.pos.y = low;
  }
}
