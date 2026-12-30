/**
 * The visible skier: skinned body, clothing and equipment, dressed from player/skier/outfits.js and posed every frame from the physics
 * state. `bones` (name -> Bone), `skis` [left, right] and `poles` [left, right] are public: see docs/SKIER.md for axes and limits.
 */
import * as THREE from 'three';
import * as SkeletonUtils from '../../vendor/three/addons/utils/SkeletonUtils.js';
import { OUTFITS } from './skier/outfits.js';
import { loadModel, loadTexture } from './skier/assets.js';
import { SkierMaterials } from './skier/materials.js';
import { topsheet, bibTexture } from './skier/topsheet.js';
import { Animator } from './skier/animator.js';
import { clamp, damp } from '../core/math.js';

/** Where the pole crosses the palm and the direction of its shaft, in the frame of the right hand (tools/skier/gear.py). */
const GRIP = new THREE.Vector3(-0.030, -0.078, -0.004), TILT = 24 * Math.PI / 180;

export class Skier {
  constructor(ctx, { outfit = 0, ski = 'allmountain', lod = 0 } = {}) {
    this.ctx = ctx; this.lod = lod; this.outfit = -1; this.wanted = outfit; this.ski = ski; this.root = new THREE.Group(); this.root.name = 'skier'; this.body = new THREE.Group(); this.root.add(this.body); this.root.matrixAutoUpdate = true;
    /** name -> Bone */ this.bones = {}; /** Ski groups in world space, 0 left, 1 right. */ this.skis = [new THREE.Group(), new THREE.Group()]; /** Pole groups, children of the hands. */ this.poles = [new THREE.Group(), new THREE.Group()];
    this.grip = [-1, 1].map((k) => new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, Math.sin(TILT), Math.cos(TILT)))); this.bend = [{ value: 0 }, { value: 0 }]; this.meshes = {}; this.owned = [];
  }
  async init() {
    const low = this.lod > 0, race = OUTFITS[this.wanted % OUTFITS.length]?.suit === 'race'; this.tex = null; this.maps = {};
    const [model, caster, gear] = await Promise.all([loadModel(low ? 'skier_lod.glb' : 'skier.glb'), low ? null : loadModel('skier_lod.glb'), loadModel('gear.glb'), this.#textures(['gear', ...(low ? [] : ['skin'])]), this.#textures([race ? 'race' : 'cloth'])]);
    if (this.dead) return; this.tex = this.maps; const m = SkeletonUtils.clone(model); this.body.add(m);
    m.traverse((o) => { if (o.isBone) this.bones[o.name] = o; if (o.isSkinnedMesh) { o.frustumCulled = false; o.castShadow = low; o.receiveShadow = true; this.meshes[o.name] = o; const g = o.geometry; if (g.attributes.uv1) { g.setAttribute('bibUv', g.attributes.uv1); g.deleteAttribute('uv1'); } } });
    const first = Object.values(this.meshes)[0]; for (const o of Object.values(this.meshes)) if (o !== first) { o.skeleton.dispose(); o.bind(first.skeleton, o.bindMatrix); } // one bone texture for all
    if (caster) this.#shadow(caster, first.skeleton);
    this.gearLib = {}; gear.traverse((o) => { if (o.isMesh) this.gearLib[o.name] = o.geometry; });
    for (let i = 0; i < 2; i++) {
      const S = i ? 'R' : 'L', add = (parent, geo) => { const e = new THREE.Mesh(geo); e.castShadow = true; e.receiveShadow = true; parent.add(e); return e; }, g = this.skis[i]; g.name = `ski_${S}`; g.sheet = add(g, this.gearLib[low ? 'set_lod' : `set_${this.ski}`]); if (!low) g.binding = add(g, this.gearLib.binding_L); this.root.add(g);
      const p = this.poles[i]; p.name = `pole_${S}`; p.shaft = add(p, this.gearLib[low ? 'pole_lod' : `pole_${S}`]); p.position.copy(GRIP); if (!i) p.position.x *= -1; p.quaternion.copy(this.grip[i]); this.bones[`hand_${S}`].add(p);
    }
    this.pose = new Animator(this); this.setOutfit(this.wanted); this.setSkis(this.ski); this.ctx.scene.add(this.root); if (this.hidden) this.root.visible = false;
  }
  /** Loads the texture sets that are not there yet; the race suit's only when somebody wears one. */
  #textures(sets) {
    const m = this.maps, max = /low|medium/.test(this.ctx.quality?.tier) ? 1024 : 4096; return Promise.all(sets.filter((k) => !m[`${k}_n`]).map(async (k) => {
      const [n, o] = await Promise.all([loadTexture(`${k}_n.jpg`, { normal: true, max }), k === 'skin' ? loadTexture('skin_c.jpg', { srgb: true }) : loadTexture(`${k}_m.jpg`)]); m[`${k}_n`] = n; m[k === 'skin' ? 'skin_c' : `${k}_m`] = o; }));
  }
  /** The hero's shadow is cast by the light meshes: a quarter of the triangles, two draw calls per cascade. They are invisible in the picture. */
  #shadow(model, skeleton) {
    const mat = this.shadowMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false, fog: false }); this.casters = {};
    model.traverse((o) => { if (!o.isSkinnedMesh) return; const m = new THREE.SkinnedMesh(o.geometry, mat); m.name = `shadow_${o.name}`; m.bind(skeleton, o.bindMatrix); m.frustumCulled = false; m.castShadow = true; m.renderOrder = -1; this.casters[o.name] = m; this.body.add(m); });
  }
  /** Dresses the skier in OUTFITS[i]. */
  setOutfit(i) {
    i = ((Math.round(i) % OUTFITS.length) + OUTFITS.length) % OUTFITS.length; this.wanted = i; if (!this.tex || i === this.outfit) return; const o = OUTFITS[i], race = o.suit === 'race';
    if (!this.maps[race ? 'race_n' : 'cloth_n']) { this.#textures([race ? 'race' : 'cloth']).then(() => { if (!this.dead && this.wanted === i) this.setOutfit(i); }, (e) => console.warn('outfit', e)); return; }
    this.outfit = i; this.look = o; const old = this.mats, trash = this.owned, M = this.mats = new SkierMaterials(this.ctx.materials, this.tex, old), sheet = topsheet(o.ski), bib = race ? bibTexture(o.bib, o.bibColors) : null, set = {};  this.owned = [sheet, ...(bib ? [bib] : [])]; const pack = o.pack ?? ['#22262b', '#c4331a'];
    if (this.lod) {
      if (race) set.lod_race = M.lod('race', [...o.cloth.slice(0, 3), o.bibColors[0]], bib); else set.lod_cloth = M.lod('cloth', [...o.cloth, ...o.pants]);
      set.lod_gear = set.lod_pack = M.lod('gear', [...o.helmet, ...o.frame, ...o.gloves, ...o.boots, ...pack, ...o.lens, '#c08a6c', '#c08a6c']);
    } else {
      if (race) set.racesuit = M.race(o.cloth, bib, o.bibColors[0]); else { set.jacket = M.cloth('jacket', o.cloth); set.hood = M.cloth('hood', o.cloth); set.pants = M.cloth('pants', o.pants); }
      Object.assign(set, { skin: M.skin(), helmet: M.gear('helmet', o.helmet, { coat: 1, rough: 0.34 }), goggles_frame: M.gear('goggles_frame', o.frame, { rough: 0.42 }), goggles_lens: M.lens(o.lens), gloves: M.gear('gloves', o.gloves, { rough: 0.66, dark: 0.03 }), boots: M.gear('boots', o.boots, { coat: 0.75, rough: 0.38 }) }); if (o.pack) set.backpack = M.gear('backpack', pack, { rough: 0.72 });
    }
    if (this.casters) { const c = this.casters; c.lod_cloth.visible = !race; c.lod_race.visible = race; c.lod_pack.visible = !!o.pack; }
    if (!o.pack) delete set.lod_pack; for (const [n, m] of Object.entries(this.meshes)) { m.visible = !!set[n]; if (set[n]) m.material = set[n]; } this.worn = new Set(Object.keys(set)); if (this.inside) this.#head();
    const binding = M.gear('binding', [o.ski.colors[2], o.ski.colors[0]], { coat: 0.4, rough: 0.36 }), pole = M.gear('pole', o.pole, { coat: 0.5, rough: 0.3, vertex: true }); this.skis.forEach((g, k) => { g.sheet.material = M.ski(sheet, this.bend[k]); if (g.binding) g.binding.material = binding; }); for (const p of this.poles) p.shaft.material = pole;
    old?.dispose(); for (const x of trash) x.dispose();
  }
  /** Ski model by id (keys of player/physics/skis.js). Racing skis come with bent poles for the downhill. */
  setSkis(id) { if (!this.gearLib) { this.ski = id; return; } if (!this.gearLib[`set_${id}`]) id = 'allmountain'; this.ski = id; if (this.lod) return; for (let i = 0; i < 2; i++) { this.skis[i].sheet.geometry = this.gearLib[`set_${id}`]; this.poles[i].shaft.geometry = this.gearLib[`${id === 'descente' ? 'polebent' : 'pole'}_${i ? 'R' : 'L'}`]; } }
  update(dt, s) {
    if (!this.pose || !this.root.visible) return; if (s.ski?.id && s.ski.id !== this.physSki) { this.physSki = s.ski.id; this.setSkis(s.ski.id); }
    this.pose.update(dt, s);
    for (let i = 0; i < 2; i++) { const k = s.skis[i], e = Math.abs(k.edge ?? s.edge ?? 0), want = s.airborne ? -0.010 : clamp((k.load ?? 0.5) * 0.09 * Math.sin(e), 0, 0.10); this.bend[i].value = damp(this.bend[i].value, want, 18, dt); } // loaded skis arc into reverse camber
    if (this.mats) { const p = s.surface?.powder ?? 0, want = s.crashed ? 0.9 : clamp(p * 0.8 + 0.12, 0, 0.85); this.mats.snow.value = damp(this.mats.snow.value, want, 0.35, dt); this.mats.flutter.value = 0.0021 * clamp(((s.speed ?? 0) - 5) / 26, 0, 1.2); if (this.pose.sway) this.mats.sway.value.copy(this.pose.sway); }
  }
  setVisible(v) { this.hidden = !v; this.root.visible = v; }
  /** Good result: arms in the air while he brakes, then out of breath. kind: 'gold' | 'silver' | 'bronze' | 'record'. */
  celebrate(kind) { this.pose?.celebrate(kind); }
  /** A fist in the air without stopping. */
  cheer() { this.pose?.cheer(); }
  /** The camera is on his nose: his head is not drawn (its shadow still is). */
  setFirstPerson(on) { this.inside = on; this.#head(); }
  #head() { for (const n of ['skin', 'helmet', 'goggles_frame', 'goggles_lens', 'hood']) if (this.meshes[n]) this.meshes[n].visible = this.worn?.has(n) && !this.inside; }
  dispose() { this.dead = true; this.ctx.scene.remove(this.root); this.mats?.dispose(); for (const t of this.owned) t.dispose(); Object.values(this.meshes)[0]?.skeleton.dispose(); this.shadowMat?.dispose(); this.root.clear(); }
}
export { OUTFITS };
