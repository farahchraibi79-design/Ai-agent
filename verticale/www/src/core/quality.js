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
const DAY = 864e5, get = (k, d) => storage.get(k, d) ?? d;
/**
 * What this device could not bear on earlier occasions: a page killed by the system, graphics memory lost, a memory warning. Each mark costs one tier (two at most);
 * one goes away after five minutes of good play and one every third day.
 */
export const strain = {
  get n() { const s = get('strain', {}), left = (s.n ?? 0) - Math.floor(Math.max(0, Date.now() - (s.at ?? 0)) / (3 * DAY)); return Math.max(0, Math.min(2, left || 0)); },
  add() { storage.set('strain', { n: Math.min(2, this.n + 1), at: Date.now() }); },
  ease() { const n = this.n; if (n) storage.set('strain', { n: n - 1, at: Date.now() }); },
};
/** What the frame rate has shown (Game.onRunEnd): 'high' = a phone in a browser held 60 frames per second on medium, 'medium' = it did not on high. Forgotten after a month. */
export const proof = {
  get tier() { const p = get('proof', {}); return Date.now() - (p.at ?? 0) < 30 * DAY ? p.tier ?? null : null; },
  set(tier) { if (tier !== this.tier) storage.set('proof', { tier, at: Date.now() }); },
};
const phone = () => Math.min(screen.width, screen.height) < 500 && (navigator.maxTouchPoints ?? 0) > 0;
/** May this browser be offered 'high' after a good run? Phones with a screen of three pixels per point: the others have the memory of an iPhone 11 or less. */
export const promotable = () => !globalThis.__verticaleHost && phone() && (globalThis.devicePixelRatio ?? 1) >= 3;
/**
 * 'auto': from the facts of the app (__verticaleHost.device), else from what a browser tells, which is little: Safari reports 4 cores for every iPhone and hides the
 * model, so a phone starts on medium and gets high at the next visit once it has proved itself. Marks of strain lower the result in both.
 */
export function pickQuality(params) {
  const want = params.get('q') ?? storage.get('quality', 'auto'); if (TIERS[want]) return { ...TIERS[want] };
  const d = globalThis.__verticaleHost?.device ?? native.device, t = d ? tierOf(d) : phone() ? (promotable() && proof.tier === 'high' ? 'high' : 'medium') : proof.tier === 'medium' ? 'medium' : tierOf({ cores: globalThis.navigator?.hardwareConcurrency ?? 4 });
  return { ...TIERS[ORDER[Math.max(0, ORDER.indexOf(t) - strain.n)]] };
}
/**
 * Notices what nobody tells. In a browser: the system killed the page ('alive' is set while a mountain is on the screen and taken away when the page leaves in good
 * order). Everywhere: the graphics memory was lost again and again.
 */
export const guard = {
  on: false, since: 0, /** Three losses in two minutes: starting again would only do the same. A tap on « Réessayer » then starts afresh, on automatic quality. */ tired: false,
  start() {
    this.tired = giveIn(); if (globalThis.__verticaleHost) return; if (storage.get('alive', false)) strain.add(); storage.set('alive', false);
    const off = () => { storage.set('alive', false); this.good(); }; addEventListener('pagehide', off); document.addEventListener('visibilitychange', () => { if (document.hidden) off(); else storage.set('alive', this.on); });
  },
  /** A mountain is on the screen. */
  playing(v) { if (v && !this.on) this.since = performance.now(); this.on = v; if (!globalThis.__verticaleHost) storage.set('alive', v && !document.hidden); },
  /** Five minutes without trouble wipe out one mark. */
  good() { if (this.on && performance.now() - this.since > 3e5) { strain.ease(); this.since = performance.now(); } },
  /** The WebGL context is gone. */
  lost() { strain.add(); this.since = performance.now(); storage.set('losses', [...get('losses', []).filter((t) => Date.now() - t < 12e4), Date.now()]); },
};
function giveIn() {
  const l = get('losses', []).filter((t) => Date.now() - t < 12e4); if (l.length < 3) return false; storage.set('losses', []); if (storage.get('quality', 'auto') !== 'auto') storage.set('quality', 'auto');
  const s = storage.get('settings', null); if (s?.quality) storage.set('settings', { ...s, quality: 'auto' }); return true;
}
