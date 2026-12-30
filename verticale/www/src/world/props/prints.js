/**
 * Everything printed: gate panels, banners, direction signs, piste markers, numbers, flags, displays. One canvas atlas drawn at
 * load with the names of the current mountain, one material. Vertex attribute aPrt = (part, flutter amplitude, emission, thin):
 *   part 1 / 2 : uv is shifted by aCell.xy / aCell.zw of the instance   thin > 0 : radius of a pole, widened to about one pixel far away
 *   thin < 0 : cloth, minus the sum of the left and right edges of its cell: seen from behind, the picture is turned round and reads the right way
 */
import * as THREE from 'three';
import { drawn } from '../../core/textures.js';

const FONT = 'Verticale Signs', DIR = new URL('../../../assets/props/', import.meta.url).href;
export const RED = '#d0142c', NAVY = '#0f2440', ICE = '#f4f7fa', LEVEL = { verte: '#1c8a4a', bleue: '#1560b8', rouge: '#d0142c', noire: '#17191d' };
let fonts = null;
const loadFonts = () => fonts ??= Promise.all([['semibold', '600'], ['bold', '700']].map(async ([f, weight]) => { try { document.fonts.add(await new FontFace(FONT, `url(${DIR}signs-${f}.woff2)`, { weight }).load()); } catch { /* system font instead */ } }));

export class Atlas {
  constructor(size, scale) {
    this.S = size; this.k = scale; this.canvas = document.createElement('canvas'); this.canvas.width = this.canvas.height = size * scale; this.g = this.canvas.getContext('2d'); this.g.scale(scale, scale);
    this.jobs = []; this.cells = new Map(); this.g.fillStyle = '#fff'; this.g.fillRect(0, 0, size, size);
  }
  /** Queues a cell of w x h pixels; draw(g, w, h) paints it with the origin at its corner and may bleed over the margin. */
  add(id, w, h, draw) { if (!this.jobs.some((j) => j.id === id)) this.jobs.push({ id, w, h, draw }); }
  /** Packs the queue on shelves, tallest first, and draws it. Cells: {u0, v0, u1, v1} with v up. */
  pack() {
    const p = 4, S = this.S, g = this.g; let X = 0, Y = 0, row = 0; this.jobs.sort((a, b) => b.h - a.h || b.w - a.w);
    for (const { id, w, h, draw } of this.jobs) {
      if (X + w + 2 * p > S) { X = 0; Y += row; row = 0; } if (Y + h + 2 * p > S) { console.warn(`[props] atlas full: ${id}`); this.cells.set(id, this.cells.values().next().value); continue; }
      const x = X + p, y = Y + p; X += w + 2 * p; row = Math.max(row, h + 2 * p);
      g.save(); g.beginPath(); g.rect(x - p, y - p, w + 2 * p, h + 2 * p); g.clip(); g.translate(x, y); g.textBaseline = 'middle'; g.textAlign = 'center'; draw(g, w, h); g.restore(); this.cells.set(id, { u0: x / S, v0: 1 - (y + h) / S, u1: (x + w) / S, v1: 1 - y / S });
    } this.jobs = []; this.used = (Y + row) / S;
  }
  get(id) { return this.cells.get(id); }
}
const font = (g, px, w = 700, extra = '') => { g.font = `${extra} ${w} ${px}px "${FONT}", "Helvetica Neue", Arial, sans-serif`; };
/** Largest size that fits. */
function text(g, s, x, y, px, max, { color = ICE, weight = 700, align = 'center', italic = false } = {}) {
  g.textAlign = align; g.fillStyle = color; do font(g, px, weight, italic ? 'italic' : ''); while (g.measureText(s).width > max && --px > 6); g.fillText(s, x, y + px * 0.04); return px;
}
/** The mark of the game: two mountain faces cut by a turn. */
function mark(g, x, y, s, a = ICE, b = RED) {
  g.save(); g.translate(x, y); g.scale(s, s); g.fillStyle = a; g.beginPath(); g.moveTo(-0.5, 0.42); g.lineTo(-0.06, -0.46); g.lineTo(0.09, -0.16); g.lineTo(-0.02, 0.06); g.lineTo(0.13, 0.42); g.closePath(); g.fill();
  g.fillStyle = b; g.beginPath(); g.moveTo(0.22, 0.42); g.lineTo(0.08, 0.06); g.lineTo(0.19, -0.18); g.lineTo(0.5, 0.42); g.closePath(); g.fill(); g.restore();
}
const fill = (g, w, h, c) => { g.fillStyle = c; g.fillRect(-6, -6, w + 12, h + 12); };
const slash = (g, w, h, c, x, t) => { g.fillStyle = c; g.beginPath(); g.moveTo(x, h + 3); g.lineTo(x + h * 0.45, -3); g.lineTo(x + h * 0.45 + t, -3); g.lineTo(x + t, h + 3); g.closePath(); g.fill(); };

const FLAGS = {
  France: (g, w, h) => { ['#12337a', '#f4f4f2', '#c8172c'].forEach((c, i) => { g.fillStyle = c; g.fillRect(w * i / 3 - (i ? 0 : 3), -3, w / 3 + 4, h + 6); }); },
  Italie: (g, w, h) => { ['#117a45', '#f4f4f2', '#c8172c'].forEach((c, i) => { g.fillStyle = c; g.fillRect(w * i / 3 - (i ? 0 : 3), -3, w / 3 + 4, h + 6); }); },
  Suisse: (g, w, h) => { fill(g, w, h, '#cc1626'); g.fillStyle = '#f6f6f4'; g.fillRect(w / 2 - h * 0.1, h * 0.19, h * 0.2, h * 0.62); g.fillRect(w / 2 - h * 0.31, h * 0.4, h * 0.62, h * 0.2); },
  Autriche: (g, w, h) => { fill(g, w, h, '#c8172c'); g.fillStyle = '#f4f4f2'; g.fillRect(-3, h / 3, w + 6, h / 3); },
  Savoie: (g, w, h) => { fill(g, w, h, '#c8172c'); g.fillStyle = '#f4f4f2'; g.fillRect(w * 0.42, -3, w * 0.16, h + 6); g.fillRect(-3, h * 0.38, w + 6, h * 0.24); },
};

let last = null;
/** The atlas of a mountain, kept until another mountain needs one. */
export async function buildAtlas(ctx, json) {
  const key = `${json.id}|${ctx.quality.tier === 'low'}`; if (last?.key === key) return last.atlas; const atlas = await drawAtlas(ctx, json); last?.atlas.texture.dispose(); last = { key, atlas }; return atlas;
}
async function drawAtlas(ctx, json) {
  await loadFonts(); const place = json.name, A = new Atlas(2048, ctx.quality.tier === 'low' ? 0.5 : 1);
  for (const [id, c] of Object.entries({ white: ICE, red: RED, blue: '#1246b4', orange: '#ff5a12', black: '#15171b', navy: NAVY, yellow: '#f0b51d', steel: '#a8adb2', ...LEVEL })) A.add(`c:${id}`, 16, 16, (g, w, h) => fill(g, w, h, c));
  for (const side of ['L', 'R']) for (const [l, c] of Object.entries(LEVEL)) A.add(`mk:${l}:${side}`, 16, 128, (g, w, h) => { fill(g, w, h, c); if (side === 'R') { g.fillStyle = '#ff5a12'; g.fillRect(-3, -3, w + 6, h * 0.24); } g.fillStyle = 'rgba(255,255,255,.85)'; g.fillRect(-3, h * (side === 'R' ? 0.27 : 0.03), w + 6, h * 0.03); });
  // Gate panels
  for (const [id, c, d] of [['rouge', '#d4102a', '#a50c20'], ['bleu', '#1449bd', '#0d3389']]) A.add(`gate:${id}`, 300, 200, (g, w, h) => {
    fill(g, w, h, c); slash(g, w, h, d, w * 0.60, w * 0.5); mark(g, w * 0.5, h * 0.36, h * 0.46, ICE, 'rgba(255,255,255,.62)'); text(g, 'VERTICALE', w / 2, h * 0.79, h * 0.27, w * 0.84); g.fillStyle = 'rgba(255,255,255,.9)'; g.fillRect(-3, -3, w + 6, 8); g.fillRect(-3, h - 5, w + 6, 8); });
  // Big banners
  const strip = (g, w, h, big, small) => { fill(g, w, h, NAVY); slash(g, w, h, RED, w * 0.02, w * 0.10); slash(g, w, h, RED, w * 0.86, w * 0.10); slash(g, w, h, '#f4f7fa', w * 0.127, 10); slash(g, w, h, '#f4f7fa', w * 0.848, 10); text(g, big, w / 2, h * 0.53, h * 0.98, w * 0.4); text(g, small, w * 0.225, h * 0.53, h * 0.34, w * 0.13, { weight: 600 }); text(g, small, w * 0.775, h * 0.53, h * 0.34, w * 0.13, { weight: 600 }); };
  A.add('finish', 2036, 150, (g, w, h) => strip(g, w, h, 'ARRIVÉE', place.toUpperCase()));
  A.add('finishBack', 1536, 113, (g, w, h) => { fill(g, w, h, '#eef2f6'); for (let i = 0; i < 4; i++) { const x = w * (i + 0.5) / 4; mark(g, x - 130, h / 2, h * 0.62, NAVY, RED); text(g, i % 2 ? place.toUpperCase() : 'VERTICALE', x + 25, h * 0.53, h * 0.62, 230, { color: NAVY }); } });
  A.add('start', 480, 90, (g, w, h) => { fill(g, w, h, RED); text(g, 'DÉPART', w / 2, h * 0.53, h * 0.92, w * 0.9); });
  A.add('hut', 440, 123, (g, w, h) => { fill(g, w, h, NAVY); mark(g, h * 0.62, h / 2, h * 0.62); text(g, 'VERTICALE', w * 0.62, h * 0.4, h * 0.52, w * 0.66); text(g, place, w * 0.62, h * 0.78, h * 0.26, w * 0.66, { weight: 600, color: '#c6d3e2' }); });
  const ads = [[RED, ICE, 'VERTICALE'], [ICE, NAVY, place.toUpperCase()], [NAVY, ICE, 'VERTICALE'], ['#f0f3f6', RED, 'STADE DE NEIGE']];
  ads.forEach(([bg, fg, s], i) => A.add(`ad${i}`, 384, 128, (g, w, h) => { fill(g, w, h, bg); if (i % 2 === 0) mark(g, h * 0.62, h / 2, h * 0.6, fg, i ? RED : 'rgba(255,255,255,.65)'); text(g, s, i % 2 ? w / 2 : w * 0.62, h * 0.53, h * 0.56, i % 2 ? w * 0.86 : w * 0.62, { color: fg }); g.fillStyle = i % 2 ? RED : 'rgba(255,255,255,.35)'; g.fillRect(-3, h - 9, w + 6, 12); }));
  A.add('pad', 96, 228, (g, w, h) => { fill(g, w, h, NAVY); g.save(); g.translate(w / 2, h / 2); g.rotate(-Math.PI / 2); text(g, 'VERTICALE', 0, 2, w * 0.62, h * 0.9); g.restore(); });
  A.add('title', 480, 56, (g, w, h) => { fill(g, w, h, NAVY); text(g, `STADE DE ${place.toUpperCase()}`, w / 2, h * 0.55, h * 0.72, w * 0.92); });
  // Direction boards: one per piste and arrow
  const board = (id, name, level, arrow, note) => A.add(id, 400, 116, (g, w, h) => {
    fill(g, w, h, '#f3efe4'); g.strokeStyle = '#3a2a1e'; g.lineWidth = 5; g.strokeRect(3, 3, w - 6, h - 6); const r = h * 0.3, left = arrow < 0; let x0 = 18, x1 = w - 18;
    if (arrow) { const ax = left ? 38 : w - 38; g.fillStyle = level ? LEVEL[level] : NAVY; g.beginPath(); g.moveTo(ax + arrow * 26, h / 2); g.lineTo(ax - arrow * 10, h * 0.2); g.lineTo(ax - arrow * 10, h * 0.4); g.lineTo(ax - arrow * 26, h * 0.4); g.lineTo(ax - arrow * 26, h * 0.6); g.lineTo(ax - arrow * 10, h * 0.6); g.lineTo(ax - arrow * 10, h * 0.8); g.closePath(); g.fill(); if (left) x0 = 76; else x1 = w - 76; }
    if (level) { const cx = left ? x1 - r - 2 : x0 + r + 2; g.fillStyle = LEVEL[level]; g.beginPath(); g.arc(cx, h / 2, r, 0, 7); g.fill(); g.lineWidth = 3; g.strokeStyle = '#fff'; g.beginPath(); g.arc(cx, h / 2, r - 5, 0, 7); g.stroke(); if (left) x1 -= 2 * r + 14; else x0 += 2 * r + 14; }
    text(g, name, (x0 + x1) / 2, note ? h * 0.40 : h * 0.53, h * 0.52, x1 - x0, { color: '#1b1d22' }); if (note) text(g, note, (x0 + x1) / 2, h * 0.76, h * 0.24, x1 - x0, { color: '#5a5048', weight: 600 }); });
  const KIND = { verte: 'Piste verte', bleue: 'Piste bleue', rouge: 'Piste rouge', noire: 'Piste noire' };
  for (const p of json.pistes ?? []) for (const a of [-1, 1]) board(`dir:${p.id}:${a}`, p.name, p.level, a, KIND[p.level]);
  for (const a of [-1, 1]) board(`dir:resto:${a}`, 'Restaurant', null, a, 'Terrasse panoramique');
  const LIFT = { chair: 'Télésiège', gondola: 'Télécabine' }; const lifts = (json.lifts ?? []).map((l) => l.name ?? `${LIFT[l.type] ?? 'Remontée'} ${liftName(l, json)}`);
  lifts.forEach((n, i) => A.add(`lift${i}`, 640, 58, (g, w, h) => { fill(g, w, h, i % 2 ? '#8c1322' : NAVY); mark(g, h * 0.8, h / 2, h * 0.66); text(g, n, w * 0.54, h * 0.54, h * 0.74, w * 0.82); }));
  A.add('resto', 640, 71, (g, w, h) => { fill(g, w, h, '#2a1b12'); g.strokeStyle = '#d8b06a'; g.lineWidth = 3; g.strokeRect(6, 6, w - 12, h - 12); text(g, `Refuge de ${place}`, w / 2, h * 0.54, h * 0.62, w * 0.9, { color: '#f0d9a8' }); });
  A.add('patrol', 360, 64, (g, w, h) => { fill(g, w, h, '#f3f4f5'); text(g, 'POSTE DE SECOURS', w / 2, h * 0.54, h * 0.62, w * 0.92, { color: RED }); });
  A.add('cross', 96, 96, (g, w, h) => { fill(g, w, h, RED); g.fillStyle = '#fff'; g.fillRect(w * 0.38, h * 0.16, w * 0.24, h * 0.68); g.fillRect(w * 0.16, h * 0.38, w * 0.68, h * 0.24); });
  A.add('menu', 120, 188, (g, w, h) => { fill(g, w, h, '#1d2320'); g.strokeStyle = '#7a5638'; g.lineWidth = 9; g.strokeRect(2, 2, w - 4, h - 4); text(g, 'Ce midi', w / 2, 30, 25, w * 0.8, { color: '#f4ecd8' }); ['Croûte au fromage', 'Soupe de légumes', 'Tarte aux myrtilles', 'Vin chaud'].forEach((s, i) => text(g, s, w / 2, 66 + i * 28, 17, w * 0.8, { color: '#e2dccb', weight: 600 })); });
  A.add('slow', 384, 116, (g, w, h) => { fill(g, w, h, '#f3b81a'); for (let i = -1; i < 9; i++) slash(g, w, 18, '#1b1b1b', i * 52, 24); g.save(); g.translate(0, h - 18); for (let i = -1; i < 9; i++) slash(g, w, 18, '#1b1b1b', i * 52, 24); g.restore(); text(g, 'RALENTIR', w / 2, h * 0.52, h * 0.56, w * 0.9, { color: '#1b1b1b' }); });
  A.add('park', 480, 96, (g, w, h) => { fill(g, w, h, '#17191d'); slash(g, w, h, '#ff5a12', -10, 70); slash(g, w, h, '#ff5a12', w - 90, 70); text(g, 'SNOWPARK', w / 2, h * 0.54, h * 0.8, w * 0.66); });
  for (const [n, f] of Object.entries(FLAGS)) if (n === json.country || n === 'Savoie' && json.region?.includes('Savoie') || n === 'France' || n === 'Italie') A.add(`flag:${n}`, 180, 120, f);
  A.add('flag:game', 180, 120, (g, w, h) => { fill(g, w, h, NAVY); mark(g, w / 2, h * 0.42, h * 0.56); text(g, 'VERTICALE', w / 2, h * 0.83, h * 0.2, w * 0.8); });
  for (const [i, c] of [RED, NAVY, '#ff5a12'].entries()) A.add(`feather${i}`, 84, 320, (g, w, h) => { fill(g, w, h, c); mark(g, w / 2, 44, 56, ICE, i === 1 ? RED : 'rgba(255,255,255,.6)'); g.save(); g.translate(w / 2, h * 0.58); g.rotate(-Math.PI / 2); text(g, i === 2 ? 'SNOWPARK' : 'VERTICALE', 0, 2, 58, 200); g.restore(); });
  // Numbers: discs of the piste markers (24 per level), pylon plates
  A.numbers = {}; const levels = [...new Set((json.pistes ?? []).map((p) => p.level))];
  for (const l of levels) for (let n = 1; n <= 24; n++) A.add(`n:${l}:${n}`, 60, 60, (g, w, h) => { fill(g, w, h, LEVEL[l]); g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.arc(w / 2, h / 2, w * 0.43, 0, 7); g.stroke(); text(g, String(n), w / 2, h * 0.54, 40, w * 0.7); });
  for (let n = 1; n <= 30; n++) A.add(`p:${n}`, 40, 40, (g, w, h) => { fill(g, w, h, '#f0b51d'); text(g, String(n), w / 2, h * 0.55, 32, w * 0.86, { color: '#15171b' }); });
  // Display glyphs, white on black: tinted by nothing, they are the light
  for (const c of '0123456789:.-+ ') A.add(`g:${c}`, 44, 72, (g, w, h) => { fill(g, w, h, '#050607'); if (c !== ' ') text(g, c, w / 2, h * 0.54, 78, w * 1.05, { color: '#ffb52e' }); });
  A.pack(); A.texture = await drawn(ctx.renderer, 'props/prints', A.canvas, { srgb: true, anisotropy: 8, encode: 'rgb' }); A.canvas = A.g = null; A.liftNames = lifts; return A;
}
/** A lift is named after the piste (or peak) it serves, unless the map says otherwise. */
function liftName(l, json) {
  let best = null, d = 1e9; for (const p of json.pistes ?? []) { const q = p.points[0], e = Math.hypot(q[0] - l.to[0], q[1] - l.to[1]); if (e < d) { d = e; best = p; } }
  return best ? best.name.replace(/^(La |Le |Les |L’|L')/, '').replace(/^(Piste|Boulevard|Combe|Face|Promenade|Versant) (de la |de l’|du |des |de |d’)?/, '') : json.name;
}

export const PIXEL = { value: 0.002 };      // world size of a pixel at 1 m, set every frame by props.js
export function printMaterial(ctx, atlas, glow, { double = true } = {}) {
  const m = new THREE.MeshStandardMaterial({ map: atlas.texture, roughness: 0.62, metalness: 0, side: double ? THREE.DoubleSide : THREE.FrontSide });
  return ctx.materials.patch(m, { key: 'props-print', uniforms: { uPixel: PIXEL, uGlow: glow },
    vertexPars: 'attribute vec4 aPrt; attribute vec4 aCell; uniform float uPixel, uTime; varying float vEmit, vTurn;',
    vertex: (s) => s.replace('#include <uv_vertex>', `#include <uv_vertex>
      vMapUv = uv; vEmit = aPrt.z; if ( aPrt.x > 1.5 ) vMapUv += aCell.zw; else if ( aPrt.x > 0.5 ) vMapUv += aCell.xy;
      vTurn = aPrt.w < 0.0 ? 2.0 * ( vMapUv.x - uv.x ) - aPrt.w : 0.0;`)
      .replace('#include <beginnormal_vertex>', `vec3 objectNormal = normal; float pFl = 0.0;
      if ( aPrt.y > 0.0 ) { float ph = position.x * 5.2 + position.y * 1.7 - uTime * 7.5;
        #ifdef USE_INSTANCING
          ph += instanceMatrix[3].x * 0.7 + instanceMatrix[3].z;
        #endif
        pFl = aPrt.y * ( sin( ph ) + 0.45 * sin( ph * 1.9 + position.y * 4.0 ) ); objectNormal.x -= aPrt.y * 5.2 * ( cos( ph ) + 0.85 * cos( ph * 1.9 + position.y * 4.0 ) ) * objectNormal.z; objectNormal = normalize( objectNormal ); }`)
      .replace('#include <begin_vertex>', `vec3 transformed = position; if ( aPrt.y > 0.0 ) transformed.z += pFl;
      if ( aPrt.w > 0.0 ) { vec4 c = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          c = instanceMatrix * c;
        #endif
        float px = - ( viewMatrix * c ).z * uPixel * 0.62; transformed.xz += normal.xz * max( 0.0, px - aPrt.w ); }`),
    fragmentPars: 'varying float vEmit, vTurn; uniform vec4 uGlow;',
    fragment: (s) => s.replace('#include <map_fragment>', 'diffuseColor *= texture2D( map, vTurn > 0.0 && ! gl_FrontFacing ? vec2( vTurn - vMapUv.x, vMapUv.y ) : vMapUv );').replace('#include <emissivemap_fragment>', 'if ( vEmit > 0.9 ) { totalEmissiveRadiance += diffuseColor.rgb * vEmit * uGlow.w; diffuseColor.rgb *= 0.25; } else totalEmissiveRadiance += diffuseColor.rgb * vEmit; // displays | light through cloth and plastic') });
}

/** Collects printed quads and coloured strips into one static mesh. */
export class PrintBuilder {
  constructor(atlas) { this.atlas = atlas; this.P = []; this.N = []; this.U = []; this.X = []; this.I = []; this.M = new THREE.Matrix4(); this.v = new THREE.Vector3(); }
  /** Quad on an anchor [x, y, z, w, h, ry deg] of a model placed with `matrix`; front face towards local -z. both: printed on the back too; back: plain colour cell for the back. */
  anchor(matrix, a, id, { emit = 0, both = false, back = null, inset = 0 } = {}) {
    const [x, y, z, w, h, ry] = a, r = ry * Math.PI / 180, c = Math.cos(r), s = Math.sin(r), at = (dx, dy) => [x - dx * c, y + dy, z + dx * s]; // seen from the front, +dx is to the reader's right
    this.quad([at(-w / 2 + inset, -h / 2 + inset), at(w / 2 - inset, -h / 2 + inset), at(w / 2 - inset, h / 2 - inset), at(-w / 2 + inset, h / 2 - inset)], id, matrix, emit); if (both || back) { const b = (dx, dy) => { const q = at(dx, dy); q[0] += s * 0.02; q[2] += c * 0.02; return q; }; this.quad([b(w / 2, -h / 2), b(-w / 2, -h / 2), b(-w / 2, h / 2), b(w / 2, h / 2)], back ?? id, matrix, emit); }
  }
  /** Points: bottom-left, bottom-right, top-right, top-left as read. */
  quad(p, id, matrix = null, emit = 0, span = null) {
    const c = this.atlas.get(id); if (!c) return -1; const k = this.P.length / 3, v = p.map((q) => { const e = new THREE.Vector3(...q); return matrix ? e.applyMatrix4(matrix) : e; });
    const n = v[1].clone().sub(v[0]).cross(v[3].clone().sub(v[0])).normalize(), [a, b] = span ?? [0, 1], u0 = c.u0 + (c.u1 - c.u0) * a, u1 = c.u0 + (c.u1 - c.u0) * b;
    for (const e of v) { this.P.push(e.x, e.y, e.z); this.N.push(n.x, n.y, n.z); this.X.push(0, 0, emit, 0); } this.U.push(u0, c.v0, u1, c.v0, u1, c.v1, u0, c.v1); this.I.push(k, k + 1, k + 2, k, k + 2, k + 3); return k;
  }
  build(material) {
    if (!this.I.length) return null; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.U, 2)); g.setAttribute('aPrt', new THREE.Float32BufferAttribute(this.X, 4)); g.setIndex(this.I);
    const m = new THREE.Mesh(g, material); m.receiveShadow = true; m.castShadow = true; return m;
  }
}
/** Rewrites the glyphs of a display made with PrintBuilder.quad (first: index of the first quad's first vertex). */
export function setGlyphs(mesh, atlas, first, count, str) {
  const uv = mesh.geometry.attributes.uv, s = str.padStart(count); let dirty = false;
  for (let i = 0; i < count; i++) { const c = atlas.get(`g:${s[i]}`) ?? atlas.get('g: '); if (!c) return; const k = first + i * 4; if (uv.getX(k) !== Math.fround(c.u0)) { dirty = true; uv.setXY(k, c.u0, c.v0); uv.setXY(k + 1, c.u1, c.v0); uv.setXY(k + 2, c.u1, c.v1); uv.setXY(k + 3, c.u0, c.v1); } }
  if (dirty) uv.needsUpdate = true;
}
