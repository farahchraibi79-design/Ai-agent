/**
 * Worker pool of the loading screens. Jobs are pure functions in core/jobs/*.js, loaded by the worker that needs them; each worker does one at a time.
 *   await run('texture', data, { transfer, lane, last, urgent, on })
 * lane: jobs of the same lane run in the same worker, in order, and may share state (the near grid stays in its worker until the forest is planted). That
 * worker takes nothing else until the job marked `last` has been handed in. urgent: before the others. on(name, value): partial results, as soon as they are
 * ready. closePool() frees the memory of the workers when everything is loaded.
 */
import { note, perf } from './perf.js';

const SIZE = Math.min(4, Math.max(2, globalThis.navigator?.hardwareConcurrency ?? 4)), lanes = new Map();
let workers = [], queue = [], seq = 0;

function spawn() {
  const w = new Worker(new URL('./pool.worker.js', import.meta.url), { type: 'module' }); w.job = null; w.lane = null; workers.push(w);
  w.onmessage = ({ data }) => {
    const c = w.job; if (!c || c.id !== data.id) return; if (data.name) { c.on?.(data.name, data.value); return; }
    w.job = null; if (perf.on && data.clock) { const d = data.clock[0] - performance.timeOrigin; note(c.task, data.clock[1] + d, data.clock[2] + d, 'w'); } data.error ? c.no(new Error(`${c.task}: ${data.error}`)) : c.ok(data.value); pump();
  };
  w.onerror = (e) => { const c = w.job; w.job = null; c?.no(new Error(e.message || 'worker failed')); pump(); }; return w;
}
/** Gives the next jobs to the free workers. */
function pump() {
  for (let i = 0; i < queue.length; i++) {
    const c = queue[i]; let w = null;
    if (c.lane) { w = lanes.get(c.lane) ?? null; if (w?.job) continue; if (!w) { w = workers.find((x) => !x.job && !x.lane) ?? (workers.length < SIZE ? spawn() : null); if (!w) continue; lanes.set(c.lane, w); w.lane = c.lane; } if (c.last) { lanes.delete(c.lane); w.lane = null; } }
    else { w = workers.find((x) => !x.job && !x.lane) ?? (workers.length < SIZE ? spawn() : null); if (!w) continue; }
    queue.splice(i--, 1); w.job = c; w.postMessage({ id: c.id, task: c.task, data: c.data }, c.transfer); c.data = c.transfer = null;
  }
}
export function run(task, data, { transfer = [], lane = null, last = false, urgent = false, on = null } = {}) {
  return new Promise((ok, no) => { const c = { id: ++seq, task, data, transfer, lane, last, on, ok, no }; urgent ? queue.unshift(c) : queue.push(c); pump(); });
}
/** Ends the idle workers; the next run() starts new ones. */
export function closePool() { if (queue.length || workers.some((w) => w.job)) return false; for (const w of workers) w.terminate(); workers = []; lanes.clear(); return true; }
