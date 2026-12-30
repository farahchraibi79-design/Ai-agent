/** Home: the live mountain, one big action, and the way to everything else. */
import { el, icon, put } from '../dom.js';
import { button, iconButton, levelMark } from '../parts.js';
import { career, catalog, mapJson, entries, profile, LEVELS } from '../data.js';
import { WORDMARK } from '../wordmark.js';
import * as fmt from '../format.js';

export function home(ui) {
  const what = el('div.what'), go = button('', () => ui.play(), { cls: 'go', first: true, id: 'play' }), lvl = el('span.lv'), ring = el('i.xp'); const wm = el('div.wm'); wm.innerHTML = WORDMARK;
  const tab = (ic, label, screen) => el('button.tab', { onclick: () => ui.go(screen) }, icon(ic), el('span', null, label));
  const root = el('section', null, el('div.scrim'), el('header.top', null, wm, el('div.right', null, el('button.level', { onclick: () => ui.go('career'), 'aria-label': 'Carrière' }, lvl, ring), iconButton('gear', 'Réglages', () => ui.go('settings')))),
    el('div.foot', null, el('div.lead', null, what, go), el('nav.tabs', { 'aria-label': 'Menu' }, tab('mountain', 'Montagne', 'mountain'), tab('gs', 'Épreuve', 'course'), tab('skis', 'Matériel', 'garage'), tab('trophy', 'Carrière', 'career'))));

  async function fill() {
    const s = ui.sel, json = await mapJson(s.map).catch(() => null); if (!json) return; await ui.completeSelection(); const e = entries(json, s.mode).find((x) => x.key === (s.course ?? s.piste)) ?? {}, p = profile(json, s, ui.ctx.map), mode = catalog.find(catalog.MODES, s.mode), first = (s.mode === 'free' || s.mode === 'school') && ui.coach.needed && career.profile.totals.runs === 0;
    const rec = career.record(s.map, e.rec), bits = []; bits.push(el('span', null, icon(s.mode), mode?.name)); if (e.level) bits.push(el('span', null, levelMark(e.level), `Piste ${LEVELS[e.level].toLowerCase()}`)); if (p?.drop) bits.push(el('span', null, `${fmt.metres(p.drop)} de dénivelé`));
    const race = catalog.isRace(s.mode), show = race ? fmt.time : (n) => `${fmt.int(n)} points`, mine = race ? rec?.time : rec?.score, gold = s.mode === 'duel' ? null : e.medals?.gold, goal = first ? null : [mine && `Record ${show(mine)}`, gold && (mine ? `or à ${show(gold)}` : `Or à ${show(gold)}`)].filter(Boolean).join(', ');
    put(what, el('p.where', null, `${json.name}, ${ui.placeText()}`), el('h1', null, first && s.mode === 'free' ? 'Première descente' : e.name ?? mode?.name ?? json.name), el('p.meta', null, ...bits), goal ? el('p.goal', null, goal) : null); go.lastChild.textContent = first ? 'Commencer à skier' : 'Prendre le départ';
    lvl.textContent = `Niveau ${career.level}`; ring.style.transform = `scaleX(${career.progress.toFixed(3)})`;
  }
  fill(); return { root, title: 'Accueil', peaks: true, resumed: fill, back: () => true };
}
