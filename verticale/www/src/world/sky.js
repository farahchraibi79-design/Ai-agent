/** Sun, sky, fog and shadows. Owns ctx.env and the light uniforms in ctx.u. (bootstrap version) */
import * as THREE from 'three';
import { DEG } from '../core/math.js';
const TIMES = { morning: [115, 18], noon: [185, 34], afternoon: [225, 24], sunset: [243, 5], night: [160, 40] };

export class Sky {
  constructor(ctx) { this.ctx = ctx; }
  async init() {
    const { scene, env, u } = this.ctx, [az, el] = TIMES[env.time] ?? TIMES.noon;
    env.sunDir.set(Math.sin(az * DEG) * Math.cos(el * DEG), Math.sin(el * DEG), -Math.cos(az * DEG) * Math.cos(el * DEG));
    u.uSunDir.value.copy(env.sunDir); u.uSunColor.value.set(9.5, 8.8, 7.8); u.uFogColor.value.set(0.55, 0.72, 1.0); u.uFogDensity.value = 1 / 42000;
    this.sun = new THREE.DirectionalLight(new THREE.Color(1, 0.93, 0.82), 3.2); this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048); Object.assign(this.sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 400 }); this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.05;
    this.amb = new THREE.HemisphereLight(new THREE.Color(0.45, 0.65, 1), new THREE.Color(0.7, 0.8, 1), 1.0);
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: false, uniforms: u,
      vertexShader: 'varying vec3 d; void main(){ d = position; vec4 p = projectionMatrix * vec4( mat3( viewMatrix ) * position, 1.0 ); gl_Position = p.xyww; }',
      fragmentShader: 'varying vec3 d; uniform vec3 uSunDir, uSunColor, uFogColor; void main(){ vec3 v = normalize( d ); float s = max( dot( v, uSunDir ), 0.0 ); vec3 c = mix( uFogColor, vec3( 0.06, 0.19, 0.55 ), pow( clamp( v.y, 0.0, 1.0 ), 0.5 ) ); gl_FragColor = vec4( c + uSunColor * ( pow( s, 1800.0 ) * 8.0 + pow( s, 24.0 ) * 0.03 ), 1.0 ); }' }));
    this.dome.renderOrder = -1000; this.dome.frustumCulled = false;
    scene.fog = new THREE.Fog(0xffffff); scene.add(this.sun, this.sun.target, this.amb, this.dome);
  }
  update() { const p = this.ctx.focus; this.sun.target.position.copy(p); this.sun.position.copy(p).addScaledVector(this.ctx.env.sunDir, 200); }
  dispose() { this.ctx.scene.remove(this.sun, this.sun.target, this.amb, this.dome); }
}
