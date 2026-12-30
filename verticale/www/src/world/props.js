/**
 * Everything man-made: the resort (chalets, lifts, piste furniture, nets, lights) and the race (gates, start, finish, crowd).
 * API: setCourse(course|null) · hitGate(i, side, speed) · startWand(open) · setLabels(bool).
 * One BatchedMesh holds every solid model, another one the people; poles, cloth, nets, dye, ropes, halos and smoke are one draw each.
 */
import * as THREE from 'three';
import { loadModels, loadTextures } from './props/assets.js';
import { BLINK, CHEER, glowLevels, peopleMaterial, solidMaterial } from './props/materials.js';
import { PropBatch } from './props/batch.js';
import { PIXEL, PrintBuilder, buildAtlas, printMaterial } from './props/prints.js';
import { Kit, Scatter, nearShadowsOnly } from './props/scatter.js';
import { DyeBuilder, NetBuilder, dyeMaterial, netMaterial } from './props/ribbons.js';
import { Wires } from './props/wires.js';
import { Halos, Puffs } from './props/glow.js';
import { Yard, buildPistes, buildVillage, dressKickers } from './props/resort.js';
import { Ropeway } from './props/ropeway.js';
import { Groomer } from './props/groomer.js';
import { Course } from './props/course.js';
import { Labels } from './props/labels.js';
import { Settled, settleMaterial } from './nature/settle.js';

const NATION = { France: 0, Italie: 1, Suisse: 2, Autriche: 2 };
const clockText = (t) => { const c = Math.max(0, Math.floor(t * 100 + 1e-6)), m = Math.floor(c / 6000), s = Math.floor(c / 100) % 60; return `${m ? `${m}:${String(s).padStart(2, '0')}` : s}.${String(c % 100).padStart(2, '0')}`; };

export class Props {
  constructor(ctx) { this.ctx = ctx; this.group = new THREE.Group(); this.group.name = 'props'; this.course = null; this.parked = null; this.lifts = []; this.scatters = []; this.frame = 0; this.off = []; }
  async init() {
    const { ctx } = this, { env, load, obstacles } = ctx, glow = (this.glow = { value: glowLevels(env.time) }); CHEER.value = 0.3;
    const json = await load.json, tex = loadTextures(ctx), [models, atlas] = await Promise.all([loadModels(), buildAtlas(ctx, json)]); this.atlas = atlas;
    const names = (p) => [...new Set(Object.keys(models).map((k) => k.split('@')[0]))].filter((n) => n.startsWith('p_') === p), home = NATION[json.country] ?? 0;
    this.mats = { solid: solidMaterial(ctx, tex, glow), people: peopleMaterial(ctx, tex, glow, home), print: printMaterial(ctx, atlas, glow), prints: printMaterial(ctx, atlas, glow) /* instanced: a material that serves two kinds of mesh is set up again at every change */, net: netMaterial(ctx), dye: dyeMaterial(ctx) };
    this.batch = new PropBatch(ctx, models, this.mats.solid, names(false), 900); this.people = new PropBatch(ctx, models, this.mats.people, names(true), 480, { shadow: ctx.quality.tier !== 'low' }); nearShadowsOnly(this.people.mesh); this.group.add(this.batch.mesh, this.people.mesh); for (const b of [this.batch.mesh, this.people.mesh]) if (!b._colorsTexture) b._initColorsTexture?.();      // instances are tinted: same program from the start
    { const g = new THREE.BufferGeometry(), M = this.mats, flat = (m) => new THREE.Mesh(g, m); for (const k of ['position', 'normal']) g.setAttribute(k, new THREE.Float32BufferAttribute(9, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(6, 2)); ctx.warm?.([this.batch.mesh, this.people.mesh, flat(M.print), new THREE.InstancedMesh(g, M.prints, 1), flat(M.net), flat(M.dye)]); }
    const [map] = await Promise.all([load.map, load.nature, load.lit, tex.ready]); if (this.gone) return; ctx.scene.add(this.group); this.mats.settled = settleMaterial(ctx, {}, 'list'); obstacles.log = this.added = [];      // the trees stand: nothing is built on them
    const prints = new PrintBuilder(atlas), yard = (this.yard = new Yard(ctx, models, atlas, this.batch, this.people, prints, new Wires(ctx), new Halos(ctx), new Puffs(ctx), new Settled(ctx))); yard.pegs = []; yard.nation = map.json.country in NATION ? map.json.country : 'France';
    const nets = new NetBuilder(map), dye = new DyeBuilder(map), feathers = [], ownObs = [];
    buildVillage(yard); this.scatters.push(...buildPistes(yard, this.group, this.mats.prints, nets)); dressKickers(yard, dye, feathers); (map.json.lifts ?? []).forEach((l, i) => { try { this.lifts.push(new Ropeway(yard, l, i)); } catch (e) { console.warn('[props] lift', e.message); } });
    this.groomer = new Groomer(yard); for (const m of [prints.build(this.mats.print), nets.build(this.mats.net), dye.build(this.mats.dye)]) if (m) this.group.add(m); nets.collide(ctx.obstacles, ownObs);
    this.postSets = this.#small(nets.posts, yard.pegs, feathers, []); const level = env.time === 'night' ? 0.35 : 1;
    for (const p of yard.pegs) yard.settled.add(...p, { r: 0.34, core: 0.03, heap: 0.045 }); yard.settled.build(this.group, this.mats.settled); ctx.warm?.([yard.settled.mesh].filter(Boolean)); yard.wires.build(this.group, level); yard.halos.build(this.group); const k = ctx.u.uSkyColor?.value ?? new THREE.Vector3(0.45, 0.55, 0.7), s = ctx.u.uSunColor.value; const q = env.time === 'night' ? 0.17 : 0.09; yard.puffs.build(this.group, new THREE.Vector3(k.x * 0.8 + s.x * q, k.y * 0.8 + s.y * q * 1.05, k.z * 0.8 + s.z * q * 1.25));
    this.labels = new Labels(ctx); if (ctx.params?.get?.('labels') === '1') this.setLabels(true);
    const on = (t, f) => { const u = ctx.bus.on?.(t, f); if (typeof u === 'function') this.off.push(u); }; on('run:finish', (r) => { this.course?.finishBurst(); this.frozen = r?.time != null ? clockText(r.time + (r.penalty ?? 0)) : null; }); on('run:countdown', ({ n } = {}) => { if (n > 0) this.startWand(false); }); on('run:go', () => this.startWand(true));
    obstacles.log = null; this.update(0, null, true);
  }
  /** Net posts, sign poles, feather flags and nation flags of one owner (resort or course). */
  #small(posts, pegs, feathers, flags) {
    const { ctx, atlas, group } = this, mat = this.mats.prints, out = [];
    if (posts.length || pegs.length) {
      const K = (lod) => new Kit(atlas).pole(0, 0, -0.4, 1, 0.019, 'c:orange', { seg: lod ? 4 : 7, part: 1 }).build(), base = atlas.get('c:orange'), y = atlas.get('c:yellow'), w = atlas.get('c:steel'), s = new Scatter(ctx, mat, K(0), K(1), { lod: 22, cull: 230 });
      posts.forEach((p, i) => { s.add(p[0], p[1], p[2], p[3], p[5] ? [0, 0, 0, 0] : [y.u0 - base.u0, y.v0 - base.v0, 0, 0], { sy: p[4] + 0.12, roll: Math.sin(i * 5.1) * 0.03 }); }); for (const p of pegs) s.add(p[0], p[1], p[2], 0, [w.u0 - base.u0, w.v0 - base.v0, 0, 0], { sy: p[3] ?? 1.65 }); out.push(s.build(group));
    }
    if (feathers.length) { const k = new Kit(atlas).pole(0, 0, -0.4, 3.9, 0.016, 'c:steel', { seg: 6, rows: 1, r1: 0.008 }).cloth(-0.78, -0.02, 0.75, 3.75, 0, 'feather0', { nx: 4, ny: 8, part: 2, flutter: (u) => 0.05 * (1 - u) }).build(), b = atlas.get('feather0'), s = new Scatter(ctx, mat, k, null, { cull: 420 }); for (const f of feathers) { const c = atlas.get(`feather${f[4]}`); s.add(f[0], f[1], f[2], f[3], [0, 0, c.u0 - b.u0, c.v0 - b.v0]); } out.push(s.build(group)); }
    if (flags.length) { const k = new Kit(atlas).cloth(0, 2.1, -0.7, 0.7, 0, 'flag:game', { nx: 10, ny: 3, part: 1, flutter: (u) => 0.13 * u * (1.2 - 0.2 * u) }).build(), b = atlas.get('flag:game'), s = new Scatter(ctx, mat, k, null, { cull: 700 }); for (const f of flags) { const c = atlas.get(f[4]) ?? b; s.add(f[0], f[1], f[2], f[3], [c.u0 - b.u0, c.v0 - b.v0, 0, 0]); } out.push(s.build(group)); }
    return out;
  }
  /** Builds the gates, start and finish of a course (map.json course object), or clears them with null. */
  setCourse(course) {
    if (this.course?.course === course && course) { this.course.reset(); this.frozen = null; return; }
    if (this.course) { for (const s of this.course.sets) s.dispose(); this.course.dispose(); this.course = null; } this.frozen = null; if (!course || !this.yard) return;
    let c; try { c = new Course(this.yard, course, this.mats); } catch (e) { console.error('[props] course', e.stack ?? e); return; } this.course = c; this.group.add(c.group); c.sets = this.#small(c.boards, c.pegs, c.feathers, c.flags); this.groomer?.avoid(course.piste); this.update(0, null, true);
  }
  /** Knocks the poles of gate i on side -1 (left) | 1 (right); speed in m/s. */
  hitGate(i, side, speed) { this.course?.gates?.hit(i, side, speed); }
  /** true: the racer has kicked the wand open; false: closed, ready for the next start. */
  startWand(open) { this.course?.openWand(open); }
  openGate() { this.startWand(true); }
  /** Names of the real peaks. */
  setLabels(on) { this.showLabels = !!on; this.labels?.set(this.showLabels); }
  #displays() {
    const c = this.course; if (!c?.boardAt || this.frame % 6) return; const h = this.ctx.game?.mode?.hud?.(); if (!h) return;
    c.clock(h.countdown > 0 ? String(h.countdown) : h.time > 0 ? clockText(h.time).split('.')[0] : '0'); c.show(this.frozen ?? (h.time > 0 ? clockText(h.time).slice(0, -1) : '0.0'));
  }
  update(dt, state = null, all = false) {
    if (!this.batch) return; const { ctx } = this, { camera, renderer } = ctx; this.frame++; const rt = renderer.getDrawingBufferSize(this.size ??= new THREE.Vector2()); PIXEL.value = (2 * Math.tan(camera.fov * Math.PI / 360)) / Math.max(1, rt.y); BLINK.value = (ctx.u.uTime.value * 1.3) % 1 < 0.35 ? 1 : 0.12;
    const c = camera.position; for (const l of this.lifts) l.update(dt, all ? 0 : this.frame, c); this.groomer?.update(dt, c); this.batch.update(all); this.people.update(all); for (const s of this.scatters) s.update(all); for (const s of this.postSets ?? []) s.update(all); for (const s of this.course?.sets ?? []) s.update(all);
    this.course?.update(dt, state); this.#displays(); this.labels?.update(dt);
  }
  /** Windows, lamps and signs of another time of day (Game.relight). */
  relight(time) { this.glow?.value.copy(glowLevels(time)); }
  dispose() {
    this.gone = true; this.setCourse(null); for (const f of this.off) f(); for (const s of [...this.scatters, ...(this.postSets ?? [])]) s.dispose(); this.batch?.dispose(); this.people?.dispose(); this.yard?.wires.dispose(); this.yard?.halos.dispose(); this.yard?.puffs.dispose(); this.labels?.dispose();
    this.group.traverse((o) => o.geometry?.dispose()); this.mats?.net.map.dispose(); for (const m of Object.values(this.mats ?? {})) m.dispose(); for (const o of this.added ?? []) this.ctx.obstacles.remove(o); this.ctx.scene.remove(this.group); this.batch = null; this.yard = null;
  }
}
