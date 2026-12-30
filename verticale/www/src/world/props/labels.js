/** Names of the real peaks on the skyline: thin leader line, name and elevation, hidden when the terrain stands in the way. */
import * as THREE from 'three';
const V = new THREE.Vector3();

export class Labels {
  constructor(ctx) {
    this.ctx = ctx; const { map } = ctx, W = 512, H = 72, pois = (map.json.pois ?? []).slice(0, 28); this.on = false; this.fade = 0; this.items = []; if (!pois.length) return;
    const c = document.createElement('canvas'), cols = 2, rows = Math.ceil(pois.length / cols); c.width = W * cols; c.height = THREE.MathUtils.ceilPowerOfTwo(H * rows); const g = c.getContext('2d'); g.textBaseline = 'middle'; g.textAlign = 'center'; const P = [], U = [], I = [], A = [], B = [];
    pois.forEach((p, i) => {
      const y = Math.max(p.elev ?? 0, map.farHeight(p.x, p.z)), x0 = (i % cols) * W, y0 = Math.floor(i / cols) * H, elev = `${Math.round(p.elev ?? y).toLocaleString('fr-FR')} m`;
      g.shadowColor = 'rgba(8,20,38,.75)'; g.shadowBlur = 7; g.fillStyle = '#fff'; g.font = '700 36px "Verticale Signs", "Helvetica Neue", Arial, sans-serif'; const w1 = g.measureText(p.name).width; g.font = '600 26px "Verticale Signs", "Helvetica Neue", Arial, sans-serif'; const w2 = g.measureText(elev).width, w = w1 + w2 + 14, l = x0 + W / 2 - w / 2;
      g.textAlign = 'left'; for (let k = 0; k < 2; k++) { g.font = '700 36px "Verticale Signs", "Helvetica Neue", Arial, sans-serif'; g.fillStyle = '#fff'; g.fillText(p.name, l, y0 + H / 2); g.font = '600 26px "Verticale Signs", "Helvetica Neue", Arial, sans-serif'; g.fillStyle = '#d5e2f2'; g.fillText(elev, l + w1 + 14, y0 + H / 2 + 3); }
      const b = i * 8, u0 = x0 / c.width, u1 = (x0 + W) / c.width, v1 = 1 - y0 / c.height, v0 = 1 - (y0 + H) / c.height, k = W / H; const it = { x: p.x, y, z: p.z, rank: p.elev ?? y, vis: 0, want: 0, lane: 0, half: w / 2 / H }; this.items.push(it);
      for (const [sx, sy, u, v, line] of [[-k / 2, 0, u0, v0, 0], [k / 2, 0, u1, v0, 0], [k / 2, 1, u1, v1, 0], [-k / 2, 1, u0, v1, 0], [-1, 0, 0, 0, 1], [1, 0, 0, 0, 1], [1, 1, 0, 0, 1], [-1, 1, 0, 0, 1]]) { P.push(it.x, it.y, it.z); A.push(sx, sy, line, 0); U.push(u, v); B.push(0, 0); } I.push(b, b + 1, b + 2, b, b + 2, b + 3, b + 4, b + 5, b + 6, b + 4, b + 6, b + 7);
    });
    const t = (this.tex = new THREE.CanvasTexture(c)); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4; const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); G.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); G.setAttribute('aL', new THREE.Float32BufferAttribute(A, 4)); this.state = new THREE.Float32BufferAttribute(B, 2); this.state.setUsage(THREE.DynamicDrawUsage); G.setAttribute('aS', this.state); G.setIndex(I);
    this.u = { map: { value: t }, uView: { value: new THREE.Vector4() }, uGain: { value: 1 } };
    this.mesh = new THREE.Mesh(G, new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthTest: false, depthWrite: false, fog: false, side: THREE.DoubleSide,
      vertexShader: `attribute vec4 aL; attribute vec2 aS; uniform vec4 uView; varying vec2 vU; varying vec3 vA; // uView: 2/width, 2/height, text height px, lane px
        void main() { vec4 p = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); vU = uv; float up = 26.0 + aS.y * uView.w; vA = vec3( aS.x, aL.z, aL.y ); if ( aS.x < 0.01 || p.w < 0.0 ) { gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); return; }
          vec2 o = aL.z > 0.5 ? vec2( aL.x * 0.6, mix( 5.0, up, aL.y ) ) : vec2( aL.x * uView.z, up + 1.0 + aL.y * uView.z ); gl_Position = vec4( ( p.xy / p.w + o * uView.xy ) , 0.0, 1.0 ); }`,
      fragmentShader: `uniform sampler2D map; uniform float uGain; varying vec2 vU; varying vec3 vA; void main() { vec4 c = vA.y > 0.5 ? vec4( 1.0, 1.0, 1.0, 0.25 + 0.6 * vA.z ) : texture2D( map, vU ); gl_FragColor = vec4( c.rgb * uGain, c.a * vA.x ); }` }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 50; this.mesh.visible = false; this.mesh.userData.rare = true; ctx.scene.add(this.mesh); this.cursor = 0;
  }
  set(on) { this.on = on; if (this.mesh && on) this.mesh.visible = true; }
  /** Line of sight from the camera to the summit, marching the height maps. */
  #sees(it, c) { const dx = it.x - c.x, dy = it.y + 25 - c.y, dz = it.z - c.z, L = Math.hypot(dx, dz), map = this.ctx.map; for (let d = 40; d < L * 0.985; d *= 1.09) { const t = d / L; if (map.farHeight(c.x + dx * t, c.z + dz * t) > c.y + dy * t + 8 + d * 0.0012) return false; } return true; }
  update(dt) {
    if (!this.mesh || (!this.on && this.fade <= 0)) return; this.fade = Math.min(1, Math.max(0, this.fade + (this.on ? dt : -dt) * 2.5)); if (!this.on && this.fade <= 0) { this.mesh.visible = false; return; }
    const { camera, renderer } = this.ctx, c = camera.position, size = renderer.getSize(this.size ??= new THREE.Vector2()), px = Math.max(17, Math.min(26, Math.min(size.x, size.y) * 0.034)); this.u.uView.value.set(2 / size.x, 2 / size.y, px * 1.35, px * 1.25); this.u.uGain.value = 1 / Math.max(0.3, this.ctx.post?.look?.exposure ?? 1);
    const all = !this.ready; for (let k = 0; k < (all ? this.items.length : 2); k++) { const it = this.items[(this.cursor = (this.cursor + 1) % this.items.length)]; it.want = Math.hypot(it.x - c.x, it.z - c.z) > 600 && this.#sees(it, c) ? 1 : 0; }
    // Stack overlapping names on higher lanes, highest summits first; give up after four lanes.
    if (all || (this.tick = (this.tick ?? 0) + 1) % 10 === 0) { const placed = []; for (const it of this.items.slice().sort((a, b) => b.rank - a.rank)) { V.set(it.x, it.y, it.z).project(camera); it.off = V.z > 1 || Math.abs(V.x) > 1.1 || Math.abs(V.y) > 1.2; if (!it.want || it.off) continue; const x = V.x * size.x / 2, y = V.y * size.y / 2, w = (it.half * px * 1.35 + 9); let l = 0; for (; l < 4; l++) if (!placed.some((q) => Math.abs(q.x - x) < q.w + w && Math.abs(q.y - (y + l * px * 1.25)) < px * 1.2)) break; it.crowd = l === 4; it.goal = l; if (l < 4) placed.push({ x, y: y + l * px * 1.25, w }); } }
    let k = 0; for (const it of this.items) { const goal = it.want && !it.off && !it.crowd ? 1 : 0; it.vis += all ? goal - it.vis : (goal - it.vis) * Math.min(1, dt * 5); it.lane += all ? (it.goal ?? 0) - it.lane : ((it.goal ?? 0) - it.lane) * Math.min(1, dt * 6); for (let j = 0; j < 8; j++) this.state.setXY(k++, it.vis * this.fade, it.lane); } this.state.needsUpdate = true; this.ready = true;
  }
  dispose() { if (!this.mesh) return; this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.tex.dispose(); }
}
