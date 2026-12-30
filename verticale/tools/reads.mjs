// What the picture costs per pixel: fragments shaded (overdraw included) and texture reads really made, by system. The post chain is not in it.
//   node tools/reads.mjs ["map=chamonix&course=gs1&t=6&q=high" ...] [w=844 h=390 with --size=844x390]
// --type=sampler2DArray counts only the reads of that kind of texture (sampler2D, sampler2DArray, sampler2DShadow, usampler2D ...).
// Every fragment shader of the scene is rewritten to count its reads and to write the count instead of a colour; the counts are added up in the picture.
import { createRequire } from 'node:module';
import { serve } from './serve.mjs';
let pw; try { pw = createRequire(import.meta.url)('playwright'); } catch { pw = createRequire('/opt/node22/lib/node_modules/')('playwright'); }
const list = process.argv.slice(2).filter((a) => !a.startsWith('--')), [W, H] = (process.argv.find((a) => a.startsWith('--size='))?.slice(7) ?? '844x390').split('x').map(Number); if (!list.length) list.push('map=chamonix&course=gs1&t=6&q=high');

const only = process.argv.find((a) => a.startsWith('--type='))?.slice(7) ?? null;
function spy(only) {
  const G = WebGL2RenderingContext.prototype, type = new WeakMap(), F = {}; for (const n of ['createShader', 'shaderSource', 'drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'clearColor', 'getExtension']) F[n] = G[n];
  const S = [['sampler2D', 'vec2', 'vec4'], ['sampler2DArray', 'vec3', 'vec4'], ['samplerCube', 'vec3', 'vec4'], ['sampler3D', 'vec3', 'vec4'], ['sampler2DShadow', 'vec3', 'float'], ['sampler2DArrayShadow', 'vec4', 'float'], ['usampler2D', 'vec2', 'uvec4']], f = [];
  for (const [s, p, r] of S) { const fn = (name, args, call) => f.push(`${r} pc_${name}( highp ${s} t, highp ${p} p${args} ) { ${!only || only === s ? 'pc_n += 1.0;' : ''} return ${name}( t, p${call} ); }`); fn('texture', '', ''); if (!s.endsWith('Shadow')) { fn('texture', ', float b', ', b'); fn('textureLod', ', float l', ', l'); const d = p === 'vec3' && s !== 'sampler2DArray' ? 'vec3' : 'vec2'; fn('textureGrad', `, ${d} x, ${d} y`, ', x, y'); } else if (s === 'sampler2DShadow') fn('textureLod', ', float l', ', l'); }
  for (const [s, p, r] of [['sampler2D', 'ivec2', 'vec4'], ['usampler2D', 'ivec2', 'uvec4'], ['sampler2DArray', 'ivec3', 'vec4']]) f.push(`${r} pc_texelFetch( highp ${s} t, ${p} p, int l ) { ${!only || only === s ? 'pc_n += 1.0;' : ''} return texelFetch( t, p, l ); }`);
  const head = `\nhighp float pc_n = 0.0;\n${f.join('\n')}\n${['texture', 'textureLod', 'textureGrad', 'texelFetch'].map((n) => `#define ${n} pc_${n}`).join('\n')}\n`;
  G.createShader = function (t) { const s = F.createShader.call(this, t); type.set(s, t); return s; };
  G.shaderSource = function (s, t) { if (type.get(s) === 0x8b30 && /out highp vec4 pc_fragColor/.test(t)) { const all = [...t.matchAll(/precision \w+ \w+;[^\n]*\n/g)], at = all.at(-1); t = t.slice(0, at.index + at[0].length) + head + t.slice(at.index + at[0].length).replace(/void\s+main\s*\(\s*(void)?\s*\)/, 'void pc_main()') + '\nvoid main() { pc_main(); pc_fragColor = vec4( pc_n, 1.0, 0.0, pc_fragColor.a ); }\n'; } return F.shaderSource.call(this, s, t); };
  const Q = (globalThis.__reads = { on: false, only: null, who: null }), wrap = (gl, run) => { if (!Q.on) return run(); const b = gl.isEnabled(gl.BLEND), p = [gl.BLEND_SRC_RGB, gl.BLEND_DST_RGB, gl.BLEND_SRC_ALPHA, gl.BLEND_DST_ALPHA].map((k) => gl.getParameter(k)), m = gl.getParameter(gl.COLOR_WRITEMASK); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); if (Q.only && Q.who !== Q.only) gl.colorMask(false, false, false, false); run(); gl.colorMask(...m); gl.blendFuncSeparate(...p); if (!b) gl.disable(gl.BLEND); };
  for (const n of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) G[n] = function (...a) { wrap(this, () => F[n].apply(this, a)); };
  G.clearColor = function (...a) { return Q.on ? F.clearColor.call(this, 0, 0, 0, 0) : F.clearColor.apply(this, a); };
  G.getExtension = function (n) { const e = F.getExtension.call(this, n), gl = this; if (n === 'WEBGL_multi_draw' && e && !e.spied) { e.spied = 1; const P = Object.getPrototypeOf(e), g = P.multiDrawElementsWEBGL; P.multiDrawElementsWEBGL = function (...a) { wrap(gl, () => g.apply(this, a)); }; } return e; };
}
const { server, url } = await serve(), browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const q of list) {
  const page = await browser.newPage({ viewport: { width: W, height: H } }); page.on('pageerror', (e) => console.log('PAGEERROR', e.message)); page.on('console', (m) => { if (/ERROR: 0:|not compiled/.test(m.text())) console.log(m.text().slice(0, 600)); }); await page.addInitScript(spy, only); await page.goto(`${url}?shot=1&frames=2&${q}`); await page.waitForFunction(() => window.__READY === true, null, { timeout: 300000, polling: 250 });
  const rows = await page.evaluate(() => {
    const g = globalThis.__game, { ctx } = g, R = ctx.renderer, post = ctx.post, Q = globalThis.__reads, roots = [['terrain', ctx.terrain.group], ['kickers', ctx.terrain.kickers?.group], ['forest', ctx.vegetation.group], ['rocks', ctx.rocks.group], ['props', ctx.props.group], ['skier', g.skier.root], ['sky', ctx.sky.group]], owner = (o) => { for (let p = o; p; p = p.parent) for (const [n, r] of roots) if (r && p === r) return n; return 'other'; };
    const f = R.renderBufferDirect, seen = new Set(); R.renderBufferDirect = function (cam, scene, geo, mat, obj, grp) { const pic = cam === ctx.camera && R.getRenderTarget() === post.rt; Q.on = pic; if (pic) seen.add((Q.who = owner(obj))); f.call(this, cam, scene, geo, mat, obj, grp); Q.on = false; };
    const cc = R.setRenderTarget; R.setRenderTarget = function (t, ...a) { cc.call(this, t, ...a); if (t === post.rt) { const gl = R.getContext(); Q.on = true; gl.clearColor(0, 0, 0, 0); Q.on = false; } };
    const { width: w, height: h } = post.rt, px = new Uint16Array(w * h * 4), half = (v) => { const e = (v >> 10) & 31, m = v & 1023; return e ? 2 ** (e - 15) * (1 + m / 1024) : m / 2 ** 24; }, out = []; R.setClearColor(0, 0); ctx.scene.background = null;
    const one = (who) => { Q.only = who; g.render(0); R.readRenderTargetPixels(post.rt, 0, 0, w, h, px); let n = 0, k = 0; const l = []; for (let i = 0; i < px.length; i += 4) { const a = half(px[i]); n += a; k += half(px[i + 1]); l.push(a); } l.sort((a, b) => a - b); return [n / (w * h), k / (w * h), l[Math.floor(l.length * 0.95)]]; };
    const total = one(null); for (const who of seen) out.push([who, ...one(who)]); out.sort((a, b) => b[1] - a[1]); out.push(['TOTAL', ...total]); return out;
  });
  console.log(`${q}\n            fragments/px  reads/fragment  reads/px   95% of the pixels below`); for (const [n, r, k, p] of rows) console.log(`${n.padEnd(12)}${k.toFixed(2).padStart(12)}${(r / Math.max(k, 1e-6)).toFixed(1).padStart(16)}${r.toFixed(1).padStart(10)}${p.toFixed(0).padStart(12)}`); await page.close();
}
await browser.close(); server.close(); process.exit();
