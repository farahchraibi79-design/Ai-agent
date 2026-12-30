/** The sky itself: sky-view tables, photographic cloud layer, sun or moon disc. Drawn after the opaque world, only where nothing else is. */
import * as THREE from 'three';
import { AERIAL_PARS } from '../atmosphere.glsl.js';
import { dropDepth } from '../../core/targets.js';
import { packed } from '../../core/textures.js';

const FRAG = /* glsl */`
varying vec3 vDir; varying float vLens;
uniform sampler2D tBase, tMie; uniform float uDiscCos, uDisc, uGlare, uCloud, uEnv; uniform vec3 uBody, uBodyColor, uBounce, uCloudSun, uFill, uSlopes;
#ifdef CLOUDS
uniform sampler2D tCloud; uniform vec2 uCloudWarp; uniform vec4 uCloudMap; // rotation offset, elevation scale, elevation power
#endif
#ifdef MOON
uniform sampler2D tMilky; uniform mat3 uEquator; uniform float uMilky;
#endif
${AERIAL_PARS}
float shn( vec2 p ) { return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); }
float vnoise( vec2 p ) { vec2 i = floor( p ), f = p - i; f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( shn( i ), shn( i + vec2( 1., 0. ) ), f.x ), mix( shn( i + vec2( 0., 1. ) ), shn( i + 1.0 ), f.x ), f.y ); }
void main() {
  vec3 v = normalize( vDir ); float c = dot( v, uBody ), el = asin( clamp( v.y, -1.0, 1.0 ) ) * 0.6366198;
  vec2 h = normalize( v.xz + 1e-6 ), s = normalize( uBody.xz + 1e-6 ); float az = acos( clamp( dot( h, s ), -1.0, 1.0 ) ) * 0.3183099;
  vec2 uv = vec2( sqrt( az ), 0.5 + 0.5 * sqrt( max( el, 0.003 ) ) ); // below the horizon: the last haze
  vec3 sky = texture2D( tBase, uv ).rgb, mie = texture2D( tMie, uv ).rgb; float glare = airGlare( c );
  vec3 col = sky + mie * mix( miePhase( uAirMie.w, c ), glare, uGlare );
  float sun = uDisc * smoothstep( uDiscCos, mix( uDiscCos, 1.0, 0.18 ), c );
  #ifdef MOON
  { vec3 t = normalize( cross( vec3( 0., 1., 0. ), uBody ) ), b = cross( uBody, t ); vec2 p = vec2( dot( v, t ), dot( v, b ) ) / sqrt( 1.0 - uDiscCos * uDiscCos ); float m = vnoise( p * 2.1 + 3.0 ) * 0.6 + vnoise( p * 5.0 + 9.0 ) * 0.4; sun *= 0.55 + 0.6 * smoothstep( 0.25, 0.65, m );
    vec3 q = v * uEquator; vec2 e = vec2( atan( q.y, q.x ) * 0.15915494, asin( clamp( q.z, -1.0, 1.0 ) ) * 0.31830989 + 0.5 ); float g = texture2D( tMilky, e ).g; g *= 0.55 + 0.9 * vnoise( q.xy * 9.0 + q.z * 7.0 ) * vnoise( q.yz * 23.0 + 5.0 );
    col += vec3( 0.62, 0.72, 1.0 ) * g * uMilky * exp( - 0.2 / max( v.y + 0.03, 0.02 ) ); }
  #endif
  float turned = - dot( h, s ); vec3 snow = max( uBounce + uSlopes * turned * smoothstep( -1.0, -0.3, v.y ), 0.35 * uBounce );   // away from the sun one looks at slopes in full light: a warm light on that side, which models the relief in the shade
  float T = 1.0, lens = vLens;
  #ifdef CLOUDS
  if ( v.y > 0.0 ) {
    vec4 k = cloudAt( v, el, lens ) * uCloud; T = 1.0 - k.a; float air = exp( - uCloudMap.w / ( v.y + 0.03 ) ); // distant clouds sink into the haze
    col = col * ( 1.0 - k.a * air ) + k.rgb * air * ( 1.0 + 1.1 * pow( max( c, 0.0 ), 24.0 ) ); // thin cloud glows around the sun
  }
  #endif
  col += uBodyColor * sun * T * T;
  if ( uEnv > 0.5 ) { // image-based light: snow slopes around instead of the void, no disc (the directional light has it)
    col = ( col - uBodyColor * sun * T * T ) * uFill * ( 1.0 + 0.55 * dot( h, s ) * smoothstep( 1.0, 0.4, v.y ) ); float ridge = 0.13 * max( turned, 0.0 ); col = mix( snow, col, smoothstep( ridge - 0.02, ridge + 0.16, v.y ) );      // they stand higher than the horizon
  }
  if ( uVeil.x > 0.0 ) {
    float a = 1.0; vec3 f = veil( v, 4000.0 ).rgb;
    #ifndef MOON
    float thin = uVeil.y > 0.5 ? exp( - 1.35 * veilBank( cameraPosition + v * 140.0 ) * veilBank( cameraPosition + v * 40.0 ) / max( v.y + 0.12, 0.12 ) ) : 0.0; a = 1.0 - thin * smoothstep( 0.3, 0.7, v.y ) * ( 0.25 + 0.75 * smoothstep( 0.6, 0.98, c ) ); // blue holes high up, away from the ridges
    f += uVeilSun * ( smoothstep( uDiscCos - 1.2e-5, 1.0, c ) * 34.0 * ( 1.0 - uEnv ) ) * uGlare * exp( - 1.6 * veilBank( cameraPosition + v * 90.0 ) );
    #endif
    if ( uEnv > 0.5 ) f = mix( uBounce, f * ( 0.5 + 0.75 * max( v.y, 0.0 ) ) * ( 1.0 + 0.4 * dot( h, s ) * sqrt( max( 0.0, 1.0 - v.y * v.y ) ) ) * uFill, smoothstep( - 0.05, 0.1, v.y ) ); // overcast sky: the zenith gives the most, and one side a little more
    col = mix( col, f, a );
  }
  gl_FragColor = vec4( min( col, vec3( 200.0 ) ), 1.0 );
}`;

const CLOUD_FN = /* glsl */`
const mat2 TURN = mat2( 0.7986, 0.6018, - 0.6018, 0.7986 );      // every octave stands askew to the last: no grid
float billow2( vec2 p ) { float n = 0.5 * vnoise( p ); p = TURN * p; n += 0.27 * vnoise( p * 2.17 + 3.1 ); p = TURN * p; n += 0.15 * vnoise( p * 4.7 + 7.7 ); p = TURN * p; return n + 0.08 * vnoise( p * 10.3 + 1.9 ); }
float billow( vec3 v, float k, float o ) { float s = smoothstep( - 0.06, 0.06, abs( v.x ) - abs( v.z ) ); return s <= 0.0 ? billow2( v.xy * k + o ) : s >= 1.0 ? billow2( v.zy * k + o ) : mix( billow2( v.xy * k + o ), billow2( v.zy * k + o ), s ); } // as wide as high, without a seam
vec4 cloudAt( vec3 v, float el, float lens ) { // tCloud: premultiplied colour (square-root encoded), opacity. lens 0..1, by the angle of view alone (the sharpness of the screen has no say): a long lens shows more than the photograph holds, so its edges curl and its body billows; a thin veil stays whole
  float a = atan( v.x, - v.z ) * 0.15915494 + uCloudMap.x, y = clamp( pow( el * uCloudMap.y, uCloudMap.z ), 0.0, 1.0 );
  vec2 w = v.xz / ( v.y + 0.25 ); vec2 d = vec2( vnoise( w * 90.0 ) + 0.5 * vnoise( w * 210.0 ), vnoise( w * 90.0 + 31.0 ) + 0.5 * vnoise( w * 210.0 + 17.0 ) ) - 0.75; // sub-texel fibres
  if ( lens > 0.0 ) d += ( vec2( billow( v, 50.0, 60.0 ), billow( v, 50.0, 101.0 ) ) - 0.5 ) * 17.0 * lens;
  vec2 uv = vec2( a, y ) + d * uCloudWarp; uv.y = clamp( uv.y, 0.003, 0.997 );
  vec4 c = texture2D( tCloud, uv ); vec3 l = c.rgb * c.rgb; l = mix( l, vec3( dot( l, vec3( 0.2126, 0.7152, 0.0722 ) ) ), 0.6 * lens );      // clouds are white: the tints of the packed picture are not
  if ( lens > 0.0 ) { float n = billow( v, 34.0, 77.0 ) - 0.5, e = clamp( c.a + n * ( 1.5 + 5.5 * smoothstep( 0.5, 0.95, c.a ) ) * lens * c.a * ( 1.0 - c.a ), 0.0, 1.0 ); l *= e / max( c.a, 1e-3 ) * ( 1.0 + 0.6 * n * lens ); c.a = e; }
  return vec4( l * uCloudSun, c.a );
}`;

/** Real cloud layer cut out of a CC0 sky photograph (tools/sky/bake_clouds.py). */
export function loadClouds(renderer, name) { const t = packed(renderer, `sky/${name}`, { mips: false, picture: { kind: 'halves', urls: [`sky/${name}.webp`], flip: true } }); t.wrapS = THREE.RepeatWrapping; return t; }

export function half(array, w, h, filter = THREE.LinearFilter) {
  const d = new Uint16Array(array.length); for (let i = 0; i < d.length; i++) d[i] = THREE.DataUtils.toHalfFloat(Math.min(60000, array[i]));
  const t = new THREE.DataTexture(d, w, h, THREE.RGBAFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = filter; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true; return t;
}

let generator = null;
export class Dome {
  constructor(u, view, { moon, clouds, radius }) {
    this.tex = []; this.uniforms = { ...u, tBase: { value: null }, tMie: { value: null }, uDiscCos: { value: Math.cos(radius) }, uDisc: { value: 1 }, uGlare: { value: 1 }, uCloud: { value: 1 }, uEnv: { value: 0 },
      uBody: { value: new THREE.Vector3() }, uBodyColor: { value: new THREE.Vector3() }, uBounce: { value: new THREE.Vector3() }, uFill: { value: new THREE.Vector3(1, 1, 1) }, uSlopes: { value: new THREE.Vector3() }, uCloudSun: { value: new THREE.Vector3(1, 1, 1) },
      tCloud: { value: clouds }, uCloudMap: { value: new THREE.Vector4(0, 1, 0.8, 0.04) }, uCloudWarp: { value: new THREE.Vector2(0.0007, 0.0016) }, tMilky: { value: null }, uEquator: { value: new THREE.Matrix3() }, uMilky: { value: 0 } };
    const make = (extra) => new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { ...this.uniforms, ...extra }, defines: { ...(moon ? { MOON: 1, KEY_FLOOD: 1 } : {}), ...(clouds ? { CLOUDS: 1 } : {}) },
      vertexShader: 'varying vec3 vDir; varying float vLens; void main(){ vDir = position; vLens = smoothstep( 2.05, 5.4, min( abs( projectionMatrix[0][0] ), abs( projectionMatrix[1][1] ) ) ); vec4 p = projectionMatrix * vec4( mat3( viewMatrix ) * position, 1.0 ); gl_Position = p.xyww; }', fragmentShader: clouds ? FRAG.replace('void main()', `${CLOUD_FN}\nvoid main()`) : FRAG });
    this.geometry = new THREE.SphereGeometry(1, 48, 24); this.material = make({}); this.envMaterial = make({ uEnv: { value: 1 } });
    this.mesh = new THREE.Mesh(this.geometry, this.material); this.mesh.renderOrder = 1000; this.mesh.frustumCulled = false; if (view) this.setView(view);
  }
  /** view: result of skyView() */
  setView(view) { this.tex = [half(view.base, view.W, view.H), half(view.mie, view.W, view.H)]; this.uniforms.tBase.value = this.tex[0]; this.uniforms.tMie.value = this.tex[1]; }
  /** Prefiltered environment map of the sky above snow. */
  environment(renderer) {
    const s = new THREE.Scene(), m = new THREE.Mesh(this.geometry, this.envMaterial), gen = (generator ??= new THREE.PMREMGenerator(renderer)); m.frustumCulled = false; s.add(m);
    const rt = gen.fromScene(s, 0, 0.1, 10); gen._pingPongRenderTarget?.dispose(); dropDepth(renderer, rt); return rt;      // the generator and its programs stay for the session, its scratch picture does not
  }
  dispose() { this.tex.forEach((t) => t.dispose()); this.uniforms.tCloud.value?.dispose(); this.uniforms.tMilky.value?.dispose(); this.geometry.dispose(); this.material.dispose(); this.envMaterial.dispose(); }
}
