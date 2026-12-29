/** Choose what to ski: discipline, course on the real piste plan, profile, times to beat, skis. */
import { el, icon, put, clear, flag, reveal } from '../dom.js';
import { header, button, levelMark, medal, stat } from '../parts.js';
import { career, catalog, mapJson, entries, suggestSkis, LEVELS } from '../data.js';
import { CourseMap, elevation } from '../coursemap.js';
import * as fmt from '../format.js';

export function course(ui) {
  const plan = new CourseMap(), modes = el('div.modes', { role: 'radiogroup', 'aria-label': 'Discipline' }), list = el('div.list', { role: 'radiogroup', 'aria-label': 'Épreuve' }), info = el('div.info'), text = el('p.text'), rivals = el('div.rivals', { role: 'radiogroup', 'aria-label': 'Adversaire' });
  const cta = button('Prendre le départ', () => { if (!career.isUnlocked('mode', ui.sel.mode)) return ui.toast(`Cette épreuve s’ouvre au niveau ${catalog.find(catalog.MODES, ui.sel.mode).unlock.level}`); ui.play(); }, { cls: 'go', first: true, id: 'play' }), skis = el('button.link.skis', { onclick: () => ui.go('garage') }); let json = null, sel = ui.sel;
  for (const m of catalog.MODES) modes.append(el('button.mode', { role: 'radio', 'data-m': m.id, onclick: (e) => { pick(m.id); reveal(e.currentTarget, { centre: true, smooth: !ui.calm }); } }, icon(career.isUnlocked('mode', m.id) ? m.id : 'lock'), el('span', null, m.short)));
  const place = el('button.link.place', { onclick: () => ui.go('mountain') });
  const root = el('section.plate', null, header(ui, 'Épreuve', place), modes, el('div.body', null, plan.root, el('div.side', null, text, list, rivals, info)), el('div.act', null, skis, cta));

  function pick(id) { const same = id === sel.mode; if (!same) { ui.select({ mode: id, course: null, piste: null }); } const e = entries(json, id)[0]; if (!sel.course && !sel.piste && e) ui.select({ course: e.course ?? null, piste: e.piste ?? null }); if (!same) ui.select({ skis: suggestSkis(id, e?.discipline) }); render(); }
  function render() {
    const m = catalog.find(catalog.MODES, sel.mode), all = entries(json, sel.mode); if (!all.length) { text.textContent = 'Aucune épreuve de ce type sur cette montagne.'; clear(list); clear(info); cta.disabled = true; } else { cta.disabled = false; text.textContent = m.text; }
    for (const b of modes.children) { const on = b.dataset.m === sel.mode; flag(b, 'on', on); b.setAttribute('aria-checked', on); } place.setAttribute('aria-label', `${json.name}, ${ui.placeText()}. Changer`); place.replaceChildren(el('span', null, json.name), icon(sel.time), icon(sel.weather === 'clear' ? 'next' : sel.weather), ...(sel.weather === 'clear' ? [] : [icon('next')]));
    put(list, ...all.map((e) => { const on = e.course ? e.course === sel.course : !sel.course && e.piste === sel.piste, md = career.medal(sel.map, e.rec); return el(`button.entry${on ? '.on' : ''}`, { role: 'radio', 'aria-checked': String(on), onclick: () => { ui.select({ course: e.course ?? null, piste: e.piste ?? null }); if (sel.mode === 'duel') ui.select({ skis: suggestSkis('duel', e.discipline) }); render(); const on = list.querySelector('.on'); on?.focus({ preventScroll: true }); reveal(on); } }, e.level ? levelMark(e.level) : icon('mountain'), el('span', null, e.name), md ? medal(md, 22) : null); })); list.hidden = all.length < 1;
    rivals.hidden = sel.mode !== 'duel'; if (sel.mode === 'duel') put(rivals, ...catalog.RIVALS.map((r) => { const ghost = r.id === 'ghost', off = ghost && !career.record(sel.map, sel.course)?.ghostKey, on = r.id === sel.rival; return el(`button.entry.rival${on ? '.on' : ''}`, { role: 'radio', 'aria-checked': String(on), disabled: off, onclick: () => { ui.select({ rival: r.id }); render(); } }, el('span', null, r.name, el('small', null, off ? 'Finir d’abord cette épreuve' : r.title))); }));
    const e = all.find((x) => x.key === (sel.course ?? sel.piste)) ?? all[0]; clear(info); if (e) {
      const el2 = elevation(json, sel, ui.ctx.map), p = el2.info, rec = career.record(sel.map, e.rec), md = career.medal(sel.map, e.rec), race = catalog.isRace(sel.mode), scored = m.scored || sel.mode === 'avalanche', meds = race || sel.mode === 'park' ? e.medals ?? catalog.SCORE_MEDALS[sel.mode] : catalog.SCORE_MEDALS[sel.mode];
      info.append(el2.root, el('dl.stats', null, p?.drop ? stat('Dénivelé', fmt.metres(p.drop)) : null, p?.len ? stat('Longueur', fmt.dist(p.len)) : null, e.gates ? stat('Portes', String(e.gates)) : null, p?.steep ? stat('Pente max.', `${p.steep} %`) : null, e.level && !e.gates ? stat('Piste', LEVELS[e.level]) : null));
      if (meds && sel.mode !== 'avalanche') info.append(el('div.medals', null, ['gold', 'silver', 'bronze'].filter((k) => meds[k] != null).map((k) => el('div', null, medal(k, 24), el('span', null, race ? fmt.time(meds[k]) : fmt.int(meds[k])))), el('div.rec', null, md ? medal(md, 24) : icon('record'), el('span', null, rec ? (scored && rec.score ? fmt.int(rec.score) : fmt.time(rec.time)) : 'Pas de record')))); plan.set(json, sel, ui.calm);
    }
    const set = catalog.find(catalog.SKI_SETS, sel.skis); skis.replaceChildren(icon('skis'), el('span', null, el('small', null, 'Skis'), set?.name ?? ''), icon('next')); const lock = !career.isUnlocked('mode', sel.mode); flag(cta, 'off', lock); cta.lastChild.textContent = lock ? `Niveau ${m.unlock.level} requis` : 'Prendre le départ';
  }
  (async () => { try { json = await mapJson(ui.sel.map); await ui.completeSelection(); render(); reveal(modes.querySelector('.on'), { centre: true }); } catch (e) { console.error(e); text.textContent = 'Cette montagne n’a pas pu être chargée.'; } })();
  return { root, title: 'Choisir une épreuve', resumed: async () => { json = await mapJson(ui.sel.map); sel = ui.sel; await ui.completeSelection(); render(); }, dispose() { plan.dispose(); } };
}
