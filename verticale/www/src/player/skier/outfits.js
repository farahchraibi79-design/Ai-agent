/**
 * Ski wear. Colours are sRGB. `cloth` = [main, yoke and shoulders, sides and forearms, zips and bindings] for the jacket (or race suit),
 * `pants` the same four zones (main, knee panel, ankle guard, trims). Painted gear = [first colour, second colour].
 * `lens` = [facing colour, grazing colour] of the mirror coating. `suit: 'race'` swaps the shell for a downhill suit with a bib.
 * `race` = what the same person wears between the gates when it is not simply derived from these colours (raceKit).
 */
export const OUTFITS = [
  { id: 'aiguille', name: 'Aiguille rouge', text: 'Veste coque vermillon, pantalon graphite, écran bleu glacier.', swatch: ['#c8351b', '#262a30', '#eceff0'],
    race: { cloth: ['#cf2f1c', '#2a2e36', '#f1f2f1', '#2a2e36'] },
    cloth: ['#c4331a', '#a32614', '#23272d', '#15171b'], pants: ['#24282e', '#1a1d22', '#121417', '#0e0f12'], helmet: ['#e9ecec', '#d7dbdc'], frame: ['#17191d', '#c4331a'], lens: ['#2f8fd6', '#7a3fd0'], gloves: ['#1c1e22', '#c4331a'], boots: ['#dfe3e4', '#c4331a'], ski: { design: 'arete', colors: ['#c4331a', '#f2f0ea', '#1b1e23'] }, pole: ['#1d2024', '#c4331a'], pack: null },
  { id: 'moniteur', name: 'Moniteur', text: 'Rouge franc, épaules bleu nuit : la silhouette qu’on suit les yeux fermés.', swatch: ['#b3121d', '#16233d', '#b3121d'],
    cloth: ['#b3121d', '#14213b', '#b3121d', '#e8e6df'], pants: ['#14213b', '#101b31', '#0d1526', '#0a0f1a'], helmet: ['#b3121d', '#14213b'], frame: ['#eceae4', '#14213b'], lens: ['#e07a1f', '#c22a4c'], gloves: ['#16181d', '#b3121d'], boots: ['#1c1f25', '#b3121d'], ski: { design: 'bandes', colors: ['#14213b', '#b3121d', '#f1efe8'] }, pole: ['#b3121d', '#14213b'], pack: null },
  { id: 'regional', name: 'Équipe régionale', text: 'Combinaison de course bleu roi et dossard.', suit: 'race', bib: 23, swatch: ['#1b49a8', '#f2f4f5', '#0d1a36'],
    cloth: ['#1b49a8', '#0d1a36', '#e9edf0', '#0d1a36'], pants: ['#1b49a8', '#0d1a36', '#e9edf0', '#0d1a36'], bibColors: ['#f3f4f2', '#1b49a8'], helmet: ['#f0f2f3', '#1b49a8'], frame: ['#0f1a33', '#1b49a8'], lens: ['#d99a1e', '#c8452a'], gloves: ['#e9edf0', '#1b49a8'], boots: ['#1b49a8', '#f0f2f3'], ski: { design: 'course', colors: ['#1b49a8', '#0d1a36', '#eef1f3'] }, pole: ['#1b49a8', '#f0f2f3'], pack: null },
  { id: 'nordique', name: 'Descendeur', text: 'Combinaison de vitesse rouge et noire, dossard numéro 7.', suit: 'race', bib: 7, swatch: ['#c0121f', '#111215', '#f4f4f2'],
    cloth: ['#c0121f', '#111215', '#f0efec', '#111215'], pants: ['#111215', '#c0121f', '#f0efec', '#111215'], bibColors: ['#f2c414', '#111215'], helmet: ['#c0121f', '#f0efec'], frame: ['#f0efec', '#c0121f'], lens: ['#c9562a', '#7e2f86'], gloves: ['#111215', '#c0121f'], boots: ['#c0121f', '#111215'], ski: { design: 'course', colors: ['#c0121f', '#111215', '#f4f4f2'] }, pole: ['#c9ccd0', '#c0121f'], pack: null },
  { id: 'merdeglace', name: 'Mer de glace', text: 'Pétrole et bleu glacier, sac de randonnée, écran cuivre.', swatch: ['#0f5a6b', '#8fc3c9', '#152a33'],
    cloth: ['#0f5a6b', '#7fb7bf', '#0b3a47', '#0a1f27'], pants: ['#132a33', '#0f2129', '#0b181e', '#081115'], helmet: ['#143944', '#0f5a6b'], frame: ['#0f1c21', '#7fb7bf'], lens: ['#d0702b', '#8c2f5c'], gloves: ['#14191c', '#0f5a6b'], boots: ['#17343d', '#7fb7bf'], ski: { design: 'crevasse', colors: ['#0f5a6b', '#a9d5d8', '#0a1f27'] }, pole: ['#152a33', '#7fb7bf'], pack: ['#1b2f36', '#d0702b'] },
  { id: 'meleze', name: 'Mélèze', text: 'Ocre d’automne et vert forêt, sac de freeride.', swatch: ['#c98a1b', '#23392c', '#ece6d6'],
    cloth: ['#c4861c', '#8f5b14', '#23392c', '#16221b'], pants: ['#23392c', '#1b2d23', '#15231b', '#0e1712'], helmet: ['#e6dfcd', '#cfc6b0'], frame: ['#1b2620', '#c4861c'], lens: ['#3c8f5b', '#1f5a8c'], gloves: ['#7a4a22', '#23392c'], boots: ['#23392c', '#c4861c'], ski: { design: 'foret', colors: ['#23392c', '#c4861c', '#ece6d6'] }, pole: ['#16221b', '#c4861c'], pack: ['#23392c', '#c4861c'] },
  { id: 'edelweiss', name: 'Edelweiss', text: 'Laine écrue et gris de roche, tout en discrétion.', swatch: ['#dcd6c8', '#5d6266', '#3a3f43'],
    cloth: ['#d2ccbd', '#e2ddd1', '#6a6f72', '#3a3f43'], pants: ['#565b5f', '#4a4f53', '#3a3f43', '#2a2e31'], helmet: ['#4a4f53', '#3a3f43'], frame: ['#e2ddd1', '#565b5f'], lens: ['#a9a08c', '#4f6f86'], gloves: ['#8a6a48', '#6d5236'], boots: ['#e6e2d8', '#6a6f72'], ski: { design: 'grain', colors: ['#d9d2c2', '#4a4f53', '#a97b45'] }, pole: ['#a97b45', '#4a4f53'], pack: null },
  { id: 'genepi', name: 'Génépi', text: 'Vert lichen, violet de gentiane et petit sac.', swatch: ['#7f8f5a', '#4a3f6e', '#2a2f26'],
    cloth: ['#75854f', '#4a3f6e', '#5f6d40', '#25291f'], pants: ['#2b3026', '#24281f', '#1b1e17', '#12140f'], helmet: ['#2b3026', '#4a3f6e'], frame: ['#25291f', '#75854f'], lens: ['#7a4fd0', '#2f9a86'], gloves: ['#25291f', '#4a3f6e'], boots: ['#d8dacb', '#4a3f6e'], ski: { design: 'arete', colors: ['#4a3f6e', '#a9b77f', '#1b1e17'] }, pole: ['#25291f', '#75854f'], pack: ['#4a3f6e', '#a9b77f'] },
  { id: 'nuit', name: 'Nuit polaire', text: 'Bleu nuit, noir et un filet orange. Fait pour la descente nocturne.', swatch: ['#1a2f57', '#0f1218', '#e2661a'],
    cloth: ['#1a2f57', '#10192c', '#10192c', '#e2661a'], pants: ['#0f1218', '#141923', '#0b0d12', '#e2661a'], helmet: ['#10141c', '#1a2f57'], frame: ['#0f1218', '#e2661a'], lens: ['#c23a7a', '#3a49c8'], gloves: ['#10141c', '#1a2f57'], boots: ['#14171d', '#e2661a'], ski: { design: 'bandes', colors: ['#10192c', '#e2661a', '#2b4a86'] }, pole: ['#14171d', '#e2661a'], pack: null },
  { id: 'crepuscule', name: 'Crépuscule', text: 'Prune et abricot, comme les cimes à la dernière benne.', swatch: ['#6d2440', '#e3a06a', '#2a1a2a'],
    cloth: ['#6d2440', '#d99560', '#4c182d', '#2a1a22'], pants: ['#2d2230', '#251b28', '#1c141e', '#120d14'], helmet: ['#ded8d3', '#6d2440'], frame: ['#2a1a22', '#d99560'], lens: ['#d98a3a', '#a1336b'], gloves: ['#2a1a22', '#6d2440'], boots: ['#2d2230', '#d99560'], ski: { design: 'crevasse', colors: ['#d99560', '#6d2440', '#f0e6da'] }, pole: ['#2a1a22', '#d99560'], pack: ['#2d2230', '#d99560'] },
];

/** Relative luminance of a hex colour, 0..1 (sRGB values, good enough to choose a contrast). */
const light = (c) => { const n = parseInt(c.slice(1), 16); return ((n >> 16) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11) / 255; };
const kits = new Map();
/** Race day: the tight suit, bib, clean helmet and racing skis in the colours of an ordinary outfit. A race suit is returned as it is. */
export function raceKit(o) {
  if (o.suit === 'race') return o; let k = kits.get(o); if (k) return k;
  const [main, yoke] = o.cloth, dark = [o.pants[0], o.cloth[2], o.cloth[3], '#15171b'].find((c) => light(c) < 0.2) ?? '#15171b', accent = light(main) < 0.55 ? '#eef0f0' : dark, bib = 11 + OUTFITS.indexOf(o) * 4;
  kits.set(o, (k = { ...o, suit: 'race', bib, cloth: [main, dark, accent, dark], bibColors: ['#f3f4f2', light(main) < 0.45 ? main : dark], helmet: [o.helmet[0], main], gloves: [dark, main], boots: [light(o.boots[0]) > 0.5 ? o.boots[0] : main, dark], ski: { design: 'course', colors: [main, dark, light(main) < 0.55 ? '#eef0f0' : '#f7f7f4'] }, pack: null, yoke, ...o.race })); return k;
}
