/** HDR frame: scene -> tone mapped canvas. (bootstrap version: direct to screen) */
import * as THREE from 'three';
export class Post {
  constructor(ctx) { this.ctx = ctx; ctx.renderer.toneMapping = THREE.ACESFilmicToneMapping; ctx.renderer.toneMappingExposure = 0.62; }
  setSize(w, h, dpr) {}
  /** fx: { speed 0..1 (motion blur), impact 0..1, focus: metres|null, fade 0..1 } */
  render(scene, camera, dt, fx) { this.ctx.renderer.render(scene, camera); }
  dispose() {}
}
