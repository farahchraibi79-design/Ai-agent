/** Medal discs: flat two-tone metal with the V of the wordmark. */
import { svgEl } from './dom.js';
import { MARK } from './wordmark.js';
const C = { gold: ['#f0c14b', '#c8922a', '#6e4a08'], silver: ['#d9e1e7', '#9fadb8', '#42505c'], bronze: ['#d9925a', '#a8642f', '#4e2a0e'], none: ['transparent', 'rgba(244,248,251,.34)', 'rgba(244,248,251,.34)'] };
export const MEDAL_NAME = { gold: 'Médaille d’or', silver: 'Médaille d’argent', bronze: 'Médaille de bronze', none: 'Pas encore de médaille' };
export function medal(kind, size = 28) {
  const [a, b, c] = C[kind ?? 'none'], empty = !kind; const s = svgEl('svg', { viewBox: '0 0 48 48', width: size, height: size, class: `medal ${kind ?? 'none'}`, role: 'img', 'aria-label': MEDAL_NAME[kind ?? 'none'] });
  s.append(svgEl('circle', { cx: 24, cy: 24, r: 21.5, fill: a, stroke: b, 'stroke-width': empty ? 2 : 3, ...(empty ? { 'stroke-dasharray': '4 5' } : {}) })); if (!empty) s.append(svgEl('path', { d: 'M8.500 33A18 18 0 0 1 33 8.500L38 13.500A18 18 0 0 0 13.500 38Z', fill: '#fff', opacity: 0.22 }), svgEl('path', { d: MARK.v, transform: 'translate(12.200 34.800) scale(.0272 .031)', fill: c }), svgEl('path', { d: MARK.panel, transform: 'translate(12.200 34.800) scale(.0272 .031)', fill: '#fff', opacity: 0.85 }));
  return s;
}
