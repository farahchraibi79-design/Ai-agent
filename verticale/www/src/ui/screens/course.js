/** Choose what to ski: discipline, course on the real piste plan, profile, times to beat, skis. */
import { el, icon, put, clear, flag, text, reveal, hintMore } from '../dom.js';
import { header, button, levelMark, medal, stat } from '../parts.js';
import { career, catalog, mapJson, loadProfiles, entries, suggestSkis, lockOf, lockText, lockToast, LEVELS } from '../data.js';
import { LESSONS } from '../../modes/school.js';
import { raceRule } from '../../modes/gates.js';
import { CourseMap, elevation } from '../coursemap.js';
import * as fmt from '../format.js';

/** `start`: selection to open on (from the career). What is locked can be looked at here but never becomes the selection of the menus (ui.sel). */
export function course(ui, start = null) {
  const plan = new CourseMap(), modes = el('div.modes', { role: 'radiogroup', 'aria-label': 'Discipline' }), list = el('div.list', { role: 'radiogroup', 'aria-label': 'Épreuve' }), info = el('div.info'), about = el('p.text'), rule = el('p.rule'), rivals = el('div.rivals', { role: 'radiogroup', 'aria-label': 'Adversaire' });
  let json = null, sel = { ...ui.sel, ...start }; const set = (patch) => { Object.assign(sel, patch); if (!lockOf(sel)) ui.select({ ...sel }); };
  const cta = button('Prendre le départ', () => { const l = lockOf(sel); if (l) ui.toast(lockToast(l)); else ui.play({ ...sel }); }, { cls: 'go', first: true, id: 'play' }), skis = el('button.link.skis', { onclick: () => ui.go('garage') });
  for (const m of catalog.MODES) modes.append(el('button.mode', { role: 'radio', 'data-m': m.id, onclick: (e) => { pick(m.id); reveal(e.currentTarget, { centre: true, smooth: !ui.calm }); } }, icon(career.isUnlocked('mode', m.id) ? m.id : 'lock'), el('span', null, m.short)));
  const place = el('button.link.place', { onclick: () => ui.go('mountain') });
  const side = el('div.side', null, about, rule, list, rivals, info), body = el('div.body', null, plan.root, side), root = el('section.plate', null, header(ui, 'Épreuve', place), modes, body, el('div.act', null, skis, cta)), quiet = [hintMore(side), hintMore(body)];

  function pick(id) { if (id === sel.mode) return; const e = entries(json, id)[0]; set({ mode: id, course: e?.course ?? null, piste: e?.piste ?? null, skis: suggestSkis(id, e?.discipline) }); render(); }
  function render() {
    const m = catalog.find(catalog.MODES, sel.mode), all = entries(json, sel.mode), lock = lockOf(sel), race = catalog.isRace(sel.mode); cta.disabled = !all.length; text(about, all.length ? m.text : 'Aucune épreuve de ce type sur cette montagne.');
    for (const b of modes.children) { const on = b.dataset.m === sel.mode; flag(b, 'on', on); b.setAttribute('aria-checked', on); } place.setAttribute('aria-label', `${json.name}, ${ui.placeText()}. Changer`); place.replaceChildren(el('span', null, json.name), icon(sel.time), icon(sel.weather === 'clear' ? 'next' : sel.weather), ...(sel.weather === 'clear' ? [] : [icon('next')]));
    const e = all.find((x) => x.key === (sel.course ?? sel.piste)) ?? all[0];
    put(list, ...all.map((x) => { const on = x === e, md = career.medal(sel.map, x.rec); return el(`button.entry${on ? '.on' : ''}`, { role: 'radio', 'aria-checked': String(on), onclick: () => { set({ course: x.course ?? null, piste: x.piste ?? null, ...(sel.mode === 'duel' ? { skis: suggestSkis('duel', x.discipline) } : null) }); render(); const n = list.querySelector('.on'); n?.focus({ preventScroll: true }); reveal(n); } }, x.level ? levelMark(x.level) : icon('mountain'), el('span', null, x.name), md ? medal(md, 22) : null); })); list.hidden = all.length < 1;
    rivals.hidden = sel.mode !== 'duel'; if (sel.mode === 'duel') put(rivals, ...catalog.RIVALS.map((r) => { const ghost = r.id === 'ghost', off = ghost && !career.record(sel.map, sel.course)?.ghostKey, on = r.id === sel.rival, md = ghost ? null : career.medal(sel.map, `duel-${r.id}-${sel.course}`); return el(`button.entry.rival${on ? '.on' : ''}`, { role: 'radio', 'aria-checked': String(on), disabled: off, onclick: () => { set({ rival: r.id }); render(); } }, el('span', null, r.name, el('small', null, off ? 'Finissez d’abord cette épreuve' : r.title)), md ? medal(md, 22) : null); }));
    clear(info); if (e) {
      const prof = elevation(json, sel, ui.ctx.map), p = prof.info; info.append(prof.root, el('dl.stats', null, p?.drop ? stat('Dénivelé', fmt.metres(p.drop)) : null, p?.len ? stat('Longueur', fmt.dist(p.len)) : null, e.gates ? stat('Portes', String(e.gates)) : null, e.level && !e.gates ? stat('Piste', LEVELS[e.level]) : null, p?.mean ? stat('Pente', [`${p.mean} %`, el('small', null, `max. ${p.steep} %`)]) : null)); goals(e, p, race); plan.set(json, sel, ui.calm);
    }
    text(rule, lock ? lockText(lock) : race || sel.mode === 'duel' ? raceRule(ui.settings.get('assist')) : sel.mode === 'avalanche' ? 'Une chute au mauvais moment, et elle vous rattrape.' : sel.mode === 'free' && e?.park ? 'Le snowpark est posé sur cette piste. Ses sauts se contournent.' : sel.mode === 'free' && e?.moguls ? 'Un champ de bosses barre la piste.' : ''); if (lock) rule.prepend(icon('lock')); flag(rule, 'lock', Boolean(lock)); rule.hidden = !rule.textContent;
    const kit = catalog.find(catalog.SKI_SETS, sel.skis); skis.replaceChildren(icon('skis'), el('span', null, el('small', null, 'Skis'), kit?.name ?? ''), icon('next')); flag(cta, 'off', Boolean(lock)); text(cta.lastChild, lock ? `Niveau ${lock.level} requis` : sel.mode === 'school' ? (!career.lessons.length ? 'Commencer la leçon' : career.lessons.length < LESSONS.length ? 'Reprendre la leçon' : 'Réviser la leçon') : 'Prendre le départ');
  }
  /** What there is to win here, and what the player has done so far. */
  function goals(e, p, race) {
    if (sel.mode === 'school') { info.append(el('ol.lessons', null, LESSONS.map((l) => { const ok = career.lessons.includes(l.id); return el(`li${ok ? '.ok' : ''}`, null, icon(ok ? 'check' : 'school'), el('span', null, l.title, el('small', null, ok ? 'Réussi' : l.text))); }))); return; }
    const run = sel.mode === 'avalanche', meds = run ? catalog.SCORE_MEDALS.avalanche : e.medals, rec = career.record(sel.map, e.rec), md = career.medal(sel.map, e.rec); if (!meds || sel.mode === 'duel') return;
    const goal = (k) => (race ? fmt.time(meds[k]) : !run ? fmt.int(meds[k]) : k === 'gold' ? 'Vallée' : p?.len ? fmt.metres(Math.round((meds[k] * p.len) / 10) * 10) : { silver: 'Deux tiers', bronze: 'Un tiers' }[k]);
    info.append(el('div.medals', null, ['gold', 'silver', 'bronze'].filter((k) => meds[k] != null).map((k) => el('div', null, medal(k, 24), el('span', null, goal(k)))), race || run ? null : el('div.unit', null, 'points')),
      el('div.rec', null, el('span', null, 'Votre record'), el('b', null, rec ? (rec.score ? `${fmt.int(rec.score)} points` : fmt.time(rec.time)) : 'Aucun'), md ? medal(md, 22) : null));
  }
  const load = async () => { json = await mapJson(ui.sel.map); await loadProfiles(); await ui.completeSelection(sel); render(); };
  load().then(() => reveal(modes.querySelector('.on'), { centre: true })).catch((e) => { console.error(e); text(about, 'Cette montagne n’a pas pu être chargée. Vérifiez la connexion, puis revenez ici.'); cta.disabled = true; });
  // Back from the mountains or the equipment: what they changed is in ui.sel; a locked event that was being looked at stays on show.
  return { root, title: 'Choisir une épreuve', resumed: () => { const was = sel; sel = { ...ui.sel }; if (lockOf(was) && was.map === sel.map) Object.assign(sel, { mode: was.mode, course: was.course, piste: was.piste }); return load(); }, dispose() { plan.dispose(); for (const f of quiet) f(); } };
}
