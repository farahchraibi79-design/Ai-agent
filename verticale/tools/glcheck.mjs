// Looks for WebGL mistakes that some drivers forgive and WebKit does not: errors after a draw, and samplers of different types left on the same texture unit
// (an unset sampler reads unit 0). Names the program and the uniforms.   node tools/glcheck.mjs ["map=zermatt&course=gs1&t=3&q=high" ...]
import { createRequire } from 'node:module';
import { serve } from './serve.mjs';
let pw; try { pw = createRequire(import.meta.url)('playwright'); } catch { pw = createRequire('/opt/node22/lib/node_modules/')('playwright'); }
const list = process.argv.slice(2); if (!list.length) list.push('map=chamonix&course=gs1&t=3&q=high', 'map=chamonix&mode=avalanche&t=6&q=low', 'map=zermatt&course=sl1&t=3&time=night&q=high', 'map=kitzbuhel&mode=duel&course=gs1&t=3&weather=snow&q=medium', 'map=zermatt&mode=park&course=park1&t=4&time=morning&q=high');

function spy() {
  const G = WebGL2RenderingContext.prototype, S = { 0x8b5e: '2D', 0x8b5f: '3D', 0x8b60: 'cube', 0x8b62: '2DShadow', 0x8dc1: '2DArray', 0x8dc4: '2DArrayShadow', 0x8dc5: 'cubeShadow', 0x8dca: 'int2D', 0x8dcf: 'int2DArray', 0x8dd2: 'uint2D', 0x8dd7: 'uint2DArray' }, info = new WeakMap(), said = new Set(), out = (globalThis.__glcheck = []); let cur = null, unitsMax = 0;
  const use = G.useProgram; G.useProgram = function (p) { cur = p; return use.call(this, p); };
  const name = (gl, p) => { const f = gl.getAttachedShaders(p).find((s) => gl.getShaderParameter(s, gl.SHADER_TYPE) === gl.FRAGMENT_SHADER), t = f ? gl.getShaderSource(f) : ''; return `${/#define SHADER_NAME (.*)/.exec(t)?.[1] ?? '?'} ${/#define SHADER_TYPE (.*)/.exec(t)?.[1] ?? ''}`; };
  const check = (gl, how) => {
    const p = cur; if (!p) return; let u = info.get(p); if (!u) { u = []; for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const a = gl.getActiveUniform(p, i); if (S[a.type]) for (let k = 0; k < a.size; k++) { const nm = a.name.replace('[0]', `[${k}]`); u.push([nm, S[a.type], gl.getUniformLocation(p, nm)]); } } info.set(p, u); if (u.length > unitsMax) { unitsMax = u.length; globalThis.__glmax = `${u.length} samplers in ${name(gl, p)}: ${u.map((q) => q[0]).join(' ')}`; } }
    const units = new Map(), by = {}; for (const [nm, type, loc] of u) { const k = gl.getUniform(p, loc); (by[k] ??= []).push(`${nm} (${type})`); if (units.has(k) && units.get(k) !== type) { const m = `${name(gl, p)} ${how}: unit ${k} is used by ${by[k].join(', ')}`; if (!said.has(m)) { said.add(m); out.push(m); } } else units.set(k, type); }
    const e = gl.getError(); if (e) { const m = `${name(gl, p)} ${how}: GL error 0x${e.toString(16)}`; if (!said.has(m)) { said.add(m); out.push(m); } }
  };
  for (const n of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) { const f = G[n]; G[n] = function (...a) { f.apply(this, a); check(this, n); }; }
  const ext = G.getExtension; G.getExtension = function (n) { const e = ext.call(this, n), gl = this; if (n === 'WEBGL_multi_draw' && e && !e.spied) { e.spied = 1; const P = Object.getPrototypeOf(e), f = P.multiDrawElementsWEBGL; P.multiDrawElementsWEBGL = function (...a) { f.apply(this, a); check(gl, 'multiDraw'); }; } return e; };
}
const { server, url } = await serve(), browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }); let bad = 0;
for (const q of list) {
  const page = await browser.newPage({ viewport: { width: 480, height: 270 } }); page.on('pageerror', (e) => { bad++; console.log('PAGEERROR', e.message); }); page.on('console', (m) => { if (/GL_INVALID|shader|program/i.test(m.text()) && m.type() !== 'info') console.log(' ', m.text().slice(0, 300)); }); await page.addInitScript(spy);
  try { await page.goto(`${url}?shot=1&frames=2&${q}`); await page.waitForFunction(() => window.__READY === true, null, { timeout: 240000, polling: 250 }); } catch (e) { bad++; console.log('FAILED', q, e.message.slice(0, 200)); }
  const [r, max] = await page.evaluate(() => [globalThis.__glcheck, globalThis.__glmax]); console.log(`${r.length ? 'BAD' : 'ok '} ${q}   ${max}`); for (const x of r) { bad++; console.log(`   ${x}`); } await page.close();
}
await browser.close(); server.close(); process.exit(bad ? 1 : 0);
