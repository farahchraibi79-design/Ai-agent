/**
 * HDR frame. scene -> half-float target (MSAA from ctx.quality) -> bloom pyramid, shafts -> one final pass: sharpening, ground streaks,
 * bloom, sun veil and lens, exposure, filmic grade (3D table), vignette, grain, dithering -> canvas.
 * The look of the current time / weather comes from ctx.env.look (world/sky/presets.js).
 */
import * as THREE from 'three';
import { buildLut } from './post/grade.js';
import { DOF, DOWN, FINAL, FINAL_VERT, METER, SHAFTS, UP, VERT } from './post/shaders.js';

const LOOK = { exposure: 1.1, key: 0.4, adapt: [0.92, 1.6], bloom: 0.05, vignette: 0.35, grain: 0.012, streak: 0.4, shafts: 0, grade: {} };

export class Post {
  constructor(ctx) {
    this.ctx = ctx; const r = ctx.renderer; r.toneMapping = THREE.NoToneMapping; r.info.autoReset = false;
    this.w = this.h = 1; this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.scene = new THREE.Scene(); this.scene.matrixWorldAutoUpdate = false;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad = new THREE.Mesh(g); this.quad.frustumCulled = false; this.scene.add(this.quad);
    const U = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { value: v }])), mat = (fragmentShader, uniforms, extra = {}) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader, uniforms: U(uniforms), depthTest: false, depthWrite: false, ...extra });
    this.karis = mat(DOWN, { t: null, px: new THREE.Vector2() }, { defines: { KARIS: 1 } }); this.down = mat(DOWN, { t: null, px: new THREE.Vector2() });
    this.up = mat(UP, { t: null, px: new THREE.Vector2(), k: 1 }, { transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    this.shafts = mat(SHAFTS, { t: null, uSun: new THREE.Vector2() });
    this.u = U({ tScene: null, tBloom: null, tShafts: null, tMeter: null, uAdapt: new THREE.Vector3(), tLut: null, uPx: new THREE.Vector2(), uSun: new THREE.Vector3(), uSunTint: new THREE.Vector3(1, 1, 1), uGrain: new THREE.Vector3(), uExposure: 1, uBloom: 0.05, uSharp: 0.16, uVignette: 0.3, uFade: 1,
      uImpact: 0, uAspect: 1, uStreak: 0.4, uShaft: 0, uMotion: new THREE.Vector4(), uSkier: new THREE.Vector4(0.5, 0.5, 0.1, 0.1), uFoe: new THREE.Vector3(), uGround: new THREE.Vector3(0, 1, 0), uRayX: new THREE.Vector3(), uRayY: new THREE.Vector3(), uRayZ: new THREE.Vector3() });
    this.meter = mat(METER, { t: null, k: 1 }, { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor }); this.meterRt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); this.snap = true; this.eye = new THREE.Vector3(); this.last = new THREE.Vector3();
    this.dof = mat(DOF, { t: null, tDepth: null, uLens: new THREE.Vector4(), uAspect: 1 }); this.finals = new Map(); this.look = null; this.v = new THREE.Vector3(); this.n = 0; this.setLook(LOOK);
  }
  /** Called by the sky when the time or the weather changes. */
  setLook(look) { this.look = { ...LOOK, ...look }; this.snap = true; this.u.tLut.value?.dispose(); this.u.tLut.value = buildLut(this.look.grade); }
  setSize(w, h, dpr) {
    const W = Math.max(2, Math.floor(w * dpr)), H = Math.max(2, Math.floor(h * dpr)), q = this.ctx.quality, key = `${W}|${H}|${q.msaa}|${q.bloom}`; if (key === this.key && this.rt) return; this.key = key;
    this.#free(); this.w = W; this.h = H; const target = (x, y, o = {}) => new THREE.WebGLRenderTarget(x, y, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, ...o });
    this.rt = target(W, H, { depthBuffer: true, samples: q.msaa, resolveDepthBuffer: false }); this.u.tScene.value = this.rt.texture; this.u.uPx.value.set(1 / W, 1 / H); this.u.uAspect.value = W / H;
    this.mips = []; if (q.bloom) { let x = W, y = H; for (let i = 0; i < 6 && Math.min(x, y) > 12; i++) { x = Math.max(1, x >> 1); y = Math.max(1, y >> 1); this.mips.push(target(x, y)); } this.shaftRt = target(Math.max(1, W >> 2), Math.max(1, H >> 2)); }
  }
  #free() { this.rt?.dispose(); if (this.sharp) { this.sharp.depthTexture.dispose(); this.sharp.dispose(); this.blurred.dispose(); this.sharp = this.blurred = null; } this.mips?.forEach((m) => m.dispose()); this.shaftRt?.dispose(); this.rt = this.shaftRt = null; this.mips = []; }
  /** Targets of the photo lens (depth of field), only created when a picture asks for it. */
  #lens() {
    if (!this.sharp) { const o = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }; this.sharp = new THREE.WebGLRenderTarget(this.w, this.h, { ...o, samples: this.ctx.quality.msaa, depthTexture: new THREE.DepthTexture(this.w, this.h, THREE.UnsignedIntType) }); this.blurred = new THREE.WebGLRenderTarget(this.w, this.h, { ...o, depthBuffer: false }); }
    return this.sharp;
  }
  #pass(material, target) { this.quad.material = material; this.ctx.renderer.setRenderTarget(target); this.ctx.renderer.render(this.scene, this.cam); }
  #final(defines) {
    const key = defines.join(); let m = this.finals.get(key);
    if (!m) { m = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: FINAL_VERT, fragmentShader: FINAL, uniforms: this.u, defines: Object.fromEntries(defines.map((d) => [d, 1])), depthTest: false, depthWrite: false }); this.finals.set(key, m); }
    return m;
  }
  /** fx: { speed 0..1 (motion blur), impact 0..1, focus: metres|null, fade 0..1 (1 = black) } */
  render(scene, camera, dt, fx) {
    const { renderer: r, env, quality: q } = this.ctx, u = this.u, look = this.look; if (!this.rt) return; r.info.reset();
    const auto = r.autoClear, focus = fx.focus > 0 && q.tier !== 'low'; let src = this.rt; if (focus) src = this.#lens();
    r.setRenderTarget(src); r.autoClear = true; r.render(scene, camera);
    if (focus) { const d = this.dof.uniforms; d.t.value = src.texture; d.tDepth.value = src.depthTexture; d.uAspect.value = this.w / this.h; d.uLens.value.set(camera.near, camera.far, fx.focus, 0.055); r.autoClear = false; this.#pass(this.dof, this.blurred); src = this.blurred; }
    u.tScene.value = src.texture;
    this.#view(camera, env, fx, dt); r.autoClear = false;
    const eye = this.eye.setFromMatrixPosition(camera.matrixWorld); if (eye.distanceTo(this.last) > 12) this.snap = true; this.last.copy(eye);
    // Exposure drifts toward the brightness of the picture, like a television camera; at once after a cut.
    this.meter.uniforms.t.value = src.texture; this.meter.uniforms.k.value = this.snap ? 1 : 1 - Math.exp(-dt / 0.9); this.snap = false; this.#pass(this.meter, this.meterRt); u.tMeter.value = this.meterRt.texture; u.uAdapt.value.set(Math.log2(look.key / look.exposure), ...look.adapt);
    const defs = [q.msaa ? 'SHARPEN' : 'FXAA'], bloom = this.mips.length > 2;
    if (bloom) {
      const M = this.mips; for (let i = 0; i < M.length; i++) { const m = i ? this.down : this.karis; m.uniforms.t.value = src.texture; m.uniforms.px.value.set(1 / src.width, 1 / src.height); this.#pass(m, M[i]); src = M[i]; }
      const shaft = look.shafts * u.uSun.value.z; u.uShaft.value = shaft; if (shaft > 0.001) { this.shafts.uniforms.t.value = M[1].texture; this.shafts.uniforms.uSun.value.set(u.uSun.value.x, u.uSun.value.y); this.#pass(this.shafts, this.shaftRt); }
      for (let i = M.length - 1; i > 0; i--) { this.up.uniforms.t.value = M[i].texture; this.up.uniforms.px.value.set(1 / M[i].width, 1 / M[i].height); this.up.uniforms.k.value = 0.62; this.#pass(this.up, M[i - 1]); }
      u.tBloom.value = M[0].texture; u.tShafts.value = this.shaftRt.texture; defs.push('BLOOM');
    }
    if (u.uMotion.value.x > 0.001) defs.push('MOTION'); if (fx.impact > 0.01) defs.push('IMPACT');
    this.#pass(this.#final(defs), null); r.autoClear = auto;
  }
  #view(camera, env, fx, dt) {
    const u = this.u, look = this.look, v = this.v, e = camera.matrixWorld.elements, P = camera.projectionMatrix.elements, s = this.ctx.player, x = 1 / P[0], y = 1 / P[5];
    u.uRayX.value.set(e[0] * x, e[1] * x, e[2] * x); u.uRayY.value.set(e[4] * y, e[5] * y, e[6] * y); u.uRayZ.value.set(-e[8], -e[9], -e[10]);
    // Sun on screen, with a margin outside the frame where the veil fades out.
    const dir = env.lensDir ?? env.sunDir; v.copy(dir).transformDirection(camera.matrixWorldInverse); const front = -v.z;
    if (front > 0.05 && look.lens !== 0) { const sx = (v.x / front) * P[0], sy = (v.y / front) * P[5], out = Math.max(Math.abs(sx), Math.abs(sy)); u.uSun.value.set(sx * 0.5 + 0.5, sy * 0.5 + 0.5, (look.lens ?? 1) * Math.max(0, 1 - Math.max(0, out - 0.98) * 25)); } else u.uSun.value.z = 0;
    const c = this.ctx.u.uSunColor.value, m = Math.max(c.x, c.y, c.z, 1e-4); u.uSunTint.value.copy(c).multiplyScalar((look.veil ?? 1) / m);
    u.uExposure.value = look.exposure * (env.adapt ?? 1); u.uBloom.value = look.bloom; u.uVignette.value = look.vignette; u.uFade.value = 1 - (fx.fade ?? 0); u.uImpact.value = fx.impact ?? 0; u.uStreak.value = look.streak;
    this.n = (this.n + 1) % 64; u.uGrain.value.set(look.grain, (this.n * 61.7) % 97, (this.n * 37.3) % 89);
    // Motion streaks: focus of expansion, height above the snow, skier kept sharp.
    const mo = u.uMotion.value; mo.x = 0; if (!s || !(fx.speed > 0.12) || this.ctx.quality.tier === 'low' || this.ctx.motionBlur === false) return;
    const cam = v.setFromMatrixPosition(camera.matrixWorld).clone(), sp = s.vel.length(); if (sp < 3 || cam.distanceTo(s.pos) > 30) return;
    const d = s.vel.clone().divideScalar(sp), z = d.clone().transformDirection(camera.matrixWorldInverse), f = -z.z; if (Math.abs(f) < 0.25) return; // seen from the side: the camera pans with him
    u.uFoe.value.set(((z.x / f) * P[0]) * 0.5 + 0.5, ((z.y / f) * P[5]) * 0.5 + 0.5, f); u.uGround.value.copy(s.normal); const height = Math.max(0.3, cam.clone().sub(s.pos).dot(s.normal));
    mo.set(sp * 0.011 * Math.min(1, (fx.speed - 0.12) * 2.2), height, 1, 0);
    const c1 = s.pos.clone().addScaledVector(s.normal, 0.85), depth = Math.max(0.6, cam.distanceTo(c1)); c1.project(camera); const rad = (1.25 / depth) * P[5] * 0.5; u.uSkier.value.set(c1.x * 0.5 + 0.5, c1.y * 0.5 + 0.5, rad, rad * 1.05);
  }
  dispose() { this.#free(); this.u.tLut.value?.dispose(); this.meterRt.dispose(); for (const m of [this.meter, this.dof, this.karis, this.down, this.up, this.shafts, ...this.finals.values()]) m.dispose(); this.quad.geometry.dispose(); }
}
