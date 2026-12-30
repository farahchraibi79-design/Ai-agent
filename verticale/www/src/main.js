import { Game } from './game.js';
import { UI } from './ui/ui.js';
import { note, report } from './core/perf.js';
import { guard } from './core/quality.js';
import { hasAstc } from './core/textures.js';
note('modules', 0, performance.now());

const params = new URLSearchParams(location.search);
let game = null;
if (guard.tired) globalThis.__bootFail?.({ text: 'L’appareil manque de mémoire graphique. Fermez d’autres apps, puis réessayez.' });      // three losses in two minutes
else try { game = new Game(document.getElementById('view'), params); } catch (e) { console.error(e); globalThis.__bootFail?.(e); }
globalThis.__game = game;

if (game && params.has('shot')) shot().catch((e) => { console.error(e.stack ?? e); });
else if (game) {
  game.ui = new UI(game, document.getElementById('ui')); await game.ui.boot(); requestAnimationFrame(game.loop); if (!params.has('autostart')) tell('menu');
  if (params.has('autostart')) { // used by the iOS build check: go straight into a run skied by the autopilot
    const p = (k, d) => params.get(k) ?? d; game.ui.close(); game.ui.stage.end();
    await game.startRun({ mode: p('mode', 'free'), course: p('course'), piste: p('piste'), autopilot: true, skipCountdown: true, camera: p('camera', 'chase') });
    if (params.has('bench')) import('./core/bench.js').then((m) => m.bench(game, ...p('bench').split(',').slice(1).map(Number))); requestAnimationFrame(() => setTimeout(() => tell('run'), 0));
  }
}

function tell(what) { const { world, ctx } = game; report(`${world?.id}/${ctx.quality.tier} to ${what}`, { programs: ctx.renderer.info.programs.length, files: performance.getEntriesByType('resource').length, tex: hasAstc(ctx.renderer) ? 'astc' : 'pictures' }); }

/** Deterministic capture used by tools/shot.mjs: simulate `t` seconds without rendering, then draw. See docs/ARCHITECTURE.md. */
async function shot() {
  const p = (k, d) => params.get(k) ?? d, t0 = performance.now(), hz = 60;
  await game.loadWorld(p('map', 'chamonix'), { time: p('time', 'afternoon'), weather: p('weather', 'clear') });
  if (params.has('ui')) { game.ui = new UI(game, document.getElementById('ui')); }
  const num = (k) => (params.has(k) ? Number(p(k)) : undefined);
  // countdown=1 keeps the start sequence, attract=1 shows the menu backdrop, replay=s films the run again and stops at s seconds, end=1 finishes the run
  if (params.has('attract')) await game.attract();
  else { await game.startRun({ mode: p('mode', 'race'), course: p('course'), piste: p('piste'), skis: p('skis'), rival: p('rival'), from: num('from'), step: num('step'), autopilot: p('auto', '1') !== '0', skill: num('skill'), camera: p('camera', 'chase'), skipCountdown: !params.has('countdown') }); }
  if (params.has('at')) { const [x, z, h = 0, v = 0] = p('at').split(',').map(Number); game.physics.reset(x, z, h, v); }
  const n = Math.round(Number(p('t', 4)) * hz); for (let i = 0; i < n; i++) game.simulate(1 / hz);
  if (params.has('end')) { game.finishNow(); for (let i = 0; i < 6; i++) game.simulate(1 / hz); }
  if (params.has('replay')) { game.canReplay = true; game.startReplay(); for (let i = 0; i < Number(p('replay')) * hz; i++) game.simulate(1 / hz); }
  if (params.has('cam')) { const [x, y, z, a, b, c, fov = 50] = p('cam').split(',').map(Number), cam = game.ctx.camera, H = (u, v, w) => game.ctx.map.height(u, w) + v; // y values are heights above the ground
    game.rig.setMode('free'); cam.position.set(x, H(x, y, z), z); cam.fov = fov; cam.updateProjectionMatrix(); cam.lookAt(a, H(a, b, c), c); }
  if (params.has('rel')) { const [r, up, f, fov = 40] = p('rel').split(',').map(Number), s = game.physics.state, cam = game.ctx.camera, h = s.heading; // offset right, up, forward from the skier
    game.rig.setMode('free'); cam.position.set(s.pos.x + Math.cos(h) * r + Math.sin(h) * f, 0, s.pos.z + Math.sin(h) * r - Math.cos(h) * f); cam.position.y = Math.max(s.pos.y + up, game.ctx.map.height(cam.position.x, cam.position.z) + 0.25); cam.fov = fov; cam.updateProjectionMatrix(); cam.lookAt(s.pos.x, s.pos.y + 0.9, s.pos.z); }
  const sim = performance.now(); for (let i = 0; i < Number(p('frames', 3)); i++) { game.simulate(1e-4); game.ui?.update(1 / 60); game.render(1 / 60); }
  const s = game.physics.state, r = game.ctx.renderer.info; game.ctx.renderer.getContext().finish();
  globalThis.__INFO = { ready: Math.round(sim - t0), draw: Math.round(performance.now() - sim), pos: s.pos.toArray().map((v) => +v.toFixed(1)), kmh: Math.round(s.speed * 3.6), calls: r.render.calls, tris: r.render.triangles, tex: r.memory.textures, geo: r.memory.geometries, mode: game.mode?.id, phase: game.phase, score: game.mode?.h?.score };
  globalThis.__READY = true;
}
