/** Persistent key/value store: localStorage, mirrored to the native app when there is one. Never throws. */
const PREFIX = 'verticale.';
export const storage = {
  get(key, fallback) {
    try { const v = localStorage.getItem(PREFIX + key); return v === null ? fallback : JSON.parse(v); } catch { return fallback; }
  },
  set(key, value) {
    const s = JSON.stringify(value);
    try { localStorage.setItem(PREFIX + key, s); } catch { /* private mode or quota */ }
    try { globalThis.webkit?.messageHandlers?.verticale?.postMessage({ type: 'store', key: PREFIX + key, value: s }); } catch { /* web */ }
  },
};
