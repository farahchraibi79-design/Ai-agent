/**
 * The home screen's view of each mountain: a fixed belvedere above a piste, facing the great summits, drifting very slowly.
 * The splash picture is this exact view (tools/ui/stills.mjs), so the game wakes up out of its own loading screen.
 * Belvederes are found by tools/ui/bake.mjs and stored in profiles.json: view = [x, height above ground, z, bearing (rad) of the subject, its elevation angle (rad)].
 */
import * as THREE from 'three';

const T = new THREE.Vector3();
export function placeView(cam, map, v, time, w, h) {
  const tall = h > w, fov = tall ? 54 : 41, sway = Math.sin(time * 0.045) * 0.055, yaw = v[3] + sway, half = (fov * Math.PI) / 360;
  const f = tall ? 0.27 : 0.37, pitch = v[4] - Math.atan((1 - 2 * f) * Math.tan(half));        // subject at the fraction f from the top
  const side = Math.sin(time * 0.045) * 6, x = v[0] + Math.cos(v[3]) * side, z = v[2] + Math.sin(v[3]) * side;
  cam.position.set(x, Math.max(map.height(v[0], v[2]) + v[1], map.height(x, z) + 2) + 0.4 * Math.sin(time * 0.07), z);
  T.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(100).add(cam.position); cam.fov = fov; cam.updateProjectionMatrix(); cam.lookAt(T);
}
/** Alternates the belvedere with the television cameras that follow the skier. */
export class Panorama {
  constructor(ui) { this.ui = ui; this.t = 0; this.shot = 'view'; this.left = 22; }
  start() { this.t = 0; this.shot = 'view'; this.left = 22; }
  update(dt, view) {
    const g = this.ui.game, map = g.ctx.map; if (!map || !g.rig) return; if (!view) { this.release(); return; } if (!this.ui.calm) this.t += dt; this.left -= dt;
    if (this.left <= 0 && !this.ui.calm) { const next = this.shot === 'view' ? 'tv' : 'view', go = () => { this.shot = next; this.left = next === 'tv' ? 16 : 24; if (next === 'tv') g.rig.setMode('tv'); }; this.left = 1; if (g.transition) g.transition(go); else go(); }
    const cam = g.ctx.camera, w = innerWidth, h = innerHeight; if (this.shot === 'tv') { cam.setViewOffset(w, h, 0, h * (h > w ? 0.17 : 0.07), w, h); this.shifted = true; }      // the skier stays above the title
    else { this.#straight(); if (g.rig.mode !== 'free') g.rig.setMode('free'); placeView(cam, map, view, this.t, w, h); }
  }
  #straight() { if (this.shifted) { this.shifted = false; this.ui.game.ctx.camera.clearViewOffset(); } }
  release() { const g = this.ui.game; this.#straight(); if (!this.ui.stage.on && g.rig?.mode === 'free') g.rig.setMode('tv'); }
}
