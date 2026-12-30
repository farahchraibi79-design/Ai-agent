/** Graphics tiers. `?q=low|medium|high|ultra` forces one; ui settings store 'quality' ('auto' by default). */
import { storage } from './storage.js';
import { native } from './native.js';
export const TIERS = {
  low: { tier: 'low', maxDpr: 1.5, scale: 0.8, shadows: 1024, cascades: 2, msaa: 0, treeDistance: 90, particles: 0.35, tracks: 1024, bloom: false },
  medium: { tier: 'medium', maxDpr: 2, scale: 0.75, shadows: 1024, cascades: 3, msaa: 2, treeDistance: 130, particles: 0.6, tracks: 1024, bloom: true },
  high: { tier: 'high', maxDpr: 2, scale: 0.85, shadows: 2048, cascades: 3, msaa: 4, treeDistance: 180, particles: 1, tracks: 2048, bloom: true },
  ultra: { tier: 'ultra', maxDpr: 3, scale: 0.8, shadows: 2048, cascades: 3, msaa: 4, treeDistance: 260, particles: 1.5, tracks: 2048, bloom: true },
};
const ORDER = ['low', 'medium', 'high'];
/** Tier of an iPhone or iPad from its identifier ("iPhone14,5"): the number before the comma follows the chip. iPhone 13 (A15) = 14, iPhone 12 = 13, iPhone 11 = 12; iPad with M1 = 13,4 and later. */
export function tierOf({ model = '', memoryGB = 0, cores = 0, simulator = false, crashes = 0 } = {}) {
  if (simulator) return 'low'; const [, kind, a, b] = /^(iPhone|iPad)(\d+),(\d+)/.exec(model) ?? [], gen = Number(a) + Number(b) / 100;
  let t = kind === 'iPhone' ? (gen >= 14 ? 2 : gen >= 12 ? 1 : 0) : kind === 'iPad' ? (gen >= 13.04 ? 2 : gen >= 11 ? 1 : 0) : cores >= 6 ? 2 : 1;
  if (memoryGB && memoryGB <= 4) t = Math.min(t, 1);                                                       // iOS stops a page that takes too much of 4 GB
  return ORDER[Math.max(0, t - crashes)];
}
/**
 * 'auto': from the facts of the app (__verticaleHost.device), else from what a browser tells. A page that dies in the middle of the game leaves its mark behind
 * (guard below) and the next one asks for less.
 */
export function pickQuality(params) {
  const want = params.get('q') ?? storage.get('quality', 'auto'); if (TIERS[want]) return { ...TIERS[want] };
  const d = globalThis.__verticaleHost?.device ?? native.device, cores = globalThis.navigator?.hardwareConcurrency ?? 4, small = Math.min(screen.width, screen.height) < 500, falls = d ? 0 : storage.get('falls', 0);
  return { ...TIERS[d ? tierOf(d) : tierOf({ cores: cores >= 6 || (cores >= 4 && small) ? 6 : 4, crashes: falls })] };
}
/** In a browser nobody tells us that the system killed the page: 'alive' is set while a mountain is on the screen and taken away when the page leaves in good order. */
export const guard = {
  start() { if (globalThis.__verticaleHost) return; try { if (storage.get('alive', false)) storage.set('falls', Math.min(2, storage.get('falls', 0) + 1)); storage.set('alive', false); const off = () => { storage.set('alive', false); if (this.on && performance.now() - this.since > 3e5 && storage.get('falls', 0)) { storage.set('falls', storage.get('falls', 0) - 1); this.since = performance.now(); } }; addEventListener('pagehide', off); document.addEventListener('visibilitychange', () => { if (document.hidden) off(); else storage.set('alive', this.on); }); } catch { /* no storage */ } },
  on: false, since: 0, playing(v) { if (v && !this.on) this.since = performance.now(); this.on = v; if (!globalThis.__verticaleHost) storage.set('alive', v && !document.hidden); },
};
