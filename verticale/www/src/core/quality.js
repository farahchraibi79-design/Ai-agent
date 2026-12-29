/** Graphics tiers. `?q=low|medium|high|ultra` forces one; ui settings store 'quality' ('auto' by default). */
import { storage } from './storage.js';
import { native } from './native.js';
export const TIERS = {
  low: { tier: 'low', maxDpr: 1.5, scale: 0.8, shadows: 1024, cascades: 2, msaa: 0, treeDistance: 90, particles: 0.35, tracks: 1024, bloom: false },
  medium: { tier: 'medium', maxDpr: 2, scale: 0.75, shadows: 1024, cascades: 3, msaa: 2, treeDistance: 130, particles: 0.6, tracks: 1024, bloom: true },
  high: { tier: 'high', maxDpr: 2, scale: 0.85, shadows: 2048, cascades: 3, msaa: 4, treeDistance: 180, particles: 1, tracks: 2048, bloom: true },
  ultra: { tier: 'ultra', maxDpr: 3, scale: 0.8, shadows: 2048, cascades: 3, msaa: 4, treeDistance: 260, particles: 1.5, tracks: 2048, bloom: true },
};
export function pickQuality(params) {
  const want = params.get('q') ?? storage.get('quality', 'auto'); if (TIERS[want]) return { ...TIERS[want] };
  const cores = navigator.hardwareConcurrency ?? 4, small = Math.min(screen.width, screen.height) < 500;
  const tier = cores >= 6 ? 'high' : cores >= 4 && small ? 'high' : 'medium';
  return { ...TIERS[(native.device?.crashes ?? 0) > 0 || (native.device?.memoryGB ?? 8) < 3.5 ? (tier === 'high' ? 'medium' : 'low') : tier] }; // the app restarted the page for lack of memory: ask for less
}
