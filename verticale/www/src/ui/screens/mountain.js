/** Choose a mountain: one full-bleed picture per mountain, its real figures, then the time of day and the weather. */
import { el, icon, put, clear, flag } from '../dom.js';
import { header, button, seg, levelMark, iconButton } from '../parts.js';
import { career, catalog, mapJson, still, areaDrop, loadProfiles, lockText, lockToast } from '../data.js';
import * as fmt from '../format.js';

export function mountain(ui) {
  const wide = () => innerWidth > innerHeight, list = catalog.MOUNTAINS; let i = Math.max(0, list.findIndex((m) => m.id === ui.sel.map)); let time = ui.sel.time, weather = ui.sel.weather;
  const pages = list.map((m) => {
    const img = el('img', { alt: '', src: still(m.id, wide()), draggable: 'false' }), facts = el('div.facts'), lock = career.lock('map', m.id); img.addEventListener('error', () => { img.style.visibility = 'hidden'; });
    const page = el('article.mt', { 'aria-label': m.name }, img, el('div.shade'), el('div.txt', null, el('h2', null, m.name), el('p.peak', null, `${m.peak}, ${fmt.metres(m.altitude)}`), el('p.tag', null, m.tagline), facts, lock && el('p.locked', null, icon('lock'), lockText(lock))));
    Promise.all([mapJson(m.id), loadProfiles()]).then(([j]) => fillFacts(facts, m, j)).catch(() => { facts.textContent = ''; }); return page;
  });
  function fillFacts(n, m, j) {
    const by = {}; for (const p of j.pistes) by[p.level] = (by[p.level] ?? 0) + 1; const peaks = (j.pois ?? []).filter((p) => p.elev && p.name !== m.peak).sort((a, b) => b.elev - a.elev).slice(0, 3);
    put(n, el('p', null, [areaDrop(m.id) && `${fmt.metres(areaDrop(m.id))} de dénivelé`, fmt.plural(j.courses.length, 'épreuve')].filter(Boolean).join(', ')), el('p.pistes', null, ['verte', 'bleue', 'rouge', 'noire'].filter((l) => by[l]).map((l) => el('span', null, levelMark(l), String(by[l])))), peaks.length ? el('p.near', null, `À l’horizon : ${peaks.map((p) => `${p.name} ${fmt.metres(p.elev)}`).join(', ')}`) : null);
  }
  const pager = el('div.pager', { tabindex: '-1' }, pages), dots = el('div.dots', { 'aria-hidden': 'true' }, list.map(() => el('i')));
  const cta = button('Choisir l’épreuve', () => { const m = list[i]; const l = career.lock('map', m.id); if (l) return ui.toast(lockToast({ ...l, name: m.name })); if (m.id !== ui.sel.map) ui.select({ map: m.id, course: null, piste: null, time, weather }); else ui.select({ time, weather }); if (ui.stack[ui.stack.length - 1]?.name === 'course') ui.back(); else ui.go('course'); }, { cls: 'go', first: true });
  const times = seg('Moment de la journée', catalog.TIMES.map((t) => ({ ...t, icon: t.id, short: { sunset: 'Soir', night: 'Nuit', afternoon: 'Après-midi' }[t.id] ?? t.name })), time, (v) => { time = v; ui.select({ time }); sky(); }, { icons: true, cls: 'col' }), weathers = seg('Météo', catalog.WEATHERS.map((t) => ({ ...t, icon: t.id })), weather, (v) => { weather = v; ui.select({ weather }); }, { icons: true, cls: 'col' });
  const sky = () => { const b = weathers.querySelector('[data-v=clear]'); if (b) { b.lastChild.textContent = catalog.weatherName('clear', time); b.setAttribute('aria-label', b.lastChild.textContent); } }; sky();      // no « grand beau » at night
  const prev = iconButton('back', 'Montagne précédente', () => to(i - 1), 'prev'), next = iconButton('next', 'Montagne suivante', () => to(i + 1), 'nxt');
  const root = el('section', null, pager, header(ui, 'Montagne'), prev, next, el('div.ctrl', null, dots, el('div.cond', null, times, weathers), cta));
  function mark(k) { i = k; [...dots.children].forEach((d, n) => flag(d, 'on', n === k)); prev.disabled = k === 0; next.disabled = k === list.length - 1; const l = !career.isUnlocked('map', list[k].id); flag(cta, 'off', l); cta.lastChild.textContent = l ? `Niveau ${list[k].unlock.level} requis` : 'Choisir l’épreuve'; }
  function to(k, jump) { k = Math.max(0, Math.min(list.length - 1, k)); pager.scrollTo({ left: k * pager.clientWidth, behavior: jump || ui.calm ? 'auto' : 'smooth' }); mark(k); }
  pager.addEventListener('scroll', () => { const k = Math.round(pager.scrollLeft / Math.max(1, pager.clientWidth)); if (k !== i) mark(k); }, { passive: true }); const onSize = () => { pages.forEach((p, n) => { p.firstChild.src = still(list[n].id, wide()); }); to(i, true); }; addEventListener('resize', onSize); mark(i);
  return { root, title: 'Choisir une montagne', enter() { requestAnimationFrame(() => to(i, true)); }, leave() { removeEventListener('resize', onSize); }, key(a) { if ((a === 'left' || a === 'right') && (!document.activeElement || document.activeElement === document.body || cta.contains(document.activeElement))) { to(i + (a === 'right' ? 1 : -1)); return true; } return false; } };
}
