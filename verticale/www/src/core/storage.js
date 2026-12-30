/** Persistent key/value store: localStorage, mirrored to the native app when there is one. Never throws; where storage is refused (sandboxed frame, private mode) values last as long as the page. */
const PREFIX = 'verticale.', memory = new Map();
export const storage = {
  get(key, fallback) {
    let v = memory.get(key) ?? null; if (v === null) try { v = localStorage.getItem(PREFIX + key); } catch { /* refused */ }
    try { if (v !== null) return JSON.parse(v); } catch { /* refused or damaged */ }
    try { return memory.has(key) ? JSON.parse(memory.get(key)) : fallback; } catch { return fallback; }
  },
  set(key, value) {
    const s = JSON.stringify(value); memory.set(key, s);
    try { localStorage.setItem(PREFIX + key, s); memory.delete(key); } catch { memory.set(key, s); /* refused or full */ }
    try { globalThis.webkit?.messageHandlers?.verticale?.postMessage({ type: 'store', key: PREFIX + key, value: s }); } catch { /* web */ }
  },
};
