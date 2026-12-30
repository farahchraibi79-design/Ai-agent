/**
 * Interface root: boot, screens, HUD, touch controls, focus, and the few flows that tie them to the game.
 * Screens are factories in ui/screens/ : (ui, params) -> { root, enter?, leave?, update?(dt), back?() , live? }.
 * `ui.update(dt)` is called by game.loop after the simulation and before the picture is drawn, so a screen may place the camera.
 */
import { el, icon, flag, text, wait, nextFrame } from './dom.js';
import { settings } from './settings.js';
import { career, loadProfiles, loadOutfits, loadSelection, saveSelection, still, mapJson, entries, catalog, viewOf, lockOf, lockToast } from './data.js';
import { Hud } from './hud.js';
import { Touch } from './touch.js';
import { Coach } from './coach.js';
import { Haptics } from './haptics.js';
import { Peaks } from './peaks.js';
import { Stage } from './stage.js';
import { Panorama } from './panorama.js';
import { moveFocus, focusables } from './nav.js';
import { TiltReader } from '../core/input.js';
import { home } from './screens/home.js';
import { mountain } from './screens/mountain.js';
import { course } from './screens/course.js';
import { garage } from './screens/garage.js';
import { careerScreen } from './screens/career.js';
import { settingsScreen } from './screens/settings.js';
import { credits } from './screens/credits.js';
import { privacy } from './screens/privacy.js';
import { pause } from './screens/pause.js';
import { results } from './screens/results.js';
import { replay } from './screens/replay.js';
import { photo } from './screens/photo.js';

const SCREENS = { home, mountain, course, garage, career: careerScreen, settings: settingsScreen, credits, privacy, pause, results, replay, photo };
const TIPS = ['En carving, la pression passe par le ski extérieur.', 'Regardez deux portes plus loin, jamais vos spatules.', 'Une ligne plus haute avant la porte fait gagner du temps après.', 'En schuss, l’air freine bien plus que la neige.', 'Relâchez le saut juste avant le bec du tremplin : c’est là qu’il porte le plus haut.', 'En poudreuse, gardez de la vitesse pour rester en surface.', 'Freinez avant la porte, pas dedans.', 'Le soir, la neige ramollie dans la journée regèle et durcit.'];
const SLOW = 10;      // s without progress before the loading screen offers to give up
/** What to say when a mountain did not load (kinds: core/errors.js). null: the player gave up himself. */
const FAULT = { network: 'La montagne n’a pas pu être téléchargée. Vérifiez la connexion, puis réessayez.', stalled: 'Le téléchargement n’avance plus. Vérifiez la connexion, puis réessayez.', aborted: null }, faultText = (e) => (e?.kind in FAULT ? FAULT[e.kind] : e instanceof TypeError ? FAULT.network : 'Le chargement a échoué. Réessayez dans un instant.');

export class UI {
  constructor(game, root) {
    this.game = game; this.ctx = game.ctx; this.root = root; this.settings = settings; this.career = career; settings.attach(this.ctx.bus); this.sel = loadSelection(); this.stack = []; this.screen = null; this.inRun = false; this.shot = game.ctx.params?.has?.('shot');
    root.classList.add('ui'); this.hudRoot = el('div.hud', { 'aria-label': 'Informations de course' }); this.padRoot = el('div.pad', { 'aria-hidden': 'true' }); this.screens = el('div.screens'); this.curtain = el('div.curtain'); this.backplate = el('img.backplate', { alt: '' }); this.loader = this.makeLoader(); this.toasts = el('div.toasts', { role: 'status' });
    root.append(this.backplate); this.peaks = new Peaks(this, root); root.append(this.padRoot, this.hudRoot, this.screens, this.curtain, this.loader.root, this.toasts);
    this.touch = new Touch(this, this.padRoot); this.hud = new Hud(this, this.hudRoot); this.coach = new Coach(this, this.hudRoot); this.hud.watch('--coach', this.coach.root); this.haptics = new Haptics(this); this.stage = new Stage(this); this.panorama = new Panorama(this); this.tilt = new TiltReader(this.ctx.input, this.ctx.native);
    this.applySettings(); const { bus, input } = this.ctx;
    bus.on('settings', ({ key }) => this.applySettings(key)); bus.on('run:start', (e) => this.onRunStart(e)); bus.on('run:go', () => { if (this.inRun) { this.hud.go(); if (this.pendingCoach) { this.pendingCoach = false; this.coach.start(); } } }); bus.on('run:end', (r) => this.onRunEnd(r)); bus.on('run:finish', () => { if (this.inRun && !this.game.demo) this.touch.show(false); });      // he brakes by himself after the line
    input.onSource = (s) => this.onSource(s); input.onMenu = (a, from) => this.onMenu(a, from);
    addEventListener('keydown', (e) => this.onKey(e)); document.addEventListener('visibilitychange', () => { if (document.hidden) this.pause(); }); addEventListener('pagehide', () => this.pause()); bus.on('pause', (e) => { if (e?.on && e.auto) this.showPause(); });
    root.addEventListener('click', (e) => { const b = e.target.closest?.('button'); if (!b) return; const role = b.getAttribute('role'), sound = b.dataset.id === 'play' ? 'start' : b.getAttribute('aria-label') === 'Retour' ? 'back' : role === 'switch' ? 'toggle' : role === 'radio' ? 'select' : 'tap'; bus.emit('ui:tap', { id: b.dataset.id, sound }); this.ctx.audio?.play?.(sound); this.haptic('selection'); });
    root.dataset.source = input.source; if (this.shot) { const q = (k, d) => this.ctx.params.get(k) ?? d; Object.assign(this.sel, { map: q('map', 'chamonix'), time: q('time', 'afternoon'), weather: q('weather', 'clear') }); loadProfiles(); loadOutfits().catch(() => {}); }      // tools/shot.mjs does not go through boot()
  }
  get view() { return viewOf(this.game.world?.id); }
  get calm() { return settings.get('motion'); }
  haptic(kind, k) { this.haptics.fire(kind, k); }
  applySettings(key) {
    const s = settings.all, r = this.root; flag(r, 'calm', s.motion); flag(r, 'contrast', s.contrast); document.documentElement.style.setProperty('--motion', s.motion ? '0' : '1'); this.ctx.input.assist = s.assist; if (this.game.settings !== s) try { this.game.settings = s; } catch { /* getter */ }
    if (key === 'control' || key === 'leftHanded' || key === 'sensitivity') { if (this.touch?.on) this.touch.show(true); if (key === 'control' && s.control !== 'tilt') this.tilt?.stop(); } if (this.tilt) { this.tilt.range = 34 - 20 * s.sensitivity; if (key === 'sensitivity') this.tilt.refresh(); }
    if (key === 'camera' && this.inRun) this.game.rig?.setMode?.(s.camera);
  }

  // ---- boot ----
  async boot() {
    const bootEl = document.getElementById('boot'), bar = document.getElementById('boot-bar'), label = document.getElementById('boot-text'); const say = (t) => { if (label) label.textContent = t; }, progress = (p) => { if (bar) bar.style.transform = `scaleX(${Math.max(0.03, p).toFixed(3)})`; };
    try {
      loadProfiles(); loadOutfits().catch(() => {}); const m = catalog.find(catalog.MOUNTAINS, this.sel.map); say(m ? `${m.name}, ${this.placeText()}` : 'Préparation de la piste'); await nextFrame(); await this.loadWorld(this.sel.map, this.sel, progress);
    } catch (e) { console.error(e); if (this.sel.map !== 'chamonix') { this.sel.map = 'chamonix'; saveSelection(this.sel); } globalThis.__bootFail?.(e); throw e; }
    await loadProfiles(); await this.completeSelection(); this.backdrop(); this.go('home'); this.panorama.start(); for (let i = 0; i < 3; i++) this.game.simulate(1 / 60); this.panorama.update(0, this.view); try { this.game.render(1 / 60); } catch (e) { console.error(e); } progress(1); await wait(120); bootEl?.classList.add('out'); setTimeout(() => bootEl?.remove(), 700); this.booted = true;
  }
  placeText({ time, weather } = this.sel) { return `${catalog.find(catalog.TIMES, time)?.name}, ${catalog.weatherName(weather, time)}`.toLowerCase(); }
  /** Fills in the course/piste of the selection when it is missing or does not exist on this mountain. */
  async completeSelection(sel = this.sel) {
    const json = await mapJson(sel.map), list = entries(json, sel.mode); if (!list.length) { sel.mode = 'free'; return this.completeSelection(sel); }
    const e = list.find((x) => (x.course ? x.course === sel.course : x.piste === sel.piste && !sel.course)) ?? list[0]; sel.course = e.course ?? null; sel.piste = e.piste ?? null; return e;
  }
  select(patch) { Object.assign(this.sel, patch); saveSelection(this.sel); }
  /** After the progress has been erased: back to what a new player may ski. */
  forget() { saveSelection(null); Object.assign(this.sel, loadSelection()); saveSelection(this.sel); }

  // ---- worlds ----
  isLoaded(id, { time, weather }) { const w = this.game.world; return Boolean(w && w.id === id && w.time === time && w.weather === weather); }
  async loadWorld(id, { time, weather }, onProgress) { if (this.isLoaded(id, { time, weather })) onProgress?.(1); else await this.game.loadWorld(id, { time, weather }, onProgress); }
  makeLoader() {
    const img = el('img', { alt: '' }), title = el('h2'), sub = el('p.sub'), tip = el('p.tip'), bar = el('i'), stop = el('button.btn.sec.stop', { hidden: true, onclick: () => this.cancelLoad() }, 'Annuler'), root = el('div.loader', { role: 'status' }, img, el('div.shade'), el('div.in', null, title, sub, el('div.prog', null, bar), tip, stop)); img.addEventListener('error', () => { img.style.visibility = 'hidden'; }); img.addEventListener('load', () => { img.style.visibility = ''; }); return { root, img, title, sub, tip, bar, stop };
  }
  /** Loading screen over a still of the mountain; resolves once the world is ready. When nothing moves for a while it can be left. */
  async withLoader(id, env, fn) {
    const L = this.loader, m = catalog.find(catalog.MOUNTAINS, id); let at = performance.now(); L.img.src = still(id, innerWidth > innerHeight); text(L.title, m?.name ?? ''); text(L.sub, this.placeText(env)); text(L.tip, TIPS[Math.floor(Math.random() * TIPS.length)]); L.bar.style.transform = 'scaleX(.02)'; L.stop.hidden = true; L.stop.disabled = false; flag(L.root, 'on', true); this.busy = true; this.toasts.replaceChildren();
    const watch = setInterval(() => { if (document.hidden) at = performance.now(); if (L.stop.hidden && performance.now() - at > SLOW * 1000 && this.game.cancelLoad) { L.stop.hidden = false; text(L.tip, 'La connexion est lente. Vous pouvez attendre ou revenir au menu.'); if (this.ctx.input.source !== 'touch') L.stop.focus({ preventScroll: true }); } }, 500);
    await wait(this.calm ? 0 : 200); await nextFrame(); let last = 0;
    try { await this.loadWorld(id, env, (p) => { if (p > last + 1e-3) { last = p; at = performance.now(); L.stop.hidden = true; } L.bar.style.transform = `scaleX(${p.toFixed(3)})`; }); return await fn?.(); }
    catch (e) { this.failed(e); throw e; } finally { clearInterval(watch); this.busy = false; flag(L.root, 'on', false); }
  }
  cancelLoad() { this.loader.stop.disabled = true; this.game.cancelLoad?.(); }
  /** Says why a mountain is not there. Without a world, a still picture stands behind the menus (update). */
  failed(e) { this.told = e; const why = faultText(e); if (why === null) return; console.error(e); this.toast(why, 'bad'); }
  /** Live mountain behind the menus. */
  backdrop() { this.inRun = false; this.panorama.start(); this.hud.show(false); this.touch.show(false); this.ctx.input.playing = false; this.haptics.stop(); this.ctx.audio?.setScene?.('menu'); const g = this.game; g.paused = false; try { if (g.attract) g.attract(); else g.startRun({ mode: 'free', autopilot: true, camera: 'chase' }); } catch (e) { console.error(e); } }

  // ---- runs ----
  /** The only way into a run: refuses what is still locked, loads the mountain if needed, starts. */
  async play(patch = {}) {
    if (this.busy) return; const want = { ...this.sel, ...patch }, lock = lockOf(want); if (lock) { this.toast(lockToast(lock)); return; } this.busy = true; let notice = null;
    try {
      if (settings.get('control') === 'tilt' && !this.tilt.on && (await this.tilt.start()) !== 'ok') { settings.set('control', 'thumb'); notice = 'Inclinaison indisponible : retour au pouce'; }      // first, while the tap still counts for the permission dialog
      await this.completeSelection(want);
    } catch (e) { this.failed(e); return; } finally { this.busy = false; }
    const before = { ...this.sel }; this.select(want); const s = this.sel, start = () => this.startRun(notice);
    try { if (this.isLoaded(s.map, s)) await this.fade(start); else await this.withLoader(s.map, s, start); } catch (e) { this.select(before); if (!this.inRun && !this.screen) { this.backdrop(); this.go('home'); } if (e !== this.told) this.failed(e); }
  }
  startRun(notice) {
    const s = this.sel, g = this.game; this.close(); this.stage.end(); g.paused = false; this.pendingCoach = this.coach.needed && s.mode !== 'school';
    this.starting = true; let run; try { run = g.startRun({ mode: s.mode, map: s.map, time: s.time, weather: s.weather, course: s.course ?? undefined, piste: s.piste ?? undefined, skis: s.skis, rival: s.mode === 'duel' ? s.rival : undefined, camera: settings.get('camera') }); } finally { this.starting = false; }
    const mode = g.mode; this.enterRun(s); if (notice) this.toast(notice); Promise.resolve(run).catch(async (e) => { if (!this.inRun || g.mode !== mode) return; await this.quit(); this.failed(e); });      // the run has begun; what it still waits for did not come
  }
  enterRun(info) {
    this.inRun = true; this.steady(); this.toasts.replaceChildren(); this.ctx.input.playing = true; this.ctx.input.release(); this.touch.show(true); if (this.shot) flag(this.padRoot, 'known', this.ctx.params.get('pad') !== '1'); if (settings.get('control') === 'tilt') this.tilt.calibrate(); const m = this.game.mode, L = m?.path?.length; this.hud.begin({ mode: info?.mode ?? m?.id, marks: L && m.gateS && m.splitAt ? m.splitAt.map((i) => m.gateS[i] / L) : [] }); this.hud.show(true); this.hud.hints(this.ctx.input.source); this.ctx.native?.keepAwake?.(true); this.ctx.audio?.setScene?.('run');
    if (this.pendingCoach && !this.game.mode?.holding && this.game.phase !== 'countdown') { this.pendingCoach = false; this.coach.start(); }
  }
  onRunStart(e) { if (e?.demo || this.game.demo || this.starting) return; if (!this.inRun) this.enterRun(e); }
  onRunEnd(r) { if (!this.inRun || this.game.demo) return; this.touch.countRun(); this.coach.stop(false); this.leaveRun(); this.lastResults = r; queueMicrotask(() => this.go('results', r)); }   // after game.onRunEnd, which decides whether a replay exists
  /** Normal speed: the gentle return after a pause must not outlive the run. */
  steady() { this.ramp = 0; this.game.timeScale = 1; }
  leaveRun() { this.inRun = false; this.steady(); this.ctx.input.playing = false; this.ctx.input.release(); this.touch.show(false); this.hud.show(false); this.haptics.stop(); this.ctx.native?.keepAwake?.(false); }
  pause() { if (!this.inRun || this.screen || this.shot || this.busy) return; if (!this.game.paused) { this.game.pause?.(); if (!this.game.paused) this.game.paused = true; } this.showPause(); }
  showPause() { if (!this.inRun || this.screen || this.shot) return; this.touch.reset(); this.ctx.input.release(); this.haptics.stop(); this.dim(true); this.go('pause'); }
  dim(on) { flag(this.hudRoot, 'dim', on); flag(this.padRoot, 'off', on); }
  resume() {
    this.close(); this.dim(false); if (this.game.resume) this.game.resume(); else this.game.paused = false; if (settings.get('control') === 'tilt') this.tilt.calibrate();
    if (!this.calm && this.game.phase === 'run') this.ramp = 0.9;       // time comes back gently: nobody wants to land at 100 km/h out of a menu
  }
  async restart() { await this.fade(() => { this.close(); this.dim(false); this.game.paused = false; this.starting = true; if (this.game.lastRun !== null && this.game.restart) this.game.restart(); else this.startRun(); this.starting = false; this.enterRun(this.sel); }); }
  async quit() { await this.fade(() => { this.dim(false); this.coach.stop(false); this.leaveRun(); this.close(); this.game.paused = false; if (this.game.quitToMenu) this.game.quitToMenu(); this.backdrop(); this.go('home'); }); }
  finishNow() { this.close(); this.dim(false); this.game.paused = false; this.game.mode?.finishNow?.(); }

  /** Navy cut between two cameras. */
  async fade(fn) { if (this.busy) return; this.busy = true; flag(this.curtain, 'on', true); await wait(this.calm ? 60 : 170); try { await fn(); await nextFrame(); } finally { flag(this.curtain, 'on', false); this.busy = false; } }

  // ---- screens ----
  go(name, params, { replace = false } = {}) {
    const make = SCREENS[name]; if (!make) return; this.toasts.replaceChildren(); const old = this.screen; if (old) { old.focus = document.activeElement; old.leave?.(); if (!replace) this.stack.push(old); this.hideScreen(old); }
    const s = make(this, params); s.name = name; this.screen = s; s.root.classList.add('screen', `s-${name}`); s.root.setAttribute('role', 'dialog'); if (s.title) s.root.setAttribute('aria-label', s.title); this.present(s, 1);
  }
  present(s, dir) {
    this.root.dataset.screen = s.name; if (!s.root.isConnected) this.screens.append(s.root); s.root.inert = false; s.root.style.display = ''; s.enter?.(); if (!this.calm) s.root.animate?.([{ opacity: 0, transform: `translate3d(0,${8 * dir}px,0)` }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' });
    if (this.ctx.input.source !== 'touch') { if (dir < 0 && s.focus?.isConnected && s.root.contains(s.focus)) s.focus.focus({ preventScroll: true }); else this.focusFirst(); }
  }
  hideScreen(s) { s.root.inert = true; s.root.style.display = 'none'; }
  back() { if (this.busy) return; const s = this.screen; if (!s) return; if (s.back?.() === true) return; if (!this.stack.length) return; this.toasts.replaceChildren(); s.leave?.(); s.dispose?.(); s.root.remove(); this.screen = this.stack.pop(); this.present(this.screen, -1); this.screen.resumed?.(); }
  /** Removes every screen. */
  close() { for (const s of [this.screen, ...this.stack]) if (s) { if (s === this.screen) s.leave?.(); s.dispose?.(); s.root.remove(); } this.stack.length = 0; this.screen = null; this.root.dataset.screen = ''; }
  focusFirst() { const r = this.screen?.root; if (r) (r.querySelector('[data-first]') ?? focusables(r).find((n) => !n.closest('header')) ?? focusables(r)[0])?.focus({ preventScroll: true }); }
  /** A notice. It belongs to the screen where it appears; in a run it takes the message line of the read-out, which covers nothing. */
  toast(message, kind = 'info') { if (this.inRun && !this.screen && this.game.mode?.say) { this.game.mode.say(message, kind, 2.4); return; } const n = el('div.toast', null, message); n.dataset.kind = kind; this.toasts.replaceChildren(n); setTimeout(() => n.remove(), 2200 + 35 * message.length); }

  // ---- keyboard and gamepad ----
  onSource(s) { this.root.dataset.source = s; if (this.inRun && !this.screen) this.hud.hints(s); else if (s !== 'touch' && this.screen && !this.screens.contains(document.activeElement)) this.focusFirst(); }
  onKey(e) {
    if (e.metaKey || e.ctrlKey || e.altKey || !this.booted) return; const typing = e.target?.matches?.('input[type=text],textarea');
    if (this.inRun && !this.screen) { const a = { Escape: 'pause', KeyP: 'pause', KeyR: 'restart', KeyC: 'camera' }[e.code]; if (a && !e.repeat) { e.preventDefault(); this.onMenu(a, 'keyboard'); } return; }
    const a = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Escape: 'back', Backspace: 'back' }[e.code]; if (!a || typing) return; e.preventDefault(); this.onMenu(a, 'keyboard');
  }
  onMenu(a, from) {
    if (this.busy) { if ((a === 'back' || a === 'pause') && !this.loader.stop.hidden) this.cancelLoad(); return; } if (this.inRun && !this.screen) { if (a === 'pause') this.pause(); else if (a === 'restart') this.restart(); else if (a === 'camera') this.cycleCamera(); return; }
    const s = this.screen; if (!s) return; if (s.key?.(a)) return;
    if (a === 'back' || (a === 'pause' && s.name === 'pause')) { if (s.name === 'pause') this.resume(); else this.back(); } else if (a === 'ok') { if (from === 'gamepad') (this.screens.contains(document.activeElement) ? document.activeElement : null)?.click(); } else if (['up', 'down', 'left', 'right'].includes(a) && moveFocus(s.root, a)) this.ctx.audio?.play?.('focus');
  }
  /** The chosen mountain is not the one behind the menus (not loaded yet, or its load failed half-way): its picture stands in for it. */
  standIn(on) { const key = on ? still(this.sel.map, innerWidth > innerHeight) : ''; if (key === this.standing) return; this.standing = key; if (on) this.backplate.src = key; flag(this.backplate, 'on', on); }
  cycleCamera() { const l = ['chase', 'low', 'fpv'], n = l[(l.indexOf(settings.get('camera')) + 1) % l.length]; settings.set('camera', n); this.toast({ chase: 'Caméra de poursuite', low: 'Caméra basse', fpv: 'Vue du skieur' }[n]); }

  // ---- frame ----
  update(dt) {
    const g = this.game, s = g.physics?.state; this.ctx.input.poll(dt); this.standIn(!this.shot && (!g.world || Boolean(this.screen?.peaks && this.sel.map !== g.world.id)));
    if (this.shot && !this.inRun && !this.screen && g.mode && !this.shotDone) { this.shotDone = true; const p = this.ctx.params, sc = p.get('screen'); if (sc || g.demo) { this.go(sc ?? 'home', this.lastResults); } else this.enterRun({ mode: g.mode.id ?? p.get('mode') }); }
    if (this.inRun) {
      this.ctx.input.airborne = Boolean(s?.airborne); if (this.ramp > 0) { this.ramp -= dt; g.timeScale = this.ramp > 0 ? 1 - 0.85 * (this.ramp / 0.9) : 1; }
      const h = g.mode?.hud?.(); this.hud.update(dt, h, s); this.touch.ask(this.coach.asks ?? (h?.lesson && !h.lesson.done ? h.lesson.id : null)); if (!g.paused) { this.touch.update(dt, s); this.coach.update(dt, s); this.haptics.update(dt, s); }
    }
    this.screen?.update?.(dt); if (this.screen?.peaks) this.panorama.update(dt, this.view); else if (this.wasHome) this.panorama.release(); this.wasHome = Boolean(this.screen?.peaks); this.peaks.update(dt, this.wasHome && !this.standing && g.world.weather === 'clear');      // no name on a summit lost in the clouds
  }
}
