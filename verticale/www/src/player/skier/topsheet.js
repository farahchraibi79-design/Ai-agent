/** Ski graphics drawn at run time: our own artwork, coloured by the outfit. Canvas columns follow the ski UV: 0..0.5 top, 0.5..0.75 side walls, 0.75..1 base. */
import * as THREE from 'three';
import { rng } from '../../core/math.js';

const W = 256, H = 2048, TOP = 128;
const shade = (c, k) => `#${new THREE.Color(c).multiplyScalar(k).getHexString()}`;
const DESIGNS = {
  /** Contour lines of a ridge between two flat fields. */
  arete(g, [a, b, c]) {
    g.fillStyle = a; g.fillRect(0, 0, TOP, H); const r = rng(7); g.fillStyle = b; g.beginPath(); g.moveTo(0, 410); for (let i = 0; i <= 12; i++) g.lineTo((i / 12) * TOP, 410 - 200 * Math.sin((i / 12) * 2.6) * (0.75 + 0.35 * r()) - i * 9); g.lineTo(TOP, 540); g.lineTo(0, 470); g.fill();
    g.strokeStyle = c; for (let k = 0; k < 9; k++) { g.lineWidth = 1 + (k % 3 === 0 ? 1 : 0); g.beginPath(); for (let i = 0; i <= 24; i++) { const x = (i / 24) * TOP, y = 430 + k * 17 + 24 * Math.sin(i * 0.45 + k * 0.32) - i * 5; i ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); }
    g.fillStyle = c; g.fillRect(0, 1520, TOP, 46); g.fillStyle = b; g.fillRect(0, 1574, TOP, 8);
  },
  /** Racing chevrons: the colour of the suit from tip to tail, white only as lines. */
  course(g, [a, b, c]) {
    g.fillStyle = a; g.fillRect(0, 0, TOP, H); g.fillStyle = b; g.fillRect(0, 0, TOP, 230); for (let k = 0; k < 4; k++) { g.beginPath(); g.moveTo(0, 300 + k * 90); g.lineTo(TOP / 2, 250 + k * 90); g.lineTo(TOP, 300 + k * 90); g.lineTo(TOP, 345 + k * 90 - k * 8); g.lineTo(TOP / 2, 295 + k * 90 - k * 8); g.lineTo(0, 345 + k * 90 - k * 8); g.fill(); }
    g.fillStyle = c; g.fillRect(0, 236, TOP, 9); g.fillRect(0, 1556, TOP, 9); g.fillRect(0, 1812, TOP, 9); g.fillStyle = b; g.fillRect(0, 1821, TOP, H - 1821);
  },
  bandes(g, [a, b, c]) {
    g.fillStyle = a; g.fillRect(0, 0, TOP, H); g.save(); g.beginPath(); g.rect(0, 0, TOP, H); g.clip(); g.translate(TOP / 2, 620); g.rotate(-0.42); for (const [y, h, k] of [[-300, 120, b], [-160, 34, c], [-110, 12, b], [240, 60, b], [312, 16, c]]) { g.fillStyle = k; g.fillRect(-200, y, 400, h); } g.restore(); g.fillStyle = b; g.fillRect(0, 1700, TOP, 90); g.fillStyle = c; g.fillRect(0, 1798, TOP, 10);
  },
  crevasse(g, [a, b, c]) {
    g.fillStyle = a; g.fillRect(0, 0, TOP, H); const r = rng(19); for (let k = 0; k < 26; k++) { const y = 120 + k * 36 + r() * 20, h = 6 + r() * 26 * (k < 14 ? 1 : 0.4); g.fillStyle = k % 4 === 3 ? c : b; g.globalAlpha = 0.55 + 0.45 * r(); g.beginPath(); g.moveTo(0, y + r() * 26); g.quadraticCurveTo(TOP * 0.45, y - 24 - r() * 20, TOP, y + r() * 18); g.quadraticCurveTo(TOP * 0.5, y - 24 + h * 1.6, 0, y + h + r() * 12); g.fill(); } g.globalAlpha = 1; g.fillStyle = c; g.fillRect(0, 1640, TOP, 180);
  },
  foret(g, [a, b, c]) {
    g.fillStyle = a; g.fillRect(0, 0, TOP, H); g.fillStyle = c; g.beginPath(); g.arc(TOP * 0.62, 330, 34, 0, 7); g.fill(); const r = rng(4); for (let row = 0; row < 4; row++) { g.fillStyle = row % 2 ? b : shade(b, 0.55); for (let i = 0; i < 9; i++) { const x = r() * TOP, h = 60 + r() * 70 + row * 16, y = 520 + row * 90; g.beginPath(); g.moveTo(x, y - h); g.lineTo(x + h * 0.17, y); g.lineTo(x - h * 0.17, y); g.fill(); } } g.fillStyle = b; g.fillRect(0, 1600, TOP, 22); g.fillRect(0, 1636, TOP, 6);
  },
  /** Bare wood grain under a clear lacquer. */
  grain(g, [a, b, c]) {
    g.fillStyle = c; g.fillRect(0, 0, TOP, H); const r = rng(31); for (let i = 0; i < 90; i++) { g.strokeStyle = r() < 0.5 ? shade(c, 0.72) : shade(c, 1.22); g.globalAlpha = 0.25 + 0.4 * r(); g.lineWidth = 0.6 + r() * 1.8; const x = r() * TOP, w = r() * 6, p = r() * 6; g.beginPath(); for (let y = 0; y <= H; y += 64) { const X = x + Math.sin(y * 0.004 + p) * w; y ? g.lineTo(X, y) : g.moveTo(X, y); } g.stroke(); }
    g.globalAlpha = 1; g.fillStyle = a; g.fillRect(0, 0, TOP, 330); g.fillStyle = b; g.fillRect(0, 330, TOP, 18); g.fillRect(0, 1720, TOP, H);
  },
};
const dim = (c) => { const k = new THREE.Color(c); return k.r * 0.3 + k.g * 0.59 + k.b * 0.11; };
/** design: { design, colors: [3] }. small: half the size, for skiers seen from further away. Returns a CanvasTexture. */
export function topsheet({ design = 'arete', colors }, small = false) {
  const k = small ? 0.5 : 1, cv = document.createElement('canvas'); cv.width = W * k; cv.height = H * k; const g = cv.getContext('2d', { willReadFrequently: true }), [a, b, c] = colors; g.scale(k, k); g.fillStyle = '#101114'; g.fillRect(0, 0, W, H); (DESIGNS[design] ?? DESIGNS.arete)(g, colors);
  // interface plate under the boot: dark on every ski, so that it never melts into the snow under the bindings
  const ink = [a, b, c].reduce((p, q) => (dim(q) < dim(p) ? q : p)), plate = dim(ink) < 0.06 ? ink : '#17191d'; g.fillStyle = plate; g.beginPath(); g.moveTo(0, 838); g.lineTo(TOP / 2, 800); g.lineTo(TOP, 838); g.lineTo(TOP, 1420); g.lineTo(TOP / 2, 1458); g.lineTo(0, 1420); g.fill();
  g.fillStyle = 'rgba(255,255,255,.10)'; for (const y of [862, 872, 1386, 1396]) g.fillRect(14, y, TOP - 28, 3); g.fillStyle = dim(a) > 0.03 ? a : b; g.fillRect(12, 890, 5, 480); g.fillRect(TOP - 17, 890, 5, 480);
  // word marks between binding and tail, and on the shovel, read from the tail as on real skis
  const mark = (y, px, i) => { const d = g.getImageData((TOP / 2) * k | 0, y * k | 0, 1, 1).data; g.save(); g.translate(TOP / 2, y); g.rotate(-Math.PI / 2); g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `700 ${px}px Archivo, "Helvetica Neue", Arial, sans-serif`; g.fillStyle = d[0] * 0.3 + d[1] * 0.6 + d[2] * 0.1 > 120 ? '#15171b' : '#f1f1ee'; g.fillText('VERTICALE', 0, i); g.restore(); };
  mark(1690, 50, 3); mark(560, 40, 3);
  g.fillStyle = 'rgba(10,12,16,.72)'; g.fillRect(0, 0, 6, H); g.fillRect(TOP - 6, 0, 6, H);      // a dark rim: the outline of the ski against the snow
  // side walls, then the base: black sintered plastic with a light wax sheen and a coloured tip
  g.fillStyle = '#15161a'; g.fillRect(TOP, 0, 64, H); g.fillStyle = b; g.fillRect(TOP + 34, 0, 6, H); g.fillStyle = '#0c0d0f'; g.fillRect(192, 0, 64, H); g.fillStyle = b; g.fillRect(200, 60, 48, 250); g.fillRect(200, 1700, 48, 200);
  const t = new THREE.CanvasTexture(cv); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
/** Race bib: number, our own title band and a rule, on a transparent ground (the paper colour comes from the material). */
export function bibTexture(n, [paper, ink]) {
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 256; const g = cv.getContext('2d'), F = 'Archivo, "Helvetica Neue", Arial, sans-serif'; g.clearRect(0, 0, 256, 256); g.fillStyle = ink; g.fillRect(-2, 22, 260, 40); g.fillRect(-2, 222, 260, 8); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = paper; g.font = `700 27px ${F}`; g.fillText('VERTICALE', 128, 43); g.fillStyle = ink; g.font = `800 158px ${F}`; g.fillText(String(n), 128, 148);
  const t = new THREE.CanvasTexture(cv); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
