/** Other skiers on the slope: a rival with real physics, a translucent ghost, and cheap holiday skiers that swing down the piste. */
import * as THREE from 'three';
import { Skier } from '../player/skier.js';
import { SkierPhysics, createSkierState } from '../player/physics.js';
import { createAutopilot } from '../player/autopilot.js';
import { Bus } from '../core/bus.js';
import { GhostPlayer } from './ghost.js';
import { thriftyShadows } from '../world/sky/casters.js';
import { clamp, damp, headingOf, rng, smoothstep, wrapAngle } from '../core/math.js';

const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), Q = new THREE.Quaternion(), M = new THREE.Matrix4();

/** Fills quat, skis and the small fields of a kinematic state from pos, heading, edge and lean. */
export function poseSkis(s, map) {
  map.normal(s.pos.x, s.pos.z, s.normal, 0.6); Y.copy(s.normal); if (s.airborne) Y.set(0, 1, 0);
  Z.set(-Math.sin(s.heading), 0, Math.cos(s.heading)); Z.addScaledVector(Y, -Z.dot(Y)).normalize(); X.crossVectors(Y, Z); M.makeBasis(X, Y, Z); s.quat.setFromRotationMatrix(M);
  for (let i = 0; i < 2; i++) { const k = s.skis[i], side = i ? 0.15 : -0.15, lead = (i ? -1 : 1) * clamp(s.edge, -1, 1) * 0.12; k.pos.copy(s.pos).addScaledVector(X, side).addScaledVector(Z, -lead); if (!s.airborne) k.pos.y = map.height(k.pos.x, k.pos.z); k.edge = s.edge; k.quat.copy(s.quat).multiply(Q.setFromAxisAngle(Z.set(0, 0, 1), -s.edge)); k.contact = !s.airborne; k.load = 0.5 + (i ? -1 : 1) * clamp(s.edge, -1, 1) * 0.3; }
  if (s.com) { s.com.copy(s.pos).addScaledVector(Y, 0.95 - 0.25 * s.flex).addScaledVector(X, Math.sin(s.lean) * 0.55); s.velCom?.copy(s.vel); }
}

/** Turns any skier model into a ghost of blue ice: see-through in the middle, denser on its outline. Dark enough to read against snow. */
function ghostify(root, materials, made) {
  const mat = new THREE.MeshBasicMaterial({ color: 0x1c62b8, transparent: true, opacity: 0.8, depthWrite: true });
  materials.patch(mat, { key: 'ghost', vertexPars: 'varying vec3 vGhostN;', fragmentPars: 'varying vec3 vGhostN;',
    vertex: (v) => v.replace('#include <project_vertex>', '#if defined( USE_ENVMAP ) || defined( USE_SKINNING )\nvec3 ghostN = objectNormal;\n#else\nvec3 ghostN = normal;\n#endif\nvGhostN = normalize( normalMatrix * ghostN );\n#include <project_vertex>'),
    fragment: (f) => f.replace('#include <opaque_fragment>', 'float rim = pow( 1.0 - abs( normalize( vGhostN ).z ), 2.0 ); outgoingLight = mix( diffuseColor.rgb * 0.75, vec3( 0.16, 0.5, 0.95 ), rim ); diffuseColor.a = opacity * ( 0.52 + 0.48 * rim );\n#include <opaque_fragment>') });
  made.push(mat); root.traverse((o) => { if (o.isMesh || o.isPoints || o.isLine) { o.material = Array.isArray(o.material) ? o.material.map(() => mat) : mat; o.castShadow = false; o.receiveShadow = false; o.renderOrder = 5; } });
}

/** A visible skier that is not the player. */
export class Companion {
  constructor(ctx, opts = {}) { this.ctx = ctx; this.opts = opts; this.model = null; this.made = []; this.visible = true; this.dead = false; }
  async load() {
    const { ghost, ...o } = this.opts, m = new Skier(this.ctx, { lod: 1, ...o, ghost, companion: true }); try { await m.init(); } catch (e) { console.warn('companion', e); return this; }
    if (this.dead) { m.dispose(); return this; } if (ghost && !m.isGhost) ghostify(m.root, this.ctx.materials, this.made); thriftyShadows(this.ctx, m); const W = this.ctx.game?.warmup; if (W) { m.setVisible?.(false); this.ctx.warm([m.root]); await W.finish(); if (this.dead) { m.dispose(); return this; } } this.model = m; m.setVisible?.(this.visible); return this;      // he appears once his programs are ready
  }
  show(v) { if (v !== this.visible) { this.visible = v; this.model?.setVisible(v); } }
  update(dt, s) {
    const m = this.model, c = this.ctx.camera; if (!this.visible || !m) return; m.update(dt, s); const d = c.position.distanceTo(s.pos) * (Math.tan((c.fov * Math.PI) / 360) / 0.577); m.poles[0].visible = m.poles[1].visible = d < 70; m.skis[0].visible = m.skis[1].visible = d < 170;      // thinner than a pixel
  }
  dispose() { this.dead = true; this.model?.dispose(); this.model = null; for (const m of this.made) m.dispose(); }
}

/** Opponent of a duel: same physics as the player, driven by the autopilot. */
export class Rival {
  constructor(game, course, piste, { skill = 0.9, ski, outfit = 2 } = {}) {
    const ctx = (this.ctx = game.ctx); this.physics = new SkierPhysics(ctx.map, ctx.obstacles, new Bus()); this.physics.configure?.({ ski, assist: 1 }); this.state = this.physics.state; this.input = { steer: 0, tuck: 0, brake: 0, jump: false, spin: 0, flip: 0, grab: null };
    this.pilot = createAutopilot(() => this.physics.state, course, piste, { skill }); this.body = new Companion(ctx, { outfit }); this.trail = new Trail(ctx.tracks); this.stopping = false; ctx.particles?.addSkier?.(this.state);
  }
  async init() { await this.body.load(); }
  fixedUpdate(dt) {
    const s = this.physics.state; if (this.stopping) { const i = this.input; i.tuck = 0; i.brake = Math.min(1, i.brake + dt * 2); i.steer = damp(i.steer, 0.4, 3, dt); i.jump = false; } else { this.pilot(dt, this.input); if (this.wait > 0) { this.input.tuck = 0; this.input.brake = Math.max(this.input.brake, this.wait); } } this.physics.step(dt, this.input);
    if (this.kick > 0) { const k = Math.min(dt, this.kick) * 6.2; this.kick -= dt; s.vel.x += Math.sin(s.heading) * k; s.vel.z -= Math.cos(s.heading) * k; }
  }
  /** Two racers on one line would melt into each other: the rival gives way sideways. */
  keepOff(p, dt) { const s = this.physics.state, dx = s.pos.x - p.pos.x, dz = s.pos.z - p.pos.z, d2 = dx * dx + dz * dz; if (d2 > 6.5 || s.crashed) return; const rx = Math.cos(s.heading), rz = Math.sin(s.heading), lat = dx * rx + dz * rz, k = (1 - Math.sqrt(d2) / 2.55) * 7 * dt * (lat < 0 ? -1 : 1); s.vel.x += rx * k; s.vel.z += rz * k; s.pos.x += rx * k * 0.12; s.pos.z += rz * k * 0.12; }
  update(dt) { this.body.update(dt, this.physics.state); this.trail.update(this.physics.state, this.ctx.focus); }
  dispose() { this.ctx.particles?.removeSkier?.(this.state); this.body.dispose(); }
}

/** The player's own best run. */
export class Ghost {
  constructor(game, data) { this.ctx = game.ctx; this.player = new GhostPlayer(data); this.state = createSkierState(); this.body = new Companion(game.ctx, { ghost: true }); this.duration = this.player.duration; }
  async init() { await this.body.load(); }
  update(dt, time) { const s = this.player.sample(time, this.state, this.ctx.map); poseSkis(s, this.ctx.map); this.body.show(time < this.duration + 0.4 && Math.hypot(s.pos.x - this.ctx.camera.position.x, s.pos.z - this.ctx.camera.position.z) > 1.6); this.body.update(dt, s); }
  dispose() { this.body.dispose(); }
}

/** Ski tracks of a secondary skier, only near the camera. */
export class Trail {
  constructor(tracks) { this.tracks = tracks; this.pens = tracks?.pens?.() ?? null; this.on = false; }
  update(s, focus) {
    if (!this.pens) return; const near = Math.abs(s.pos.x - focus.x) + Math.abs(s.pos.z - focus.z) < 90; if (!near || !this.on) this.tracks.lift(this.pens); this.on = near; if (near) this.tracks.follow(this.pens, s, 0.035);
  }
}

/** Tightest turn of a holiday skier (m), how far from the fall line he lets his skis run (rad, on the map), and how fast the turn may change (1/m per metre). */
const TIGHT = 10, WIDE = 0.87, EASE = 0.0135;
/**
 * Holiday skiers. They steer like the earlier skiers whose tracks lie on the run (terrain/oldtracks.js): the heading swings around that of the piste, never tighter than TIGHT, never further
 * than WIDE from the fall line; where the run bends or crosses the slope they make less of their turns. Speed, lean and poles come from the same few numbers: clean linked turns, no fall,
 * almost no cost. Each keeps an entry in the obstacle grid so that the player can hit them.
 */
export class Traffic {
  constructor(game, path, { count = 5, seed = 7 } = {}) {
    this.game = game; this.ctx = game.ctx; this.path = path; const r = (this.r = rng(seed)), max = { low: 2, medium: 3 }[game.ctx.quality.tier] ?? count; this.list = [];
    const mine = game.skier?.outfit?.index ?? game.ctx.storage.get('outfit', 0), casual = [1, 4, 5, 6, 7, 8, 9].filter((k) => k !== mine), first = Math.floor(r() * casual.length); // holiday clothes, never the player's own
    for (let i = 0; i < Math.min(count, max); i++) {
      const state = createSkierState(); this.list.push({ state, body: new Companion(game.ctx, { outfit: casual[(first + i) % casual.length] }), trail: new Trail(game.ctx.tracks), s: 40 + i * 55 + r() * 30, v: 6, cruise: 7 + r() * 8, phase: r() * 6.28, wave: 38 + r() * 26, swing: 0.44 + r() * 0.34, off: (r() - 0.5) * 0.5, x: 0, z: 0, k: 0, A: 0, i: -1, lat: 0,
        obstacle: { x: 0, z: 0, r: 0.3, top: 1.8, kind: 'person' }, in: false, h: null, bob: r() * 6 });
    }
    this.at = { x: 0, z: 0, heading: 0, width: 0 }; this.ahead = { ...this.at }; this.where = {};
  }
  async init() { for (const k of this.list) { await k.body.load(); if (this.dead) return; } }
  update(dt, playerS) {
    const { map, obstacles, focus } = this.ctx; if (dt <= 0) return;
    for (const k of this.list) {
      const s = k.state, P = this.path; // skiers left behind reappear further down, out of sight
      if (k.s < playerS - 90 || k.s > P.length - 30) { k.s = playerS + 230 + this.r() * 260; if (k.s > P.length - 60) { if (!k.gone) { k.gone = true; k.body.show(false); this.#drop(k); } k.s = P.length - 40; if (playerS > P.length - 140) continue; k.s = Math.max(20, playerS - 60); } k.h = null; k.phase = this.r() * 6.28; k.trail.on = false; }
      if (k.gone) { k.gone = false; k.body.show(true); }
      P.at(k.s, this.at); const A = this.at, slope = (map.height(A.x, A.z) - map.height(A.x + Math.sin(A.heading) * 6, A.z - Math.cos(A.heading) * 6)) / 6; k.v = damp(k.v, clamp(k.cruise * (0.6 + slope * 1.3), 3.5, 13.5), 0.5, dt);
      const fresh = k.h === null, v = k.v; k.half = A.width * 0.5; const give = this.#giveWay(k, dt, playerS); if (fresh) k.i = -1; for (let d = v * dt, n = Math.ceil(d / 0.8), j = 0; j < n; j++) this.#steer(k, d / n, give);
      const x = k.x, z = k.z, h = k.h, curv = k.k, y = map.height(x, z); s.vel.set(Math.sin(h) * v, fresh ? 0 : (y - s.pos.y) / dt, -Math.cos(h) * v); s.pos.set(x, y, z); s.speed = v;
      s.heading = wrapAngle(h + clamp(curv * 3, -0.25, 0.25)); s.skid = clamp(curv * 3, -0.25, 0.25); s.lean = damp(s.lean, Math.atan((v * v * curv) / 9.81) * 0.95, 9, dt); s.edge = s.lean * 0.95 + Math.sign(s.lean) * Math.min(0.12, Math.abs(s.lean)); s.load = 1 / Math.max(0.6, Math.cos(s.lean));
      s.flex = 0.3 + 0.32 * (1 - Math.abs(Math.sin(k.phase))) + 0.03 * Math.sin((k.bob += dt * 9)); s.spray = smoothstep(0.15, 0.8, Math.abs(s.edge)) * clamp(v / 18, 0, 1) * 0.6; s.spraySide = s.edge > 0 ? -1 : 1; s.time += dt; s.distance += v * dt; s.pole.side = Math.abs(Math.sin(k.phase)) < 0.35 ? (Math.cos(k.phase) > 0 ? 1 : -1) : 0; s.pole.phase = s.pole.side ? 0.5 + Math.sin(k.phase) * Math.sign(Math.cos(k.phase)) * 1.4 : 0;
      map.surface(x, z, s.surface); s.surface.powder = 1 - s.surface.piste; poseSkis(s, map);
      const d = Math.hypot(x - focus.x, z - focus.z); if (d < 45) { this.#drop(k); k.obstacle.x = x; k.obstacle.z = z; obstacles.add(k.obstacle); k.in = true; } else this.#drop(k);
      k.body.show(d < 420); if ((d < 60) !== Boolean(k.spray)) { k.spray = d < 60; if (k.spray) this.ctx.particles?.addSkier?.(s); else this.ctx.particles?.removeSkier?.(s); } if (k.body.visible) { k.body.update(dt, s); k.trail.update(s, focus); }
    }
  }
  /** ds metres further along his way. give: metres to the right that he moves over for somebody faster. */
  #steer(k, ds, give) {
    const { map } = this.ctx, P = this.path, A = P.at(k.s, this.at), B = P.at(k.s + 8, this.ahead), w = (2 * Math.PI) / k.wave, first = k.i < 0, moves = Boolean(k.side); if (first) { const u = k.off * A.width * 0.5; k.x = A.x + Math.cos(A.heading) * u; k.z = A.z + Math.sin(A.heading) * u; }
    const gx = (map.height(k.x + 6, k.z) - map.height(k.x - 6, k.z)) / 12, gz = (map.height(k.x, k.z + 6) - map.height(k.x, k.z - 6)) / 12, steep = Math.hypot(gx, gz), away = Math.abs(wrapAngle(headingOf(-gx, -gz) - B.heading)), bend = Math.abs(wrapAngle(B.heading - A.heading)) / 8;
    const goal = Math.max(0, Math.min(k.swing, k.wave / (2 * Math.PI * TIGHT * 1.08), WIDE - away)) * smoothstep(0.05, 0.13, steep) * (1 - 0.6 * smoothstep(0.008, 0.02, bend)) * (moves ? 0.3 : 1); k.A = first ? goal : k.A + clamp(goal - k.A, -0.03 * ds, 0.012 * ds);
    if (first) { k.h = A.heading + k.A * Math.cos(k.phase); k.k = -k.A * w * Math.sin(k.phase); } k.phase += w * ds;
    const lim = Math.max(1, A.width * 0.5 - 3), room = Math.max(0, lim - k.A / w), to = clamp(k.off * A.width * 0.5 + give, -room, room), mid = k.lat - (k.A / w) * Math.sin(k.phase), side = first ? 0 : clamp((to - mid) * (moves ? 0.09 : 0.025), -0.32, 0.32);
    const turn = clamp(-k.A * w * Math.sin(k.phase) + wrapAngle(B.heading + side + k.A * Math.cos(k.phase) - k.h) / 6, -1 / TIGHT, 1 / TIGHT); k.k += clamp(turn - k.k, -EASE * ds, EASE * ds); k.h = wrapAngle(k.h + k.k * ds); k.x += Math.sin(k.h) * ds; k.z -= Math.cos(k.h) * ds;
    const q = P.project(k.x, k.z, k.i, this.where); k.s = q.s; k.i = q.index; k.lat = q.lateral;
  }
  /** They hear somebody coming fast from above, make less of their turns and hold a few metres to one side of his way: overtaking stays close, not unfair. Returns metres to the right. */
  #giveWay(k, dt, playerS) {
    const p = this.ctx.player, own = k.off * k.half; let to = 0; if (p?.vel && k.h !== null) {
      const O = this.path.at(playerS, this.ahead), c = Math.cos(O.heading), q = Math.sin(O.heading), run = p.vel.x * q - p.vel.z * c, gap = k.s - playerS, lat = (p.pos.x - O.x) * c + (p.pos.z - O.z) * q + (p.vel.x * c + p.vel.z * q) * 0.4, mid = own + (k.dodge ?? 0);
      if (run > k.v * 0.9 && gap > -3 && gap < 8 + (run - k.v) * 3.5 && Math.abs(lat) < k.half + 4) { let side = k.side || (mid < lat ? -1 : 1); if (!k.side && Math.abs(lat + side * 3.4) > k.half - 1) side = -side; if ((mid - lat) * side < 3.4) { k.side = side; to = lat + side * 3.4 - own; } else if (k.side) to = k.dodge; } else k.side = 0;
    }
    return (k.dodge = damp(k.dodge ?? 0, to, to ? 5 : 0.7, dt));
  }
  #drop(k) { if (k.in) { this.ctx.obstacles.remove(k.obstacle); k.in = false; } }
  dispose() { this.dead = true; for (const k of this.list) { this.#drop(k); if (k.spray) this.ctx.particles?.removeSkier?.(k.state); k.body.dispose(); } }
}
