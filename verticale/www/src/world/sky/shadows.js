/**
 * Sun shadows: three stable cascades centred on the action, drawn by three's own shadow pass (so castShadow, customDepthMaterial and
 * onBeforeShadow keep working) but sampled by keyVisibility() from shadow.glsl.js, for one single directional light in the scene.
 * Cascades 0 and 1 share an atlas refreshed every frame, cascade 2 is refreshed when the skier has moved or every few frames.
 */
import * as THREE from 'three';
import { depthOnly } from '../../core/targets.js';

// Hooks the visibility into the light loop of every lit material that went through ctx.materials.patch().
const C = THREE.ShaderChunk, MARK = 'getDirectionalLightInfo( directionalLight, directLight );';
if (!C.lights_fragment_begin.includes('keyVisibility')) C.lights_fragment_begin = C.lights_fragment_begin.replace(MARK, `${MARK}
    #if defined( USE_FOG ) && ! defined( NO_KEY_SHADOW )
      #if UNROLLED_LOOP_INDEX == 0
        directLight.color *= keyVisibility( vAerial, normalize( ( vec4( nonPerturbedNormal, 0.0 ) * viewMatrix ).xyz ) );
      #else
        directLight.color *= terrainSun( cameraPosition.xz + vAerial.xz );
      #endif
    #endif`);

const RANGE = 520, UP = 330; // depth covered along the light, and how much of it lies toward the light

/** The same three cameras for every sky: the forest and the rocks keep a draw list for each. */
const CAMS = [0, 1, 2].map(() => new THREE.OrthographicCamera(-1, 1, 1, -1, 0, RANGE));

/** What WebGLShadowMap expects of light.shadow, with n viewports side by side. */
class CascadeShadow {
  constructor(cams, size, renderer) {
    const n = cams.length;
    this.n = n; this.mapSize = new THREE.Vector2(size, size); this.extents = new THREE.Vector2(n, 1); this.autoUpdate = true; this.needsUpdate = false; this.isPointLightShadow = false;
    this.cams = cams; this.camera = this.cams[0]; this.frustums = this.cams.map(() => new THREE.Frustum()); this.views = this.cams.map((_, i) => new THREE.Vector4(i, 0, 1, 1));
    const map = this.map = new THREE.WebGLRenderTarget(size * n, size, { format: THREE.RedFormat, type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    map.depthTexture = new THREE.DepthTexture(size * n, size, THREE.UnsignedShortType); map.depthTexture.compareFunction = THREE.LessEqualCompare; map.depthTexture.minFilter = map.depthTexture.magFilter = THREE.LinearFilter; depthOnly(renderer, map); // 16 bits over RANGE: 8 mm
  }
  getFrameExtents() { return this.extents; } getViewportCount() { return this.n; } getCamera(i) { return this.cams[i]; } getFrustum(i) { return this.frustums[i]; } getViewport(i) { return this.views[i]; } updateMatrices() {}
  dispose() { this.map.depthTexture.dispose(); this.map.dispose(); }
}

export class Shadows {
  /** soft: overcast light, which has no shadows but a soft dark place under things: large texels, few of them. */
  constructor(ctx, dir, { soft = false } = {}) {
    this.ctx = ctx; this.dir = dir.clone().normalize(); const q = ctx.quality, size = soft ? 256 : q.shadows, near = q.shadows >= 2048;
    this.half = soft ? [20, 90, 300] : near ? [21, 78, 290] : [13, 60, 230]; this.sizes = [size, size, Math.min(size, 2048)];
    this.near = new CascadeShadow(CAMS.slice(0, 2), size, ctx.renderer); this.far = new CascadeShadow(CAMS.slice(2), this.sizes[2], ctx.renderer); this.far.autoUpdate = false; this.far.needsUpdate = true;
    this.lights = [this.near, this.far].map((shadow) => ({ shadow, isPointLight: false, name: 'key' }));
    // Light space: z toward the light, x horizontal.
    const z = this.dir, x = new THREE.Vector3(0, 1, 0).cross(z).normalize(), y = z.clone().cross(x); this.rot = new THREE.Matrix4().makeBasis(x, y, z); this.inv = this.rot.clone().transpose(); this.quat = new THREE.Quaternion().setFromRotationMatrix(this.rot);
    this.c = [0, 1, 2].map(() => new THREE.Vector3(1e9, 0, 0)); this.t = new THREE.Vector3(); this.f = new THREE.Vector3(); this.q = new THREE.Vector3(); this.m = new THREE.Matrix4(); this.frame = 0; this.dirty = true; /** Frames between two refreshes of the widest cascade. */ this.pace = 6;
    const u = ctx.u, tx = this.half.map((h, i) => (2 * h) / this.sizes[i]); u.uShadowNear.value = this.near.map.depthTexture; u.uShadowFar.value = this.far.map.depthTexture;
    u.uShadowTexel.value.set(tx[0], tx[1], tx[2], 1 / RANGE); u.uShadowSize.value.set(size * 2, size, this.sizes[2], this.sizes[2]);
    this.hook();
  }
  /** Takes over the renderer's shadow pass for the game scene. Again after a lost context: three then creates a new shadow map object. */
  hook() {
    const { ctx } = this, map = this.map = ctx.renderer.shadowMap, original = this.original = map.render; this.dirty = true;
    map.render = (lights, scene, camera) => original.call(map, scene === ctx.scene ? this.lights : lights, scene, camera); if (!this.placed) ctx.beforeRender.unshift(this.placed = (_r, camera) => this.update(camera)); // before the systems choose what they draw into them
  }
  /** Orthographic camera of cascade i, or null when it is not redrawn in this frame. */
  cascade(i) { return i < 2 ? this.near.cams[i] : this.far.needsUpdate ? this.far.cams[0] : null; }
  /** Places the cascades for this camera, before anything of the frame is drawn. */
  update(camera) {
    const { focus, u } = this.ctx, cam = this.t.setFromMatrixPosition(camera.matrixWorld), fwd = this.f.set(0, 0, -1).transformDirection(camera.matrixWorld), far = cam.distanceTo(focus);
    const refresh = this.dirty || ++this.frame % this.pace === 0, centre = this.q;
    for (let i = 0; i < 3; i++) {
      const h = this.half[i]; if (i === 2 && !refresh && this.c[2].distanceTo(centre.copy(cam).applyMatrix4(this.inv)) < h * 0.5) continue;
      // Ahead of the camera when the skier is close to it, around the skier when he is filmed from far away.
      if (i < 2 && far > h * 1.15 && far < 400) centre.copy(focus); else centre.copy(cam).addScaledVector(fwd, h * (i === 2 ? 0.55 : 0.72));
      centre.applyMatrix4(this.inv); const tx = (2 * h) / this.sizes[i]; centre.x = Math.round(centre.x / tx) * tx; centre.y = Math.round(centre.y / tx) * tx; centre.z = Math.round(centre.z / 8) * 8;
      this.c[i].copy(centre); const s = i < 2 ? this.near : this.far, k = i < 2 ? i : 0, o = s.cams[k];
      o.left = -h; o.right = h; o.top = h; o.bottom = -h; o.updateProjectionMatrix(); centre.z += UP; o.quaternion.copy(this.quat); o.position.copy(centre).applyMatrix4(this.rot); o.updateMatrixWorld(true);
      s.frustums[k].setFromProjectionMatrix(this.m.multiplyMatrices(o.projectionMatrix, o.matrixWorldInverse)); u.uShadowBox.value[i].set(centre.x, centre.y, 1 / (2 * h), centre.z);
      if (i === 2) { this.far.needsUpdate = true; this.dirty = false; }
    }
    cam.applyMatrix4(this.inv); u.uShadowView.value.copy(this.inv); const e = u.uShadowView.value.elements; e[12] = cam.x; e[13] = cam.y; e[14] = cam.z; // applied to camera-relative vectors
  }
  dispose() { const { beforeRender } = this.ctx; beforeRender.splice(beforeRender.indexOf(this.placed), 1); this.map.render = this.original; this.near.dispose(); this.far.dispose(); this.ctx.u.uShadowNear.value = this.ctx.u.uShadowFar.value = null; }
}

/** Uniforms every patched material receives (created with the context, before any material compiles). */
export const shadowUniforms = () => ({ uShadowNear: { value: null }, uShadowFar: { value: null }, uShadowView: { value: new THREE.Matrix4() }, uShadowBox: { value: [0, 1, 2].map(() => new THREE.Vector4()) },
  uShadowTexel: { value: new THREE.Vector4() }, uShadowSize: { value: new THREE.Vector4(1, 1, 1, 1) }, uTerrainSun: { value: 1 }, uShadowSoft: { value: 0 }, uFloodMap: { value: null }, uFloodBox: { value: new THREE.Vector4() } });
