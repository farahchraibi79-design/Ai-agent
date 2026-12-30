/**
 * Look of the skier. One texture pair per atlas: *_n normal map, *_m masks. Cloth masks: R occlusion, G / B select one of four fabric
 * colours. Gear masks: R occlusion, G second paint, B 0 paint, 0.5 plastic (with G 0.5: textile), 1 metal. Everything goes through ctx.materials.patch.
 */
import * as THREE from 'three';
import { weaveTexture } from './assets.js';

const col = (v) => ({ value: v.isColor ? v : new THREE.Color(v) }), glsl = String.raw;
/** The blackest cloth still gives back 4 % of the light: folds stay readable in the sun. */
const BLACK = 0.040; export const fabric = (v, black = BLACK) => { const c = new THREE.Color(v), l = c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722, d = Math.max(0, black - l); c.r += d; c.g += d; c.b += d * 1.12; return c; };
// Occlusion from the mask, applied to sky light, and softly to the key light in deep folds.
const AO = glsl`
#include <lights_fragment_end>
reflectedLight.indirectDiffuse *= vAo; reflectedLight.indirectSpecular *= vAo * vAo; reflectedLight.directDiffuse *= mix( 1.0, vAo, 0.35 ); reflectedLight.directSpecular *= mix( 0.25, 1.0, vAo );`;
// Powder that sticks to boots, trousers and gloves: whiter from below, patchy.
const SNOW = glsl`
uniform float uSnow, uDust;
float snowPatch( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); vec4 h = fract( sin( vec4( dot( i, vec2( 12.99, 78.2 ) ), dot( i + vec2( 1, 0 ), vec2( 12.99, 78.2 ) ), dot( i + vec2( 0, 1 ), vec2( 12.99, 78.2 ) ), dot( i + 1.0, vec2( 12.99, 78.2 ) ) ) ) * 437.58 ); return mix( mix( h.x, h.y, f.x ), mix( h.z, h.w, f.x ), f.y ); }`;
const DUST = glsl`{ float s = snowPatch( vMapUv * 210.0 ) * 0.55 + snowPatch( vMapUv * 47.0 ) * 0.45; float k = smoothstep( 1.02 - uSnow * uDust, 1.12 - uSnow * uDust * 0.8, s ); diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.86, 0.9, 0.96 ), k ); snowK = k; }`;

// Fabric rippling in the wind of the speed: three travelling waves along the normal, with their slope added to the normal.
const FLUTTER = { pars: glsl`
uniform float uFlutter;
vec3 waveSlope; float waveHeight;
void flutterWave( vec3 p, float t ) {
  vec3 a = vec3( 21.0, 47.0, 33.0 ), b = vec3( -38.0, 61.0, 26.0 ), c = vec3( 55.0, -29.0, 71.0 ); float x = dot( p, a ) - t * 39.0, y = dot( p, b ) - t * 53.0 + 1.3, z = dot( p, c ) - t * 71.0, g = 0.55 + 0.45 * sin( t * 7.3 + p.y * 5.0 );
  waveHeight = uFlutter * g * ( sin( x ) + 0.6 * sin( y ) + 0.35 * sin( z ) ); waveSlope = uFlutter * g * ( cos( x ) * a + 0.6 * cos( y ) * b + 0.35 * cos( z ) * c );
}`,
  apply: (v) => v.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nflutterWave( position, uTime ); objectNormal = normalize( objectNormal - waveSlope + objectNormal * dot( objectNormal, waveSlope ) );').replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += objectNormal * waveHeight;') };

// Hem, hood and backpack arrive a little after the body: a displacement (m, world) of the parts that hang, found from the bind pose. loose = [hem, hood, pack].
const SWAY = { pars: 'uniform vec3 uSway, uLoose;', apply: (v) => v.replace('#include <skinning_vertex>', glsl`#include <skinning_vertex>
transformed += uSway * ( uLoose.x * smoothstep( 1.02, 0.87, position.y ) + uLoose.y * smoothstep( -0.05, 0.10, position.z ) + uLoose.z * mix( 1.0, 0.35, smoothstep( 1.0, 1.3, position.y ) ) );`) };

export class SkierMaterials {
  /** old: the outfit he takes off, whose snow and wind carry on. */
  constructor(materials, tex, old = null) { this.m = materials; this.tex = tex; this.snow = old?.snow ?? { value: 0 }; /** Amplitude (m) of the ripples of loose clothing. */ this.flutter = old?.flutter ?? { value: 0 }; /** Lag of whatever hangs (m, world). */ this.sway = old?.sway ?? { value: new THREE.Vector3() }; this.list = []; }
  make(mat, opt) { this.m.patch(mat, opt); this.list.push(mat); return mat; }

  /** Shell clothes. Both faces are drawn: under a hem or down a sleeve one sees the lining, not the snow behind him. */
  cloth(name, c) {
    const { cloth_n: n, cloth_m: m } = this.tex, u = { uC0: col(fabric(c[0])), uC1: col(fabric(c[1])), uC2: col(fabric(c[2])), uC3: col(fabric(c[3])), tWeave: { value: weaveTexture() }, uSnow: this.snow, uDust: { value: name === 'pants' ? 0.55 : 0.25 }, uFlutter: this.flutter, uSway: this.sway, uLoose: { value: new THREE.Vector3(+(name === 'jacket'), +(name === 'hood'), 0) } };
    const mat = new THREE.MeshPhysicalMaterial({ side: THREE.DoubleSide, map: m, normalMap: n, roughness: 0.64, metalness: 0, sheen: 0.5, sheenColor: 0xffffff, sheenRoughness: 0.5, specularIntensity: 0.5 }); mat.name = name;
    return this.make(mat, { key: 'skier-cloth', uniforms: u, vertexPars: `uniform float uTime;${FLUTTER.pars}${SWAY.pars}`, vertex: (v) => SWAY.apply(FLUTTER.apply(v)), fragmentPars: `uniform vec3 uC0, uC1, uC2, uC3; uniform sampler2D tWeave; ${SNOW} float vAo = 1.0, snowK = 0.0;`,
      fragment: (f) => f.replace('#include <map_fragment>', glsl`vec3 mk = texture2D( map, vMapUv ).rgb; vAo = 0.12 + 0.88 * mk.r; mk.gb = smoothstep( 0.35, 0.65, mk.gb ); diffuseColor.rgb = mix( mix( uC0, uC1, mk.g ), mix( uC2, uC3, mk.g ), mk.b ); diffuseColor.rgb = mix( vec3( dot( diffuseColor.rgb, vec3( 0.3, 0.55, 0.15 ) ) ), diffuseColor.rgb, 0.9 ) * ( 0.86 + 0.12 * snowPatch( vMapUv * 38.0 ) ); ${DUST}`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix( roughnessFactor - 0.16 * mk.g * mk.b, 0.9, snowK );')
        .replace('#include <normal_fragment_maps>', glsl`vec3 mapN = vec3( texture2D( normalMap, vNormalMapUv ).xy * 2.0 - 1.0, 0.0 ); mapN.z = sqrt( max( 0.04, 1.0 - dot( mapN.xy, mapN.xy ) ) ); vec3 wv = texture2D( tWeave, vNormalMapUv * 96.0 ).xyz * 2.0 - 1.0; mapN.xy = mapN.xy * normalScale + wv.xy * 0.22 * ( 1.0 - mk.g * mk.b ); normal = normalize( tbn * mapN );`)
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.sheenColor = ( diffuseColor.rgb * 0.7 + 0.05 ) * 0.5;').replace('#include <lights_fragment_end>', AO) });
  }

  /** Speed suit: stretch fabric with a light gloss; zone 1 + 2 is the bib, printed at run time (second uv set, attribute bibUv). */
  race(c, bib, paper) {
    const { race_n: n, race_m: m } = this.tex, u = { uC0: col(fabric(c[0])), uC1: col(fabric(c[1])), uC2: col(fabric(c[2])), uC3: col(paper), tBib: { value: bib }, tWeave: { value: weaveTexture() }, uSnow: this.snow, uDust: { value: 0.3 } };
    const mat = new THREE.MeshPhysicalMaterial({ side: THREE.DoubleSide, map: m, normalMap: n, roughness: 0.6, metalness: 0, sheen: 0.45, sheenColor: 0xffffff, sheenRoughness: 0.45, specularIntensity: 0.7 }); mat.name = 'racesuit';
    return this.make(mat, { key: 'skier-race', uniforms: u, vertexPars: 'attribute vec2 bibUv; varying vec2 vBib;', vertex: (v) => v.replace('#include <begin_vertex>', '#include <begin_vertex>\nvBib = bibUv;'), fragmentPars: `uniform vec3 uC0, uC1, uC2, uC3; uniform sampler2D tWeave, tBib; varying vec2 vBib; ${SNOW} float vAo = 1.0, snowK = 0.0;`,
      fragment: (f) => f.replace('#include <map_fragment>', glsl`vec3 mk = texture2D( map, vMapUv ).rgb; vAo = 0.12 + 0.88 * mk.r; mk.gb = smoothstep( 0.35, 0.65, mk.gb ); float bib = mk.g * mk.b; vec3 paper = uC3; vec4 ink = texture2D( tBib, vBib ); vec2 inside = step( abs( vBib - 0.5 ), vec2( 0.5 ) ); paper = mix( paper, ink.rgb, ink.a * inside.x * inside.y );
          diffuseColor.rgb = mix( mix( uC0, uC1, mk.g ), mix( uC2, paper, mk.g ), mk.b ); ${DUST}`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix( mix( roughnessFactor, 0.58, bib ), 0.9, snowK );')
        .replace('#include <normal_fragment_maps>', glsl`vec3 mapN = vec3( texture2D( normalMap, vNormalMapUv ).xy * 2.0 - 1.0, 0.0 ); mapN.z = sqrt( max( 0.04, 1.0 - dot( mapN.xy, mapN.xy ) ) ); vec3 wv = texture2D( tWeave, vNormalMapUv * 130.0 ).xyz * 2.0 - 1.0; mapN.xy = mapN.xy * normalScale + wv.xy * 0.08; normal = normalize( tbn * mapN );`)
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.sheenColor = ( diffuseColor.rgb * 0.7 + 0.05 ) * 0.35;').replace('#include <lights_fragment_end>', AO) });
  }

  /** One material for all the clothes (or all the gear) of a distant skier: the vertex colour picks two or four entries of a palette. */
  lod(kind, palette, extra) {
    const cloth = kind !== 'gear', race = kind === 'race', n = cloth ? 8 : 14, u = { uPal: { value: palette.map((v) => (cloth ? fabric(v) : new THREE.Color(v))) } }; while (u.uPal.value.length < n) u.uPal.value.push(new THREE.Color(0.02, 0.02, 0.02)); if (race) u.tBib = { value: extra };
    const mat = new THREE.MeshStandardMaterial({ map: this.tex[race ? 'race_m' : cloth ? 'cloth_m' : 'gear_m'], normalMap: this.tex[race ? 'race_n' : cloth ? 'cloth_n' : 'gear_n'], roughness: cloth ? 0.62 : 0.4, metalness: 0, vertexColors: true }); mat.name = `lod_${kind}`;
    return this.make(mat, { key: `skier-lod-${kind}`, uniforms: u, vertexPars: `flat varying int vPart; ${race ? 'attribute vec2 bibUv; varying vec2 vBib;' : ''}`, vertex: (v) => v.replace('#include <begin_vertex>', `#include <begin_vertex>\nvPart = int( color.r * 255.0 / 16.0 + 0.5 ); ${race ? 'vBib = bibUv;' : ''}`), fragmentPars: `uniform vec3 uPal[ ${n} ]; flat varying int vPart; ${race ? 'uniform sampler2D tBib; varying vec2 vBib;' : ''} float vAo = 1.0, lodMetal = 0.0, lodRough = 0.0;`,
      fragment: (f) => f.replace('#include <color_fragment>', '').replace('#include <map_fragment>', cloth ? glsl`vec3 mk = texture2D( map, vMapUv ).rgb; vAo = 0.12 + 0.88 * mk.r; mk.gb = smoothstep( 0.3, 0.7, mk.gb ); int p = vPart * 4; vec3 c3 = uPal[ p + 3 ]; ${race ? 'vec4 ink = texture2D( tBib, vBib ); vec2 inside = step( abs( vBib - 0.5 ), vec2( 0.5 ) ); c3 = mix( c3, ink.rgb, ink.a * inside.x * inside.y );' : ''} diffuseColor.rgb = mix( mix( uPal[ p ], uPal[ p + 1 ], mk.g ), mix( uPal[ p + 2 ], c3, mk.g ), mk.b );`
        : glsl`vec3 mk = texture2D( map, vMapUv ).rgb; vAo = 0.12 + 0.88 * mk.r; int p = vPart * 2; float metal = smoothstep( 0.7, 0.85, mk.b ), mid = smoothstep( 0.2, 0.35, mk.b ) * ( 1.0 - metal ); diffuseColor.rgb = mix( mix( uPal[ p ], uPal[ p + 1 ], smoothstep( 0.4, 0.6, mk.g ) ), vec3( 0.022 ), mid ); diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.56 ), metal ); lodMetal = vPart == 5 ? 1.0 : metal; lodRough = vPart == 5 ? -0.34 : vPart == 6 || vPart == 2 || vPart == 4 ? 0.25 : mid * 0.2;`)
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = lodMetal;').replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor += lodRough;').replace('#include <lights_fragment_end>', AO) });
  }

  /** Painted plastic, padded textile and metal parts sharing the gear atlas. */
  gear(name, [a, b], { coat = 0, rough = 0.4, dark = 0.022, vertex = false, soft = null } = {}) {
    const mat = new THREE.MeshPhysicalMaterial({ roughness: rough, metalness: 0, clearcoat: coat, clearcoatRoughness: 0.06, envMapIntensity: 1 }); mat.name = name; if (vertex) mat.vertexColors = true; else { mat.map = this.tex.gear_m; mat.normalMap = this.tex.gear_n; }
    const dusty = vertex ? '' : DUST, mask = vertex ? 'vColor.rgb' : 'texture2D( map, vMapUv ).rgb', u = { uC0: col(a), uC1: col(b), uSoft: col(soft ?? '#1a1c20'), uDark: { value: dark }, uSnow: this.snow, uDust: { value: name === 'boots' ? 0.7 : 0 } };
    const pack = name === 'backpack'; if (pack) Object.assign(u, { uSway: this.sway, uLoose: { value: new THREE.Vector3(0, 0, 0.8) } });
    return this.make(mat, { key: `skier-gear${vertex ? 'v' : pack ? 'p' : ''}`, uniforms: u, ...(pack ? { vertexPars: SWAY.pars, vertex: SWAY.apply } : {}), fragmentPars: `uniform vec3 uC0, uC1, uSoft; uniform float uDark; ${SNOW} float vAo = 1.0, zSoft = 0.0, zDark = 0.0, zMetal = 0.0, snowK = 0.0;`,
      fragment: (f) => f.replace(vertex ? '#include <color_fragment>' : '#include <map_fragment>', glsl`vec3 mk = ${mask}; vAo = 0.12 + 0.88 * mk.r; zMetal = smoothstep( 0.7, 0.85, mk.b ); float mid = smoothstep( 0.2, 0.35, mk.b ) * ( 1.0 - zMetal ); zSoft = mid * smoothstep( 0.2, 0.35, mk.g ); zDark = mid - zSoft;
          diffuseColor.rgb = mix( uC0, uC1, smoothstep( 0.4, 0.6, mk.g ) * ( 1.0 - mid ) ); diffuseColor.rgb = mix( diffuseColor.rgb, vec3( uDark ), zDark ); diffuseColor.rgb = mix( diffuseColor.rgb, uSoft, zSoft ); diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.56, 0.57, 0.59 ), zMetal ); ${dusty}`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix( mix( mix( roughnessFactor, 0.52, zDark ), 0.88, zSoft ), 0.3, zMetal ); roughnessFactor = mix( roughnessFactor, 0.9, snowK );')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = zMetal * ( 1.0 - snowK );')
        .replace('#include <clearcoat_normal_fragment_maps>', '#ifdef USE_CLEARCOAT\nclearcoatNormal = normalize( mix( nonPerturbedNormal, normal, 0.6 ) );\n#endif')
        .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>\n${coat ? 'material.clearcoat *= ( 1.0 - max( max( zDark, zSoft ), max( zMetal, snowK ) ) );' : ''}`)
        .replace('#include <lights_fragment_end>', AO) });
  }

  /** Mirrored spherical lens: the coating changes colour with the angle, the ridge line of the mountains is painted into the reflection. */
  lens([a, b]) {
    const mat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 1, roughness: 0.035, envMapIntensity: 1.15, clearcoat: 0.6, clearcoatRoughness: 0.02 }); mat.name = 'goggles_lens';
    return this.make(mat, { key: 'skier-lens', uniforms: { uC0: col(a), uC1: col(b) }, fragmentPars: 'uniform vec3 uC0, uC1;',
      fragment: (f) => f.replace('#include <normal_fragment_maps>', glsl`#include <normal_fragment_maps>
          { vec3 ve = normalize( vViewPosition ); float g = 1.0 - clamp( dot( normal, ve ), 0.0, 1.0 ); vec3 r = ( vec4( reflect( - ve, normal ), 0.0 ) * viewMatrix ).xyz; float az = atan( r.x, r.z );
            float ridge = 0.10 + 0.05 * sin( az * 3.0 + 1.0 ) + 0.035 * sin( az * 7.0 + 2.3 ) + 0.02 * abs( sin( az * 17.0 ) ); float m = smoothstep( ridge + 0.012, ridge - 0.012, r.y ) * smoothstep( -0.10, 0.02, r.y );
            diffuseColor.rgb = mix( uC0, uC1, smoothstep( 0.12, 0.75, g ) ); diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 1.0 ), pow( g, 5.0 ) ) * mix( 1.0, 0.42, m ); }`) });
  }

  /** Skin: photographic albedo painted offline, light that bleeds past the terminator, oil on nose and forehead. */
  skin() {
    const mat = new THREE.MeshPhysicalMaterial({ map: this.tex.skin_c, normalMap: this.tex.skin_n, roughness: 0.52, metalness: 0, sheen: 0.25, sheenRoughness: 0.45, sheenColor: new THREE.Color(0.55, 0.36, 0.28), specularIntensity: 0.85 }); mat.name = 'skin';
    return this.make(mat, { key: 'skier-skin', fragmentPars: 'float vAo = 1.0;',
      fragment: (f) => f.replace('#include <lights_fragment_end>', glsl`#include <lights_fragment_end>
          #if NUM_DIR_LIGHTS > 0
          { float nl = dot( normal, directionalLights[ 0 ].direction ); vec3 wrap = clamp( ( vec3( nl ) + vec3( 0.42, 0.16, 0.10 ) ) / vec3( 1.42, 1.16, 1.10 ), 0.0, 1.0 ) - clamp( nl, 0.0, 1.0 ); float lit = smoothstep( 0.0, 0.03, dot( reflectedLight.directDiffuse, vec3( 1.0 ) ) );
            reflectedLight.directDiffuse += max( wrap, 0.0 ) * diffuseColor.rgb * directionalLights[ 0 ].color * RECIPROCAL_PI * mix( 0.35, 1.0, lit ); }
          #endif
          reflectedLight.indirectDiffuse *= vec3( 1.06, 0.98, 0.95 );`) });
  }

  /** Top sheet, side wall and base of a ski in one canvas texture. bend: curvature (1/m) of the loaded ski. */
  ski(map, bend) {
    const mat = new THREE.MeshPhysicalMaterial({ map, roughness: 0.36, metalness: 0, clearcoat: 0.3, clearcoatRoughness: 0.12, specularIntensity: 0.35, vertexColors: true }); mat.name = 'ski';      // a full gloss would mirror the snow at a low angle and the ski would vanish on it
    return this.make(mat, { key: 'skier-ski', uniforms: { uBend: bend }, vertexPars: 'uniform float uBend;', fragmentPars: 'float skiEdge = 0.0, skiBase = 0.0;',
      vertex: (v) => v.replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.y += uBend * 0.5 * position.z * position.z;'),
      fragment: (f) => f.replace('#include <color_fragment>', 'skiEdge = smoothstep( 0.8, 0.95, vColor.b ); skiBase = smoothstep( 0.25, 0.4, vColor.b ); diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.6 ), skiEdge );')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = skiEdge;').replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix( roughnessFactor, 0.4, skiBase );').replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= 1.0 - skiBase;') });
  }
  dispose() { for (const m of this.list) m.dispose(); this.list = []; }
}
