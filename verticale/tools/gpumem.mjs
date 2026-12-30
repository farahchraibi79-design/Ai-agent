// GPU memory of a running game, by owner. Counts what the page really allocates (texStorage/texImage, renderbufferStorage, bufferData), then finds out
// which system holds each texture, target and array.
//   node tools/gpumem.mjs ["map=chamonix&course=gs1&q=high"] [width=844] [height=390] [dpr=3] [--all] [--switch]
// --all lists every allocation above 0.5 MB; --switch goes twice round the three mountains and fails when graphics memory or JavaScript memory keeps growing.
import { createRequire } from 'node:module';
import { serve } from './serve.mjs';
let pw; try { pw = createRequire(import.meta.url)('playwright'); } catch { pw = createRequire('/opt/node22/lib/node_modules/')('playwright'); }
const flags = process.argv.slice(2).filter((a) => a.startsWith('--')), [query = 'map=chamonix&course=gs1&q=high', w = 844, h = 390, dpr = 3] = process.argv.slice(2).filter((a) => !a.startsWith('--'));

/** Runs in the page before any script: keeps the size of every live GL object. */
function spy() {
  const G = WebGL2RenderingContext.prototype, M = (globalThis.__gpu = { tex: new Map(), rb: new Map(), buf: new Map(), arrays: new Map() }), bound = {}, B = {}; let rb = null, unit = 0;
  const FMT = { 0x8229: 1, 0x822b: 2, 0x8051: 3, 0x8058: 4, 0x8c41: 3, 0x8c43: 4, 0x822d: 2, 0x822f: 4, 0x881b: 6, 0x881a: 8, 0x822e: 4, 0x8230: 8, 0x8815: 12, 0x8814: 16, 0x8c3a: 4, 0x8c3d: 4, 0x8d62: 2, 0x8056: 2, 0x8057: 2, 0x81a5: 2, 0x81a6: 4, 0x8cac: 4, 0x88f0: 4, 0x8cad: 8, 0x8232: 1, 0x8233: 2, 0x8234: 2, 0x8235: 4, 0x8236: 4, 0x8238: 2, 0x823a: 4, 0x823c: 8, 0x8d7c: 4, 0x8d76: 8, 0x8d70: 16, 0x8059: 4, 0x8f97: 4, 0x8f94: 1, 0x8f95: 2, 0x93b0: 1, 0x93d0: 1 };
  const unsized = (f, t) => { const ch = { 0x1903: 1, 0x8227: 2, 0x1907: 3, 0x1908: 4, 0x1902: 1, 0x84f9: 1, 0x8d94: 1, 0x8228: 2, 0x8d99: 4 }[f] ?? 4, by = { 0x1401: 1, 0x1400: 1, 0x1403: 2, 0x1405: 4, 0x1406: 4, 0x140b: 2, 0x84fa: 4 }[t] ?? 1; return ch * by; };
  const px = (i, f, t) => FMT[i] ?? unsized(f ?? i, t), slot = (t) => (t >= 0x8515 && t <= 0x851a ? 0x8513 : t), cur = (t) => bound[unit]?.[slot(t)], wrap = (n, f) => { const o = G[n]; G[n] = function (...a) { const r = o.apply(this, a); f(a, r, this); return r; }; };
  wrap('activeTexture', ([u]) => { unit = u; }); wrap('bindTexture', ([t, x]) => { (bound[unit] ??= {})[t] = x; }); wrap('deleteTexture', ([t]) => M.tex.delete(t));
  const size = (levels, w, h, d, b, three) => { let s = 0; for (let l = 0; l < levels; l++) { s += w * h * d * b; w = Math.max(1, w >> 1); h = Math.max(1, h >> 1); if (three) d = Math.max(1, d >> 1); } return s; };
  const put = (t, o) => { const x = cur(t); if (x) M.tex.set(x, o); };
  wrap('texStorage2D', ([t, l, i, w, h]) => put(t, { bytes: size(l, w, h, 1, px(i)) * (slot(t) === 0x8513 ? 6 : 1), what: `${w}x${h} ${px(i)}B${l > 1 ? ' mips' : ''}` })); wrap('texStorage3D', ([t, l, i, w, h, d]) => put(t, { bytes: size(l, w, h, d, px(i), t === 0x806f), what: `${w}x${h}x${d} ${px(i)}B${l > 1 ? ' mips' : ''}` }));
  const image = (t, level, b, w, h, d) => { const x = cur(t); if (!x) return; const o = M.tex.get(x) ?? { bytes: 0, lv: {} }; o.lv ??= {}; o.lv[`${t}|${level}`] = w * h * d * b; if (!level) o.what = `${w}x${h}${d > 1 ? `x${d}` : ''} ${b}B`; o.base = b; o.dim = [w, h, d]; o.bytes = Object.values(o.lv).reduce((p, c) => p + c, 0); o.mipped = false; M.tex.set(x, o); };
  wrap('texImage2D', (a) => { if (a.length >= 8) image(a[0], a[1], px(a[2], a[6], a[7]), a[3], a[4], 1); else { const s = a[5]; image(a[0], a[1], px(a[2], a[3], a[4]), s.naturalWidth || s.videoWidth || s.width, s.naturalHeight || s.videoHeight || s.height, 1); } }); wrap('texImage3D', (a) => image(a[0], a[1], px(a[2], a[7], a[8]), a[3], a[4], a[5]));
  wrap('generateMipmap', ([t]) => { const o = M.tex.get(cur(t)); if (o?.lv && !o.mipped && Object.keys(o.lv).length === (slot(t) === 0x8513 ? 6 : 1)) { o.mipped = true; o.bytes = Math.round(o.bytes * 4 / 3); if (!/mips/.test(o.what)) o.what += ' mips'; } });
  wrap('bindRenderbuffer', ([, r]) => { rb = r; }); wrap('deleteRenderbuffer', ([r]) => M.rb.delete(r)); wrap('renderbufferStorage', ([, i, w, h]) => M.rb.set(rb, { bytes: w * h * px(i), what: `${w}x${h} ${px(i)}B` })); wrap('renderbufferStorageMultisample', ([, s, i, w, h]) => M.rb.set(rb, { bytes: w * h * px(i) * Math.max(1, s), what: `${w}x${h} ${px(i)}B x${s}` }));
  wrap('bindBuffer', ([t, b]) => { B[t] = b; }); wrap('deleteBuffer', ([b]) => M.buf.delete(b)); wrap('bufferData', ([t, d]) => { const n = typeof d === 'number' ? d : d?.byteLength ?? 0; M.buf.set(B[t], { bytes: n, what: 'buffer', array: typeof d === 'number' ? null : d?.buffer ?? null }); });
}
/** Runs in the page: owner of every allocation, found by walking the objects of each system. */
function census(all) {
  const G = globalThis.__gpu, game = globalThis.__game, ctx = game.ctx, props = ctx.renderer.properties, own = new Map(), arrays = new Map(), OWNERS = [['shadows', ctx.sky?.shadows], ['sky', ctx.sky], ['tracks', ctx.tracks], ['terrain', ctx.terrain], ['vegetation', ctx.vegetation], ['rocks', ctx.rocks], ['props', ctx.props], ['particles', ctx.particles], ['skier', game.skier], ['modes', game.mode], ['post', ctx.post], ['uniforms', ctx.u], ['materials', ctx.materials]];
  const stop = new Set([ctx, game, ctx.renderer, ctx.scene, ctx.camera, globalThis, document, ctx.map, ctx.bus, ctx.input, ctx.audio, ctx.storage, ctx.obstacles, ctx.physics, ctx.u]); for (const [, o] of OWNERS) if (o && o !== ctx.u) stop.add(o);
  for (const [name, root] of OWNERS) {
    if (!root) continue; const seen = new Set(), todo = [[root, 0, '']];
    while (todo.length) {
      const [o, d, path] = todo.pop(); if (!o || typeof o !== 'object' || seen.has(o) || (d && stop.has(o)) || d > 9) continue; seen.add(o);
      if (o instanceof Node || o instanceof ArrayBuffer) continue; if (ArrayBuffer.isView(o)) { if (!arrays.has(o.buffer)) arrays.set(o.buffer, [name, path]); continue; }
      if (o.isTexture) { const t = props.get(o).__webglTexture; if (t && !own.has(t)) own.set(t, [name, o.name || path]); if (o.image?.data && !arrays.has(o.image.data.buffer)) arrays.set(o.image.data.buffer, [name, path]); continue; }
      if (o.isWebGLRenderTarget) { const p = props.get(o); for (const k of ['__webglColorRenderbuffer', '__webglDepthRenderbuffer', '__webglDepthbuffer']) for (const r of [p[k]].flat(2)) if (r && !own.has(r)) own.set(r, [name, `${path} ${k.slice(7)}`]); }
      if (o instanceof Map || o instanceof Set) { let n = 0; for (const v of o.values()) { if (n++ > 3000) break; todo.push([v, d + 1, path]); } continue; }
      if (Array.isArray(o)) { if (typeof o[0] === 'number') continue; for (let i = 0; i < Math.min(o.length, 3000); i++) todo.push([o[i], d + 1, path]); continue; }
      for (const k of Object.keys(o)) if (k !== 'parent' && k !== 'ctx' && k !== 'game' && k !== 'yard' && k !== 'shader') { const v = o[k]; if (v && typeof v === 'object') todo.push([v, d + 1, path ? `${path}.${k}` : k]); }
      if (name === 'props' && o.yard) todo.push([o.yard, d + 1, 'yard']);
    }
  }
  const sum = {}, list = [], add = (kind, obj, v) => { const a = own.get(obj) ?? arrays.get(v.array) ?? ['other', '?'], s = (sum[a[0]] ??= { textures: 0, targets: 0, buffers: 0, total: 0 }); s[kind] += v.bytes; s.total += v.bytes; list.push([a[0], kind, a[1], v.what, v.bytes]); };
  for (const [t, v] of G.tex) add('textures', t, v); for (const [r, v] of G.rb) add('targets', r, v); for (const [b, v] of G.buf) add('buffers', b, v);
  let cpu = 0; const seen = new Set(); for (const [b] of arrays) if (!seen.has(b)) { seen.add(b); cpu += b.byteLength; }
  const total = Object.values(sum).reduce((p, c) => p + c.total, 0), canvas = ctx.renderer.domElement.width * ctx.renderer.domElement.height; // the browser keeps two or three pictures of the canvas
  globalThis.gc?.(); return { sum, total, heap: performance.memory?.usedJSHeapSize ?? 0, canvas: [ctx.renderer.domElement.width, ctx.renderer.domElement.height, canvas * 4 * 3], held: cpu, tier: ctx.quality.tier, list: list.sort((a, b) => b[4] - a[4]).filter((x) => x[4] > (all ? 0.5e6 : 4e6)) };
}

const mb = (v) => (v / 1048576).toFixed(1).padStart(7), { server, url } = await serve(), browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-precise-memory-info', '--js-flags=--expose-gc'] });
const page = await browser.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: +dpr }); page.on('pageerror', (e) => console.log('PAGEERROR', e.message)); page.on('console', (m) => { if (m.type() === 'error') console.log(m.text().slice(0, 500)); }); await page.addInitScript(spy);
await page.goto(`${url}?shot=1&frames=2&t=3&${query}`); await page.waitForFunction(() => window.__READY === true, null, { timeout: 180000, polling: 250 });
const report = async (title) => {
  const r = await page.evaluate(census, flags.includes('--all')); console.log(`\n${title} [${r.tier}]  canvas ${r.canvas[0]}x${r.canvas[1]}\n${''.padEnd(12)}textures targets buffers   total MB`);
  for (const [k, s] of Object.entries(r.sum).sort((a, b) => b[1].total - a[1].total)) console.log(k.padEnd(12) + [s.textures, s.targets, s.buffers, s.total].map(mb).join(' ')); console.log('total'.padEnd(36) + mb(r.total) + `   + canvas about ${mb(r.canvas[2]).trim()}   arrays still held by the page ${mb(r.held).trim()}   JavaScript heap ${mb(r.heap).trim()}`);
  for (const x of r.list) console.log(`  ${mb(x[4])}  ${x[0].padEnd(11)}${x[1].padEnd(9)}${x[3].padEnd(24)}${x[2]}`); return r;
};
await report(query);
let bad = 0;
if (flags.includes('--switch')) {
  const load = (id) => page.evaluate(async (id) => { const g = globalThis.__game; await g.loadWorld(id, { time: 'afternoon', weather: 'clear' }); await g.startRun({ mode: 'free', autopilot: true, skipCountdown: true }); for (let i = 0; i < 30; i++) g.simulate(1 / 60); g.render(1 / 60); }, id), was = {};
  for (let k = 0; k < 2; k++) for (const id of ['zermatt', 'kitzbuhel', 'chamonix']) { await load(id); const r = await report(`round ${k + 1}: ${id}`), w = was[id]; if (w) for (const n of ['total', 'heap']) if (r[n] - w[n] > 12e6) { bad++; console.log(`LEAK ${id}: ${n} ${mb(w[n])} -> ${mb(r[n])} MB`); } was[id] = r; }
  console.log(bad ? `\n${bad} leak(s)` : '\nno leak');
}
await browser.close(); server.close(); process.exit(bad ? 1 : 0);
