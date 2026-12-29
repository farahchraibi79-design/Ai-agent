import { Game } from './game.js';
import { UI } from './ui/ui.js';

const params = new URLSearchParams(location.search);
const game = new Game(document.getElementById('view'), params);
globalThis.__game = game;

if (params.has('shot')) shot().catch((e) => { console.error(e.stack ?? e); });
else { game.ui = new UI(game, document.getElementById('ui')); await game.ui.boot(); requestAnimationFrame(game.loop); }

/** Deterministic capture used by tools/shot.mjs: simulate `t` seconds without rendering, then draw. See docs/ARCHITECTURE.md. */
async function shot() {
  const p = (k, d) => params.get(k) ?? d, t0 = performance.now();
  await game.loadWorld(p('map', 'chamonix'), { time: p('time', 'afternoon'), weather: p('weather', 'clear') });
  if (params.has('ui')) { game.ui = new UI(game, document.getElementById('ui')); }
  game.startRun({ mode: p('mode', 'race'), course: p('course'), piste: p('piste'), autopilot: true, camera: p('camera', 'chase') });
  if (params.has('at')) { const [x, z, h = 0, v = 0] = p('at').split(',').map(Number); game.physics.reset(x, z, h, v); }
  const hz = 60, n = Math.round(Number(p('t', 4)) * hz); for (let i = 0; i < n; i++) game.simulate(1 / hz);
  if (params.has('cam')) { const [x, y, z, a, b, c, fov = 50] = p('cam').split(',').map(Number), cam = game.ctx.camera, H = (u, v, w) => game.ctx.map.height(u, w) + v; // y values are heights above the ground
    game.rig.setMode('free'); cam.position.set(x, H(x, y, z), z); cam.fov = fov; cam.updateProjectionMatrix(); cam.lookAt(a, H(a, b, c), c); }
  if (params.has('rel')) { const [r, up, f, fov = 40] = p('rel').split(',').map(Number), s = game.physics.state, cam = game.ctx.camera, h = s.heading; // offset right, up, forward from the skier
    game.rig.setMode('free'); cam.position.set(s.pos.x + Math.cos(h) * r + Math.sin(h) * f, 0, s.pos.z + Math.sin(h) * r - Math.cos(h) * f); cam.position.y = Math.max(s.pos.y + up, game.ctx.map.height(cam.position.x, cam.position.z) + 0.25); cam.fov = fov; cam.updateProjectionMatrix(); cam.lookAt(s.pos.x, s.pos.y + 0.9, s.pos.z); }
  const sim = performance.now(); for (let i = 0; i < Number(p('frames', 3)); i++) { game.simulate(1e-4); game.ui?.update(1 / 60); game.render(1 / 60); }
  const s = game.physics.state, r = game.ctx.renderer.info; game.ctx.renderer.getContext().finish();
  globalThis.__INFO = { ready: Math.round(sim - t0), draw: Math.round(performance.now() - sim), pos: s.pos.toArray().map((v) => +v.toFixed(1)), kmh: Math.round(s.speed * 3.6), calls: r.render.calls, tris: r.render.triangles, tex: r.memory.textures, geo: r.memory.geometries };
  globalThis.__READY = true;
}
