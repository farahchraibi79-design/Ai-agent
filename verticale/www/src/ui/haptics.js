/** What the hands feel. Bus events become single taps; the edge set in the snow becomes a light texture (iOS app only). */
import { settings } from './settings.js';
export class Haptics {
  constructor(ui) {
    this.ui = ui; this.level = 0; const { bus } = ui.ctx, on = (e, f) => bus.on(e, (p) => { if (!p?.replay) f(p); });   // replays and the menu backdrop never vibrate
    on('land', (p) => this.fire((p?.impact ?? 0) > 5 ? 'heavy' : 'medium', Math.min(1, 0.35 + (p?.impact ?? 2) / 9))); on('crash', () => { this.fire('heavy', 1); this.fire('error'); });
    on('takeoff', () => this.fire('light', 0.6)); on('gate', (p) => this.fire(p?.ok === false ? 'error' : 'light', 0.5)); on('gatehit', (p) => this.fire('medium', Math.min(1, 0.4 + (p?.speed ?? 10) / 40))); on('pole', () => this.fire('selection', 0.4));
    on('run:countdown', () => this.fire('light', 0.8)); on('run:go', () => this.fire('success'));
  }
  get on() { return settings.get('haptics'); }
  fire(kind, intensity = 1) { if (!this.on) return; const n = this.ui.ctx.native; if (n?.isApp) n.haptic(kind, intensity); else if (this.vib && navigator.vibrate) try { navigator.vibrate(kind === 'heavy' ? 30 : 10); } catch { /* not allowed */ } }
  get vib() { return this.ui.ctx.input.source === 'touch' && navigator.userActivation?.hasBeenActive; }
  /** Texture of the edge: louder with pressure and skidding, sharper on hard snow, silent on a flat ski and in the air. The bridge throttles it. */
  update(dt, s) {
    const n = this.ui.ctx.native; if (!n?.isApp || !s || typeof n.edge !== 'function') return; const on = this.on && !s.airborne && !s.crashed && s.speed > 3;
    const v = on ? Math.min(1, Math.max(0, (Math.abs(s.edge) - 0.2) * 0.9 * Math.min(1.5, s.load) + Math.abs(s.skid) * 0.5) * Math.min(1, s.speed / 18)) : 0; this.level = v < 0.04 ? 0 : v; n.edge(this.level, 1 - 0.8 * (s.surface?.powder ?? 0));
  }
  stop() { this.level = 0; this.ui.ctx.native?.edge?.(0); }
}
