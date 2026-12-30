/** First module of the page: guesses the mountain that will be shown and starts its downloads and workers while the rest of the code is still arriving. */
import { openMountain } from './mountain.js';
import { note } from './perf.js';
import { guard, pickQuality } from './quality.js';
import { loadSelection } from '../ui/data.js';

try {
  const params = new URLSearchParams(location.search), shot = params.has('shot'), id = shot ? params.get('map') ?? 'chamonix' : loadSelection().map;      // the very choice of the menu: unlocked, existing
  note('early', 0, performance.now()); if (!shot) guard.start(); if (!params.has('noearly') && !guard.tired) openMountain(id, pickQuality(params));
} catch (e) { console.warn('early', e); }
