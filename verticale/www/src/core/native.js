/** Bridge to the iOS app (WKWebView message handler "verticale"); every call degrades gracefully in a plain browser. */
const post = (m) => { try { globalThis.webkit.messageHandlers.verticale.postMessage(m); return true; } catch { return false; } };
export const native = {
  get isApp() { return Boolean(globalThis.webkit?.messageHandlers?.verticale); },
  /** kind: 'light'|'medium'|'heavy'|'success'|'error'|'selection'|'edge' ; intensity 0..1 */
  haptic(kind, intensity = 1) { post({ type: 'haptic', kind, intensity }); },
  keepAwake(on) { post({ type: 'awake', on }); },
  submitScore(board, value) { post({ type: 'score', board, value }); },
};
