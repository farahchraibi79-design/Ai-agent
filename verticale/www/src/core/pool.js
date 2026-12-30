/**
 * Worker pool of the loading screens. Jobs are pure functions in core/jobs/*.js, loaded by the worker that needs them; each worker does one at a time.
 *   await run('texture', data, { transfer, lane, last, urgent, on, group })
 * lane: jobs of the same lane run in the same worker, in order, and may share state (the near grid stays in its worker until the forest is planted). That
 * worker takes nothing else until the job marked `last` has been handed in. urgent: before the others. on(name, value): partial results, as soon as they are
 * ready. group: any object; cancel(group) ends all its jobs. closePool() frees the memory of the workers when everything is loaded.
 * Every promise ends: a worker that does not start is replaced (jobs are only handed to workers that have answered), one that dies takes its job and its lane
 * with it, and they reject with a LoadError.
 */
import { pulse } from './bytes.js';
import { LoadError } from './errors.js';
import { note, perf } from './perf.js';

const SIZE = Math.min(4, Math.max(2, globalThis.navigator?.hardwareConcurrency ?? 4)), STARTS = 4, lanes = new Map();
let workers = [], queue = [], seq = 0, broken = 0;

function spawn() {
  const w = new Worker(new URL('./pool.worker.js', import.meta.url), { type: 'module' }); Object.assign(w, { ready: false, job: null, lane: null, group: null }); workers.push(w);
  w.onmessage = ({ data }) => {
    pulse.beat(); if (data.ready) { w.ready = true; broken = 0; pump(); return; } const c = w.job; if (!c || c.id !== data.id) return; if (data.name) { c.on?.(data.name, data.value); return; }
    w.job = null; if (perf.on && data.clock) { const d = data.clock[0] - performance.timeOrigin; note(c.task, data.clock[1] + d, data.clock[2] + d, 'w'); }
    if (data.error) { c.no(new LoadError(data.kind ?? 'internal', `${c.task}: ${data.error}`)); if (data.dead) { retire(w, new LoadError('worker', c.task)); return; } } else c.ok(data.value); pump();
  };
  w.onerror = (e) => { e.preventDefault?.(); retire(w, new LoadError('worker', e.message || 'a worker did not start')); }; w.onmessageerror = () => retire(w, new LoadError('worker', 'unreadable answer')); return w;
}
const drop = (test, error) => { const out = queue.filter(test); queue = queue.filter((c) => !out.includes(c)); for (const c of out) c.no(error); };
/** This worker is not to be used any more. */
function retire(w, error) {
  const i = workers.indexOf(w); if (i < 0) return; workers.splice(i, 1); w.onmessage = w.onerror = null; w.terminate(); for (const [k, x] of lanes) if (x === w) { lanes.delete(k); drop((c) => c.lane === k, error); }
  const c = w.job; w.job = null; c?.no(error); if (w.ready) return pump(); if (++broken < STARTS) setTimeout(pump, 250 * 2 ** broken); else { broken = 0; drop(() => true, error); }
}
/** Gives the next jobs to the free workers. */
function pump() {
  let short = 0;
  for (let i = 0; i < queue.length; i++) {
    const c = queue[i]; let w = c.lane ? lanes.get(c.lane) : null; if (w?.job) continue; w ??= workers.find((x) => x.ready && !x.job && !x.lane); if (!w) { short++; continue; }
    if (c.lane) { if (c.last) { lanes.delete(c.lane); w.lane = w.group = null; } else { lanes.set(c.lane, w); w.lane = c.lane; w.group = c.group; } }
    queue.splice(i--, 1); w.job = c;
    try { w.postMessage({ id: c.id, task: c.task, data: c.data }, c.transfer); } catch (e) { w.job = null; c.no(new LoadError('internal', `${c.task}: ${e?.message ?? e}`, e)); if (c.lane) { lanes.delete(c.lane); w.lane = w.group = null; } }
    c.data = c.transfer = null;
  }
  for (let n = short - workers.filter((w) => !w.ready).length; n > 0 && workers.length < SIZE; n--) spawn();
}
export function run(task, data, { transfer = [], lane = null, last = false, urgent = false, on = null, group = null } = {}) {
  return new Promise((ok, no) => { const c = { id: ++seq, task, data, transfer, lane, last, on, group, ok, no }; urgent ? queue.unshift(c) : queue.push(c); pump(); });
}
/** Ends the jobs of a group, waiting or running, and frees its lanes. */
export function cancel(group, error = new LoadError('aborted')) { drop((c) => c.group === group, error); for (const w of [...workers]) if (w.group === group || w.job?.group === group) retire(w, error); pump(); }
/** Ends everything, whatever state it is in. */
export function resetPool(error = new LoadError('aborted')) { drop(() => true, error); for (const w of [...workers]) retire(w, error); lanes.clear(); broken = 0; }
/** Ends the idle workers; the next run() starts new ones. */
export function closePool() { if (queue.length || workers.some((w) => w.job)) return false; for (const w of workers) w.terminate(); workers = []; lanes.clear(); return true; }
