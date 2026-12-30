/** Attachments that three.js creates with a render target although nobody reads them: freed here, they cost neither memory nor bandwidth. */
const with_ = (renderer, target, f) => { const before = renderer.getRenderTarget(); renderer.initRenderTarget(target); const p = renderer.properties.get(target), gl = renderer.getContext(); renderer.state.bindFramebuffer(gl.FRAMEBUFFER, p.__webglFramebuffer); f(gl, p); renderer.setRenderTarget(null); renderer.setRenderTarget(before); };

/** A shadow map without its colour picture. */
export function depthOnly(renderer, target) {
  with_(renderer, target, (gl) => { const t = renderer.properties.get(target.texture); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0); gl.deleteTexture(t.__webglTexture); gl.drawBuffers([gl.NONE]); });
}
/** Depth of a picture that is finished, or the single-sample depth behind a multisampled target (its own depth is never resolved). */
export function dropDepth(renderer, target) {
  with_(renderer, target, (gl, p) => { if (!p.__webglDepthbuffer) return; gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, null); gl.deleteRenderbuffer(p.__webglDepthbuffer); p.__webglDepthbuffer = undefined; });
}
/** Tells a tile-based GPU that the samples of a multisampled target have been resolved: nothing of them needs to reach the memory. Call right after rendering into it. */
export function discardSamples(renderer, target) {
  const p = renderer.properties.get(target), fb = p.__webglMultisampledFramebuffer; if (!fb) return; const gl = renderer.getContext(); renderer.state.bindFramebuffer(gl.READ_FRAMEBUFFER, fb); gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, SAMPLES); renderer.state.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
}
/** The bound target is about to be covered completely: its old picture need not be loaded into the tiles. */
export function overwrite(renderer, screen) { const gl = renderer.getContext(); gl.invalidateFramebuffer(gl.FRAMEBUFFER, screen ? SCREEN : COLOUR); }
const SAMPLES = [0x8ce0, 0x8d00], COLOUR = [0x8ce0], SCREEN = [0x1800];       // COLOR_ATTACHMENT0, DEPTH_ATTACHMENT; COLOR
