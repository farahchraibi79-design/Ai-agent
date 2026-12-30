/**
 * Privacy policy, readable inside the app (App Review Guideline 5.1.1(i)). Every sentence describes what the code does: change them together.
 * The public page and the contact of the publisher come from assets/ui/editor.json, empty until the owner fills them in (docs/IOS.md).
 */
import { el } from '../dom.js';
import { header } from '../parts.js';

export function privacy(ui) {
  const n = ui.ctx.native, app = Boolean(n?.isApp), P = (title, ...lines) => [el('h3', null, title), ...lines.map((t) => el('p', null, t))], more = el('div');
  const root = el('section.plate.scroll', null, header(ui, 'Confidentialité'), el('div.wrap.text', null,
    el('p.lead', null, 'Verticale ne collecte aucune donnée personnelle. Pas de compte, pas de publicité, pas de mesure d’audience, aucun suivi.'),
    P('Ce qui reste sur votre appareil', `La progression, les records, les fantômes et les réglages sont enregistrés sur cet appareil et n’en sortent pas${app ? ', sauf dans la sauvegarde de l’appareil si vous l’avez activée (iCloud ou ordinateur)' : ''}. « Effacer la progression », dans les réglages, supprime la progression, les records et les fantômes ; ${app ? 'supprimer l’app' : 'effacer les données du site dans le navigateur'} supprime tout.`),
    P('Capteurs et photos', 'Le pilotage par inclinaison lit le capteur de mouvement pendant la descente. Ces mesures ne sont ni enregistrées, ni envoyées.', 'Une photo prise dans le jeu ne le quitte que si vous l’enregistrez ou la partagez vous-même.'),
    P('Réseau', app ? 'Le jeu est entièrement contenu dans l’app : il ne contacte aucun serveur.' : 'Dans un navigateur, les fichiers du jeu sont téléchargés depuis le site qui l’héberge. Comme pour toute page web, cet hébergeur voit passer ces demandes ; le jeu ne lui envoie rien d’autre.'),
    app ? P('Game Center', n.gameCenter?.enabled ? 'Si vous êtes connecté à Game Center, vos records et vos succès sont transmis à Apple, qui les traite selon ses propres règles. Pour l’éviter, déconnectez-vous de Game Center dans les réglages de l’appareil.' : 'Cette version n’utilise pas Game Center.') : null, more));
  fetch(new URL('../../../assets/ui/editor.json', import.meta.url)).then((r) => (r.ok ? r.json() : null)).then((e) => {
    if (!e?.contact && !e?.policy) return; more.append(...P('Contact'), ...[e.contact && el('p.sel', null, e.contact), /^https:\/\//.test(e.policy ?? '') && el('p', null, el('a', { href: e.policy, target: '_blank', rel: 'noopener' }, 'Politique de confidentialité en ligne'))].filter(Boolean));
  }).catch(() => {});
  return { root, title: 'Confidentialité' };
}
