// Visits every screen of the interface on emulated devices, saves a picture of each and reports layout faults and console errors.
//   node tools/ui/check.mjs [outDir=/tmp/verticale-ui] [p,l,s,sl,ip,il,se]     (iPhone portrait/landscape, small iPhone, iPad, iPhone SE)     SAFE=1 adds the Dynamic Island insets
//   WHITE=1 puts sunlit snow behind everything and measures the contrast of every text on the picture itself (4.5, or 3 for large type)
// The real game code runs (rules, physics, input, menus) with the 3D world stubbed, so it takes seconds and works without a GPU.
import http from 'node:http';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url); let pw; try { pw = require('playwright'); } catch { pw = createRequire('/opt/node22/lib/node_modules/')('playwright'); }

const [out = '/tmp/verticale-ui', which = 'p,l,s,sl,ip,il'] = process.argv.slice(2), ROOT = fileURLToPath(new URL('../../www/', import.meta.url)), SIZE = { p: [390, 844], l: [844, 390], s: [320, 568], se: [375, 667], sl: [667, 375], ip: [820, 1180], il: [1180, 820] };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
// The stubs follow the contract of a world system (docs/ARCHITECTURE.md): init() waits for the mountain, which is the real one.
const stub = (name, extra = '') => `export class ${name} { constructor(ctx) { this.ctx = ctx; this.shadows = {}; } async init() { this.ctx.load?.sunKnown?.(); await this.ctx.load?.map; await this.ctx.load?.nature; } async relight() {} update() {} dispose() {} clear() {} setVisible() {} ${extra} }`;
const STUBS = {
  '/src/world/sky.js': `${stub('Sky')}\nexport const skyFiles = () => [];`, '/src/world/terrain.js': stub('Terrain'), '/src/world/tracks.js': stub('Tracks'), '/src/world/vegetation.js': stub('Vegetation'), '/src/world/rocks.js': stub('Rocks'), '/src/world/props.js': stub('Props', 'setCourse() {} hitGate() {}'), '/src/fx/particles.js': stub('Particles'),
  '/src/core/post.js': stub('Post', 'spare = []; quad = { geometry: null }; setSize() {} render() {} trim() {}'), '/src/core/warmup.js': 'export class Warmup { begin() {} end() {} add() {} async finish() {} async draw() {} }', '/src/world/sky/casters.js': 'export function thriftyShadows() {}',
  '/src/player/skier.js': stub('Skier', 'root = { traverse() {}, visible: true }; skis = [{}, {}]; poles = [{}, {}]; setOutfit() {} setSkis() {} celebrate() {} cheer() {} setFirstPerson() {}'),
};
const server = http.createServer((q, r) => {
  const p = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)); try { let b = STUBS[p] ?? readFileSync(join(ROOT, p === '/' ? 'index.html' : p)); if (p === '/') b = String(b).replace('<div id="ui">', `${process.env.WHITE ? '<i style="position:fixed;inset:0;background:#edf0f4"></i>' : '<img src="/assets/ui/still-chamonix-p.webp" alt="" style="position:fixed;inset:0;width:100%;height:100%;object-fit:cover">'}<div id="ui">`); r.writeHead(200, { 'content-type': TYPES[p === '/' ? '.html' : extname(p)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(b); } catch { r.writeHead(404).end(); }
}); await new Promise((ok) => server.listen(0, ok)); const url = `http://localhost:${server.address().port}/`;

/** Runs in the page: clipped or tiny text, small targets, things outside the screen or on top of each other. */
function audit() {
  const bad = [], W = innerWidth, H = innerHeight, box = (n) => n.getBoundingClientRect(), vis = (n) => { const r = box(n), c = getComputedStyle(n); return r.width > 2 && r.height > 2 && c.visibility !== 'hidden' && c.display !== 'none' && !n.closest('[inert],.sr,.seg.iconly span'); }, root = document.querySelector('.screen:not([inert])') ?? document.querySelector('.hud'), id = (n) => `${n.tagName.toLowerCase()}.${[...n.classList].join('.')} "${(n.textContent || n.getAttribute('aria-label') || '').trim().slice(0, 26)}"`, SCROLL = '.strip,.list,.modes,.pager,.wrap,.board,.body,.side';
  for (const n of root.querySelectorAll('*')) {
    if ((n.closest('svg') && n.tagName !== 'svg') || !vis(n)) continue; const r = box(n);
    if ([...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim())) { const f = parseFloat(getComputedStyle(n).fontSize); if (f < 12) bad.push(`text of ${f} px: ${id(n)}`); if (n.scrollWidth > n.clientWidth + 1 && getComputedStyle(n).display !== 'inline') bad.push(`clipped: ${id(n)}`); }
    if (!n.closest(SCROLL) && !n.closest('.scrim,.view,.fall') && (r.left < -1 || r.right > W + 1 || r.top < -1 || r.bottom > H + 1)) bad.push(`outside: ${id(n)}`); if (n.matches('button,a,input') && (r.width < 40 || r.height < 36)) bad.push(`small target ${Math.round(r.width)}x${Math.round(r.height)}: ${id(n)}`);
  }
  const b = [...root.querySelectorAll('button,a,input')].filter((n) => vis(n) && !n.closest(SCROLL)); b.forEach((m, i) => b.slice(i + 1).forEach((n) => { const p = box(m), q = box(n); if (!m.contains(n) && !n.contains(m) && Math.min(p.right, q.right) - Math.max(p.left, q.left) > 2 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 2) bad.push(`overlap: ${id(m)} / ${id(n)}`); })); return [...new Set(bad)];
}
/** Texts whose contrast is too low. Their boxes and colours are read, the same screen is taken without them, and what lies behind each is measured. */
async function contrast(page) {
  const list = await page.evaluate(() => { const out = [], cut = [...document.querySelectorAll('.board,.wrap,.body,.side')].map((n) => n.getBoundingClientRect()); for (const n of document.querySelectorAll('#ui *')) {
    const own = [...n.childNodes].find((c) => c.nodeType === 3 && c.textContent.trim()); if (!own || n.closest('svg,.sr,.toasts,[inert],[disabled],.locked,.seg.iconly span')) continue; const c = getComputedStyle(n); let o = 1; for (let p = n; p; p = p.parentElement) o *= +getComputedStyle(p).opacity; if (o < 0.95 || c.visibility === 'hidden') continue;
    const g = document.createRange(); g.selectNodeContents(own); const r = g.getBoundingClientRect(); if (r.width < 3 || r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth || cut.some((b, i) => document.querySelectorAll('.board,.wrap,.body,.side')[i].contains(n) && (r.top < b.top || r.bottom > b.bottom - 44))) continue;
    const f = parseFloat(c.fontSize); out.push([own.textContent.trim().slice(0, 40), c.color.match(/[\d.]+/g).map(Number), f >= 24 || (f >= 18.5 && +c.fontWeight >= 700) ? 3 : 4.5, r.x, r.y, r.width, r.height]); } return out; });
  const css = await page.addStyleTag({ content: '#ui *{color:transparent!important;text-shadow:none!important;transition:none!important;animation:none!important}#ui svg{visibility:hidden!important}' }), png = (await page.screenshot()).toString('base64'); await css.evaluate((n) => n.remove());
  return page.evaluate(async ([list, png]) => {
    const im = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob()), c = new OffscreenCanvas(im.width, im.height).getContext('2d', { willReadFrequently: true }), lin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), L = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b); c.drawImage(im, 0, 0);
    return list.flatMap(([t, [r, g, b, a = 1], need, x, y, w, h]) => { const d = c.getImageData(x, y, Math.max(1, w), Math.max(1, h)).data, all = []; for (let i = 0; i < d.length; i += 4) { const f = L(r * a + d[i] * (1 - a), g * a + d[i + 1] * (1 - a), b * a + d[i + 2] * (1 - a)), k = L(d[i], d[i + 1], d[i + 2]); all.push((Math.max(f, k) + 0.05) / (Math.min(f, k) + 0.05)); } all.sort((p, q) => p - q); const v = all[Math.floor(all.length * 0.15)]; return v < need - 0.45 ? [`contrast ${v.toFixed(1)}: "${t}"`] : []; });
  }, [list, png]);
}
const career = { v: 3, xp: 2400, medals: { 'chamonix/gs1': 'silver' }, records: { 'chamonix/gs1': { time: 78.42, date: '2026-12-20' } }, totals: { runs: 24, distance: 48200, drop: 16890, topSpeed: 118, airTime: 34.2, crashes: 6, tricks: 21, time: 3000, gates: 512 } }, last = { map: 'chamonix', mode: 'gs', course: 'gs1', time: 'afternoon', weather: 'clear', skis: 'geant' };
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }); let faults = 0;
for (const vp of which.split(',')) {
  const [w, h] = SIZE[vp], ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, locale: 'fr-FR' }), errors = []; mkdirSync(`${out}/${vp}`, { recursive: true }); let n = 0;
  await ctx.addInitScript((seed) => { for (const k in seed) localStorage.setItem(`verticale.${k}`, JSON.stringify(seed[k])); }, { career, last, coached: true }); const page = await ctx.newPage(); page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300))); page.on('pageerror', (e) => errors.push(String(e.stack ?? e).slice(0, 400)));
  const run = (f, a) => page.evaluate(f, a), shot = async (name) => { await page.waitForTimeout(350); await page.screenshot({ path: `${out}/${vp}/${String(++n).padStart(2, '0')}-${name}.png` }); for (const f of [...await run(audit), ...(process.env.WHITE ? await contrast(page) : []), ...errors.splice(0)]) { faults++; console.log(`${vp} ${name}: ${f}`); } }, go = (s) => run((s) => __game.ui.go(s), s), back = () => run(() => __game.ui.back());
  await page.goto(url); await page.waitForFunction(() => window.__game?.ui?.booted, null, { timeout: 90000 }); if (process.env.SAFE) await page.addStyleTag({ content: w > h ? ':root{--sb:21px!important;--sl:59px!important;--sr:59px!important}' : ':root{--st:59px!important;--sb:34px!important}' }); if (process.env.WHITE) await page.addStyleTag({ content: '.mt{background:#edf0f4}.mt img{visibility:hidden}' }); await page.waitForTimeout(800); await shot('home');
  for (const s of ['mountain', 'course', 'garage', 'career', 'settings', 'credits']) { await go(s); await shot(s); if (s === 'course') for (const m of ['duel', 'free', 'gs']) { await run((m) => document.querySelector(`.mode[data-m=${m}]`).click(), m); await shot(`course-${m}`); } if (s === 'garage') { await run(() => document.querySelectorAll('.s-garage .seg button')[1].click()); await shot('garage-outfits'); } await back(); }
  for (const mode of ['gs', 'free', 'park', 'avalanche', 'duel', 'school']) {
    await run((mode) => { __game.ui.lastResults = null; return __game.ui.play({ mode, course: null, piste: null }); }, mode); await page.waitForTimeout(500); if (mode === 'gs') await shot('countdown'); await run(() => { __game.drive(); for (let i = 0; i < 900; i++) __game.simulate(1 / 60); }); await shot(`run-${mode}`);
    if (mode === 'gs') { await run(() => __game.ui.pause()); await shot('pause'); await go('photo'); await shot('photo'); await back(); await run(() => __game.ui.resume()); }
    await run(() => { for (let i = 0; i < 60 * 240 && !__game.ui.lastResults; i++) __game.simulate(1 / 60); if (!__game.ui.lastResults) { __game.finishNow(); for (let i = 0; i < 60; i++) __game.simulate(1 / 60); } }); await page.waitForTimeout(1500); await shot(`results-${mode}`); if (mode === 'gs') { await go('replay'); await page.waitForTimeout(500); await shot('replay'); await back(); } await run(() => __game.ui.quit()); await page.waitForTimeout(600);
  }
  await ctx.close(); console.log(`${vp}: ${n} screens in ${out}/${vp}`);
}
await browser.close(); server.close(); console.log(faults ? `${faults} fault(s)` : 'no fault'); process.exit(faults ? 1 : 0);
