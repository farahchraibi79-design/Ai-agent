/** Career: level, challenges, medals per course, lifetime totals. */
import { el, icon, put } from '../dom.js';
import { header, medal, bar } from '../parts.js';
import { career, catalog, mapJson, trophies, lockText, lockToast } from '../data.js';
import * as fmt from '../format.js';

export function careerScreen(ui) {
  const p = career.profile, t = p.totals, grid = el('div.mgrid'), counts = el('div.cnt'), count = (n) => put(counts, ...['gold', 'silver', 'bronze'].map((m) => el('span', null, medal(m, 30), String(n[m]))));
  const root = el('section.plate.scroll', null, header(ui, 'Carrière', ui.ctx.native?.gameCenter?.authenticated ? el('button.link', { onclick: () => ui.ctx.native.showLeaderboards() }, el('span', null, 'Classements'), icon('next')) : null), el('div.wrap', null,
    el('div.lvl', null, el('div.num', null, el('small', null, 'Niveau'), String(career.level)), el('div.t', null, el('h2', null, career.title), bar(career.progress, 'xp'), el('p', null, `${fmt.int(career.xpToNext)} points d’expérience avant le niveau ${career.level + 1}`)), counts),
    el('section.block.ch', null, el('h3', null, 'Défis en cours'), career.challenges.map((c) => el('div.chal', null, el('p', null, c.text, el('b', null, `+${c.xp}`)), bar(c.progress / c.goal), el('small', null, c.goal > 1 ? `${fmt.int(c.progress)} sur ${fmt.int(c.goal)}` : 'À réussir')))),
    el('section.block.md', null, el('h3', null, 'Médailles et records'), grid),
    el('section.block.to', null, el('h3', null, 'Depuis le début'), el('dl.totals', null, [['Descentes', fmt.int(t.runs)], ['Distance skiée', fmt.dist(t.distance)], ['Dénivelé', fmt.metres(t.drop)], ['Vitesse maximale', fmt.kmh(t.topSpeed)], ['Temps en l’air', fmt.duration(t.airTime)], ['Figures', fmt.int(t.tricks)], ['Portes franchies', fmt.int(t.gates)], ['Chutes', fmt.int(t.crashes)]].map(([a, b]) => el('div', null, el('dt', null, a), el('dd', null, b)))))));
  count(career.medalCount()); const total = { gold: 0, silver: 0, bronze: 0 }, jobs = catalog.MOUNTAINS.map((m) => {
    const lock = career.lock('map', m.id), box = el('div.mrow', null, el('h4', null, m.name, lock ? el('small', null, icon('lock'), lockText(lock)) : null)); grid.append(box);
    const cell = (e) => { if (e.medal) total[e.medal]++; return el('button.cell', { onclick: () => { if (lock) ui.toast(lockToast({ ...lock, name: m.name })); else ui.go('course', e.sel); } }, medal(e.medal, 30), el('span', null, e.name, el('small', null, e.note))); };
    return mapJson(m.id).then((j) => { box.append(...trophies(j).map(cell)); });
  });
  Promise.all(jobs).then(() => count(total)).catch(() => {});      // the totals are those of the cells below
  return { root, title: 'Carrière' };
}
