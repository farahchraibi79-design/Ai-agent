// The baked sounds and their index stay consistent, light, and complete for what the engine asks for.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
const dir = new URL('../www/assets/audio/', import.meta.url), info = JSON.parse(fs.readFileSync(new URL('audio.json', dir))), src = ['../www/src/core/audio.js', '../www/src/core/audio/mixer.js', '../www/src/core/audio/score.js'].map((f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8')).join('\n');
test('every loop used by the mixer is baked', () => { for (const [, n] of src.matchAll(/L\('([a-z_]+)'/g)) { assert.ok(info.loops[n]?.length > 1, n); assert.ok(fs.existsSync(new URL(`${n}.mp3`, dir)), n); } });
test('music layers share one length and the sprite is well formed', () => {
  const run = ['run_pulse', 'run_drums', 'run_strings', 'run_brass'].map((n) => info.music[n].length); assert.equal(new Set(run).size, 1); let end = 0;
  for (const [n, [at, len]] of Object.entries(info.shots)) { assert.ok(at >= end && len > 0.03, n); end = at + len; } for (const n of ['pole0', 'pole3', 'land2', 'landp1', 'gate3', 'crash1', 'bell4', 'horn', 'beep', 'go', 'out2', 'in2', 'gold', 'tap']) assert.ok(info.shots[n], n);
});
test('the whole sound track stays under 4 MB', () => { const total = fs.readdirSync(dir).reduce((s, f) => s + fs.statSync(new URL(f, dir)).size, 0); assert.ok(total < 4 * 1048576, String(total)); });
