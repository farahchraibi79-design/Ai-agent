/** Settings. Every control applies at once. */
import { el, icon } from '../dom.js';
import { header, seg, toggle, slider, button } from '../parts.js';
import { career } from '../data.js';
import { storage } from '../../core/storage.js';

export function settingsScreen(ui) {
  const s = ui.settings, on = (k) => (v) => s.set(k, v), g = s.all, block = (t, ...k) => el('section.block', null, el('h3', null, t), ...k); const row = (label, c, cls = '') => el(`div.row${cls}`, null, el('span.lab', null, label), c);
  const tiltNote = el('div.tiltrow', { hidden: g.control !== 'tilt' }, button('Position neutre ici', () => { ui.tilt.calibrate(); ui.toast('Position neutre enregistrée'); }, { cls: 'sec' }));
  const control = seg('Commandes', [{ id: 'thumb', name: 'Pouce', icon: 'thumb' }, { id: 'buttons', name: 'Boutons', icon: 'buttons' }, ui.tilt.supported && { id: 'tilt', name: 'Inclinaison', icon: 'tilt' }].filter(Boolean), g.control, async (v) => {
    if (v === 'tilt') { const r = await ui.tilt.start(); if (r !== 'ok') { ui.toast('Le capteur de mouvement n’a pas répondu. Autorisez l’accès au mouvement, puis réessayez.', 'bad'); control.set(s.get('control')); return; } ui.tilt.calibrate(); } s.set('control', v); tiltNote.hidden = v !== 'tilt'; how.textContent = HOW[v];
  }, { icons: true, cls: 'col' });
  const HOW = { thumb: 'Un pouce dirige : gauche et droite pour tourner, bas pour freiner, haut pour le schuss. L’autre pouce : maintenir puis relâcher pour sauter, glisser en l’air pour les figures.', buttons: 'Flèches pour tourner, touches à droite pour le schuss, le frein et le saut.', tilt: 'Inclinez l’appareil pour tourner. Le pouce gauche freine ou accélère, le droit saute.' }, how = el('p.note', null, HOW[g.control]);
  let asked = false; const wipe = button('Effacer la progression', () => { if (!asked) { asked = true; wipe.lastChild.textContent = 'Confirmer l’effacement'; setTimeout(() => { asked = false; wipe.lastChild.textContent = 'Effacer la progression'; }, 4000); return; } career.reset(); storage.set('coached', false); storage.set('learned', { steer: 0, jump: 0 }); ui.toast('Progression effacée'); asked = false; wipe.lastChild.textContent = 'Effacer la progression'; }, { cls: 'sec' });
  const quality = g.quality;
  const root = el('section.plate.scroll', null, header(ui, 'Réglages'), el('div.wrap', null,
    block('Commandes', control, how, tiltNote, slider('Sensibilité', g.sensitivity, on('sensitivity'), { ends: ['Douce', 'Vive'] }), slider('Aide à l’équilibre', g.assist, on('assist'), { ends: ['Aucune', 'Forte'] }), toggle('Gaucher', g.leftHanded, on('leftHanded'), 'Direction à droite, saut à gauche'), toggle('Inverser haut et bas', g.invert, on('invert'), 'Tirer pour le schuss, pousser pour freiner'), toggle('Vibrations', g.haptics, (v) => { s.set('haptics', v); ui.haptic('medium'); })),
    block('Image', row('Caméra', seg('Caméra', [{ id: 'chase', name: 'Poursuite' }, { id: 'low', name: 'Basse' }, { id: 'fpv', name: 'Skieur' }], g.camera, on('camera'))), row('Qualité', seg('Qualité', [{ id: 'auto', name: 'Auto' }, { id: 'low', name: 'Légère' }, { id: 'medium', name: 'Moyenne' }, { id: 'high', name: 'Haute' }, { id: 'ultra', name: 'Ultra' }], quality, (v) => { s.set('quality', v); ui.toast('Netteté et effets changent tout de suite, les détails au prochain chargement'); }), '.stack'), toggle('Réduire les animations', g.motion, on('motion')), toggle('Contraste renforcé', g.contrast, on('contrast'), 'Fonds opaques et textes plus nets')),
    block('Son', slider('Neige, vent et ambiance', g.sound, on('sound'), { ends: ['Muet', 'Fort'] }), slider('Musique', g.music, on('music'), { ends: ['Muette', 'Forte'] })),
    block('Partie', el('button.rowbtn', { onclick: () => { storage.set('coached', false); ui.toast('La prise en main sera proposée à la prochaine descente'); } }, 'Revoir la prise en main', icon('next')), el('button.rowbtn', { onclick: () => ui.go('credits') }, 'Crédits et sources', icon('next')), wipe)));
  return { root, title: 'Réglages' };
}
