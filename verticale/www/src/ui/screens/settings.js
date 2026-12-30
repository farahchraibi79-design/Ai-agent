/** Settings. Every control applies at once. */
import { el, icon } from '../dom.js';
import { header, seg, toggle, slider, button } from '../parts.js';
import { career } from '../data.js';
import { how as howTo } from '../../modes/howto.js';
import { GhostStore } from '../../modes/ghost.js';
import { storage } from '../../core/storage.js';

/** Can steering by tilting work here? A page inside another page needs its permission, which some browsers can tell beforehand. After a refusal it is no longer offered. */
let refused = false;
const tiltHere = (ui) => { if (refused || !ui.tilt.supported) return false; const p = document.permissionsPolicy ?? document.featurePolicy; try { return window === window.top || ui.ctx.native?.isApp || !p?.allowsFeature || p.allowsFeature('gyroscope'); } catch { return true; } };

export function settingsScreen(ui) {
  const s = ui.settings, on = (k) => (v) => s.set(k, v), g = s.all, block = (t, ...k) => el('section.block', null, el('h3', null, t), ...k); const row = (label, c, cls = '') => el(`div.row${cls}`, null, el('span.lab', null, label), c);
  const tiltNote = el('div.tiltrow', { hidden: g.control !== 'tilt' }, button('Position neutre ici', () => { ui.tilt.calibrate(); ui.toast('Position neutre enregistrée'); }, { cls: 'sec' }));
  const control = seg('Commandes', [{ id: 'thumb', name: 'Pouce', icon: 'thumb' }, { id: 'buttons', name: 'Boutons', icon: 'buttons' }, (tiltHere(ui) || g.control === 'tilt') && { id: 'tilt', name: 'Inclinaison', icon: 'tilt' }].filter(Boolean), g.control, async (v) => {
    if (v === 'tilt') { const r = await ui.tilt.start(); if (r !== 'ok') { const framed = window !== window.top; if (framed) { refused = true; control.querySelector('[data-v=tilt]').remove(); } ui.toast(framed ? 'L’inclinaison n’est pas disponible dans cette page' : 'Le capteur de mouvement n’a pas répondu. Autorisez l’accès au mouvement, puis réessayez.', 'bad'); control.set(s.get('control')); return; } ui.tilt.calibrate(); } s.set('control', v); tell();
  }, { icons: true, cls: 'col' });
  const how = el('p.note'), tell = () => { const o = { scheme: s.get('control'), left: s.get('leftHanded'), invert: s.get('invert') }; tiltNote.hidden = o.scheme !== 'tilt'; how.replaceChildren(...['steer', 'brake', 'tuck', 'jump', 'trick'].map((k) => el('span', null, howTo(k, o)))); }; tell();
  let asked = false; const wipe = button('Effacer la progression', () => { if (!asked) { asked = true; wipe.lastChild.textContent = 'Confirmer l’effacement'; setTimeout(() => { asked = false; wipe.lastChild.textContent = 'Effacer la progression'; }, 4000); return; } career.reset(); new GhostStore(storage).clear(); storage.set('coached', false); storage.set('trickTip', false); storage.set('learned', { steer: 0, jump: 0 }); storage.set('outfit', null); ui.touch.learned = { steer: 0, jump: 0 }; ui.coach.tipped = undefined; ui.game.skier?.setOutfit?.(0); ui.forget(); ui.toast('Progression effacée'); asked = false; wipe.lastChild.textContent = 'Effacer la progression'; }, { cls: 'sec' });
  const quality = g.quality, buzz = ui.ctx.native?.isApp ? ui.ctx.native.device?.haptics !== false : typeof navigator.vibrate === 'function';      // iPads and Safari cannot vibrate
  const root = el('section.plate.scroll', null, header(ui, 'Réglages'), el('div.wrap', null,
    block('Commandes', control, how, tiltNote, slider('Sensibilité', g.sensitivity, on('sensitivity'), { ends: ['Douce', 'Vive'] }), slider('Aide à l’équilibre', g.assist, on('assist'), { ends: ['Aucune', 'Forte'] }), toggle('Gaucher', g.leftHanded, (v) => { s.set('leftHanded', v); tell(); }, 'Direction à droite, saut à gauche'), toggle('Inverser haut et bas', g.invert, (v) => { s.set('invert', v); tell(); }, 'Tirer pour le schuss, pousser pour freiner'), buzz ? toggle('Vibrations', g.haptics, (v) => { s.set('haptics', v); ui.haptic('medium'); }) : null),
    block('Image', row('Caméra', seg('Caméra', [{ id: 'chase', name: 'Poursuite' }, { id: 'low', name: 'Basse' }, { id: 'fpv', name: 'Skieur' }], g.camera, on('camera'))), row('Qualité', seg('Qualité', [{ id: 'auto', name: 'Auto' }, { id: 'low', name: 'Légère' }, { id: 'medium', name: 'Moyenne' }, { id: 'high', name: 'Haute' }, { id: 'ultra', name: 'Ultra' }], quality, (v) => { s.set('quality', v); ui.toast('Netteté et effets changent tout de suite, les détails au prochain chargement'); }), '.stack'), toggle('Réduire les animations', g.motion, on('motion')), toggle('Contraste renforcé', g.contrast, on('contrast'), 'Fonds opaques et textes plus nets')),
    block('Son', slider('Neige, vent et ambiance', g.sound, on('sound'), { ends: ['Muet', 'Fort'] }), slider('Musique', g.music, on('music'), { ends: ['Muette', 'Forte'] })),
    block('Partie', el('button.rowbtn', { onclick: () => { storage.set('coached', false); ui.toast('La prise en main sera proposée à la prochaine descente'); } }, 'Revoir la prise en main', icon('next')), el('button.rowbtn', { onclick: () => ui.go('privacy') }, 'Confidentialité', icon('next')), el('button.rowbtn', { onclick: () => ui.go('credits') }, 'Crédits et sources', icon('next')), ui.inRun ? null : wipe)));
  return { root, title: 'Réglages' };
}
