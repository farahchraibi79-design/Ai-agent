/**
 * Worker side of a mountain. The two lanes work at the same time:
 *   lane 'near'  near (decode, relief, culling pyramid) -> scatter (forest, undergrowth, rocks and their obstacles, old tracks, jumps) -> shade (textures of the ground)
 *   lane 'far'   far (decode, far mesh, slopes) -> sun (visibility map for a position of the sun)
 */
import { buildGround, decodeHeights, decodeMasks, normalMap } from '../mapdecode.js';
import { GameMap, ObstacleList } from '../map.js';
import { unpacked } from '../bytes.js';
import { pyramid } from './astc.js';
import { pixels } from './fetch.js';
import { simd } from './texture.js';
import { prepareRelief } from '../../world/relief.js';
import { kickerArrays } from '../../world/terrain/kickerarrays.js';
import { oldTracks } from '../../world/terrain/oldtracks.js';
import { farNodes, farSlope, lateral as pisteField, meshes, sunMap } from '../../world/terrain/build.js';
import { cullingLevels, lowHeights, occlusion, quantise } from '../../world/terrain/shape.js';
import { extents } from '../../world/terrain/tiers.js';
import { Clearance } from '../../world/nature/clearance.js';
import { forestCapacity, plantForest, plantUndergrowth, undergrowthCapacity } from '../../world/nature/plant.js';
import { scatterRocks } from '../../world/nature/rockfield.js';
import { Store } from '../../world/nature/store.js';

const heights = async (url, g) => decodeHeights(new Uint8Array(await unpacked(url)), g);
let kept = null;        // near grid, until the last job of the lane

/** { dir, json, sun: size of the sun map } -> partial 'near' (what the physics needs), then the culling data */
export async function near({ dir, json, sun }, emit) {
  const g = json.near, files = [unpacked(dir + g.file), unpacked(dir + g.masks), pixels(dir + g.sky)]; prepareRelief();        // while the files arrive
  const [base, masks, sky] = await Promise.all([files[0].then((b) => decodeHeights(new Uint8Array(b), g)), files[1].then((b) => decodeMasks(new Uint8Array(b), g.maskSize)), files[2]]), grid = { ...g, ...buildGround(base, g, masks, json.pistes) };
  emit('near', { data: grid.data, w: grid.w, h: grid.h, res: grid.res, masks }); kept = { dir, json, near: { ...grid, masks }, sky };           // copies: this side still works on them
  const levels = cullingLevels(grid), low = lowHeights(grid, sun, extents(json).span); return { value: { levels, low }, transfer: [low.buffer, ...levels.flatMap((l) => [l.lo.buffer, l.hi.buffer])] };
}

/** { trees: ArrayBuffer, far: crop of the far grid around the near map, tree, small, rock: extras of the models, tracks: room for old tracks } */
export function scatter({ trees, far, tree, small, rock, tracks }) {
  const { dir, json, near } = kept, map = new GameMap(dir, json, near, far, null, trees); map.farHeight = (x, z) => bilinear(far, x, z);
  const n = map.trees.count, clear = new Clearance(map), solid = new ObstacleList(), forest = plantForest(map, tree, new Store(forestCapacity(n)), clear, solid).pack(), under = plantUndergrowth(map, small, new Store(undergrowthCapacity(n), 32), clear, solid).pack(), rocks = scatterRocks(map, rock, solid).pack(), obstacles = solid.pack(), old = oldTracks(map, tracks), kickers = kickerArrays(map);
  return { value: { forest: forest.value, under: under.value, rocks: rocks.value, obstacles: obstacles.value, tracks: old, kickers }, transfer: [...forest.transfer, ...under.transfer, ...rocks.transfer, ...obstacles.transfer, old.data.buffer, ...(kickers ? [kickers.pos.buffer, kickers.nor.buffer, kickers.pai.buffer, kickers.idx.buffer] : [])] };
}
/** Textures of the near ground: normals, masks with occlusion, heights in 16 bits. */
export function shade() {
  const { near, sky } = kept; kept = null; const normals = normalMap(near), q = quantise(near); occlusion(near, near.masks, sky); return { value: { normals, masks: near.masks, heights: q }, transfer: [normals.buffer, near.masks.data.buffer, q.data.buffer, q.base.buffer] };
}
function bilinear(g, x, z) {
  const u = Math.max(0, Math.min(g.w - 1.001, (x - g.x0) / g.res)), v = Math.max(0, Math.min(g.h - 1.001, (z - g.z0) / g.res)), i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * g.w + i, d = g.data;
  return (d[k] * (1 - a) + d[k + 1] * a) * (1 - b) + (d[k + g.w] * (1 - a) + d[k + g.w + 1] * a) * b;
}

let ground = null;      // far grid nodes, for the next position of the sun

/** { dir, json, detail, sectors, size: of the pictures of the far mountains } -> partials 'far', 'mesh', 'slope' */
export async function far({ dir, json, detail, sectors, size }, emit) {
  const [f, o] = await Promise.all([heights(dir + json.far.file, json.far), heights(dir + json.outer.file, json.outer)]);
  const F = { ...json.far, data: f }, O = { ...json.outer, data: o }, nodes = farNodes(F, O), { rect } = extents(json); ground = { dir, far: json.far, nodes }; emit('far', { far: f, outer: o }, [f.buffer]);
  // Faces turned away from everything the player can reach are dropped: he is never higher than the far grid says, plus a margin for the detail it lacks.
  let top = -1e9; for (let j = Math.floor((rect[1] - F.z0) / F.res); j <= (rect[3] - F.z0) / F.res; j++) for (let i = Math.floor((rect[0] - F.x0) / F.res); i <= (rect[2] - F.x0) / F.res; i++) top = Math.max(top, nodes[j * F.w + i]);
  const m = meshes(json.far, O, nodes, rect, sectors, detail, top + 80); emit('mesh', m, [m.pos.buffer, m.idx.buffer]); const slope = farSlope({ far: json.far }, nodes, size); emit('slope', slope, [slope.buffer]);
}
/**
 * Pictures of the far mountains, layers of one texture array. RGBA: (colour, snow) and (slope x, slope z, rock, forest); in ASTC the second one is split in
 * two pairs of channels. The colour needs no height, so it can be made before anything else. Both return { width, height, depth, data } or { ..., mipmaps }.
 */
export async function farColour({ dir, json, size, astc }) {
  const [col, msk] = await Promise.all([pixels(dir + json.far.color, size), pixels(dir + json.far.masks, size), astc && simd()]), d = new Uint8Array(col.data.buffer), m = msk.data; for (let i = 3; i < d.length; i += 4) d[i] = m[i - 3]; return picture([d], size, astc && 'rgbx');
}
export async function farGround({ dir, json, size, astc, slope }) {
  const [{ data: m }] = await Promise.all([pixels(dir + json.far.masks, size), astc && simd()]), n = size * size;
  if (astc) { const kind = new Uint8Array(n * 2); for (let i = 0; i < n; i++) { kind[i * 2] = m[i * 4 + 1]; kind[i * 2 + 1] = m[i * 4 + 2]; } return picture([slope, kind], size, 'la'); }
  const d = new Uint8Array(n * 4); for (let i = 0; i < n; i++) { d[i * 4] = slope[i * 2]; d[i * 4 + 1] = slope[i * 2 + 1]; d[i * 4 + 2] = m[i * 4 + 1]; d[i * 4 + 3] = m[i * 4 + 2]; } return picture([d], size, null);
}
function picture(layers, size, encode) {
  const head = { width: size, height: size, depth: layers.length }; if (!encode) return { value: { ...head, data: layers[0] }, transfer: [layers[0].buffer] }; const mipmaps = pyramid(layers, size, size, encode); return { value: { ...head, mipmaps }, transfer: mipmaps.map((m) => m.data.buffer) };
}
/** Mountains and forest between the ground and the sun. { dir, json, sun: direction, size, low: heights of the near map, trees } ; heights: far grid when this worker does not know the mountain. */
export function sun({ dir, json, sun: dirSun, size, low, trees, heights: h }) {
  if (ground?.dir !== dir) ground = { dir, far: json.far, nodes: farNodes({ ...json.far, data: h.far }, { ...json.outer, data: h.outer }) }; const { far: F, nodes } = ground, { span } = extents(json), cell = span / size, g = { ...F, data: nodes };
  for (let j = 0, k = 0; j < size; j++) for (let i = 0; i < size; i++, k++) if (low[k] !== low[k]) low[k] = bilinear(g, json.near.x0 + (i + 0.5) * cell, json.near.z0 + (j + 0.5) * cell);
  const out = sunMap({ far: F, near: { ...json.near, span, low }, sun: dirSun, sunSize: size, trees, treeCount: json.trees.count }, nodes); return { value: out, transfer: [out.buffer] };
}
/** Frame of the runs, for the corduroy. */
export function lateral({ json, cell }) { const l = pisteField({ ...json.near, w: json.near.w * 2, h: json.near.h * 2, res: json.near.res / 2 }, json.pistes, cell); return { value: l, transfer: [l.data.buffer] }; }
