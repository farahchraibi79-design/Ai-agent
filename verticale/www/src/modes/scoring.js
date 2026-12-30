/**
 * Style marks for free skiing: linked turns, carving, speed, jumps, close passes. Pure logic fed with the physics state.
 * Every action raises the combo and keeps it alive; doing nothing or falling loses it. Points are banked at once, multiplied by the combo.
 */
import { clamp01, wrapAngle } from '../core/math.js';
import { AirTracker, judge, landingWord } from './tricks.js';

export const COMBO_MAX = 8, COMBO_LIFE = 5;       // s without any action
const NEAR = { tree: ['Au ras d’un sapin', 60], rock: ['Au ras du rocher', 80], person: ['Dépassement serré', 50], gate: ['Piquet frôlé', 30], post: ['Pylône frôlé', 60], building: ['Contre la façade', 90], net: ['Le long des filets', 40] };
const SPEEDS = [80, 100, 120, 140, 160];

export class Combo {
  constructor() { this.reset(); }
  reset() { this.heat = 0; this.life = 0; this.best = 1; this.chain = 0; }
  get value() { return Math.min(COMBO_MAX, 1 + Math.floor(this.heat / 4)); }
  /** Adds an action; returns the points it is worth now. */
  hit(points, weight = 1) { this.life = COMBO_LIFE; this.heat = Math.min(COMBO_MAX * 4, this.heat + weight); const v = this.value, p = points * v; this.best = Math.max(this.best, v); this.chain += p; return p; }
  /** Returns the points of the chain when it has just ended, else 0. */
  update(dt) { if (this.life <= 0) return 0; this.life -= dt; return this.life <= 0 ? this.break() : 0; }
  break() { const c = this.chain; this.heat = 0; this.life = 0; this.chain = 0; return c; }
}

/** One turn = the stretch between two edge changes. Calls onTurn({side, angle, time, carve, g, speed, linked}) with a reused object. */
export class TurnCounter {
  constructor(onTurn) { this.onTurn = onTurn; this.out = { side: 1, angle: 0, time: 0, carve: 0, g: 1, speed: 0, linked: 0 }; this.reset(); }
  reset() { this.side = 0; this.angle = 0; this.time = 0; this.clean = 0; this.weight = 0; this.g = 1; this.linked = 0; this.idle = 9; this.h = null; }
  update(dt, s) {
    if (s.crashed) { this.reset(); return; } if (this.h === null) this.h = s.heading; const dh = wrapAngle(s.heading - this.h); this.h = s.heading; this.idle += dt;
    if (s.airborne || s.speed < 4) { this.#close(s); if (this.idle > 2.5) this.linked = 0; return; }
    const side = s.edge > 0.14 ? 1 : s.edge < -0.14 ? -1 : 0; if (side && side !== this.side) { this.#close(s); this.side = side; this.angle = this.time = this.clean = this.weight = 0; this.g = 1; }
    if (this.side) { this.angle += dh * this.side; this.time += dt; const w = Math.abs(s.edge) * dt; this.clean += (s.carve ?? clamp01(1 - Math.abs(s.skid) / 0.3)) * w; this.weight += w; if (s.load > this.g) this.g += (s.load - this.g) * Math.min(1, dt * 12); }
    if (!side && this.side && this.time > 0.3 && Math.abs(s.edge) < 0.05) this.#close(s); if (this.idle > 2.5) this.linked = 0;
  }
  #close(s) {
    if (this.side && this.angle > 0.35 && this.time > 0.35) { const o = this.out; this.linked++; this.idle = 0; o.side = this.side; o.angle = this.angle; o.time = this.time; o.carve = this.weight ? this.clean / this.weight : 0; o.g = this.g; o.speed = s.speed; o.linked = this.linked; this.side = 0; this.onTurn(o); return; }
    this.side = 0;
  }
}

/** Reports obstacles skied past at speed without touching them. onPass(kind, distance, speed). */
export class NearMiss {
  constructor(obstacles, onPass, height = null) {
    this.obstacles = obstacles; this.onPass = onPass; this.recent = new Array(10).fill(null); this.slot = 0; this.cur = null; this.min = 9; this.cool = 0;
    this.visit = (o, d) => { if (d < this.foundD && !this.recent.includes(o) && NEAR[o.kind] && (o.top === undefined || !height || this.py - height(o.x, o.z) < o.top)) { this.found = o; this.foundD = d; } };
  }
  reset() { this.cur = null; this.cool = 0; this.recent.fill(null); }
  update(dt, s) {
    this.cool -= dt; if (s.crashed) { this.cur = null; this.cool = 2; return; } if (s.speed < 9 || this.cool > 0) return;
    this.found = null; this.foundD = 1.7; this.py = s.pos.y; this.obstacles?.query(s.pos.x, s.pos.z, 1.7, this.visit);
    if (this.found && this.found !== this.cur) { if (!this.cur || this.foundD < this.min) { this.cur = this.found; this.min = this.foundD; } }
    if (!this.cur) return; const d = Math.hypot(this.cur.x - s.pos.x, this.cur.z - s.pos.z) - this.cur.r; this.min = Math.min(this.min, d);
    const away = (this.cur.x - s.pos.x) * s.vel.x + (this.cur.z - s.pos.z) * s.vel.z < 0; // now behind the shoulder
    if (away) { const o = this.cur; this.cur = null; this.recent[this.slot++ % this.recent.length] = o; this.cool = 0.5; this.onPass(o.kind, this.min, s.speed); }
  }
}

export class StyleScorer {
  /** say(name, points): a line on the HUD. emit(type, payload): bus. */
  constructor(obstacles, { say = () => {}, emit = () => {}, nearMiss = true, height = null } = {}) {
    this.say = say; this.emit = emit; this.combo = new Combo(); this.air = new AirTracker(); this.turns = new TurnCounter((t) => this.#turn(t)); this.near = nearMiss ? new NearMiss(obstacles, (k, d, v) => this.#near(k, d, v), height) : null; this.reset();
  }
  reset() { this.score = 0; this.parts = { turns: 0, speed: 0, air: 0, near: 0, powder: 0 }; this.tricks = []; this.count = 0; this.carved = 0; this.speedStep = 0; this.combo.reset(); this.air.reset(); this.turns.reset(); this.near?.reset(); this.bestAir = 0; this.counts = { near: 0, tricks: 0, carved: 0 }; }
  #bank(part, points) { this.parts[part] += points; this.score += points; }
  #act(part, points, weight) { const before = this.combo.value, p = Math.round(this.combo.hit(points, weight)); this.#bank(part, p); if (this.combo.value !== before) this.emit('combo', { value: this.combo.value }); return p; }

  update(dt, s) {
    this.turns.update(dt, s); this.near?.update(dt, s);
    if (s.airborne) this.air.update(dt, s);
    if (!s.crashed && !s.airborne && s.speed > 14) { this.#bank('speed', (s.speed - 14) * 2.2 * dt * (0.6 + 0.4 * this.combo.value)); if (this.combo.life > 0 && s.speed > 18) this.combo.life = Math.min(COMBO_LIFE, this.combo.life + dt * 0.35); }
    if (!s.crashed && !s.airborne && s.surface.powder > 0.4 && s.speed > 6) this.#bank('powder', s.surface.powder * 9 * dt * (0.6 + 0.4 * this.combo.value));
    const step = SPEEDS[this.speedStep]; if (step && s.speed * 3.6 >= step && !s.crashed) { this.speedStep++; this.say(`${step} km/h`, this.#act('speed', step * 2, 2)); }
    const lost = this.combo.update(dt); if (lost > 0) this.emit('combo:end', { points: Math.round(lost) });
  }
  #turn(t) {
    this.count++; const speed = clamp01((t.speed - 5) / 17) ** 1.3, pts = 5 + 45 * t.carve * speed + 14 * Math.max(0, t.g - 1.2); /* turning slowly is no feat */ if (t.carve > 0.8 && t.speed > 9) { this.carved++; this.counts.carved++; }
    const p = this.#act('turns', pts, (t.linked > 1 ? 1 : 0.6) * (0.15 + 0.65 * t.carve * speed)); this.emit('turn', { side: t.side, carve: t.carve, g: t.g, linked: t.linked });
    if (t.linked >= 4 && t.linked % 4 === 0) this.say(`${t.linked} virages enchaînés`, this.#act('turns', 25 * Math.min(12, t.linked) * t.carve * (0.15 + 0.85 * speed), speed)); else if (t.carve > 0.86 && t.g > 1.7 && t.speed > 14) this.say(`Virage coupé, ${t.g.toFixed(1).replace('.', ',')} g`, p);
  }
  #near(kind, d, v) { const [name, base] = NEAR[kind]; this.counts.near++; const p = this.#act('near', base * (1.6 - clamp01(d / 1.7)) * (0.6 + v / 25), 1.5); this.emit('near', { kind, distance: d, speed: v }); this.say(name, p); }

  /** To be called on the 'land' event. Returns the trick, or null for a hop. */
  land(e) {
    const f = this.air; if (f.time < 0.05) f.time = e.airTime ?? 0; const t = judge(f, e.clean ?? 1); this.bestAir = Math.max(this.bestAir, e.airTime ?? f.time); f.reset(); if (!t.points) return null;
    // The same trick again is worth less each time.
    const same = this.tricks.reduce((n, k) => n + (k.name === t.name ? 1 : 0), 0), p = this.#act('air', t.points * Math.max(0.3, 1 - 0.22 * same), t.spin || t.flips ? 3 : 1); this.tricks.push({ name: t.name, points: p }); this.counts.tricks++;
    this.emit('trick', { name: t.name, points: p, clean: e.clean, landing: landingWord(e.clean ?? 1) }); this.say(t.name, p); t.points = p; return t;
  }
  crash() { this.air.reset(); this.turns.reset(); const lost = this.combo.break(); if (lost) this.emit('combo:end', { points: Math.round(lost), crash: true }); }
  /** Score breakdown for the results. */
  breakdown() { const p = this.parts; return [['Virages', p.turns], ['Vitesse', p.speed], ['Sauts et figures', p.air], ['Passages serrés', p.near], ['Poudreuse', p.powder]].filter((a) => a[1] >= 1).map(([label, points]) => ({ label, points: Math.round(points) })); }
}
