/** Static game data shown by the interface and used by the rules. Plain data, no imports. unlock: null = available from the start, or {level}. */
export const MODES = [
  { id: 'free', name: 'Descente libre', short: 'Libre', text: 'Toute la montagne, sans chrono. Enchaînez les virages, prenez de la vitesse, jouez avec le terrain.', scored: true, unlock: null },
  { id: 'gs', name: 'Géant', short: 'Géant', text: 'De grands virages coupés entre des portes espacées. L’école de la trajectoire.', unlock: null },
  { id: 'sl', name: 'Slalom', short: 'Slalom', text: 'Des portes serrées, un rythme fou. Les virages se touchent, les jambes ne se reposent jamais.', unlock: { level: 2 } },
  { id: 'dh', name: 'Descente', short: 'Descente', text: 'Plus de cent à l’heure, en position de recherche de vitesse. La ligne se choisit longtemps avant la porte.', unlock: { level: 3 } },
  { id: 'park', name: 'Freestyle', short: 'Freestyle', text: 'Des sauts, des rotations, des grabs. La réception fait la note.', scored: true, unlock: null },
  { id: 'avalanche', name: 'Avalanche', short: 'Avalanche', text: 'La plaque vient de casser au-dessus de vous. Il faut gagner la vallée avant elle.', unlock: { level: 2 } },
  { id: 'duel', name: 'Duel', short: 'Duel', text: 'Le même tracé, au même instant, contre un rival ou contre votre meilleur temps.', unlock: { level: 2 } },
  { id: 'school', name: 'École de ski', short: 'École', text: 'Cinq exercices courts sur la pente la plus douce de la montagne : glisser, tourner, couper, freiner, sauter.', unlock: null },
];

export const DISCIPLINES = {
  sl: { id: 'sl', name: 'Slalom', skis: 'slalom', gate: 'piquets', pace: 11.5 },
  gs: { id: 'gs', name: 'Slalom géant', skis: 'geant', gate: 'portes', pace: 17.5 },
  dh: { id: 'dh', name: 'Descente', skis: 'descente', gate: 'portes', pace: 26 },
  park: { id: 'park', name: 'Freestyle', skis: 'freestyle', gate: null, pace: 12 },
  free: { id: 'free', name: 'Descente libre', skis: 'allmountain', gate: null, pace: 15 },
};

export const MOUNTAINS = [
  { id: 'chamonix', name: 'Chamonix', peak: 'Mont Blanc', altitude: 4806, country: 'France', tagline: 'Le Brévent, face au toit de l’Europe.', unlock: null },
  { id: 'zermatt', name: 'Zermatt', peak: 'Cervin', altitude: 4478, country: 'Suisse', tagline: 'La neige des glaciers sous la pyramide du Cervin.', unlock: { level: 2 } },
  { id: 'kitzbuhel', name: 'Kitzbühel', peak: 'Hahnenkamm', altitude: 1712, country: 'Autriche', tagline: 'La montagne des descendeurs.', unlock: { level: 3 } },
];

/** `ski` is the key of the physics SKIS table. stats 0..10. */
export const SKI_SETS = [
  { id: 'allmountain', ski: 'allmountain', name: 'Polyvalent', length: 177, waist: 82, radius: 17, text: 'Facile partout, sur piste comme à côté.', stats: { vitesse: 6, accroche: 6, maniabilite: 8, poudre: 6, sauts: 6 }, unlock: null },
  { id: 'geant', ski: 'geant', name: 'Géant', length: 193, waist: 65, radius: 30, text: 'Long et stable, il tient la courbe à grande vitesse.', stats: { vitesse: 8, accroche: 9, maniabilite: 5, poudre: 2, sauts: 4 }, unlock: null },
  { id: 'slalom', ski: 'slalom', name: 'Slalom', length: 165, waist: 67, radius: 13, text: 'Court et nerveux, il change de carre dans l’instant.', stats: { vitesse: 5, accroche: 10, maniabilite: 9, poudre: 1, sauts: 4 }, unlock: { level: 2 } },
  { id: 'freestyle', ski: 'freestyle', name: 'Freestyle', length: 175, waist: 88, radius: 18, text: 'Double spatule, léger en rotation, indulgent à la réception.', stats: { vitesse: 5, accroche: 5, maniabilite: 8, poudre: 6, sauts: 10 }, unlock: { level: 3 } },
  { id: 'freeride', ski: 'freeride', name: 'Poudreuse', length: 186, waist: 108, radius: 22, text: 'Large au patin, il flotte là où les autres s’enfoncent.', stats: { vitesse: 7, accroche: 4, maniabilite: 6, poudre: 10, sauts: 8 }, unlock: { level: 4 } },
  { id: 'descente', ski: 'descente', name: 'Descente', length: 218, waist: 69, radius: 50, text: 'Fait pour une seule chose : aller vite.', stats: { vitesse: 10, accroche: 8, maniabilite: 2, poudre: 2, sauts: 5 }, unlock: { level: 5 } },
];

/** skill feeds the autopilot. patience: s of lead after which he checks his speed and lets the player come back (absent: never). xp = reward for a win. */
export const RIVALS = [
  { id: 'facile', name: 'Lucas', title: 'Moniteur', skill: 0.1, patience: 0.8, outfit: 1, medal: 'bronze', xp: 60 },
  { id: 'confirme', name: 'Matteo', title: 'Coureur régional', skill: 0.42, patience: 5, outfit: 2, medal: 'silver', xp: 110 },
  { id: 'expert', name: 'Aksel', title: 'Coureur international', skill: 0.9, outfit: 3, medal: 'gold', xp: 180 },
  { id: 'ghost', name: 'Votre fantôme', title: 'Votre meilleur temps', skill: null, outfit: null, medal: null, xp: 60 },
];

export const MEDALS = { gold: 'Or', silver: 'Argent', bronze: 'Bronze' };
/** Points for modes whose course carries no medals of its own. */
export const SCORE_MEDALS = { park: { gold: 7000, silver: 3800, bronze: 1500 }, avalanche: { gold: 1, silver: 0.66, bronze: 0.33 } };
export const TIMES = [{ id: 'morning', name: 'Matin' }, { id: 'noon', name: 'Midi' }, { id: 'afternoon', name: 'Après-midi' }, { id: 'sunset', name: 'Coucher de soleil' }, { id: 'night', name: 'Nocturne' }];
export const WEATHERS = [{ id: 'clear', name: 'Grand beau' }, { id: 'snow', name: 'Neige' }, { id: 'fog', name: 'Jour blanc' }];
export const LEVEL_TITLES = ['Débutant', 'Skieur du dimanche', 'Skieur régulier', 'Bon skieur', 'Très bon skieur', 'Expert', 'Compétiteur', 'Ouvreur', 'Champion', 'Légende'];

/** Exercises of the ski school, in order (modes/school.js). */
export const LESSON_IDS = ['glide', 'turn', 'carve', 'brake', 'jump'];
/** « Grand beau » means blue sky: at night the same weather has another name. */
export const weatherName = (weather, time) => (weather === 'clear' && time === 'night' ? 'Ciel étoilé' : WEATHERS.find((w) => w.id === weather)?.name ?? '');

export const find = (list, id) => list.find((e) => e.id === id) ?? null;
export const isRace = (mode) => mode === 'sl' || mode === 'gs' || mode === 'dh';
const FREE_PER_KM = { gold: 3200, silver: 1700, bronze: 700 };
/** Medal thresholds of a free descent of `metres` (length of the piste), in round numbers of points. */
export const freeMedals = (metres) => Object.fromEntries(Object.entries(FREE_PER_KM).map(([k, v]) => [k, Math.max(100, Math.round((v * metres) / 1000 / 100) * 100)]));
