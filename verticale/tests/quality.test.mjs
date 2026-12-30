// Which graphics tier a device gets, and what is remembered of its troubles.
import test from 'node:test';
import assert from 'node:assert/strict';
import { game } from '../tools/headless-map.mjs';
const set = (k, v) => Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true }), browser = ({ w = 390, h = 844, dpr = 3, cores = 4, touch = 5 } = {}) => { set('screen', { width: w, height: h }); set('devicePixelRatio', dpr); set('navigator', { hardwareConcurrency: cores, maxTouchPoints: touch }); };
set('addEventListener', () => {}); set('document', { hidden: false, addEventListener() {} }); browser();
const { guard, pickQuality, proof, strain, tierOf } = await game('core/quality.js'), { storage } = await game('core/storage.js'), auto = (q = '') => pickQuality(new URLSearchParams(q)).tier, reset = () => { for (const k of ['strain', 'proof', 'losses', 'quality', 'settings', 'alive']) storage.set(k, null); };

test('the app: chip, memory and crashes', () => {
  for (const [model, memoryGB, want] of [['iPhone11,8', 3, 'low'], ['iPhone12,1', 4, 'medium'], ['iPhone14,5', 4, 'medium'], ['iPhone14,2', 6, 'high'], ['iPhone17,1', 8, 'high'], ['iPad12,1', 3, 'medium'], ['iPad13,4', 8, 'high']]) assert.equal(tierOf({ model, memoryGB }), want, model);
  assert.equal(tierOf({ model: 'iPhone17,1', memoryGB: 8, crashes: 1 }), 'medium'); assert.equal(tierOf({ simulator: true }), 'low');
});
test('a browser: phones start on medium and earn high, old ones never, computers by their cores', () => {
  reset(); assert.equal(auto(), 'medium'); proof.set('high'); assert.equal(auto(), 'high'); browser({ dpr: 2 }); assert.equal(auto(), 'medium', 'iPhone 11'); browser({ w: 1920, h: 1080, dpr: 1, cores: 8, touch: 0 }); assert.equal(auto(), 'high'); proof.set('medium'); assert.equal(auto(), 'medium', 'it was too much last time');
  browser({ w: 810, h: 1080, dpr: 2 }); reset(); assert.equal(auto(), 'medium', 'iPad'); assert.equal(auto('q=high'), 'high'); browser();
});
test('each mark of strain costs a tier and fades', () => {
  reset(); proof.set('high'); strain.add(); assert.equal(auto(), 'medium'); strain.add(); strain.add(); assert.equal(auto(), 'low'); strain.ease(); assert.equal(auto(), 'medium'); const s = storage.get('strain'); storage.set('strain', { ...s, at: Date.now() - 4 * 864e5 }); assert.equal(auto(), 'high');
});
test('graphics memory lost: lighter each time, and no endless reloading', () => {
  reset(); storage.set('quality', 'high'); for (let i = 0; i < 2; i++) { guard.lost(); guard.start(); assert.equal(guard.tired, false); } guard.lost(); guard.start(); assert.equal(guard.tired, true); assert.equal(storage.get('quality'), 'auto'); assert.equal(auto(), 'low'); guard.start(); assert.equal(guard.tired, false, 'a tap on the button starts again');
});
test('a page killed during the game leaves a mark, one closed in good order does not', () => { reset(); guard.start(); assert.equal(strain.n, 0); guard.playing(true); guard.start(); assert.equal(strain.n, 1); guard.playing(false); guard.start(); assert.equal(strain.n, 1); });
