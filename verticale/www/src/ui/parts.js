/** Shared controls. */
import { el, icon } from './dom.js';
import { medal } from './medal.js';

export const button = (label, onclick, { cls = '', ic, first, id, aria } = {}) => el(`button.btn${cls ? `.${cls.split(' ').join('.')}` : ''}`, { onclick, 'data-first': first ? '' : null, 'data-id': id, 'aria-label': aria }, ic && icon(ic), el('span', null, label));
export const iconButton = (ic, label, onclick, cls = '') => el(`button.icbtn${cls ? `.${cls}` : ''}`, { onclick, 'aria-label': label, title: label }, icon(ic));

/** One choice among a few. opts: [{id, name, icon?, locked?}] */
export function seg(label, opts, value, onChange, { icons = false, cls = '' } = {}) {
  const root = el(`div.seg${cls ? `.${cls}` : ''}`, { role: 'radiogroup', 'aria-label': label }), set = (v) => { for (const b of root.children) { const on = b.dataset.v === String(v); b.setAttribute('aria-checked', on); b.classList.toggle('on', on); } };
  for (const o of opts) root.append(el('button', { role: 'radio', 'data-v': String(o.id), 'aria-label': o.name, onclick: () => { set(o.id); onChange(o.id); } }, icons && o.icon && icon(o.icon), el('span', null, o.short ?? o.name))); set(value); root.set = set; return root;
}
export function toggle(label, value, onChange, hint) {
  const b = el('button.switch', { role: 'switch', 'aria-checked': String(value), onclick: () => { value = !value; b.setAttribute('aria-checked', String(value)); onChange(value); } }, el('span.lab', null, label, hint && el('small', null, hint)), el('i.sw', null, el('i'))); return b;
}
export function slider(label, value, onChange, { ends, min = 0, max = 1, step = 0.05 } = {}) {
  const i = el('input', { type: 'range', min: String(min), max: String(max), step: String(step), 'aria-label': label }); i.value = value; const fill = () => i.style.setProperty('--v', (i.value - min) / (max - min)); fill(); i.addEventListener('input', () => { fill(); onChange(Number(i.value)); });
  return el('label.slide', null, el('span.lab', null, label), i, ends && el('span.ends', { 'aria-hidden': 'true' }, el('small', null, ends[0]), el('small', null, ends[1])));
}
export const header = (ui, title, ...right) => el('header.bar', null, iconButton('back', 'Retour', () => ui.back()), el('h1', null, title), el('div.right', null, right));
export const levelMark = (level) => el(`i.pm.${level ?? 'hors'}`, { role: 'img', 'aria-label': level ? `Piste ${level}` : 'Hors-piste' });
export const stat = (label, value, cls = '') => el(`div.stat${cls ? `.${cls}` : ''}`, null, el('dt', null, label), el('dd', null, value));
export const bar = (v, cls = '') => el(`div.meter${cls ? `.${cls}` : ''}`, { 'aria-hidden': 'true' }, el('i', { style: `transform:scaleX(${Math.max(0, Math.min(1, v))})` }));
export { medal };
