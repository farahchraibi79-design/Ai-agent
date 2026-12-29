/** Career challenges. measure(results) -> progress brought by a run; mode 'sum' accumulates over runs, 'max' keeps the best single run. */
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('fr-FR')} ${n > 1 ? many : one}`;
export const CHALLENGES = [
  { id: 'turns', mode: 'sum', goals: [40, 120, 300], xp: 120, text: (g) => `Enchaîner ${plural(g, 'virage')}`, measure: (r) => r.turns ?? 0 },
  { id: 'speed', mode: 'max', goals: [80, 100, 120, 135], xp: 140, text: (g) => `Atteindre ${g} km/h`, measure: (r) => r.topSpeed ?? 0 },
  { id: 'drop', mode: 'sum', goals: [1500, 5000, 12000], xp: 130, text: (g) => `Descendre ${g.toLocaleString('fr-FR')} m de dénivelé`, measure: (r) => r.drop ?? 0 },
  { id: 'clean', mode: 'max', goals: [1], xp: 160, text: () => 'Finir une course sans manquer une porte', measure: (r) => (r.race && !r.dnf && r.missed === 0 ? 1 : 0) },
  { id: 'air', mode: 'max', goals: [1.2, 1.8, 2.4], xp: 130, text: (g) => `Rester ${g.toLocaleString('fr-FR')} s en l’air sur un saut`, measure: (r) => r.bestAir ?? 0 },
  { id: 'trick360', mode: 'max', goals: [360, 720], xp: 170, text: (g) => `Réussir un ${g}`, measure: (r) => Math.max(0, ...(r.tricks ?? []).map((t) => +(t.name.match(/\d{3,4}/)?.[0] ?? 0))) },
  { id: 'flip', mode: 'max', goals: [1], xp: 170, text: () => 'Réussir un salto', measure: (r) => ((r.tricks ?? []).some((t) => /flip|Cork/.test(t.name)) ? 1 : 0) },
  { id: 'score', mode: 'max', goals: [3000, 8000, 15000], xp: 140, text: (g) => `Marquer ${g.toLocaleString('fr-FR')} points en descente libre`, measure: (r) => (r.mode === 'free' ? r.score ?? 0 : 0) },
  { id: 'escape', mode: 'max', goals: [40, 80], xp: 150, text: (g) => `Tenir ${g} s devant l’avalanche`, measure: (r) => (r.mode === 'avalanche' ? r.time ?? 0 : 0) },
  { id: 'nofall', mode: 'sum', goals: [3, 8], xp: 120, text: (g) => `Finir ${plural(g, 'descente')} sans chute`, measure: (r) => (!r.crashes && !r.dnf && (r.distance ?? 0) > 600 ? 1 : 0) },
  { id: 'duel', mode: 'sum', goals: [1, 4], xp: 150, text: (g) => `Gagner ${plural(g, 'duel')}`, measure: (r) => (r.mode === 'duel' && r.won ? 1 : 0) },
  { id: 'combo', mode: 'max', goals: [4, 7], xp: 130, text: (g) => `Atteindre un enchaînement ×${g}`, measure: (r) => r.bestCombo ?? 0 },
  { id: 'gforce', mode: 'max', goals: [2, 2.8], xp: 130, text: (g) => `Encaisser ${g.toLocaleString('fr-FR')} g dans un virage`, measure: (r) => r.maxG ?? 0 },
];
export const challenge = (id) => CHALLENGES.find((c) => c.id === id);
