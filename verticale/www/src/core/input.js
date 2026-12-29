/** Unified controls. Reads keyboard here; ui/touch.js writes to `touch`, the native app writes to `tilt`. (bootstrap version) */
import { clamp } from './math.js';
export class Input {
  constructor() {
    this.state = { steer: 0, tuck: 0, brake: 0, jump: false, spin: 0, flip: 0, grab: null };
    this.touch = { active: false, steer: 0, tuck: 0, brake: 0, jump: false, spin: 0, flip: 0, grab: null };
    this.keys = new Set(); this.override = null;      // override: function(dt, state) -> void, used by the autopilot
    addEventListener('keydown', (e) => { this.keys.add(e.code); }); addEventListener('keyup', (e) => this.keys.delete(e.code)); addEventListener('blur', () => this.keys.clear());
  }
  update(dt) {
    const s = this.state, k = this.keys, t = this.touch;
    if (this.override) { this.override(dt, s); return s; }
    s.steer = clamp((k.has('ArrowRight') || k.has('KeyD') ? 1 : 0) - (k.has('ArrowLeft') || k.has('KeyA') ? 1 : 0) + t.steer, -1, 1);
    s.tuck = Math.max(k.has('ArrowUp') || k.has('KeyW') ? 1 : 0, t.tuck); s.brake = Math.max(k.has('ArrowDown') || k.has('KeyS') ? 1 : 0, t.brake);
    s.jump = k.has('Space') || t.jump; s.spin = t.spin; s.flip = t.flip; s.grab = t.grab; return s;
  }
}
