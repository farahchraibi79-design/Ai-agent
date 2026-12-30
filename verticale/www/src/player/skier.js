/**
 * The visible skier: skinned body, clothing and equipment, dressed from player/skier/outfits.js and posed every frame from the physics
 * state. `bones` (name -> Bone), `skis` [left, right] and `poles` [left, right] are public: see docs/SKIER.md for axes and limits.
 */
import * as THREE from 'three';
import * as SkeletonUtils from '../../vendor/three/addons/utils/SkeletonUtils.js';
import { OUTFITS, raceKit } from './skier/outfits.js';
import { bricks, loadModel, loadTexture } from './skier/assets.js';
import { SkierMaterials, fabric } from './skier/materials.js';
import { topsheet, bibTexture } from './skier/topsheet.js';
import { Animator } from './skier/animator.js';
import { folded } from './skier/ik.js';
import { clamp, damp } from '../core/math.js';

/** Where the pole crosses the palm and the direction of its shaft, in the frame of the right hand (tools/skier/gear.py). */
const GRIP = new THREE.Vector3(-0.030, -0.078, -0.004), TILT = 24 * Math.PI / 180;
/** Metres (through a 60 degree lens) within which somebody else is drawn with the meshes of the hero, and how many at once. */
const NEAR = 12, CROWD = 2, COVER = Math.tan(Math.PI / 6), RACE = /^(sl|gs|dh)$/; let close = 0;
/** Luminance of the blackest glove: from the goggles it is seen against white snow, and its fingers must stay readable. */
const GLOVE = 0.068, STRAP = '#454a52';
/** Casters whose clothes fold (morph target) have a depth material of their own: with the shared one three.js would look the program up at every other mesh (world/sky/casters.js). */
const FOLDING = Object.defineProperty(new THREE.MeshDepthMaterial(), 'map', { get: () => null, set() {} });

/** The second set of texture coordinates of the race suit is the print of the bib. */
function printed(g) { if (g.attributes.uv1) { g.setAttribute('bibUv', g.attributes.uv1); g.deleteAttribute('uv1'); } return g; }
/** Sleeves and trouser legs without the trunk: the lens on the goggles would look over his own collar. Shares every attribute with the whole garment. */
function limbs(mesh) {
  const g = mesh.geometry, { position: p, skinIndex: J, skinWeight: W } = g.attributes, { bones, boneInverses } = mesh.skeleton, from = bones.map((b) => (/^(forearm|hand|shin|foot)/.test(b.name) ? 9 : /^upperarm/.test(b.name) ? 0.06 : /^thigh/.test(b.name) ? -0.14 : -9)), v = new THREE.Vector3(), keep = new Uint8Array(p.count), out = [];
  for (let i = 0; i < p.count; i++) { let b = 0, w = -1; for (let k = 0; k < 4; k++) if (W.getComponent(i, k) > w) { w = W.getComponent(i, k); b = J.getComponent(i, k); } keep[i] = +(v.fromBufferAttribute(p, i).applyMatrix4(mesh.bindMatrix).applyMatrix4(boneInverses[b]).y < from[b]); }
  const I = g.index; for (let i = 0; i < I.count; i += 3) { const a = I.getX(i), b = I.getX(i + 1), c = I.getX(i + 2); if (keep[a] && keep[b] && keep[c]) out.push(a, b, c); }
  const l = new THREE.BufferGeometry(); for (const [n, a] of Object.entries(g.attributes)) l.setAttribute(n, a); l.setIndex(out); l.boundingSphere = g.boundingSphere; l.morphAttributes = g.morphAttributes; l.morphTargetsRelative = g.morphTargetsRelative; return l;
}

export class Skier {
  constructor(ctx, { outfit = 0, ski = 'allmountain', lod = 0, ghost = false } = {}) {
    this.ctx = ctx; this.lod = lod; this.plain = ghost; this.outfit = -1; this.wanted = outfit; /** He is in a race: see #dress(). */ this.racing = false; /** The clothes he has on: an entry of OUTFITS or its raceKit(). */ this.look = null; this.ski = ski; this.root = new THREE.Group(); this.root.name = 'skier'; this.body = new THREE.Group(); this.root.add(this.body); this.root.matrixAutoUpdate = true;
    /** name -> Bone */ this.bones = {}; /** Ski groups in world space, 0 left, 1 right. */ this.skis = [new THREE.Group(), new THREE.Group()]; /** Pole groups, children of the hands. */ this.poles = [new THREE.Group(), new THREE.Group()];
    this.grip = [-1, 1].map((k) => new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, Math.sin(TILT), Math.cos(TILT)))); this.bend = [{ value: 0 }, { value: 0 }]; this.meshes = {}; this.owned = []; /** Weight of the morph target `fold`, one array for all his clothes. */ this.fold = [0];
  }
  async init() {
    const low = this.lod > 0, race = OUTFITS[this.wanted % OUTFITS.length]?.suit === 'race', suit = !low && !race && !this.picked; this.tex = null; this.maps = {};
    const [model, caster, gear] = await Promise.all([loadModel(low ? 'skier_lod.glb' : 'skier.glb'), low ? null : loadModel('skier_lod.glb'), loadModel('gear.glb'), this.#textures(['gear', ...(low ? [] : ['skin'])]), this.#textures([race ? 'race' : 'cloth', ...(suit ? ['race'] : [])])]);
    if (this.dead) return; this.tex = this.maps; const m = SkeletonUtils.clone(model); this.body.add(m);
    m.traverse((o) => { if (o.isBone) this.bones[o.name] = o; if (o.isSkinnedMesh) { o.frustumCulled = false; o.castShadow = low; o.receiveShadow = true; this.meshes[o.name] = o; printed(o.geometry); this.#pleat(o); } });
    const first = Object.values(this.meshes)[0]; for (const o of Object.values(this.meshes)) if (o !== first) { o.skeleton.dispose(); o.bind(first.skeleton, o.bindMatrix); } // one bone texture for all
    if (caster) this.#shadow(caster, first.skeleton);
    this.gearLib = {}; gear.traverse((o) => { if (o.isMesh) this.gearLib[o.name] = o.geometry; }); if (low) this.gearLib.set_lod = bricks(this.gearLib.set_lod);
    for (let i = 0; i < 2; i++) {
      const S = i ? 'R' : 'L', add = (parent, geo) => { const e = new THREE.Mesh(geo); e.castShadow = true; e.receiveShadow = true; parent.add(e); return e; }, g = this.skis[i]; g.name = `ski_${S}`; g.sheet = add(g, this.gearLib[low ? 'set_lod' : `set_${this.ski}`]); if (!low) g.binding = add(g, this.gearLib.binding_L); this.root.add(g);
      const p = this.poles[i]; p.name = `pole_${S}`; p.shaft = add(p, this.gearLib[low ? 'pole_lod' : `pole_${S}`]); p.position.copy(GRIP); if (!i) p.position.x *= -1; p.quaternion.copy(this.grip[i]); this.bones[`hand_${S}`].add(p);
    }
    this.pose = new Animator(this); this.setOutfit(this.wanted); this.setSkis(this.ski); this.ctx.scene.add(this.root); if (this.hidden) this.root.visible = false; if (!low) this.#calendar();
  }
  /** An outfit chosen by the player himself in the garage is what he wears everywhere, races included. */
  get picked() { return this.lod > 0 || (this.ctx.storage?.get('outfit', null) ?? null) !== null; }
  /** Slalom, giant, downhill, alone or in a duel: he comes in a suit with a bib. Anywhere else in his own clothes. */
  #calendar() {
    const { bus } = this.ctx; if (!bus) return; const event = (racing) => { this.racing = racing; this.#dress(); };
    this.off = [bus.on('run:start', ({ mode, course }) => event(mode !== 'free' && mode !== 'park' && RACE.test(this.ctx.map?.json.courses?.find((c) => c.id === course)?.discipline ?? ''))), bus.on('attract', () => event(false))];
    if (!this.picked && this.look.suit !== 'race' && !this.ctx.params?.has('shot')) setTimeout(() => this.#rehearse().catch((e) => console.warn('race suit', e)), 4000);
  }
  /** Compiles the program of the race suit while the menu is on, so that putting it on costs nothing. */
  async #rehearse() {
    const W = this.ctx.game?.warmup, m = this.meshes.racesuit; if (this.dead || !W || m.visible) return; if (W.collecting) { setTimeout(() => this.#rehearse().catch(() => {}), 3000); return; }
    const k = raceKit(OUTFITS[this.wanted]), M = new SkierMaterials(this.ctx.materials, this.tex), bib = bibTexture(k.bib, k.bibColors); m.material = M.race(k.cloth, bib, k.bibColors[0]); this.ctx.warm([m]); await W.finish(); M.dispose(); bib.dispose();
  }
  /** Loads the texture sets that are not there yet; the race suit's only when somebody wears one. */
  #textures(sets) {
    const m = this.maps, max = /low|medium/.test(this.ctx.quality?.tier) ? 1024 : 4096; return Promise.all(sets.filter((k) => !m[`${k}_n`]).map(async (k) => {
      const [n, o] = await Promise.all([loadTexture(`${k}_n.jpg`, { normal: true, max }), k === 'skin' ? loadTexture('skin_c.jpg', { srgb: true }) : loadTexture(`${k}_m.jpg`)]); m[`${k}_n`] = n; m[k === 'skin' ? 'skin_c' : `${k}_m`] = o; }));
  }
  /** Material of a mesh that only casts. One for those with a morph target, one for those without: each keeps its program. */
  #unseen(m) { return ((this.blind ??= [])[+Boolean(m.geometry.morphAttributes.position)] ??= new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false, fog: false })); }
  #pleat(m) { if (!m.morphTargetInfluences?.length) return; m.morphTargetInfluences = this.fold; m.customDepthMaterial = FOLDING; }
  /** The hero's shadow is cast by the light meshes: a quarter of the triangles, two draw calls per cascade. They are invisible in the picture. */
  #shadow(model, skeleton) {
    this.casters = {};
    model.traverse((o) => { if (!o.isSkinnedMesh) return; const m = new THREE.SkinnedMesh(o.geometry, this.#unseen(o)); m.name = `shadow_${o.name}`; m.bind(skeleton, o.bindMatrix); m.frustumCulled = false; m.castShadow = true; m.renderOrder = -1; this.#pleat(m); this.casters[o.name] = m; this.body.add(m); });
  }
  /** Dresses the skier in OUTFITS[i], as it is (somebody is trying it on). The next race starts in the suit that goes with it, unless the player has chosen it himself. */
  setOutfit(i) { this.wanted = ((Math.round(i) % OUTFITS.length) + OUTFITS.length) % OUTFITS.length; this.racing = false; this.#dress(); }
  #dress() {
    const i = this.wanted, own = OUTFITS[i], o = this.racing && !this.picked ? raceKit(own) : own; if (!this.tex) return; if (o === this.look) { this.outfit = i; return; } const race = o.suit === 'race', kind = race ? 'race' : 'cloth';
    if (!this.maps[`${kind}_n`]) { this.#textures([kind]).then(() => { if (!this.dead) this.#dress(); }, (e) => console.warn('outfit', e)); return; }
    this.outfit = i; this.look = o; const old = this.mats, trash = this.owned, M = (this.mats = new SkierMaterials(this.ctx.materials, this.tex, old)), sheet = topsheet(o.ski, this.lod > 0), bib = (this.bib = race ? bibTexture(o.bib, o.bibColors) : null), pack = o.pack ?? ['#22262b', '#c4331a']; let set = {}; this.owned = [sheet, ...(bib ? [bib] : [])];
    if (this.lod) {
      if (race) set.lod_race = M.lod('race', [...o.cloth.slice(0, 3), o.bibColors[0]], bib); else set.lod_cloth = M.lod('cloth', [...o.cloth, ...o.pants]);
      set.lod_gear = set.lod_pack = M.lod('gear', [...o.helmet, ...o.frame, ...o.gloves, ...o.boots, ...pack, ...o.lens, '#c08a6c', '#c08a6c']); this.#farAway();
    } else set = this.#wardrobe(o, M);
    if (this.casters) { const c = this.casters; c.lod_cloth.visible = !race; c.lod_race.visible = race; c.lod_pack.visible = !!o.pack; for (const n of ['n', 'm']) this.maps[`${race ? 'cloth' : 'race'}_${n}`]?.dispose(); }      // the atlas he no longer wears leaves the graphics memory; it comes back by itself for whoever still needs it
    if (!o.pack) delete set.lod_pack; for (const [n, m] of Object.entries(this.meshes)) { m.visible = !!set[n]; if (set[n]) m.material = set[n]; } this.worn = new Set(Object.keys(set)); if (this.inside) this.#head();
    const binding = (this.steel = M.gear('binding', [o.ski.colors[2], o.ski.colors[0]], { coat: 0.4, rough: 0.36 })), pole = M.gear('pole', o.pole, { coat: 0.5, rough: 0.3, vertex: true, soft: STRAP }); this.skis.forEach((g, k) => { g.sheet.material = M.ski(sheet, this.bend[k]); if (g.binding) g.binding.material = binding; }); for (const p of this.poles) p.shaft.material = pole;
    old?.dispose(); for (const x of trash) x.dispose();
  }
  /** Materials of the detailed meshes for the outfit o. */
  #wardrobe(o, M) {
    const set = {}; if (o.suit === 'race') set.racesuit = M.race(o.cloth, this.bib, o.bibColors[0]); else { set.jacket = M.cloth('jacket', o.cloth); set.hood = M.cloth('hood', o.cloth); set.pants = M.cloth('pants', o.pants); }
    Object.assign(set, { skin: M.skin(), helmet: M.gear('helmet', o.helmet, { coat: 1, rough: 0.34 }), goggles_frame: M.gear('goggles_frame', o.frame, { rough: 0.42 }), goggles_lens: M.lens(o.lens), gloves: M.gear('gloves', o.gloves.map((c) => fabric(c, GLOVE)), { rough: 0.6, dark: 0.045, soft: STRAP }), boots: M.gear('boots', o.boots, { coat: 0.75, rough: 0.38 }) }); if (o.pack) set.backpack = M.gear('backpack', o.pack, { rough: 0.72 }); return set;
  }

  // ---- somebody else, a few metres from the lens
  /** The light model is made for a distance. Close by it gives way to the meshes of the hero, already in memory, on the same skeleton; it goes on casting the shadow. */
  #approach() {
    const c = this.ctx.camera, s = this.skis[0].position; if (!c || this.plain || !this.look) return; const d = c.position.distanceTo(s) * (Math.tan((c.fov * Math.PI) / 360) / COVER);
    if (this.detail ? d > NEAR * 1.25 : d < NEAR && close < CROWD && !this.calling) { if (this.detail) this.#farAway(); else { this.calling = true; Promise.all([loadModel('skier.glb'), this.#textures(['skin'])]).then(([m]) => { this.calling = false; if (!this.dead && !this.detail && this.root.visible) this.#closeUp(m); }, () => {}); } }
  }
  #closeUp(model) {
    const own = Object.values(this.meshes), skeleton = own[0].skeleton, set = this.#wardrobe(this.look, this.mats), body = new THREE.Group(); close++;
    model.traverse((o) => { if (!o.isSkinnedMesh || !set[o.name]) return; const m = new THREE.SkinnedMesh(printed(o.geometry), set[o.name]); m.name = o.name; m.bind(skeleton, o.bindMatrix); m.frustumCulled = false; m.receiveShadow = true; this.#pleat(m); body.add(m); }); this.body.add(body);
    this.detail = { body, was: own.map((m) => m.material), skis: this.skis.map((g) => { const far = g.sheet.geometry; g.sheet.geometry = this.gearLib[`set_${this.ski}`] ?? this.gearLib.set_allmountain; const b = new THREE.Mesh(this.gearLib.binding_L, this.steel); b.receiveShadow = true; g.add(b); return [far, b]; }), poles: this.poles.map((p, i) => { const far = p.shaft.geometry; p.shaft.geometry = this.gearLib[`${this.ski === 'descente' ? 'polebent' : 'pole'}_${i ? 'R' : 'L'}`]; return far; }) }; for (const m of own) m.material = this.#unseen(m);
  }
  #farAway() {
    const D = this.detail; if (!D) return; this.detail = null; close--; this.body.remove(D.body); Object.values(this.meshes).forEach((m, i) => { m.material = D.was[i]; }); this.skis.forEach((g, i) => { g.sheet.geometry = D.skis[i][0]; g.remove(D.skis[i][1]); }); this.poles.forEach((p, i) => { p.shaft.geometry = D.poles[i]; });
  }
  /** Ski model by id (keys of player/physics/skis.js). Racing skis come with bent poles for the downhill. */
  setSkis(id) { if (!this.gearLib) { this.ski = id; return; } if (!this.gearLib[`set_${id}`]) id = 'allmountain'; this.ski = id; if (this.lod) return; for (let i = 0; i < 2; i++) { this.skis[i].sheet.geometry = this.gearLib[`set_${id}`]; this.poles[i].shaft.geometry = this.gearLib[`${id === 'descente' ? 'polebent' : 'pole'}_${i ? 'R' : 'L'}`]; } }
  update(dt, s) {
    if (!this.pose || !this.root.visible) return; if (s.ski?.id && s.ski.id !== this.physSki) { this.physSki = s.ski.id; this.setSkis(s.ski.id); }
    this.pose.update(dt, s); if (this.lod) this.#approach(); else if (this.inside && this.#falling !== this.tumbling) this.#head();
    const f = folded(this.bones); this.fold[0] = this.pose.sense.cut ? f : damp(this.fold[0], f, 20, dt);
    for (let i = 0; i < 2; i++) this.bend[i].value = this.pose.body.bow[i]; // loaded skis arc into reverse camber: body.js lays them on the snow
    if (this.mats) { const p = s.surface?.powder ?? 0, want = s.crashed ? 0.9 : clamp(p * 0.8 + 0.12, 0, 0.85); this.mats.snow.value = damp(this.mats.snow.value, want, 0.35, dt); this.mats.flutter.value = 0.0021 * clamp(((s.speed ?? 0) - 5) / 26, 0, 1.2); if (this.pose.sway) this.mats.sway.value.copy(this.pose.sway).multiplyScalar(1 - 0.65 * this.fold[0]); }
  }
  setVisible(v) { this.hidden = !v; this.root.visible = v; if (!v) this.#farAway(); }
  /** Good result: arms in the air while he brakes, then out of breath. kind: 'gold' | 'silver' | 'bronze' | 'record'. */
  celebrate(kind) { this.pose?.celebrate(kind); }
  /** A fist in the air without stopping. */
  cheer() { this.pose?.cheer(); }
  /** The camera is on his nose: his head is not drawn (its shadow still is). */
  setFirstPerson(on) { this.inside = on; this.#head(); }
  get #falling() { const f = this.pose?.fall; return Boolean(f?.on) && f.up !== 9; }
  #head() {
    this.tumbling = this.#falling; const gone = this.inside && this.tumbling, set = (n, off) => { const m = this.meshes[n]; if (m) m.visible = Boolean(this.worn?.has(n)) && !off; }; for (const n of ['skin', 'helmet', 'goggles_frame', 'goggles_lens', 'hood', 'backpack']) set(n, this.inside);
    for (const n of ['jacket', 'racesuit', 'pants', 'gloves', 'boots']) set(n, gone);      // in a tumble the lens sees him from everywhere: only skis and poles fly past
    for (const n of ['jacket', 'racesuit', 'pants']) { const m = this.meshes[n]; if (!m) continue; m.userData.whole ??= m.geometry; if (this.inside && m.visible) m.userData.limbs ??= limbs(m); m.geometry = (this.inside && m.userData.limbs) || m.userData.whole; }
  }
  dispose() { this.dead = true; for (const f of this.off ?? []) f(); this.#farAway(); this.ctx.scene.remove(this.root); this.mats?.dispose(); for (const t of this.owned) t.dispose(); Object.values(this.meshes)[0]?.skeleton.dispose(); for (const m of this.blind ?? []) m?.dispose(); this.root.clear(); }
}
export { OUTFITS };
