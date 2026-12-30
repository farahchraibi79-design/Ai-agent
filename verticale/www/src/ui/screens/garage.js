/** Equipment: skis and outfits, tried on the live skier. */
import { el, icon, clear, flag, svgEl, reveal } from '../dom.js';
import { header, button, seg, bar } from '../parts.js';
import { career, catalog, loadOutfits, lockText } from '../data.js';
import { storage } from '../../core/storage.js';
import { metres } from '../format.js';

const STATS = { vitesse: 'Vitesse', accroche: 'Accroche', maniabilite: 'Maniabilité', poudre: 'Poudreuse', sauts: 'Sauts' };
const TOPS = { allmountain: ['#e9eef2', '#1d4e7a'], geant: ['#e4002b', '#f4f8fb'], slalom: ['#1663c7', '#f4f8fb'], freestyle: ['#f0b81e', '#10161e'], freeride: ['#2b8a76', '#f1e9d8'], descente: ['#10161e', '#e4002b'] };
/** Top view of a pair of skis: real length, waist and sidecut of the set, widths x1.5 so that the shape reads at this size. */
export function skiDrawing(s, colors) {
  const k = 100 / 218, L = s.length * k, cut = ((s.length / 100) ** 2 / (8 * s.radius)) * 1000, W = 0.5 * 1.5 * (k / 10), w = s.waist * W, tip = (s.waist + cut * 1.9) * W, tail = (s.waist + cut * 1.35) * W, [a, b] = colors ?? TOPS[s.id] ?? TOPS.allmountain, twin = s.id === 'freestyle' || s.id === 'freeride', y = 100 - L, n = (v) => v.toFixed(2);
  const end = twin ? `C${n(tail)} ${n(100 - tail)} ${n(tail * 0.6)} 100 0 100C${n(-tail * 0.6)} 100 ${n(-tail)} ${n(100 - tail)} ${n(-tail)} ${n(100 - tail * 2)}` : `L${n(tail)} 99.2Q0 100.6 ${n(-tail)} 99.2`, low = 100 - (twin ? tail * 2 : 4);
  const shape = `M0 ${n(y)}C${n(tip * 0.62)} ${n(y)} ${n(tip)} ${n(y + tip * 1.5)} ${n(tip)} ${n(y + tip * 3)}C${n(w)} ${n(y + L * 0.36)} ${n(w)} ${n(y + L * 0.62)} ${n(tail)} ${n(low)}${end}L${n(-tail)} ${n(low)}C${n(-w)} ${n(y + L * 0.62)} ${n(-w)} ${n(y + L * 0.36)} ${n(-tip)} ${n(y + tip * 3)}C${n(-tip)} ${n(y + tip * 1.5)} ${n(-tip * 0.62)} ${n(y)} 0 ${n(y)}Z`, m = y + L * 0.53, one = (x, side) => svgEl('g', { transform: `translate(${x} 0)` }, svgEl('clipPath', { id: `k${s.id}${side}` }, svgEl('path', { d: shape })), svgEl('path', { d: shape, fill: a }),
    svgEl('g', { 'clip-path': `url(#k${s.id}${side})` }, svgEl('path', { d: `M-9 ${n(y + L * 0.19)}L9 ${n(y + L * 0.07)}V${n(y + L * 0.17)}L-9 ${n(y + L * 0.29)}ZM-9 ${n(y + L * 0.32)}L9 ${n(y + L * 0.2)}V${n(y + L * 0.215)}L-9 ${n(y + L * 0.335)}ZM-9 ${n(y + L * 0.8)}L9 ${n(y + L * 0.74)}V${n(y + L * 0.86)}L-9 ${n(y + L * 0.92)}Z`, fill: b })),
    svgEl('path', { d: `M${n(-w * 0.8)} ${n(m - 8)}h${n(w * 1.6)}v5.500h${n(-w * 1.6)}zM${n(-w * 0.8)} ${n(m + 3)}h${n(w * 1.6)}v7h${n(-w * 1.6)}z`, fill: '#1b2733', stroke: 'rgba(244,248,251,.5)', 'stroke-width': 0.4 }), svgEl('path', { d: shape, fill: 'none', stroke: 'rgba(244,248,251,.4)', 'stroke-width': 0.4 }));
  return svgEl('svg', { viewBox: '0 -1 40 102', class: 'pair', 'aria-hidden': 'true' }, one(13.5, 'l'), one(26.5, 'r'));
}
/** Small figure wearing the outfit's real colours. */
function figure(o) {
  const hex = (v, d) => (typeof v === 'number' ? `#${v.toString(16).padStart(6, '0')}` : typeof v === 'string' ? v : d), sw = o.swatch ?? [], J = hex(o.cloth?.[0], hex(sw[0], '#c8102e')), Y = hex(o.cloth?.[1], J), S = hex(o.cloth?.[2], J), P = hex(o.pants?.[0], hex(sw[1], '#1b2130')), H = hex(o.helmet?.[0], hex(sw[2], '#f4f8fb')), L = hex(o.lens?.[0], '#2f8fd6'), B = hex(o.boots?.[0], '#dfe3e4'), G = hex(o.gloves?.[0], '#16181d'), p = (d, fill) => svgEl('path', { d, fill });
  return svgEl('svg', { viewBox: '0 0 48 76', class: 'fig', 'aria-hidden': 'true' }, p('M16.500 40h15l1.200 28h-6.200L24 50l-2.500 18h-6.200z', P), p('M14.800 66h7l.5 6.500h-8.500zM26.200 66h7l1 6.500h-8.500z', B), p('M14.500 19.500L9 24 5.500 41l5 1.300L16 29zM33.500 19.500L39 24l3.500 17-5 1.300L32 29z', S), p('M5.300 40.500l5.500 1.500-.8 4-5.800-1.500zM42.700 40.500L37.200 42l.8 4 5.800-1.500z', G), p('M14.500 19.500Q24 15.500 33.500 19.500L33 43Q24 45.500 15 43z', J), p('M14.500 19.500Q24 15.500 33.500 19.500L33.300 27Q24 30 14.700 27z', Y), p('M24 2.500c5.200 0 8 3.800 8 8.200 0 4.300-3 6.800-8 6.800s-8-2.500-8-6.800c0-4.400 2.800-8.200 8-8.200z', H), p('M16.800 9.200Q24 7 31.200 9.200L30.500 13.500Q24 15.200 17.500 13.500z', L), svgEl('path', { d: 'M24 20v23', stroke: 'rgba(0,0,0,.35)', 'stroke-width': 0.8 }));
}
/** What he races in (player/skier.js, `picked`): the first outfit stands for « automatic », saved as null; any other one is worn everywhere. */
export const pickOutfit = (i) => storage.set('outfit', i || null), raceNote = (o) => (!o?.index ? 'En course, la combinaison assortie la remplace.' : o.suit === 'race' ? 'Portée partout, même en descente libre.' : 'Portée partout, même en course.');
export function garage(ui) {
  let tab = 'skis', outfits = [], cur = ui.sel.skis, fit = storage.get('outfit', 0) ?? 0; const strip = el('div.strip', { role: 'radiogroup' }), detail = el('div.detail'), tabs = seg('Matériel', [{ id: 'skis', name: 'Skis' }, { id: 'outfits', name: 'Tenues' }], tab, (v) => { tab = v; render(true); }), view = el('div.view', { 'aria-hidden': 'true' });
  const root = el('section', null, view, el('div.scrim'), header(ui, 'Matériel', tabs), el('div.sheet', null, strip, detail));
  const wear = (i) => { try { ui.game.skier?.setOutfit?.(i); } catch (e) { console.error(e); } }, ride = (id) => { try { ui.game.skier?.setSkis?.(catalog.find(catalog.SKI_SETS, id)?.ski ?? id); } catch (e) { console.error(e); } };
  function render(scroll) {
    clear(strip); clear(detail); strip.setAttribute('aria-label', tab === 'skis' ? 'Skis' : 'Tenues');
    if (tab === 'skis') {
      for (const s of catalog.SKI_SETS) { const lock = !career.isUnlocked('skis', s.id), on = s.id === cur; strip.append(el(`button.item.ski${on ? '.on' : ''}${lock ? '.locked' : ''}`, { role: 'radio', 'aria-checked': String(on), 'data-first': on ? '' : null, onclick: () => { cur = s.id; ride(cur); if (!lock) ui.select({ skis: s.id }); render(); strip.querySelector('.on')?.focus({ preventScroll: true }); } }, skiDrawing(s, outfits[fit]?.ski?.colors), el('span', null, s.name), lock ? el('small', null, icon('lock'), `Niv. ${s.unlock.level}`) : null)); }
      const s = catalog.find(catalog.SKI_SETS, cur); detail.append(el('div.dsc', null, el('h2', null, s.name), el('p', null, s.text), el('p.spec', null, `${s.length} cm, ${s.waist} mm au patin, rayon ${s.radius} m`)), el('dl.bars', null, Object.entries(STATS).map(([k, l]) => el('div', null, el('dt', null, l), el('dd', null, bar(s.stats[k] / 10), el('b', null, String(s.stats[k]))))))); const lock = !career.isUnlocked('skis', cur); if (lock) detail.append(el('p.locked', null, icon('lock'), lockText(career.lock('skis', cur))));
    } else {
      for (const o of outfits) { const lock = !career.isUnlocked('outfit', o.id), on = o.index === fit;
        strip.append(el(`button.item.fit${on ? '.on' : ''}${lock ? '.locked' : ''}`, { role: 'radio', 'aria-checked': String(on), onclick: () => { fit = o.index; wear(fit); if (!lock) { pickOutfit(fit); ui.select({ outfit: fit }); } render(); strip.querySelector('.on')?.focus({ preventScroll: true }); } }, figure(o), el('span', null, o.name), lock ? el('small', null, icon('lock'), career.unlockText(career.item('outfit', o.id)).replace('Niveau', 'Niv.')) : null)); }
      const o = outfits[fit], locked = o && !career.isUnlocked('outfit', o.id); detail.append(el('div.dsc', null, el('h2', null, o?.name ?? 'Tenue de course'), el('p', null, o?.text ?? 'Combinaison, casque, masque et gants assortis.'), o && !locked ? el('p.spec', null, raceNote(o)) : null)); if (locked) detail.append(el('p.locked', null, icon('lock'), lockText(career.lock('outfit', o.id))));
    }
    if (scroll) strip.scrollLeft = 0; reveal(strip.querySelector('.on'), { centre: true });
  }
  loadOutfits().then((l) => { outfits = l; if (!l[fit]) fit = 0; tabs.hidden = !l.length; render(); }); ui.stage.bind(view); render();
  return { root, title: 'Matériel', enter() { ui.stage.begin({ stand: true, auto: true, dist: (wide) => (wide ? 4.9 : 6.3), min: 2.4, max: 9, fov: 30, shift: (wide) => (wide ? [-0.46, 0.02] : [0, -0.35]) }); ride(cur); }, update(dt) { ui.stage.update(dt); }, leave() { ui.stage.end(); wear(storage.get('outfit', 0) ?? 0); ride(ui.sel.skis); ui.backdrop(); } };
}
