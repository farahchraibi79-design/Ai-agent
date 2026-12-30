/**
 * A phone without a picture: real mountain with its trees and rocks, real physics, real modes, real Input, Touch and Coach on a tiny DOM, stepped in the
 * same order as game.loop. A player only sees `phone.look()` and only acts through pointer events: `phone.press / drag / lift`.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { game as load, loadHeadlessMap } from '../headless-map.mjs';

const ASSETS = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../www/assets/'), DEG = Math.PI / 180;

// ---- the smallest page ui/touch.js, ui/coach.js and core/input.js can live in ----
class Node0 {
  constructor() { this.style = { setProperty() {} }; this.dataset = {}; this.children = []; this.on = {}; this.classList = { add() {}, remove() {}, toggle() {} }; }
  append(...k) { this.children.push(...k); } prepend() {} replaceChildren(...k) { this.children = k; } setAttribute() {} remove() {} setPointerCapture() {}
  addEventListener(t, f) { (this.on[t] ??= []).push(f); } dispatch(e) { for (const f of this.on[e.type] ?? []) f(e); } getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0 }; }
}
export function page({ width = 844, height = 390 } = {}) {
  const w = new Node0(); globalThis.document ??= { createElement: () => new Node0(), createElementNS: () => new Node0(), addEventListener() {}, hidden: false };
  globalThis.addEventListener = (t, f) => w.addEventListener(t, f); globalThis.innerWidth = width; globalThis.innerHeight = height; globalThis.location ??= { search: '' }; return w;
}

const glb = (f) => { let b = readFileSync(ASSETS + f); if (b[0] === 0x1f) b = gunzipSync(b); const n = b.readUInt32LE(12), j = JSON.parse(b.toString('utf8', 20, 20 + n)); return Object.fromEntries(j.nodes.map((q) => [q.name, q.extras ?? {}])); };
const nothing = () => {}, stub = (o = {}) => new Proxy(o, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : nothing), set: (t, k, v) => { t[k] = v; return true; } });
const worlds = new Map();
/** Map and everything solid on it, as the loading worker plants it. */
export async function world(id) {
  if (worlds.has(id)) return worlds.get(id); const map = await loadHeadlessMap(id), { ObstacleList, Obstacles } = await load('core/map.js'), solid = new ObstacleList();
  const [{ Clearance }, plant, { scatterRocks, ROCKS }, { Store }] = await Promise.all([load('world/nature/clearance.js'), load('world/nature/plant.js'), load('world/nature/rockfield.js'), load('world/nature/store.js')]), t = glb('nature/trees.glb'), r = glb('nature/rocks.glb'), clear = new Clearance(map);
  plant.plantForest(map, plant.KINDS.map((k) => t[`${k}_0`]), new Store(plant.forestCapacity(map.trees.count)), clear, solid); plant.plantUndergrowth(map, plant.SMALL.map((k) => t[k]), new Store(plant.undergrowthCapacity(map.trees.count), 32), clear, solid); scatterRocks(map, ROCKS.map((k) => r[`${k}_0`]), solid);
  const obstacles = new Obstacles(); obstacles.bulk(solid.pack().value); const w = { map, obstacles }; worlds.set(id, w); return w;
}

export async function phone(id, { assist = 0.7, control = 'thumb', sensitivity = 0.5, coach = false, width, height, camera = false } = {}) {
  const win = page({ width, height }), warn = console.warn; console.warn = (...a) => (a[0] === 'companion' ? undefined : warn(...a));
  const { Bus } = await load('core/bus.js'), { Input } = await load('core/input.js'), { SkierPhysics } = await load('player/physics.js'), { Touch } = await load('ui/touch.js'), { Coach } = await load('ui/coach.js'), { settings } = await load('ui/settings.js'), { storage } = await load('core/storage.js'), { createMode } = await load('modes/index.js'), { career } = await load('modes/career.js'), THREE = await import('three');
  const { map, obstacles } = await world(id), bus = new Bus(), log = [], emit = bus.emit.bind(bus); bus.emit = (t, p) => { if (t !== 'pole' && t !== 'avalanche:danger') log.push({ type: t, t: G.t, ...p }); emit(t, p); };
  settings.set('assist', assist); settings.set('control', control); settings.set('sensitivity', sensitivity); career.reset();
  const input = new Input(), ctx = { map, obstacles, bus, input, storage: { get: (k, d) => d, set: nothing }, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 1e4), focus: new THREE.Vector3(), quality: { tier: 'high' }, materials: { patch: (m) => m }, u: { uSunDir: { value: new THREE.Vector3(0, 1, 0) } }, props: stub(), tracks: stub(), audio: stub(), env: { time: 'afternoon', weather: 'clear' }, params: new URLSearchParams() };
  const physics = new SkierPhysics(map, obstacles, bus), s = physics.state, STEP = 1 / 120;
  const G = { ctx, physics, settings: { assist, motion: false }, fx: { impact: 0 }, rig: stub({ mode: 'chase' }), skier: stub(), phase: 'run', demo: false, cameraMode: 'chase', controls: control, t: 0, log, ended: null, taping: false, recorder: { hz: 40, cap: 9600, clock: 0 }, setPhase(p) { const prev = this.phase; this.phase = p; bus.emit('phase', { phase: p, prev }); }, onRunEnd(r) { this.ended = r; }, slowMotion: nothing, cut: null, fade(fn) { this.cut = { t: 0, fn }; }, map, state: s, frameTime: 0 };
  ctx.game = G; ctx.player = s; if (camera) { const { CameraRig } = await load('player/cameraRig.js'); G.rig = new CameraRig(ctx); G.filmed = true; }
  const pad = new Node0(), ui = { ctx, game: G, hudRoot: new Node0(), sel: { mode: 'free' }, haptic: nothing, inRun: true }; const touch = (G.touch = new Touch(ui, pad)); G.coach = new Coach(ui, ui.hudRoot); storage.set('coached', !coach);
  let poles = []; const send = (type, id, x, y) => pad.dispatch({ type, pointerId: id, clientX: x, clientY: y, pointerType: 'touch', cancelable: true, preventDefault: nothing });
  G.press = (id, x, y) => send('pointerdown', id, x, y); G.drag = (id, x, y) => send('pointermove', id, x, y); G.lift = (id, x, y) => send('pointerup', id, x, y);

  G.start = (opts) => {
    for (const o of poles) obstacles.remove(o); poles = []; G.mode?.exit(); log.length = 0; G.t = 0; G.ended = null; G.cut = null; input.override = null; input.release(); G.phase = 'run'; const m = createMode(G, opts); G.mode = m; ui.sel.mode = m.id; m.enter(); touch.show(true); if (G.filmed) { G.rig.setMode('chase'); G.rig.snap = true; }
    for (const q of m.course?.gates ?? []) for (const side of [-1, 1]) poles.push(obstacles.add({ x: q.x + (Math.cos(q.heading * DEG) * side * q.width) / 2, z: q.z + (Math.sin(q.heading * DEG) * side * q.width) / 2, r: 0.03, top: 1.8, kind: 'gate' }));
    if (coach) G.coach.start(); return m;
  };
  /** One picture: simulate, then the interface, like game.loop. */
  G.frame = (dt = 1 / 60) => {
    const m = G.mode, c = G.cut; if (c) { c.t += dt; if (c.t >= 0.22 && c.fn) { const f = c.fn; c.fn = null; f(); } if (c.t > 0.75) G.cut = null; }
    const auto = input.override && !m.holding, cmd = auto ? input.state : input.update(dt); if (!m.holding) { const n = Math.max(1, Math.round(dt / STEP)), h = dt / n; for (let i = 0; i < n; i++) { if (auto) input.update(h); physics.step(h, cmd); m.fixedUpdate(h, s); G.each?.(h); } } m.update(dt); ctx.focus.copy(s.pos); if (G.filmed) G.rig.update(dt, s);
    input.airborne = s.airborne; touch.update(dt, s); G.coach.update(dt, s); G.t += dt;
  };
  return G;
}
export { load, DEG };
