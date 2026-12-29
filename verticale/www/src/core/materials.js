/**
 * Every lit material in the game goes through `materials.patch(mat)` so that all of them share the same light, wind and
 * aerial perspective uniforms (ctx.u, passed by reference). Extra GLSL can be injected per material without fighting over
 * onBeforeCompile: patch(mat, { uniforms, vertexPars, vertex, fragmentPars, fragment(shaderText) -> text, key }).
 */
import * as THREE from 'three';
import { AERIAL_PARS } from '../world/atmosphere.glsl.js';
import { SUNMAP_PARS, sunmapUniforms } from '../world/sunmap.glsl.js';
import { SHADOW_PARS } from '../world/sky/shadow.glsl.js';

// World-space vector camera -> fragment, available as vAerial in every fogged material (world position = cameraPosition + vAerial).
THREE.ShaderChunk.fog_pars_vertex = `#ifdef USE_FOG\nvarying vec3 vAerial;\n#endif`;
THREE.ShaderChunk.fog_vertex = `#ifdef USE_FOG\nvAerial = ( vec4( mvPosition.xyz, 0.0 ) * viewMatrix ).xyz;\n#endif`;
THREE.ShaderChunk.fog_pars_fragment = `#ifdef USE_FOG\nvarying vec3 vAerial;\n${AERIAL_PARS}\n${SUNMAP_PARS}\n${SHADOW_PARS}\n#endif`;
THREE.ShaderChunk.fog_fragment = `#ifdef USE_FOG\ngl_FragColor.rgb = applyAerial( gl_FragColor.rgb, vAerial );\n#endif`;

export class Materials {
  constructor(u) { this.u = u; for (const [k, v] of Object.entries(sunmapUniforms())) u[k] ??= v; this.all = new Set(); /** Called with every patched material (shadow cascades hook in here). */ this.onPatch = []; }
  patch(mat, opt = {}) {
    if (mat.userData.patched) return mat;
    mat.userData.patched = true;
    const previous = mat.onBeforeCompile;
    mat.onBeforeCompile = (shader, renderer) => {
      previous?.call(mat, shader, renderer);
      Object.assign(shader.uniforms, this.u, opt.uniforms);
      if (opt.vertexPars) shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${opt.vertexPars}`);
      if (opt.vertex) shader.vertexShader = opt.vertex(shader.vertexShader);
      if (opt.fragmentPars) shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${opt.fragmentPars}`);
      if (opt.fragment) shader.fragmentShader = opt.fragment(shader.fragmentShader);
      mat.userData.shader = shader;
    };
    const key = opt.key ?? '';
    mat.customProgramCacheKey = () => `v|${key}`;
    this.all.add(mat); mat.addEventListener('dispose', () => this.all.delete(mat));
    for (const f of this.onPatch) f(mat);
    return mat;
  }
  patchTree(root, opt) { root.traverse((o) => { if (o.material) for (const m of [o.material].flat()) this.patch(m, opt); }); return root; }
}
