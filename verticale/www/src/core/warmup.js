/**
 * Shader programs. three.js compiles a program the first time something is drawn with it, one after the other, which freezes the game for as long as the
 * driver needs. Here every program is requested as soon as its material exists, all of them compile side by side (and next to the downloads), and before the
 * loading screen goes away everything has been drawn once into a corner of the picture: the GPU's own pipelines are built at the first draw.
 *   add(objects)      right after creating materials; objects need not be in the scene
 *   await finish(f)   f(0..1) as the programs become ready
 * and for a whole mountain: begin(), add()..., finish(), then draw(render), which calls render() with everything visible
 */
import * as THREE from 'three';
import { pulse } from './bytes.js';

const SIDE = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide }, sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));       // like WebGLShadowMap

/** Parts that wait for their clothes (a mesh straight out of a file) have no light uniforms yet: drawing them would be an error. */
const ready = (m) => m.isShaderMaterial || m.fog === false || m.userData.patched === true;

export class Warmup {
  constructor(ctx) { this.ctx = ctx; this.objects = new Set(); /** Between begin() and draw(): what add() receives is drawn at the end. */ this.collecting = false; this.plain = new Map(); this.sources = new Set(); this.shade = new THREE.Scene(); }
  begin() { this.collecting = true; }
  /** Lights of the scene have changed (day, night): the programs of the shadow pass depend on their number too. */
  lights(n) { while (this.shade.children.length > n) this.shade.remove(this.shade.children[0]); while (this.shade.children.length < n) this.shade.add(new THREE.DirectionalLight()); }
  add(objects) {
    const { renderer, camera, scene, post } = this.ctx, list = []; for (const o of objects) o.traverse((q) => { if ((q.isMesh || q.isPoints || q.isLine) && ready(q.material) && !q.userData.rare) list.push(q); }); for (const o of list) { if (this.collecting) this.objects.add(o); this.#keep(o.material); }
    const target = renderer.getRenderTarget(), pass = (items, into) => renderer.compile({ traverse: (f) => items.forEach(f), traverseVisible() {} }, camera, into); renderer.setRenderTarget(post.rt);      // programs depend on where they draw
    pass(list, scene); this.lights(scene.children.reduce((n, g) => n + g.children.filter((l) => l.isDirectionalLight).length, 0)); pass(list.filter((o) => o.castShadow).map((o) => this.#caster(o)), this.shade); renderer.setRenderTarget(target);
  }
  /** three.js forgets the source of a ShaderMaterial with the last material that used it, and would compile the same program again for the next mountain: the first material of each source stays. */
  #keep(m) { if (!m.isShaderMaterial || m.isRawShaderMaterial) return; const k = m.vertexShader + m.fragmentShader; if (!this.sources.has(k)) { this.sources.add(k); m.dispose = () => {}; } }
  /** The object as the shadow pass will see it (see getDepthMaterial in WebGLShadowMap). */
  #caster(o) {
    const m = o.material, side = m.shadowSide ?? SIDE[m.side], test = m.alphaToCoverage ? 0.5 : m.alphaTest; let d = o.customDepthMaterial;
    if (!d) { const k = `${side}|${test}|${!!m.map}|${!!m.alphaMap}`; d = this.plain.get(k); if (!d) this.plain.set(k, (d = new THREE.MeshDepthMaterial())); } d.side = side; d.alphaTest = test; d.map = m.map ?? null; d.alphaMap = m.alphaMap ?? null;
    return Object.create(o, { material: { value: d } });
  }
  async finish(onProgress = () => {}) {
    const programs = this.ctx.renderer.info.programs, start = performance.now(), wait = new Set(programs.filter((p) => !p.isReady())), all = wait.size;
    while (wait.size && performance.now() - start < 90000) { await sleep(30); for (const p of wait) if (p.isReady()) { wait.delete(p); pulse.beat(); } onProgress(1 - wait.size / all); }
    for (const p of programs) if (!p.kept) { p.kept = true; p.usedTimes++; }      // programs stay for the session: another mountain or time of day needs the same ones
    onProgress(1);
  }
  draw(render) {
    const { post, renderer } = this.ctx, rt = post.rt, hidden = [], counts = []; for (const o of this.objects) for (let q = o; q; q = q.parent) if (!q.visible) { hidden.push(q); q.visible = true; }
    for (const o of this.objects) if (o.geometry.isInstancedBufferGeometry && !(o.geometry.instanceCount > 0)) { counts.push([o.geometry, o.geometry.instanceCount]); o.geometry.instanceCount = 1; }
    rt.scissorTest = true; rt.scissor.set(0, 0, 16, 16); try { render(); } finally { rt.scissorTest = false; rt.scissor.set(0, 0, rt.width, rt.height); for (const q of hidden) q.visible = false; for (const [g, n] of counts) g.instanceCount = n; }
    this.end(); return this.#settled(renderer.getContext());
  }
  /** Forgets the objects (they belong to a mountain, which must be able to leave the memory). */
  end() { this.collecting = false; this.objects.clear(); for (const d of this.plain.values()) d.map = d.alphaMap = null; }
  /** The GPU process has gone through everything that was sent. */
  async #settled(gl) { const s = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0), t = performance.now(); gl.flush(); while (performance.now() - t < 20000) { await sleep(8); const r = gl.clientWaitSync(s, 0, 0); if (r !== gl.TIMEOUT_EXPIRED) break; } gl.deleteSync(s); }
}
