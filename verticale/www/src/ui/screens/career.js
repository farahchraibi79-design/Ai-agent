/** Career: level, challenges, medals per course, lifetime totals. */
import { el, icon } from '../dom.js';
import { header, medal, bar, levelMark } from '../parts.js';
import { career, catalog, mapJson, entries } from '../data.js';
import * as fmt from '../format.js';

export function careerScreen(ui) {
  const p = career.profile, t = p.totals, n = career.medalCount(), grid = el('div.mgrid');
  const root = el('section.plate.scroll', null, header(ui, 'Carrière', ui.ctx.native?.gameCenter?.authenticated ? el('button.link', { onclick: () => ui.ctx.native.showLeaderboards() }, el('span', null, 'Classements'), icon('next')) : null), el('div.wrap', null,
    el('div.lvl', null, el('div.num', null, el('small', null, 'Niveau'), String(career.level)), el('div.t', null, el('h2', null, career.title), bar(career.progress, 'xp'), el('p', null, `${fmt.int(career.xpToNext)} points avant le niveau ${career.level + 1}`)), el('div.cnt', null, ['gold', 'silver', 'bronze'].map((m) => el('span', null, medal(m, 30), String(n[m]))))),
    el('section.block.ch', null, el('h3', null, 'Défis en cours'), career.challenges.map((c) => el('div.chal', null, el('p', null, c.text, el('b', null, `+${c.xp}`)), bar(c.progress / c.goal), el('small', null, c.goal > 1 ? `${fmt.int(c.progress)} sur ${fmt.int(c.goal)}` : 'À réussir')))),
    el('section.block.md', null, el('h3', null, 'Médailles et records'), grid),
    el('section.block.to', null, el('h3', null, 'Depuis le début'), el('dl.totals', null, [['Descentes', fmt.int(t.runs)], ['Distance skiée', fmt.dist(t.distance)], ['Dénivelé', fmt.metres(t.drop)], ['Vitesse maximale', fmt.kmh(t.topSpeed)], ['Temps en l’air', fmt.duration(t.airTime)], ['Figures', fmt.int(t.tricks)], ['Portes franchies', fmt.int(t.gates)], ['Chutes', fmt.int(t.crashes)]].map(([a, b]) => el('div', null, el('dt', null, a), el('dd', null, b)))))));
  for (const m of catalog.MOUNTAINS) {
    const box = el('div.mrow', null, el('h4', null, m.name, career.isUnlocked('map', m.id) ? null : el('small', null, icon('lock'), `Niveau ${m.unlock.level}`))); grid.append(box);
    mapJson(m.id).then((j) => { for (const mode of ['gs', 'sl', 'dh', 'park', 'free']) for (const e of entries(j, mode)) { const r = career.record(m.id, e.rec), md = career.medal(m.id, e.rec); if (mode === 'free' && !r) continue; box.append(el('button.cell', { onclick: () => { if (!career.isUnlocked('map', m.id)) return ui.toast(`${m.name} s’ouvre au niveau ${m.unlock.level}`); ui.select({ map: m.id, mode, course: e.course ?? null, piste: e.piste ?? null }); ui.go('course'); } }, medal(md, 30), el('span', null, e.name, el('small', null, r ? (r.score ? `${fmt.int(r.score)} points` : fmt.time(r.time)) : catalog.find(catalog.MODES, mode).name)))); } }).catch(() => {});
  }
  return { root, title: 'Carrière' };
}
