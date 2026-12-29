/** Player settings: one object, persisted under 'settings', announced on the bus as `settings {key, value, all}`. */
import { storage } from '../core/storage.js';

const calm = (() => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } })();
export const DEFAULTS = Object.freeze({
  control: 'thumb',        // 'thumb' | 'buttons' | 'tilt'
  sensitivity: 0.5,        // 0..1 joystick travel and tilt range
  invert: false,           // swaps push (tuck) and pull (brake)
  leftHanded: false,       // joystick on the right, jump on the left
  assist: 0.7,             // 0..1 balance and steering help
  haptics: true, sound: 0.8, music: 0.5, camera: 'chase', units: 'kmh', quality: 'auto', motion: calm, contrast: false,
});
let all = { ...DEFAULTS, ...storage.get('settings', null) }, bus = null;
export const settings = {
  attach(b) { bus = b; },
  get all() { return all; },
  get(key) { return all[key]; },
  set(key, value) {
    if (all[key] === value) return; all = { ...all, [key]: value }; storage.set('settings', all);
    if (key === 'quality') storage.set('quality', value);          // read at start-up by core/quality.js
    bus?.emit('settings', { key, value, all });
  },
};
