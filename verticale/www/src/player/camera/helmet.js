/**
 * First person: a camera on the goggles. It sits where the head of the model really is, follows the line with the eyes, keeps the horizon
 * mostly level the way the inner ear does, and lets the hands and the ski tips live at the bottom of the picture.
 */
import * as THREE from 'three';
import { clamp, headingOf, lerp, smoothstep, wrapAngle } from '../../core/math.js';
import { AngleSpring, Glide, Operator, Spring } from './spring.js';
import { smoothHeight } from './ground.js';
import { Line } from './line.js';

const DEG = Math.PI / 180, EYES = new THREE.Vector3(0, 0.05, -0.13), PALM = new THREE.Vector3(0, -0.07, 0), E = new THREE.Vector3(), H = new THREE.Vector3(), BACK = 0.14, DROP = -0.02;   // m: eyes in the frame of the head bone; the lens sits behind and below them (the body around it is not drawn from inside)

export class Helmet extends Operator {
  constructor(ctx) {
    super(ctx); this.line = new Line(ctx); const S = () => new Spring(), G = () => new Glide(), A = () => new AngleSpring();
    this.x = G(); this.y = G(); this.z = G(); this.yaw = A(); this.pitch = S(); this.roll = S(); this.fov = S(); this.spin = A(); this.flip = A(); this.trust = S(); this.look = S(); this.fall = S(); this.up = S(); this.ahead = S(); this.vx = S(); this.vz = S(); this.course = 0;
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
    const fast = smoothstep(4, 34, vh), half = Math.atan(Math.min(2 / camera.aspect, Math.tan(this.go(this.fov, lerp(90, 92, portrait) + (calm ? 1 : 4) * fast, 3) * DEG * 0.5)));
    const level = -Math.atan(0.82 * Math.tan(half)), dip = slope * 0.92 - (22 + 5 * this.go(this.up, s.airborne ? 1 : 0, 3.5)) * DEG * (1 - fall), pitch = this.go(this.pitch, Math.max(dip, Math.min(level, slope * 0.92)), 5);        // skis and gloves at the bottom, but the mountains across the valley stay in the picture
    const spin = this.go(this.spin, s.airborne && !calm ? s.air.yaw : 0, 18), flip = this.go(this.flip, s.airborne && !calm ? s.air.pitch : 0, 18), roll = this.go(this.roll, calm ? 0 : lerp(0.4 * s.lean + (s.airborne ? 0.6 * s.air.roll : 0), 0.35 * Math.sign(s.lean || 1), fall), 7);
    out.fov = (2 * half) / DEG; out.yaw = yaw + spin; out.pitch = clamp(pitch, -1.3, 1) + flip; out.roll = roll; out.near = 0.05;
    const cp = Math.cos(out.pitch), sp = Math.sin(out.pitch), sy = Math.sin(out.yaw), cy = Math.cos(out.yaw), b = -BACK * cp + DROP * sp; out.pos.set(x + sy * b, y - BACK * sp - DROP * cp, z - cy * b); const more = this.go(this.ahead, this.#shoulders(out, half, camera.aspect), 9); out.pos.x += sy * cp * more; out.pos.y += sp * more; out.pos.z -= cy * cp * more; const low = map.height(out.pos.x, out.pos.z) + 0.32; if (out.pos.y < low) out.pos.y = low;
  }
  /** The trunk is not drawn from here, so nobody may see where the sleeves begin: how far (m) the lens must move forward to have both shoulders behind it. Only happens in tricks. */
  #shoulders(out, half, aspect) {
    const R = this.ctx.game?.skier?.pose?.rig?.shoulder; if (!R) return 0; const cp = Math.cos(out.pitch), sp = Math.sin(out.pitch), sy = Math.sin(out.yaw), cy = Math.cos(out.yaw), ty = Math.tan(half), tx = ty * aspect; let need = 0;
    for (let i = 0; i < 2; i++) { const x = R[i].x - out.pos.x, y = R[i].y - out.pos.y, z = R[i].z - out.pos.z, f = (x * sy - z * cy) * cp + y * sp, r = x * cy + z * sy, u = y * cp - (x * sy - z * cy) * sp; if (f > 0 && Math.abs(r) < f * tx + 0.12 && Math.abs(u) < f * ty + 0.12) need = Math.max(need, f + 0.05); } return Math.min(need, 0.42);
  }
}
