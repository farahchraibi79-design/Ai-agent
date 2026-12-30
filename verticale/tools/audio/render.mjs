// Renders a simulated session (menu, countdown, race, finish, results) through the real audio engine, offline, to a WAV file.
// node tools/audio/render.mjs out.wav [scenario=race|powder|avalanche|night] [map] [course] [seconds]      WWW= overrides the www root, MIX=sfx or MIX=music solos a side
import { createRequire } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const pw = (() => { const r = createRequire(import.meta.url); try { return r('playwright'); } catch { return createRequire('/opt/node22/lib/node_modules/')('playwright'); } })();
const [out = 'run.wav', scenario = 'race', map = 'chamonix', course = 'gs1', seconds = 70] = process.argv.slice(2);
const ROOT = process.env.WWW ?? fileURLToPath(new URL('../../www/', import.meta.url)), types = { '.js': 'text/javascript', '.json': 'application/json', '.mp3': 'audio/mpeg', '.html': 'text/html', '.png': 'image/png' };
const html = '<!DOCTYPE html><script type="importmap">{"imports":{"three":"./vendor/three/three.module.js","three/addons/":"./vendor/three/addons/"}}</script>';
const server = http.createServer((q, r) => { const p = decodeURIComponent(new URL(q.url, 'http://x').pathname); if (p === '/__audio.html') { r.writeHead(200, { 'content-type': 'text/html' }); r.end(html); return; } try { const b = fs.readFileSync(path.join(ROOT, path.normalize(p))); r.writeHead(200, { 'content-type': types[path.extname(p)] ?? 'application/octet-stream' }); r.end(b); } catch { r.writeHead(404).end(); } });
await new Promise((ok) => server.listen(0, ok)); const url = `http://localhost:${server.address().port}/`;
const browser = await pw.chromium.launch(), page = await browser.newPage(); page.on('console', (m) => console.log(m.type(), m.text().slice(0, 400))); page.on('pageerror', (e) => console.log('PAGEERROR', e.stack?.slice(0, 900)));
await page.goto(url + '__audio.html');
const res = await page.evaluate(async ({ scenario, map: id, course: cid, seconds, mix }) => {
  if (mix) localStorage.setItem('verticale.settings', JSON.stringify({ sound: mix === 'music' ? 0 : 0.8, music: mix === 'sfx' ? 0 : 0.5 }));
  const THREE = await import('three'), { Bus } = await import('/src/core/bus.js'), { loadMap, Obstacles } = await import('/src/core/map.js'), { SkierPhysics } = await import('/src/player/physics.js'), { createAutopilot } = await import('/src/player/autopilot.js'), { Audio } = await import('/src/core/audio.js');
  const map = await loadMap(id), obstacles = new Obstacles(), bus = new Bus(), t = {}; for (let i = 0; i < map.trees.count; i++) { map.tree(i, t); obstacles.add({ x: t.x, z: t.z, r: 0.12 + t.height * 0.012, kind: 'tree' }); }
  const course = map.json.courses.find((c) => c.id === cid) ?? map.json.courses[0], piste = map.json.pistes.find((p) => p.id === course.piste) ?? map.json.pistes[0], phys = new SkierPhysics(map, obstacles, bus);
  let [x, z, h] = course.start; const off = scenario === 'powder', v0 = off ? 14 : 3;
  if (off) { const n = new THREE.Vector3(), o = {}; let q = 1; const r = () => (q = (q * 16807) % 2147483647) / 2147483647; const b = map.bounds; for (let k = 0; k < 60000; k++) { const X = b.x0 + r() * (b.x1 - b.x0), Z = b.z0 + r() * (b.z1 - b.z0); if (map.nearWeight(X, Z) < 1) continue; map.surface(X, Z, o); if (o.piste > 0.02 || o.rock > 0.05) continue; map.normal(X, Z, n, 10); const s = Math.acos(n.y) * 57.3; if (s < 31 || s > 39) continue; x = X; z = Z; h = Math.atan2(n.x, -n.z) * 57.3; break; } }
  phys.reset(x, z, h, v0); const camera = new THREE.PerspectiveCamera(), sr = 44100, ac = new OfflineAudioContext(2, sr * seconds, sr), env = { time: scenario === 'night' ? 'night' : 'afternoon', weather: 'clear', wind: new THREE.Vector3(2.2, 0, 1) };
  const game = { physics: phys, phase: 'menu', demo: false, mode: { id: scenario === 'avalanche' ? 'avalanche' : off ? 'free' : course.discipline, course: off ? null : course, h: { progress: 0 } } }, ctx = { game, map, obstacles, bus, camera, env, params: new URLSearchParams(), player: phys.state };
  const audio = new Audio(ctx, { context: ac }); await audio.loading; await audio.engine.infoReady;
  const pilot = off || scenario === 'avalanche' ? createAutopilot(() => phys.state, null, piste, { skill: 0.9, map, style: 'free', seed: 3 }) : createAutopilot(() => phys.state, course, piste, { skill: 0.95, map, style: 'race' }), input = { steer: 0, tuck: 0, brake: 0, jump: false, spin: 0, flip: 0, grab: null };
  const log = [], events = [], mark = (n) => events.push([+ac.currentTime.toFixed(2), n]); for (const e of ['takeoff', 'land', 'crash', 'pole', 'gate', 'gatehit', 'run:go', 'run:finish']) bus.on(e, () => mark(e));
  const D = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), dt = 1 / 30; let T0 = null, next = 0, done = false, finishT = 0, count = 0; audio.setScene('menu');
  const frame = (time) => {
    if (time > 5 && game.phase === 'menu') { game.phase = 'countdown'; bus.emit('run:start', { mode: game.mode.id }); }
    if (game.phase === 'countdown') { const n = Math.floor(time - 6); if (n >= count && n < 3) { count = n + 1; bus.emit('run:countdown', { n: 3 - n }); } if (time > 9) { game.phase = 'run'; bus.emit('run:go', {}); if (scenario === 'avalanche') bus.emit('avalanche:start', {}); } }
    if (game.phase === 'run') {
      for (let i = 0; i < 4; i++) { if (!off) pilot(dt / 4, input); else { const q = time * 1.9; input.steer = Math.sin(q) * 0.42; if (!(Math.round(time * 30) % 240) && phys.state.speed < 5) phys.reset(x, z, h, 16); } phys.step(dt / 4, input); }
      const s = phys.state; while (next < course.gates.length && !off && Math.hypot(course.gates[next].x - s.pos.x, course.gates[next].z - s.pos.z) < 5 + course.gates[next].width) { if (next % 4 === 1) bus.emit('gatehit', { index: next, side: next % 2 ? 1 : -1, speed: s.speed }); bus.emit('gate', { index: next, ok: true, split: null }); next++; } game.mode.h.progress = next / Math.max(1, course.gates.length);
      if (scenario === 'avalanche') bus.emit('avalanche:danger', { level: Math.min(1, Math.max(0, (time - 12) / 30)) });
      if (!done && (Math.hypot(course.finish[0] - s.pos.x, course.finish[1] - s.pos.z) < 18 || time > seconds - 16)) { done = true; finishT = time; if (Math.hypot(course.finish[0] - s.pos.x, course.finish[1] - s.pos.z) > 60 && !off) { phys.reset(course.finish[0], course.finish[1], course.finish[2], 14); } game.phase = 'finished'; bus.emit('run:finish', { medal: off ? null : 'gold', newRecord: false, dnf: false, mode: game.mode.id }); }
    }
    if (game.phase === 'finished') { input.steer = 0.4; input.brake = 1; input.tuck = 0; for (let i = 0; i < 4; i++) phys.step(dt / 4, input); if (time > finishT + 3.5 && T0 === null) { T0 = time; bus.emit('run:end', { reward: {} }); audio.setScene('results'); audio.play('medal', { medal: 'gold' }); } }
    const s = phys.state; D.set(Math.sin(s.heading), 0, -Math.cos(s.heading)); camera.position.copy(s.pos).addScaledVector(D, -5).addScaledVector(up, 2.2); camera.lookAt(s.pos.x, s.pos.y + 1, s.pos.z); camera.updateMatrixWorld(true);
    audio.update(dt, s); if (Math.round(time * 30) % 15 === 0) { const l = audio.mixer.l; log.push({ t: +time.toFixed(1), kmh: Math.round(s.speed * 3.6), edge: +s.edge.toFixed(2), skid: +(s.skid ?? 0).toFixed(2), g: +s.load.toFixed(2), air: s.airborne ? 1 : 0, ice: +(s.surface.ice ?? 0).toFixed(2), pow: +(s.surface.powder ?? 0).toFixed(2), heat: +audio.score.heat.toFixed(2), ...Object.fromEntries(Object.entries(l).filter(([, v]) => v.level > 0.01).map(([k, v]) => [k, +v.level.toFixed(2)])) }); }
  };
  for (let i = 0; i * dt < seconds - 0.05; i++) ac.suspend(i * dt).then(async () => { try { frame(i * dt); } catch (e) { console.error(e.stack); } for (let k = 0; k < 3; k++) await Promise.allSettled([...audio.engine.buffers.values()]); ac.resume(); });
  const b = await ac.startRendering(), L = b.getChannelData(0), R = b.getChannelData(1), o = new Int16Array(L.length * 2); let over = 0, bad = 0; for (let i = 0; i < L.length; i++) { if (!Number.isFinite(L[i])) bad++; if (Math.abs(L[i]) > 0.999 || Math.abs(R[i]) > 0.999) over++; o[2 * i] = L[i] * 32767; o[2 * i + 1] = R[i] * 32767; }
  let s = ''; const u = new Uint8Array(o.buffer); for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return { pcm: btoa(s), sr, over, bad, log, events: events.slice(0, 400) };
}, { scenario, map, course, seconds: +seconds, mix: process.env.MIX ?? '' });
const pcm = Buffer.from(res.pcm, 'base64'), head = Buffer.alloc(44); head.write('RIFF', 0); head.writeUInt32LE(36 + pcm.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(2, 22); head.writeUInt32LE(res.sr, 24); head.writeUInt32LE(res.sr * 4, 28); head.writeUInt16LE(4, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(pcm.length, 40);
fs.writeFileSync(out, Buffer.concat([head, pcm])); fs.writeFileSync(out + '.json', JSON.stringify({ log: res.log, events: res.events })); console.log(`ok ${out} samples over 0.999: ${res.over}, not finite: ${res.bad}, events ${res.events.length}`); await browser.close(); server.close(); process.exit(0);
