/** Credits: data sources of the mountains (from map.json) and open-source components. */
import { el, icon } from '../dom.js';
import { header } from '../parts.js';
import { catalog, mapJson } from '../data.js';

const OPEN = [['three.js r186', 'Moteur 3D, © les auteurs de three.js, licence MIT'], ['Archivo', 'Caractères, © The Archivo Project Authors, SIL Open Font License 1.1']];
export function credits(ui) {
  const maps = el('div'), extra = el('div'); const root = el('section.plate.scroll', null, header(ui, 'Crédits et sources'), el('div.wrap.text', null, el('p', null, 'Verticale est un jeu de ski sur de vraies montagnes. Le relief et les couleurs viennent de données publiques d’observation de la Terre ; pistes et épreuves sont tracées pour le jeu et ne remplacent pas le plan officiel d’une station.'), el('p', null, 'Les noms de lieux situent ces montagnes, rien de plus : le jeu est sans lien avec les stations, leurs remontées mécaniques, les communes ou les offices de tourisme, qui ne l’ont ni commandé ni approuvé. Les noms des pistes et des épreuves sont inventés.'), el('h3', null, 'Montagnes'), maps, el('h3', null, 'Logiciels et caractères'), el('dl.open', null, OPEN.map(([a, b]) => el('div', null, el('dt', null, a), el('dd', null, b)))), extra));
  Promise.allSettled(catalog.MOUNTAINS.map((m) => mapJson(m.id).then((j) => [m.name, j.attribution ?? []]))).then((r) => { const seen = new Map(); for (const x of r) if (x.status === 'fulfilled') for (const a of x.value[1]) (seen.get(a) ?? seen.set(a, []).get(a)).push(x.value[0]); maps.replaceChildren(...[...seen].map(([a, names]) => el('p', null, el('b', null, names.join(', ')), ` ${a}`))); });
  // Everything else: assets/ui/credits.json, kept in step with docs/CREDITS.md. Licence texts are read from the files shipped with the game.
  const at = (p) => new URL(`../../../${p}`, import.meta.url), row = ([a, b]) => el('div', null, el('dt', null, a), el('dd', null, b));
  fetch(at('assets/ui/credits.json')).then((r) => (r.ok ? r.json() : null)).then((c) => {
    if (!c) return; extra.append(el('h3', null, 'Images, modèles et sons'), el('dl.open', null, (c.works ?? []).map(row)), el('h3', null, 'Textes des licences'));
    for (const [name, path] of c.licences ?? []) { const body = el('pre.legal', { hidden: true }), b = el('button.rowbtn', { 'aria-expanded': 'false', onclick: async () => { if (!body.textContent) body.textContent = await fetch(at(path)).then((r) => r.text()).catch(() => 'Texte indisponible'); body.hidden = !body.hidden; b.setAttribute('aria-expanded', String(!body.hidden)); } }, name, icon('next')); extra.append(b, body); }
  }).catch(() => {});
  return { root, title: 'Crédits et sources' };
}
