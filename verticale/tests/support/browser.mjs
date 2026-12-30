// What the loading code needs of a browser, for Node.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Worker as Thread } from 'node:worker_threads';
/** net.fail(url, n) -> true: the nth request for that file is lost. */
export const net = { fail: null, seen: new Map(), log: [] };
globalThis.fetch = async (url, { signal } = {}) => {
  url = String(url); const n = (net.seen.get(url) ?? 0) + 1; net.seen.set(url, n); net.log.push(url); await null; if (signal?.aborted) throw new DOMException('aborted', 'AbortError'); if (net.fail?.(url, n)) throw new TypeError('Failed to fetch');
  try { return new Response(await readFile(fileURLToPath(url))); } catch { return new Response('', { status: 404 }); }
};
globalThis.createImageBitmap ??= async () => ({ width: 64, height: 64, close() {} });
globalThis.OffscreenCanvas ??= class { constructor(w, h) { this.width = w; this.height = h; } getContext() { const c = this; return { drawImage() {}, getImageData: () => ({ data: new Uint8ClampedArray(c.width * c.height * 4).fill(128) }) }; } };
/** Worker of the page. boot.fail(n) -> true: the script of the nth worker does not arrive. */
export const boot = { fail: null, made: 0, alive: 0 };
export class Worker {
  constructor(url) {
    const n = ++boot.made; if (boot.fail?.(n)) { setTimeout(() => this.onerror?.({ message: '' }), 5); return; } boot.alive++; const t = (this.thread = new Thread(new URL('./worker.mjs', import.meta.url), { workerData: { url: String(url) } }));
    t.on('message', (data) => this.onmessage?.({ data })); t.on('error', (e) => this.onerror?.({ message: e.message }));
  }
  postMessage(m, t) { if (this.thread) this.thread.postMessage(m, t); else structuredClone(m, { transfer: t }); }
  terminate() { if (this.thread) { boot.alive--; this.thread.terminate(); this.thread = null; } }
}
