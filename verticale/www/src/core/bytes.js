/**
 * Every binary file of the game (.bin, .glb, pictures of textures) and the data of the mountains are read here, on the page and in the workers: the one place to
 * change if they are ever packed differently. A download that fails, or that receives nothing for 20 s, is tried again twice.
 */
import { LoadError } from './errors.js';

const TRIES = 3, IDLE = 20000, held = new Map();
/** Proof of life for the watchdog of the loading screen (Game.#load): at = time of the last sign, hook = called too (workers tell the page). */
export const pulse = { at: 0, hook: null, beat() { this.at = performance.now(); this.hook?.(); } };
const late = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function attempt(url, outer) {
  const stop = new AbortController(), quit = () => stop.abort(); let idle = setTimeout(quit, IDLE); outer?.addEventListener('abort', quit); const alive = () => { pulse.beat(); clearTimeout(idle); idle = setTimeout(quit, IDLE); };
  try {
    const r = await fetch(url, { signal: stop.signal }); alive(); if (!r.ok) throw Object.assign(new LoadError('network', `${r.status} ${url}`), { final: r.status < 500 && r.status !== 408 && r.status !== 429 });
    const reader = r.body?.getReader?.(); if (!reader) return await r.arrayBuffer(); const parts = []; let n = 0; for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); n += value.length; alive(); }
    const out = new Uint8Array(n); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out.buffer;
  } finally { clearTimeout(idle); outer?.removeEventListener('abort', quit); }
}
/** signal: gives the download up. */
export async function bytes(url, signal = null) {
  const early = held.get(url); if (early) { held.delete(url); return early; }
  for (let n = 1; ; n++) {
    if (signal?.aborted) throw new LoadError('aborted', url); try { return await attempt(url, signal); }
    catch (e) { if (signal?.aborted) throw new LoadError('aborted', url); if (e.final || n >= TRIES) throw e instanceof LoadError ? e : new LoadError('network', `${e?.message ?? e} ${url}`, e); await late(300 * 4 ** (n - 1)); }
  }
}
/** Starts a download that bytes() will hand over to whoever asks for this address next. */
export function ahead(url) { let p = held.get(url); if (!p) { p = bytes(url); held.set(url, p); p.catch(() => held.delete(url)); } return p; }
/** Lets go of what nobody came for. */
export const forget = () => held.clear();
export const json = async (url, signal) => JSON.parse(new TextDecoder().decode(await bytes(url, signal)));
export const gunzip = (buffer) => new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
/** Same as bytes(), unpacked when the file is a gzip archive. */
export async function unpacked(url, signal) { const b = await bytes(url, signal), h = new Uint8Array(b, 0, 2); return h[0] === 0x1f && h[1] === 0x8b ? gunzip(b) : b; }
