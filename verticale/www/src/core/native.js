/**
 * Bridge between the game and the iOS app. In a plain browser every call degrades gracefully; nothing here ever throws.
 *
 * Game → app (all optional to call, all safe everywhere)
 *   native.isApp                     true inside the iOS app
 *   native.device                    null in a browser, else { model:'iPhone17,1', system:'18.4', idiom:'phone'|'pad', cores, memoryGB, maxFps,
 *                                      simulator, debug, haptics, tilt, version:'1.0.0', build:'1', crashes } (crashes = times the page had to be
 *                                      restarted since the app was launched: pick a lighter quality tier when it is > 0)
 *   native.haptic(kind, intensity)   one tap: 'light'|'medium'|'heavy'|'success'|'error'|'selection', intensity 0..1
 *   native.edge(intensity, sharpness)  continuous vibration of the ski edge. Call it every frame while skiing (0..1 each, sharpness: 0 = soft snow,
 *                                      1 = ice); 0 stops it. Throttled here; the app also stops it by itself 0.5 s after the last call.
 *   native.setPlaying(on)            true from the start of a run to its end: keeps the screen on (in a browser too) and makes the system edge swipes need two swipes.
 *   native.keepAwake(on)             only the screen (menus, replay)
 *   native.lockOrientation(on)       freezes portrait/landscape; done automatically while tilt steering is active
 *   native.submitScore(board, value) Game Center leaderboard, integer value (times: hundredths of a second)
 *   native.achievement(id, percent)  Game Center achievement
 *   native.showLeaderboards(board?)  opens Game Center; returns false when it is not available (hide the button when !native.gameCenter.authenticated)
 *   await native.share(image, text)  share sheet. `image` = canvas, Blob or PNG/JPEG data URL. true if something was shared
 *   native.requestReview()           App Store rating prompt; the system decides whether to show it. Call after a good moment, never from a button
 *
 * Tilt steering (same API in the app and in a mobile browser)
 *   native.tiltSupported             false = hide the option
 *   native.onTilt = (steer) => {}    receives -1 (left) .. 1 (right), up to 60 times per second, already corrected for the screen orientation
 *   native.tilt                      last value, for code that prefers to poll
 *   await native.startTilt({range})  false when unavailable or refused. range = degrees of roll for full steering (default 26).
 *                                      In Safari it must be called from a tap (permission dialog).
 *   native.calibrateTilt()           the way the device is held now becomes "straight ahead"
 *   native.stopTilt()
 *
 * App → game: events on window
 *   'native:pause'  detail {reason:'inactive'|'audio'|'hidden'}   the player left (call, notification centre, app switch): pause and silence
 *   'native:resume' detail {}                                     back in front: resume the AudioContext, keep the game on its pause menu. Both events can be repeated
 *   'native:power'  detail {lowPower:bool, thermal:'nominal'|'fair'|'serious'|'critical'}   also native.power; lower the quality from 'serious' up
 *   'native:memory' detail {}                                     memory warning: free what can be freed
 *   'native:gamecenter' detail {enabled, authenticated, name}     also native.gameCenter
 *
 * Wire format. JS → Swift: webkit.messageHandlers.verticale.postMessage({type, ...}) with type haptic, edge, awake, playing, orientation, tilt, score,
 * achievement, leaderboards, share, review, store (sent by storage.js), and log, painted, ci (sent by the script the app injects).
 * Swift → JS: window.__verticaleHost.deliver(type, payload), queued until connect() below. Swift side: ios/Verticale/Bridge/.
 */
const host = globalThis.__verticaleHost ?? null;
const post = (m) => { try { const h = globalThis.webkit?.messageHandlers?.verticale; if (!h) return false; h.postMessage(m); return true; } catch { return false; } };
const fire = (name, detail = {}) => { try { globalThis.dispatchEvent?.(new CustomEvent(`native:${name}`, { detail })); } catch (e) { console.error(e); } };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), unit = (v) => clamp(Number(v) || 0, 0, 1);

// Questions that expect an answer from the app.
const waiting = new Map(); let asked = 0;
const ask = (m) => new Promise((ok) => { const id = ++asked; waiting.set(id, ok); if (!post({ ...m, id })) { waiting.delete(id); ok(null); } });

// Game audio must mix with the player's music and obey the silent switch (Audio Session API, Safari 16.4+ and WKWebView).
try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; } catch { /* not supported */ }

// Browser: the screen must not dim while he steers by tilting or watches a replay (Screen Wake Lock, Safari 16.4+). The lock is lost each time the page is hidden.
const awake = { run: false, menu: false, lock: null, asking: false };
async function watch() {
  const want = () => (awake.run || awake.menu) && !document.hidden; if (awake.asking || want() === Boolean(awake.lock)) return; awake.asking = true;
  try { if (want()) { const l = (awake.lock = await navigator.wakeLock?.request('screen') ?? null); l?.addEventListener('release', () => { if (awake.lock === l) awake.lock = null; }); } else { const l = awake.lock; awake.lock = null; await l?.release(); } } catch { /* refused: low battery, a frame without the right */ }
  awake.asking = false; if (awake.lock && !want()) watch();
}

const edge = { at: -1e9, i: 0, s: 0 };
const web = { listening: false, zero: 0, range: 26, roll: 0, seen: false, onSeen: null };

export const native = {
  get isApp() { return Boolean(globalThis.webkit?.messageHandlers?.verticale); },
  device: host?.device ?? null,
  power: host?.power ?? { lowPower: false, thermal: 'nominal' },
  gameCenter: host?.gameCenter ?? { enabled: false, authenticated: false, name: null },

  haptic(kind, intensity = 1) { if (kind === 'edge') this.edge(intensity); else post({ type: 'haptic', kind, intensity: unit(intensity) }); },
  edge(intensity, sharpness = 0.5) {
    const i = unit(intensity) < 0.02 ? 0 : unit(intensity), s = unit(sharpness), now = performance.now(), dt = now - edge.at;
    if (i === 0 ? edge.i === 0 : dt < 30 || (dt < 200 && Math.abs(i - edge.i) + 0.5 * Math.abs(s - edge.s) < 0.025)) return;
    if (post({ type: 'edge', intensity: i, sharpness: s })) { edge.at = now; edge.i = i; edge.s = s; }
  },
  keepAwake(on) { awake.menu = Boolean(on); if (!post({ type: 'awake', on: Boolean(on) })) watch(); },
  setPlaying(on) { if (!on) this.edge(0); awake.run = Boolean(on); if (!post({ type: 'playing', on: Boolean(on) })) watch(); },
  lockOrientation(on) { post({ type: 'orientation', lock: Boolean(on) }); },

  submitScore(board, value) { if (Number.isFinite(value)) post({ type: 'score', board: String(board), value: Math.round(value) }); },
  achievement(id, percent = 100) { post({ type: 'achievement', achievement: String(id), percent: clamp(Number(percent) || 0, 0, 100) }); },
  showLeaderboards(board = null) { return this.gameCenter.authenticated && post({ type: 'leaderboards', board }); },

  async share(image, text = '') {
    try {
      const blob = typeof image === 'string' ? null : image instanceof Blob ? image : await new Promise((ok) => image.toBlob(ok, 'image/png'));
      if (this.isApp) {
        const data = blob ? await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsDataURL(blob); }) : image;
        return Boolean(await ask({ type: 'share', data, text }));
      }
      const file = new File([blob ?? await (await fetch(image)).blob()], 'verticale.png', { type: blob?.type || 'image/png' });
      if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], text }); return true; }
      const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4); return true;
    } catch (e) { if (e?.name !== 'AbortError') console.warn('share', e); return false; }
  },
  requestReview() { post({ type: 'review' }); },

  onTilt: null,
  tilt: 0,
  get tiltSupported() { return this.isApp ? Boolean(host?.device?.tilt) : 'DeviceOrientationEvent' in globalThis && (globalThis.navigator?.maxTouchPoints ?? 0) > 0; },
  async startTilt({ range = 26 } = {}) {
    if (!this.tiltSupported) return false;
    if (this.isApp) return Boolean(await ask({ type: 'tilt', on: true, range }));
    try { if (await (DeviceOrientationEvent.requestPermission?.() ?? 'granted') !== 'granted') return false; } catch { return false; }
    web.range = range;
    if (!web.listening) { web.listening = true; addEventListener('deviceorientation', onOrientation); }
    if (!web.seen) await new Promise((ok) => { web.onSeen = ok; setTimeout(ok, 1000); });   // desktop browsers have the event but no sensor
    if (!web.seen) this.stopTilt();
    return web.seen;
  },
  calibrateTilt() { web.zero = clamp(web.roll, -20, 20); if (this.isApp) post({ type: 'tilt', calibrate: true }); },
  stopTilt() {
    this.tilt = 0;
    if (this.isApp) post({ type: 'tilt', on: false });
    if (web.listening) { web.listening = false; removeEventListener('deviceorientation', onOrientation); }
  },
};

function setTilt(v) { native.tilt = v; try { native.onTilt?.(v); } catch (e) { console.error(e); } }

/** Browser fallback: same geometry and response curve as ios/Verticale/Services/TiltSteering.swift. */
function onOrientation(e) {
  if (e.beta === null || e.gamma === null) return;
  const b = (e.beta * Math.PI) / 180, g = (e.gamma * Math.PI) / 180, a = ((screen.orientation?.angle ?? globalThis.orientation ?? 0) * Math.PI) / 180;
  const x = Math.cos(b) * Math.sin(g), y = -Math.sin(b), right = x * Math.cos(a) - y * Math.sin(a);     // gravity along the right-hand side of the screen
  const roll = (Math.asin(clamp(right, -1, 1)) * 180) / Math.PI;
  web.roll = web.seen ? web.roll + (roll - web.roll) * 0.45 : roll;
  if (!web.seen) { web.seen = true; web.onSeen?.(); }
  setTilt(steering(web.roll - web.zero, web.range));
}
/** Degrees of roll → -1..1: 1.5° dead zone, then a slightly progressive curve. */
function steering(deg, range) { const t = clamp((Math.abs(deg) - 1.5) / Math.max(5, range - 1.5), 0, 1); return Math.sign(deg) * t ** 1.2; }

/** Both may be repeated (a call, then the app switcher): handlers must be idempotent. */
function setAway(on, detail) { if (on) edge.i = 0; fire(on ? 'pause' : 'resume', detail); }

host?.connect((type, data) => {
  if (type === 'tilt') setTilt(data);
  else if (type === 'reply') { waiting.get(data.id)?.(data.value); waiting.delete(data.id); }
  else if (type === 'pause') setAway(true, data ?? {});
  else if (type === 'resume') setAway(false, {});
  else if (type === 'power') { native.power = data; fire('power', data); }
  else if (type === 'gamecenter') { native.gameCenter = data; fire('gamecenter', data); }
  else if (type === 'memory') fire('memory');
});
if (!native.isApp) globalThis.document?.addEventListener('visibilitychange', () => { setAway(document.hidden, { reason: 'hidden' }); watch(); });
