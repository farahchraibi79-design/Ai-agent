// Splash and mountain pictures, taken in the game itself from the belvedere of the home screen (ui/panorama.js), without any interface.
//   node tools/ui/stills.mjs [id…]       -> www/assets/ui/still-<id>-l.webp (1688x780) and still-<id>-p.webp (780x1688)
//   TIME=sunset WEATHER=clear Q=high     other light or quality
// Run after tools/ui/bake.mjs, and again when the look of the world changes. Needs ffmpeg with libwebp.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { readdirSync, statSync, unlinkSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { serve } from '../serve.mjs';
const require = createRequire(import.meta.url); let pw; try { pw = require('playwright'); } catch { pw = createRequire('/opt/node22/lib/node_modules/')('playwright'); }

const OUT = process.env.OUT ?? fileURLToPath(new URL('../../www/assets/ui/', import.meta.url)), ids = process.argv.slice(2).length ? process.argv.slice(2) : readdirSync(fileURLToPath(new URL('../../www/assets/maps/', import.meta.url)));
const { server, url } = await serve(), browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const env = { time: process.env.TIME ?? 'afternoon', weather: process.env.WEATHER ?? 'clear' };
for (const id of ids) for (const [tag, w, h] of [['l', 844, 390], ['p', 390, 844]]) {
  if (process.env.ONLY && process.env.ONLY !== tag) continue; const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: Number(process.env.DPR ?? 2) }); page.on('pageerror', (e) => console.log('PAGEERROR', String(e).slice(0, 300)));
  await page.goto(`${url}?shot=1&still=1&map=${id}&time=${env.time}&weather=${env.weather}&attract=1&t=3&frames=1&q=${process.env.Q ?? 'high'}`); await page.waitForFunction(() => window.__READY === true, null, { timeout: 280000, polling: 500 });
  await page.evaluate(async ([w, h]) => {
    const { placeView } = await import('./src/ui/panorama.js'), view = (await (await fetch('assets/ui/profiles.json')).json())[__game.ctx.map.id].view, g = __game; document.getElementById('ui').remove(); g.rig.setMode('free'); g.ctx.quality.maxDpr = 2; g.ctx.quality.scale = 1; g.resize(true);
    for (let i = 0; i < 4; i++) { g.simulate(1 / 60); placeView(g.ctx.camera, g.ctx.map, view, 0, w, h); g.render(1 / 60); } g.ctx.renderer.getContext().finish();
  }, [w, h]);
  const png = `${OUT}still-${id}-${tag}.png`, webp = png.replace('.png', '.webp'); await page.screenshot({ path: png, timeout: 280000 }); await page.close();
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', png, '-c:v', 'libwebp', '-quality', process.env.QUALITY ?? '66', '-compression_level', '6', webp]); if (!process.env.KEEP) unlinkSync(png); console.log(webp, `${Math.round(statSync(webp).size / 1024)} KB`);
}
await browser.close(); server.close();
