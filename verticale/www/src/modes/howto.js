/**
 * What the hands do, in words. One table for the first-run coach (ui/coach.js), the ski school and the settings, so that they never contradict each other.
 * how(gesture, {scheme, left, invert}): scheme = 'thumb' | 'buttons' | 'tilt' | 'keyboard' | 'gamepad'; left = left-handed layout; invert = push and pull swapped.
 * Gestures: steer brake tuck jump, glide and carve (school), trick (in the air).
 */
const cap = (s) => s[0].toUpperCase() + s.slice(1);
export function how(gesture, { scheme = 'thumb', left = false, invert = false } = {}) {
  const steer = left ? 'à droite' : 'à gauche', other = left ? 'à gauche' : 'à droite', pull = invert ? 'poussez le pouce vers le haut' : 'tirez le pouce vers le bas', push = invert ? 'tirez le pouce vers le bas' : 'poussez le pouce vers le haut', jump = `${cap(other)} de l’écran : maintenez, puis relâchez pour sauter`;
  const T = {
    steer: { thumb: 'Glissez le pouce à gauche, puis à droite, pour tourner', buttons: 'Maintenez une flèche pour tourner, puis l’autre', tilt: 'Inclinez l’appareil d’un côté, puis de l’autre', keyboard: 'Flèches gauche et droite pour tourner', gamepad: 'Stick gauche pour tourner' },
    brake: { thumb: `${cap(pull)} pour freiner`, buttons: 'Maintenez le bouton du chasse-neige pour freiner', tilt: `${cap(steer)} de l’écran, ${pull} pour freiner`, keyboard: 'Maintenez la flèche du bas pour freiner', gamepad: 'Maintenez la gâchette gauche pour freiner' },
    tuck: { thumb: `${cap(push)} : schuss, plus de vitesse`, buttons: 'Maintenez le bouton du schuss pour aller plus vite', tilt: `${cap(steer)} de l’écran, ${push} : schuss, plus de vitesse`, keyboard: 'Flèche du haut : schuss, plus de vitesse', gamepad: 'Gâchette droite : schuss, plus de vitesse' },
    jump: { thumb: jump, buttons: 'Maintenez le bouton de saut, puis relâchez', tilt: jump, keyboard: 'Maintenez la barre d’espace, puis relâchez', gamepad: 'Maintenez A, puis relâchez' },
    glide: { thumb: `Posez le pouce, puis ${push.replace(' le pouce', '')}`, buttons: 'Ne touchez à rien, les skis filent tout seuls', tilt: 'Tenez l’appareil bien droit, les skis filent tout seuls', keyboard: 'Flèche du haut pour vous baisser', gamepad: 'Gâchette droite pour vous baisser' },
    carve: { thumb: 'Écartez le pouce sans à-coup et gardez-le de côté jusqu’au bout du virage', buttons: 'Gardez la flèche appuyée jusqu’au bout du virage', tilt: 'Inclinez l’appareil sans à-coup et gardez l’angle', keyboard: 'Gardez la flèche appuyée jusqu’au bout du virage', gamepad: 'Écartez le stick sans à-coup et gardez-le de côté' },
    trick: { thumb: 'En l’air : glissez le pouce pour tourner, gardez-le posé pour un grab', buttons: 'En l’air : flèches pour tourner, bouton de saut pour un grab', tilt: 'En l’air : glissez le pouce pour tourner, gardez-le posé pour un grab', keyboard: 'En l’air : flèches pour tourner et basculer, F pour attraper le ski', gamepad: 'En l’air : stick droit pour les rotations, X, Y ou B pour un grab' },
  }[gesture]; return T[scheme] ?? T.thumb;
}
