/**
 * Skiers cast shadows only where these can be seen: in the two near cascades when they are inside, in the widest one when they are nowhere else. The light
 * meshes that cast the shadow of the hero (Skier.casters) are left out of the picture itself, where they are invisible anyway.
 */
import * as THREE from 'three';
const P = new THREE.Vector3(), inside = (cam, p, margin) => { P.copy(p).applyMatrix4(cam.matrixWorldInverse); return Math.abs(P.x) < cam.right + margin && Math.abs(P.y) < cam.top + margin; };
// A negative count makes three.js skip the draw call; geometries are shared between skiers, so it is put back right after.
const hide = (o) => { o.geometry.drawRange.count = -1; }, show = (o) => { o.geometry.drawRange.count = Infinity; };

// Opaque things need no picture in the shadow pass. three.js draws all of them with ONE depth material: it hands it the colour map of the last thing drawn, so that the
// painted skis of somebody who has left stay in GPU memory, and it looks the program up again (strings, a hash) each time a skinned, an instanced and a plain mesh follow
// one another. Here every kind of mesh has its own. Whoever sets customDepthMaterial keeps it; cut-out materials (alphaTest) still get theirs from three.js.
const SOLID = [], SIDE = [1, 0, 2], solid = (i) => (SOLID[i] ??= Object.defineProperty(new THREE.MeshDepthMaterial(), 'map', { get: () => null, set() {} }));
Object.defineProperty(THREE.Object3D.prototype, 'customDepthMaterial', {
  configurable: true, set(value) { if (value !== undefined) Object.defineProperty(this, 'customDepthMaterial', { value, writable: true, configurable: true, enumerable: true }); },
  get() {
    const m = this.material; if (!this.isMesh || !m || m.alphaTest > 0 || m.alphaToCoverage || m.alphaMap || m.displacementMap) return undefined;
    return solid(((this.isSkinnedMesh ? 1 : this.isInstancedMesh ? (this.instanceColor ? 3 : 2) : this.isBatchedMesh ? (this._colorsTexture ? 5 : 4) : 0) * 3) + (m.shadowSide ?? SIDE[m.side]));
  },
});

export function thriftyShadows(ctx, skier) {
  const ghosts = new Set(Object.values(skier.casters ?? {}));
  skier.root.traverse((o) => {
    if (!o.isMesh) return; if (ghosts.has(o)) { o.onBeforeRender = () => hide(o); o.onAfterRender = () => show(o); }
    o.onBeforeShadow = (_r, _o, _c, cam) => { const S = ctx.sky?.shadows, p = skier.skis[0].position; if (S && (cam === S.far.cams[0] ? inside(S.near.cams[1], p, -8) : !inside(cam, p, 2.5))) hide(o); }; o.onAfterShadow = () => show(o);
  });
}
