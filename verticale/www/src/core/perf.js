/**
 * Loading times. `const end = span('terrain')` ... `end()`; workers report theirs with note(). One console line when the first run (or the menu)
 * is on the screen, with ?perf=1 or ?ci=1:  [verticale] load chamonix/low 3120 ms | modules 0+210 | near 212+640 (w) | ...   (name start+duration, ms).
 */
const on = (() => { try { return /[?&](perf|ci)=1/.test(location.search); } catch { return false; } })(), spans = [], t = () => performance.now();
export const perf = { on, spans };
/** Starts a measure; call the result when it is over. */
export function span(name, tag = '') { const start = t(); let open = true; return () => { if (!open) return; open = false; note(name, start, t(), tag); }; }
/** A measure taken elsewhere; times on the clock of this page (performance.now()). */
export function note(name, start, end, tag = '') { spans.push({ name, start, end, tag }); if (on) try { performance.measure(`v:${name}`, { start, end }); } catch { /* old browser */ } }
/** Main-thread part of an async step: `await busy('props', async () => ...)` measures wall time, `now` spans measure code. */
export async function timed(name, fn) { const end = span(name); try { return await fn(); } finally { end(); } }
/** Prints everything measured since the last report. */
export function report(title, extra = {}) {
  const list = spans.splice(0).sort((a, b) => a.start - b.start || a.end - b.end); if (!on || !list.length) return; const from = list[0].start < 3000 ? 0 : list[0].start, r = Math.round;
  console.info(`[verticale] load ${title} ${r(t() - from)} ms | ${list.map((s) => `${s.name} ${r(s.start - from)}+${r(s.end - s.start)}${s.tag ? ` (${s.tag})` : ''}`).join(' | ')}${Object.entries(extra).map(([k, v]) => ` | ${k}=${v}`).join('')}`);
}
