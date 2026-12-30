/**
 * The data of one mountain, downloaded and computed by several workers at once. openMountain(id, quality) may be called early (core/early.js, during the
 * splash) and again by the game: the second call gets the work in progress. Every field is a promise; the systems of the world await what they need.
 *   json, meta (detail layers), map (GameMap), shape { levels, low }, mesh, layers(astc), lateral, nature { forest, under, rocks, obstacles, tracks, kickers },
 *   shade { normals, masks, heights }
 */
import { unpacked } from './bytes.js';
import { GameMap } from './map.js';
import { run } from './pool.js';
import { TERRAIN_TIERS, extents } from '../world/terrain/tiers.js';
import { KINDS, SMALL } from '../world/nature/plant.js';
import { ROCKS } from '../world/nature/rockfield.js';

const ASSETS = new URL('../../assets/', import.meta.url).href, files = new Map();
export const SECTORS = 16, OLD_TRACKS = 40000;
/** A file of assets/ as an ArrayBuffer, downloaded once per session. */
export function file(name) { let p = files.get(name); if (!p) { p = unpacked(ASSETS + name); files.set(name, p); p.catch(() => files.delete(name)); } return p; }
/** name -> extras of the nodes of a GLB, read without three.js. */
export async function extras(name) { const b = await file(name), n = new Uint32Array(b, 12, 1)[0], j = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 20, n))); return Object.fromEntries(j.nodes.map((q) => [q.name, q.extras ?? {}])); }

let open = null;
export const settingsOf = (quality) => ({ ...TERRAIN_TIERS[quality.tier ?? 'high'], ...quality.terrain });

export function openMountain(id, quality) {
  const tier = settingsOf(quality), key = `${id}|${tier.sun}|${tier.far}|${tier.farSize}`; if (open?.key === key) return open; const m = (open = { key, id, dir: `${ASSETS}maps/${id}/`, tier });
  const gate = (list) => { const box = {}; for (const k of list) box[k] = new Promise((ok) => { box[`${k}Ok`] = ok; }); return box; };
  m.json = fetch(`${m.dir}map.json`).then((r) => { if (!r.ok) throw new Error(`${r.status} ${id}/map.json`); return r.json(); }); m.meta = fetch(`${ASSETS}snow/layers.json`).then((r) => r.json()); const trees = unpacked(`${m.dir}trees.bin`), part = gate(['near', 'far', 'mesh', 'slope']);
  const near = m.json.then((json) => run('near', { dir: m.dir, json, sun: tier.sun }, { lane: 'near', on: (_, v) => part.nearOk(v) })), far = m.json.then((json) => run('far', { dir: m.dir, json, detail: tier.far, sectors: SECTORS, size: tier.farSize }, { lane: 'far', on: (k, v) => part[`${k}Ok`](v) }));
  const first = (p, job) => Promise.race([p, job.then(() => p)]);            // a failed job must not leave anybody waiting
  m.shape = near; m.mesh = first(part.mesh, far); const slope = first(part.slope, far); /** Pictures of the far mountains, as the layers of a texture array. */
  m.layers = async (astc) => { const json = await m.json, job = { dir: m.dir, json, size: tier.farSize, astc }, [a, b] = await Promise.all([run('farColour', job), slope.then((s) => run('farGround', { ...job, slope: s }, { transfer: [s.buffer] }))]), join = (p, q) => { const d = new Uint8Array(p.length + q.length); d.set(p); d.set(q, p.length); return d; }; return { ...a, depth: a.depth + b.depth, ...(astc ? { mipmaps: a.mipmaps.map((l, i) => ({ ...l, data: join(l.data, b.mipmaps[i].data) })) } : { data: join(a.data, b.data) }) }; };
  m.lateral = m.json.then((json) => run('lateral', { json, cell: 4 }));
  m.map = Promise.all([m.json, first(part.near, near), first(part.far, far), trees]).then(([json, n, f, t]) => new GameMap(m.dir, json, { ...json.near, ...n }, { ...json.far, data: f.far }, { ...json.outer, data: f.outer }, t));
  m.nature = Promise.all([m.map, extras('nature/trees.glb'), extras('nature/rocks.glb')]).then(([map, t, r]) => {
    const { far: g, json } = map, { rect } = extents(json), i0 = Math.round((rect[0] - g.x0) / g.res) - 2, j0 = Math.round((rect[1] - g.z0) / g.res) - 2, w = Math.round((rect[2] - rect[0]) / g.res) + 5, h = Math.round((rect[3] - rect[1]) / g.res) + 5, data = new Float32Array(w * h); for (let j = 0; j < h; j++) data.set(g.data.subarray((j0 + j) * g.w + i0, (j0 + j) * g.w + i0 + w), j * w);
    return run('scatter', { trees: map.trees.view.buffer, far: { x0: g.x0 + i0 * g.res, z0: g.z0 + j0 * g.res, res: g.res, w, h, data }, tree: KINDS.map((k) => t[`${k}_0`]), small: SMALL.map((k) => t[k]), rock: ROCKS.map((k) => r[`${k}_0`]), tracks: OLD_TRACKS }, { lane: 'near', transfer: [data.buffer] });
  });
  m.shade = m.nature.then(() => run('shade', null, { lane: 'near', last: true }));
  for (const p of [m.json, m.meta, trees, near, far, m.mesh, slope, m.lateral, m.map, m.nature, m.shade]) p?.catch?.(() => { if (open === m) open = null; }); return m;
}
/** The game has taken what it needed. */
export function release(m) { if (open === m) open = null; }

/** Sun visibility of a loaded mountain for a direction of the light: in the worker that still knows the mountain, or in a new one. */
export async function sunVisibility(map, low, dir, size, fresh) {
  const job = { dir: map.dir, json: map.json, sun: dir, size, low: low.slice(), trees: map.trees.view.buffer }, transfer = [job.low.buffer]; if (!fresh) job.heights = { far: map.far.data, outer: map.outer.data }; return run('sun', job, { lane: 'far', last: true, transfer });
}
