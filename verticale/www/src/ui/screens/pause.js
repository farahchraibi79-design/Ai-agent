/** Pause: the frozen picture stays visible, the actions are one thumb away. */
import { el } from '../dom.js';
import { button, iconButton } from '../parts.js';
import * as fmt from '../format.js';

export function pause(ui) {
  const m = ui.game.mode, h = m?.hud?.() ?? {}, race = h.gates > 0, school = m?.id === 'school', open = typeof m?.finishNow === 'function' && !race && m.id !== 'avalanche' && !m.over;      // an avalanche is won or lost, like a race
  const line = school ? `Exercice ${h.lesson?.step} sur ${h.lesson?.steps} : ${h.lesson?.title.toLowerCase()}` : race && !h.gate && !h.time ? 'Au départ' : race ? `Porte ${h.gate} sur ${h.gates}, ${fmt.time(h.time, 1)}` : h.score != null ? `${fmt.int(h.score)} points` : h.distance ? fmt.dist(h.distance) : '';
  const root = el('section', null, el('div.scrim'), el('div.panel', null, el('div.hd', null, el('h1', null, 'Pause'), el('p', null, m?.title ?? '', line ? el('span', null, line) : null)), button('Reprendre', () => ui.resume(), { cls: 'go', first: true }),
    school && !m.over ? el('div.pair', null, button('Passer l’exercice', () => { ui.resume(); m.skip(); }, { cls: 'sec', ic: 'next' })) : null,
    el('div.pair', null, button('Recommencer', () => ui.restart(), { cls: 'sec', ic: 'retry' }), open ? button('Terminer', () => ui.finishNow(), { cls: 'sec', ic: 'flag' }) : button('Photo', () => ui.go('photo'), { cls: 'sec', ic: 'photo' })),
    el('div.pair', null, open ? button('Photo', () => ui.go('photo'), { cls: 'sec', ic: 'photo' }) : null, button('Réglages', () => ui.go('settings'), { cls: 'sec', ic: 'gear' }), button('Quitter', () => ui.quit(), { cls: 'sec', ic: 'home' }))));
  return { root, title: 'Pause', back() { ui.resume(); return true; } };
}
