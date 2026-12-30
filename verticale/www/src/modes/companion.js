/** Other skiers on the slope: a rival with real physics, a translucent ghost, and cheap holiday skiers that swing down the piste. */
import * as THREE from 'three';
import { Skier } from '../player/skier.js';
import { SkierPhysics, createSkierState } from '../player/physics.js';
import { createAutopilot } from '../player/autopilot.js';
import { Bus } from '../core/bus.js';
import { GhostPlayer } from './ghost.js';
import { thriftyShadows } from '../world/sky/casters.js';
import { clamp, damp, rng, smoothstep, wrapAngle } from '../core/math.js';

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
  constructor(tracks) { this.tracks = tracks; this.a = [new THREE.Vector3(), new THREE.Vector3()]; this.on = false; }
  update(s, focus) {
    if (!this.tracks?.addSegment || s.airborne || s.crashed || Math.abs(s.pos.x - focus.x) + Math.abs(s.pos.z - focus.z) > 90) { this.on = false; return; }
    for (let i = 0; i < 2; i++) { const p = s.skis[i].pos; if (this.on && this.a[i].distanceToSquared(p) > 0.09) { this.tracks.addSegment(this.a[i], p, 0.07 + Math.min(0.5, Math.abs(s.skid) * 0.8), 0.6, s.edge > 0 ? -1 : 1); this.a[i].copy(p); } else if (!this.on) this.a[i].copy(p); } this.on = true;
  }
}

/**
 * Holiday skiers. They follow the piste centre line and swing across it: position, heading, curvature and lean all come from one formula, so they
 * always look like clean linked turns, never crash and cost almost nothing. Each keeps an entry in the obstacle grid so that the player can hit them.
 */
export class Traffic {
  constructor(game, path, { count = 5, seed = 7 } = {}) {
    this.game = game; this.ctx = game.ctx; this.path = path; const r = (this.r = rng(seed)), max = { low: 2, medium: 3 }[game.ctx.quality.tier] ?? count; this.list = [];
    const mine = game.skier?.outfit?.index ?? game.ctx.storage.get('outfit', 0), casual = [1, 4, 5, 6, 7, 8, 9].filter((k) => k !== mine), first = Math.floor(r() * casual.length); // holiday clothes, never the player's own
    for (let i = 0; i < Math.min(count, max); i++) {
      const state = createSkierState(); this.list.push({ state, body: new Companion(game.ctx, { outfit: casual[(first + i) % casual.length] }), trail: new Trail(game.ctx.tracks), s: 40 + i * 55 + r() * 30, v: 6, cruise: 7 + r() * 8, phase: r() * 6.28, wave: 26 + r() * 26, amp: 0.16 + r() * 0.16, off: (r() - 0.5) * 0.5, side: 0, rest: 0,
        obstacle: { x: 0, z: 0, r: 0.3, top: 1.8, kind: 'person' }, in: false, h: null, bob: r() * 6 });
    }
    this.at = { x: 0, z: 0, heading: 0, width: 0 };
  }
  async init() { for (const k of this.list) { await k.body.load(); if (this.dead) return; } }
  update(dt, playerS) {
    const { map, obstacles, focus } = this.ctx; if (dt <= 0) return;
    for (const k of this.list) {
      const s = k.state, P = this.path; // skiers left behind reappear further down, out of sight
      if (k.s < playerS - 90 || k.s > P.length - 30) { k.s = playerS + 230 + this.r() * 260; if (k.s > P.length - 60) { if (!k.gone) { k.gone = true; k.body.show(false); this.#drop(k); } k.s = P.length - 40; if (playerS > P.length - 140) continue; k.s = Math.max(20, playerS - 60); } k.h = null; k.phase = this.r() * 6.28; k.trail.on = false; }
      if (k.gone) { k.gone = false; k.body.show(true); }
      P.at(k.s, this.at); const A = this.at, slope = (map.height(A.x, A.z) - map.height(A.x + Math.sin(A.heading) * 6, A.z - Math.cos(A.heading) * 6)) / 6; const target = clamp(k.cruise * (0.6 + slope * 1.3), 3.5, 13.5); k.v = damp(k.v, target, 0.5, dt); k.s += k.v * dt; k.phase += (k.v * dt * Math.PI * 2) / k.wave;
      const amp = Math.min(k.amp * A.width * 0.5, k.wave * 0.24), lat = Math.sin(k.phase) * amp + k.off * A.width * 0.5 + this.#giveWay(k, A, dt), w = (2 * Math.PI) / k.wave, slopeAng = Math.atan(Math.cos(k.phase) * amp * w), curv = (-Math.sin(k.phase) * amp * w * w) / (1 + (Math.cos(k.phase) * amp * w) ** 2) ** 1.5;
      const x = A.x + Math.cos(A.heading) * lat, z = A.z + Math.sin(A.heading) * lat, v = k.v / Math.cos(slopeAng), h = A.heading + slopeAng; s.vel.set(Math.sin(h) * v, 0, -Math.cos(h) * v); const y = map.height(x, z); s.vel.y = k.h === null ? 0 : (y - s.pos.y) / dt; s.pos.set(x, y, z); s.speed = v;
      s.heading = wrapAngle(h + clamp(curv * 3, -0.25, 0.25)); s.skid = clamp(curv * 3, -0.25, 0.25); k.h = h; s.lean = damp(s.lean, Math.atan((v * v * curv) / 9.81) * 0.95, 9, dt); s.edge = s.lean * 0.95 + Math.sign(s.lean) * Math.min(0.12, Math.abs(s.lean)); s.load = 1 / Math.max(0.6, Math.cos(s.lean));
      s.flex = 0.3 + 0.32 * (1 - Math.abs(Math.sin(k.phase))) + 0.03 * Math.sin((k.bob += dt * 9)); s.spray = smoothstep(0.15, 0.8, Math.abs(s.edge)) * clamp(v / 18, 0, 1) * 0.6; s.spraySide = s.edge > 0 ? -1 : 1; s.time += dt; s.distance += v * dt; s.pole.side = Math.abs(Math.sin(k.phase)) < 0.35 ? (Math.cos(k.phase) > 0 ? 1 : -1) : 0; s.pole.phase = s.pole.side ? 0.5 + Math.sin(k.phase) * Math.sign(Math.cos(k.phase)) * 1.4 : 0;
      map.surface(x, z, s.surface); s.surface.powder = 1 - s.surface.piste; poseSkis(s, map);
      const d = Math.hypot(x - focus.x, z - focus.z); if (d < 45) { this.#drop(k); k.obstacle.x = x; k.obstacle.z = z; obstacles.add(k.obstacle); k.in = true; } else this.#drop(k);
      k.body.show(d < 420); if ((d < 60) !== Boolean(k.spray)) { k.spray = d < 60; if (k.spray) this.ctx.particles?.addSkier?.(s); else this.ctx.particles?.removeSkier?.(s); } if (k.body.visible) { k.body.update(dt, s); k.trail.update(s, focus); }
    }
  }
  /** They hear somebody coming fast from above and hold a little to their side: overtaking stays close, not unfair. Returns metres to the right. */
  #giveWay(k, A, dt) {
    const p = this.ctx.player, s = k.state; let to = 0; if (p?.vel && k.h !== null) { const dx = s.pos.x - p.pos.x, dz = s.pos.z - p.pos.z, v = Math.hypot(p.vel.x, p.vel.z) || 1, along = (dx * p.vel.x + dz * p.vel.z) / v, side = (-dx * p.vel.z + dz * p.vel.x) / v; if (along > -2 && along < 6 + v * 1.4 && Math.abs(side) < 3 && v > k.v) to = (side < 0 ? -1 : 1) * (Math.cos(A.heading) * -p.vel.z + Math.sin(A.heading) * p.vel.x > 0 ? 1 : -1) * 2.4; }
    return (k.dodge = damp(k.dodge ?? 0, to, to ? 2.6 : 0.7, dt));
  }
  #drop(k) { if (k.in) { this.ctx.obstacles.remove(k.obstacle); k.in = false; } }
  dispose() { this.dead = true; for (const k of this.list) { this.#drop(k); if (k.spray) this.ctx.particles?.removeSkier?.(k.state); k.body.dispose(); } }
}
