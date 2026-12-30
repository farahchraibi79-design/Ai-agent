/** Mode registry. createMode(game, opts) -> object driven by game.js; see base.js for the interface and docs/GAME.md for the rules. */
import { RaceMode } from './race.js';
import { FreeMode } from './free.js';
import { ParkMode } from './park.js';
import { AvalancheMode } from './avalanche.js';
import { DuelMode } from './duel.js';
import { SchoolMode } from './school.js';

/** opts: see game.startRun. mode 'race' = whatever discipline the course has. */
export function createMode(game, opts) {
  let id = opts.mode ?? 'race'; const c = opts.course && game.ctx.map.json.courses?.find((e) => e.id === opts.course); if (id === 'race' && c) id = c.discipline;
  switch (id) {
    case 'free': return new FreeMode(game, opts); case 'park': return new ParkMode(game, opts); case 'avalanche': return new AvalancheMode(game, opts); case 'duel': return new DuelMode(game, opts); case 'school': return new SchoolMode(game, opts);
    default: return new RaceMode(game, opts, id);
  }
}
