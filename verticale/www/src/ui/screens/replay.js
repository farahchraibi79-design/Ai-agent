/** Replay seen by the television cameras. Controls hide by themselves. */
import { el, flag, icon } from '../dom.js';
import { iconButton } from '../parts.js';

export function replay(ui) {
  const g = ui.game; let idle = 0, slow = false, began = false, paused = false; const bar = el('i'), play = iconButton('pause', 'Pause', () => { g.replay?.toggle(); paused = g.replay ? !g.replay.playing : false; play.replaceChildren(icon(paused ? 'play' : 'pause')); play.setAttribute('aria-label', paused ? 'Lecture' : 'Pause'); }), sl = el('button.txbtn', { 'aria-pressed': 'false', onclick: () => { slow = !slow; g.setReplaySpeed(slow ? 0.35 : 1); flag(sl, 'on', slow); sl.setAttribute('aria-pressed', slow); } }, 'Ralenti');
  const track = el('div.seek', { onpointerdown: (e) => { try { track.setPointerCapture(e.pointerId); } catch { /* synthetic */ } seek(e); }, onpointermove: (e) => { if (e.buttons || e.pressure > 0) seek(e); } }, el('div.meter', { 'aria-hidden': 'true' }, bar)), seek = (e) => { const r = track.getBoundingClientRect(); g.replay?.seek(((e.clientX - r.left) / r.width) * g.replay.duration); };
  const root = el('section', { onpointerdown: () => { idle = 0; flag(root, 'idle', false); } }, el('div.tagline', null, el('span', null, 'Replay')), el('div.rbar', null, play, sl, track, iconButton('photo', 'Photo', () => ui.go('photo')), iconButton('close', 'Fermer', () => ui.back())));
  const stop = () => { if (!began) return; began = false; g.setReplaySpeed(1); g.stopReplay(); };
  return { root, title: 'Replay', enter() { if (!began) { began = true; ui.fade(() => { if (g.startReplay() === false) { began = false; setTimeout(() => ui.back(), 0); } }); } }, back() { stop(); return false; }, key() { idle = 0; flag(root, 'idle', false); return false; },
    update(dt) { idle += dt; if (idle > 2.6 && !paused) flag(root, 'idle', true); const p = g.replay?.progress; if (p != null) bar.style.transform = `scaleX(${Math.min(1, p).toFixed(3)})`; if (began && !g.replay && !ui.busy) { began = false; ui.back(); } } };
}
