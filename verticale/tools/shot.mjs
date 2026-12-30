// Deterministic screenshots of the real game (headless Chromium, software WebGL).
// node tools/shot.mjs out.png "map=chamonix&course=gs1&t=6" [width=1280] [height=720] [dpr=1] [timeout s=110]
// Query parameters understood by the game are listed in docs/ARCHITECTURE.md ("Debug URL").
import { createRequire } from 'node:module';
import { serve } from './serve.mjs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = createRequire('/opt/node22/lib/node_modules/')('playwright'); }

const [out = 'shot.png', query = '', width = 1280, height = 720, dpr = 1, timeout = 110] = process.argv.slice(2);
const { server, url } = await serve();
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: +width, height: +height }, deviceScaleFactor: +dpr });
let errors = 0;
page.on('console', (m) => { if (m.text().includes('GPU stall')) return; if (m.type() === 'error' || m.type() === 'warning' || m.text().startsWith('[')) { console.log(m.type(), m.text().slice(0, 1500)); if (m.type() === 'error') errors++; } });
page.on('pageerror', (e) => { errors++; console.log('PAGEERROR', e.stack?.slice(0, 1500)); });
const t0 = Date.now();
try {
  await page.goto(`${url}?shot=1&${query}`);
  await page.waitForFunction(() => window.__READY === true, null, { timeout: timeout * 1000, polling: 250 });
  await page.screenshot({ path: out, timeout: timeout * 1000 });
  const info = await page.evaluate(() => window.__INFO ?? null);
  console.log(`ok ${out} ${((Date.now() - t0) / 1000).toFixed(1)}s`, JSON.stringify(info));
} catch (e) { errors++; console.log('FAILED', e.message.slice(0, 400)); }
await browser.close(); server.close(); process.exit(errors ? 1 : 0);
