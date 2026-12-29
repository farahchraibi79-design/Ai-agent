/**
 * Course map in the manner of a piste plan: shaded relief baked from the real elevation model, turned so that the start is at the top,
 * the real polyline of the run, its gates, a scale and the north. Plus the elevation profile.
 */
import { el, svgEl } from './dom.js';
import { int, metres, dist } from './format.js';
import { reliefUrl, reliefArea, linePoints, lineHeading, profile } from './data.js';

export const PISTE_COLORS = { verte: '#2fa36b', bleue: '#2f7fd6', rouge: '#e4002b', noire: '#10161e' };
const images = new Map();
function image(id) {
  if (!images.has(id)) images.set(id, new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = reliefUrl(id); })); return images.get(id);
}
/** Catmull-Rom through the gates, or the raw points when they are already dense. */
function smooth(pts, dense) {
  if (dense || pts.length < 3) return pts; const out = []; for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[i], c = pts[i + 1], d = pts[Math.min(pts.length - 1, i + 2)]; for (let k = 0; k < 6; k++) { const t = k / 6, u = t * t, v = u * t; out.push([0, 1].map((q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * u + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * v))); }
  } out.push(pts[pts.length - 1]); return out;
}
export class CourseMap {
  constructor() { this.canvas = el('canvas', { role: 'img' }); this.root = el('div.cmap', null, this.canvas); this.ro = globalThis.ResizeObserver ? new ResizeObserver(() => this.draw(1)) : null; this.ro?.observe(this.root); this.job = 0; }
  dispose() { this.ro?.disconnect(); cancelAnimationFrame(this.raf); }
  async set(json, sel, calm) {
    const job = ++this.job; this.json = json; this.pts = linePoints(json, sel); this.course = json.courses.find((c) => c.id === sel.course) ?? null; this.line = smooth(this.pts, !this.course?.gates?.length); this.canvas.setAttribute('aria-label', `Tracé : ${this.course?.name ?? json.pistes.find((p) => p.id === sel.piste)?.name ?? ''}`);
    this.img = null; image(json.id).then((i) => { if (job === this.job) { this.img = i; this.draw(1); } }); cancelAnimationFrame(this.raf); if (calm) return this.draw(1);
    const t0 = performance.now(), step = (t) => { if (job !== this.job) return; const k = Math.min(1, (t - t0) / 700); this.draw(1 - (1 - k) ** 3); if (k < 1) this.raf = requestAnimationFrame(step); }; this.draw(0); this.raf = requestAnimationFrame(step);
  }
  draw(k) {
    const w = this.root.clientWidth, h = this.root.clientHeight; if (!w || !h || !this.pts?.length) return; const dpr = Math.min(3, devicePixelRatio || 1), cv = this.canvas; if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const g = cv.getContext('2d'), turn = Math.PI - lineHeading(this.pts), c = Math.cos(turn), s = Math.sin(turn), R = ([x, z]) => [x * c - z * s, x * s + z * c]; // fall line downwards
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (const p of this.line) { const [x, y] = R(p); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const padX = 46, padT = 34, padB = 38, z = Math.min((w - 2 * padX) / Math.max(60, x1 - x0), (h - padT - padB) / Math.max(60, y1 - y0)), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, P = (p) => { const [x, y] = R(p); return [w / 2 + (x - cx) * z, (h + padT - padB) / 2 + (y - cy) * z]; };
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#16293b'; g.fillRect(0, 0, w, h);
    const A = reliefArea(this.json.id); if (this.img && A) { g.save(); const o = P(A); g.translate(o[0], o[1]); g.rotate(turn); g.imageSmoothingQuality = 'high'; g.drawImage(this.img, 0, 0, A[2] * z, A[3] * z); g.restore(); }
    const stroke = (pts, color, lw, upto = 1) => { g.beginPath(); const m = Math.max(1, (pts.length - 1) * upto); for (let i = 0; i <= Math.floor(m); i++) { const [x, y] = P(pts[i]); i ? g.lineTo(x, y) : g.moveTo(x, y); } g.strokeStyle = color; g.lineWidth = lw; g.lineJoin = g.lineCap = 'round'; g.stroke(); };
    const own = this.course?.piste; for (const p of this.json.pistes) if (!(this.pts.length && !this.course && p.points.length === this.pts.length && p.points[0][0] === this.pts[0][0])) { stroke(p.points, 'rgba(244,248,251,.5)', p.id === own ? 0 : 3.6); if (p.id !== own) stroke(p.points, PISTE_COLORS[p.level] ?? '#2f7fd6', 1.8); }
    stroke(this.line, 'rgba(10,20,32,.55)', 8, k); stroke(this.line, '#ffffff', 3.4, k);
    if (this.course?.gates?.length) { const G = this.course.gates, m = Math.floor(G.length * k), r = Math.min(3.6, Math.max(2, (z * 14))); for (let i = 0; i < m; i++) { const [x, y] = P([G[i].x, G[i].z]); g.beginPath(); g.arc(x, y, r + 1.2, 0, 7); g.fillStyle = '#fff'; g.fill(); g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = G[i].color === 'bleu' ? '#1663c7' : '#e4002b'; g.fill(); } }
    const a = P(this.pts[0]), b = P(this.pts[this.pts.length - 1]); this.tag(g, a, 'Départ', -1, w); if (k > 0.96) this.tag(g, b, 'Arrivée', 1, w);
    // scale and north
    const want = (w * 0.24) / z, unit = [50, 100, 200, 250, 500, 1000, 2000].reduce((p, q) => (q <= want ? q : p), 50), L = unit * z; g.fillStyle = 'rgba(244,248,251,.95)'; g.fillRect(12, h - 14, L, 2); g.fillRect(12, h - 18, 1.5, 6); g.fillRect(12 + L - 1.5, h - 18, 1.5, 6); g.font = '600 12px Archivo, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.fillText(dist(unit), 12, h - 22);
    g.save(); g.translate(w - 22, h - 24); g.rotate(turn); g.beginPath(); g.moveTo(0, -11); g.lineTo(5, 7); g.lineTo(0, 3.500); g.lineTo(-5, 7); g.closePath(); g.fill(); g.restore(); { const nx = w - 22 + Math.sin(turn) * 17, ny = h - 24 - Math.cos(turn) * 17; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('N', Math.min(w - 8, nx), Math.min(h - 7, ny)); }
  }
  tag(g, [x, y], label, side, w) {
    g.font = '650 13px Archivo, sans-serif'; const tw = g.measureText(label).width + 12, left = Math.min(w - tw - 6, Math.max(6, x - tw / 2)), top = side < 0 ? y - 28 : y + 9; g.fillStyle = side < 0 ? '#f4f8fb' : '#e4002b'; g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill(); g.fillRect(left, top, tw, 19); g.fillStyle = side < 0 ? '#0d1b2a' : '#fff'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(label, left + 6, top + 10);
  }
}

/** Elevation profile as a filled line, with both elevations. Returns { root, info } ; info = null when the relief is not known yet. */
export function elevation(json, sel, map) {
  const p = profile(json, sel, map); if (!p?.h) return { root: el('div.elev.none'), info: p }; const W = 300, H = 70, n = p.h.length, lo = Math.min(...p.h), hi = Math.max(...p.h), y = (v) => 6 + (1 - (v - lo) / Math.max(1, hi - lo)) * (H - 12); let d = ''; p.h.forEach((v, i) => { d += `${i ? 'L' : 'M'}${((i / (n - 1)) * W).toFixed(1)} ${y(v).toFixed(1)}`; });
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', role: 'img', 'aria-label': `Profil : départ à ${int(p.top)} mètres, arrivée à ${int(p.bottom)} mètres` }, svgEl('path', { d: `${d}L${W} ${H}L0 ${H}Z`, class: 'area' }), svgEl('path', { d, class: 'line', 'vector-effect': 'non-scaling-stroke' }));
  return { root: el('div.elev', null, svg, el('span.a', null, metres(p.top)), el('span.b', null, metres(p.bottom))), info: p };
}
