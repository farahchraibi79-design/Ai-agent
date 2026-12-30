// What a first visit costs, and the list of modules in index.html.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { block, current, modules } from '../tools/preload.mjs';
const WWW = fileURLToPath(new URL('../www/', import.meta.url)), size = (dir, skip = /$^/) => readdirSync(path.join(WWW, dir), { withFileTypes: true, recursive: true }).filter((e) => e.isFile() && !skip.test(path.join(e.parentPath, e.name))).reduce((n, e) => n + statSync(path.join(e.parentPath, e.name)).size, 0);

test('index.html lists every module (else run node tools/preload.mjs)', () => { assert.ok(modules().length > 100); assert.equal(current(), block()); });
test('weight: the whole game at most 65 MB, a first visit at most 25 MB', () => {
  // Every host sends text compressed; the other files are already packed. A first visit = everything but the other mountains, skies, menu pictures and the racing suit (`node tools/download.mjs` measures the real thing).
  const sent = (f) => (/\.(js|css|html|json|svg)$/.test(f) ? gzipSync(readFileSync(f)).length : statSync(f).size), sum = (dir, skip = /$^/) => readdirSync(path.join(WWW, dir), { withFileTypes: true, recursive: true }).map((e) => path.join(e.parentPath, e.name)).filter((f) => statSync(f).isFile() && !skip.test(f)).reduce((n, f) => n + sent(f), 0);
  assert.ok(size('.') < 65e6, `${size('.')}`); const map = Math.max(...readdirSync(`${WWW}assets/maps`).map((id) => sum(`assets/maps/${id}`))), first = sum('.', /assets\/(maps|sky|ui)\/|\/race_/) + map + 0.35e6;
  assert.ok(first < 25e6, `${(first / 1e6).toFixed(1)} MB`);
});
