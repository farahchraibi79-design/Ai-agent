/**
 * What does a picture cost on this device? Loaded only with ?bench=1 (the iOS build check; bench=1,after,n): stops the run after 20 s and draws the same picture again and
 * again, whole, then with one thing missing, waiting for the GPU each time. Before that, measures the rhythm of the real game. Prints one line: [verticale] bench {...}, times in ms per picture.
 */
import { storage } from './storage.js';

const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

export async function bench(game, after = 20, n = 10) {
  while (!(game.phase === 'run' && game.physics?.state.time > 1)) await wait(500); await wait(after * 1000);
  const { ctx } = game, { renderer: r, scene, camera, post, quality } = ctx, gl = r.getContext(), px = new Uint8Array(4), w = innerWidth, h = innerHeight, dpr = r.getPixelRatio();
  // Rhythm: time between two frames of the display, in ms (median, 9th decile, worst), and the time spent in the game's own code, while skiing for 5 s.
  const rhythm = (seconds, each) => new Promise((ok) => { const gaps = []; let last = 0, until = 0; const f = (t) => { until ||= t + seconds * 1000; if (last) gaps.push(t - last); last = t; each?.(); if (t < until) return requestAnimationFrame(f); gaps.sort((a, b) => a - b); ok([0.5, 0.9, 1].map((q) => +gaps[Math.min(gaps.length - 1, Math.floor(q * gaps.length))].toFixed(1))); }; requestAnimationFrame(f); });
  const spent = {}, wrap = (o, k) => { const own = Object.hasOwn(o, k), f = o[k]; spent[k] = []; o[k] = function (...a) { const t = performance.now(); try { return f.apply(this, a); } finally { spent[k].push(performance.now() - t); } }; return () => { if (own) o[k] = f; else delete o[k]; }; };
  const undo = [wrap(game, 'simulate'), wrap(game, 'render'), ...(game.ui ? [wrap(game.ui, 'update')] : [])], pace = { skiing: await rhythm(5), code: {} }; undo.forEach((f) => f());
  for (const k in spent) { const a = spent[k].sort((x, y) => x - y); pace.code[k] = [0.5, 0.9, 1].map((q) => +(a[Math.min(a.length - 1, Math.floor(q * a.length))] ?? 0).toFixed(1)); }
  game.pause?.(true); game.paused = true; game.asleep = true; game.governor.settle(1e9); await wait(500);
  const sync = () => { r.setRenderTarget(null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };
  const cost = async (draw = () => post.render(scene, camera, 1 / 60, game.fx)) => { await wait(30); draw(); sync(); draw(); sync(); const t = performance.now(); for (let i = 0; i < n; i++) { draw(); sync(); } return +((performance.now() - t) / n).toFixed(2); };
  pace.idle = await rhythm(2); pace.still = await rhythm(4, () => post.render(scene, camera, 1 / 60, game.fx)); { const u = document.getElementById('ui'); if (u) { u.style.display = 'none'; pace.stillNoInterface = await rhythm(3, () => post.render(scene, camera, 1 / 60, game.fx)); u.style.display = ''; } }
  const out = { pace, tier: quality.tier, dpr: +dpr.toFixed(2), size: [w, h], map: ctx.map.id, course: game.mode?.course?.id ?? null, picture: await cost(), calls: r.info.render.calls, triangles: r.info.render.triangles };
  { const t = performance.now(); for (let i = 0; i < 20; i++) post.render(scene, camera, 1 / 60, game.fx); out.submit = +((performance.now() - t) / 20).toFixed(2); sync(); }
  { const t = performance.now(); for (let i = 0; i < 60; i++) game.simulate(1 / 60); out.simulate = +((performance.now() - t) / 60).toFixed(2); }
  out.whole = await cost();                                                      // the skier has moved
  post.setSize(w, h, dpr / 2); out.halfScale = await cost(); post.setSize(w, h, dpr);
  const auto = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false; out.noShadowPass = await cost(); r.shadowMap.autoUpdate = auto;
  const kids = scene.children.filter((o) => o.visible && !o.isLight), seen = []; out.without = {};
  for (const o of kids) seen.push([o, o.visible]);
  for (const [o] of seen) { let name = o.name || o.type, m = null; o.traverse((c) => { m ??= c.material?.name || c.material?.customProgramCacheKey?.().slice(0, 40); }); o.visible = false; out.without[`${scene.children.indexOf(o)}:${name}:${m ?? ''}`] = await cost(); o.visible = true; }
  for (const [o] of seen) o.visible = false; out.empty = await cost(); for (const [o] of seen) o.visible = true;
  out.sceneOnly = await cost(() => { r.setRenderTarget(null); r.autoClear = true; r.render(scene, camera); }); r.setRenderTarget(null);
  console.info(`[verticale] bench ${JSON.stringify(out)}`); try { globalThis.webkit.messageHandlers.verticale.postMessage({ type: 'ci', event: 'bench', ...out }); } catch { /* browser */ }
  storage.set('bench', { tier: out.tier, picture: out.picture, at: Date.now() });  // the check then looks for it in the native copy
  globalThis.__BENCH = out; return out;
}
