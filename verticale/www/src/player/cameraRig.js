/**
 * The camera crew. `rig.setMode(mode)`, `rig.update(dt, state)` once per frame after the skier has been posed.
 *   'chase'  follow camera of the game           'low'    the same operator, crouched close behind the skis
 *   'fpv'    camera on the goggles               'tv'     television coverage with cuts (menu backdrop, replays)
 *   'orbit'  slow turn around him (finish)       'free'   the rig keeps its hands off ctx.camera: somebody else holds it
 * Set `rig.snap = true` after a teleport or a seek: the next picture is a cut. `rig.pos` and `rig.dir` describe the last picture, `rig.cuts` counts the cuts.
 * The operators (camera/*.js) only fill `view`; nothing is allocated per frame.
 */
import * as THREE from 'three';
import { Chase } from './camera/chase.js';
import { Helmet } from './camera/helmet.js';
import { Orbit } from './camera/orbit.js';
import { Television } from './camera/television.js';

const E = new THREE.Euler(0, 0, 0, 'YXZ'), NEAR = 0.1, close = (m) => m === 'chase' || m === 'low';

export class CameraRig {
  constructor(ctx) {
    this.ctx = ctx; this.mode = 'chase'; this.pos = new THREE.Vector3(); this.dir = new THREE.Vector3(0, 0, -1); this.snap = true; this.cuts = 0; this.asked = false; this.last = new THREE.Vector3(1e9, 0, 0);
    /** Compass yaw, pitch up, roll to the right (rad), vertical field of view (deg), near plane (m). */ this.view = { pos: new THREE.Vector3(), yaw: 0, pitch: 0, roll: 0, fov: 60, near: NEAR };
    this.chase = new Chase(ctx); this.helmet = new Helmet(ctx); this.orbit = new Orbit(ctx); this.tv = new Television(ctx, new Chase(ctx)); this.crane = false; this.time = 0;
  }
  /** Chase and low melt into each other, the finish crane takes over from them in one move, everything else is a cut. */
  setMode(mode) {
    if (!OPERATORS[mode] && mode !== 'free') mode = 'chase'; const was = this.mode, again = mode === was; if (again && this.asked) return; // two callers for one wish
    this.asked = true; this.crane = mode === 'orbit' && close(was) && !this.snap; if (again || !(close(mode) && close(was))) this.snap = true; // asking for the same camera again means a new run
    this.mode = mode; this.chase.wantLow = mode === 'low' ? 1 : 0; this.#firstPerson(mode === 'fpv');
    if (mode === 'free') { const cam = this.ctx.camera; if (cam.near !== NEAR) { cam.near = NEAR; cam.updateProjectionMatrix(); } }
  }
  /** The model may offer to hide what sits in front of its own eyes. */
  #firstPerson(on) { const k = this.ctx.game?.skier; if (k !== this.model) { this.model = k; this.inside = false; } if (on !== Boolean(this.inside)) { this.inside = on; k?.setFirstPerson?.(on); } }

  update(dt, s) {
    this.asked = false; if (this.mode === 'free') return; const gone = Math.hypot(s.com.x - this.last.x, s.com.z - this.last.z); if (gone > 5 + s.speed * dt * 3) { this.snap = true; this.crane = false; } this.last.copy(s.com); // a teleport nobody announced
    const fpv = this.mode === 'fpv'; if (fpv) this.#firstPerson(true); 
    const V = this.view, op = this[OPERATORS[this.mode]]; V.near = NEAR;
    if (this.snap) { const from = this.crane && this.pos.distanceTo(s.com) < 14 ? V : null; this.snap = this.crane = false; if (from) op.cut(s, V, from); else { this.cuts++; op.cut(s, V); } } else { const n = this.tv.cuts; op.update(dt, s, V); if (this.tv.cuts !== n) this.cuts++; }
    this.ctx.motionBlur = this.mode === 'tv' ? !this.tv.sharp : !fpv && this.mode !== 'orbit';     // an action camera, a long lens and a crane film the sun with a very short shutter: gloves, skis and snow are sharp
    // the mountain trembles under an avalanche (fx.impact); a light, smooth rumble that he feels more than he sees
    const quake = this.mode === 'tv' || this.mode === 'orbit' || op.calm ? 0 : Math.min(1, this.ctx.game?.fx?.impact ?? 0) * 0.0045; this.time += dt; const T = this.time, yaw = V.yaw + quake * Math.sin(T * 41) * Math.sin(T * 5.3), pitch = V.pitch + quake * Math.sin(T * 53 + 1) * Math.cos(T * 6.1);
    const cam = this.ctx.camera; cam.position.copy(V.pos); cam.quaternion.setFromEuler(E.set(pitch, -yaw, -V.roll, 'YXZ')); if (cam.fov !== V.fov || cam.near !== V.near) { cam.fov = V.fov; cam.near = V.near; cam.updateProjectionMatrix(); }
    this.pos.copy(V.pos); this.dir.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
  }
}
const OPERATORS = { chase: 'chase', low: 'chase', fpv: 'helmet', tv: 'tv', orbit: 'orbit' };
