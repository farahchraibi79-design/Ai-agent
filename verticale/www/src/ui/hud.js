/**
 * In-run read-out, in the style of World Cup timing graphics: small solid plates in the two top corners, a thin descent line on the edge,
 * short call-outs near the top. The centre of the picture, where the skier and the line ahead are, always stays free.
 * update() runs every frame: it only touches the DOM when a displayed value changes.
 */
import { el, icon, svgEl, text, flag } from './dom.js';
import * as fmt from './format.js';
import { medal } from './medal.js';
import { MEDALS } from '../modes/catalog.js';
import { clamp01, damp } from '../core/math.js';

const ARC = 2 * Math.PI * 30 * 0.75;
export class Hud {
  constructor(ui, root) {
    this.ui = ui; this.root = root;
    const d = (c, ...k) => el(`div.${c}`, null, ...k), s = (c, ...k) => el(`span.${c}`, null, ...k);
    // timing plate
    this.clock = d('clock'); this.penalty = d('pen'); this.gate = s('n'); this.gates = s('of'); this.missN = s('mn'); this.missed = s('miss', icon('close'), this.missN); this.gateRow = d('gates', icon('gs'), this.gate, this.gates, this.missed);
    this.splitLabel = s('l'); this.splitDelta = s('d'); this.split = d('split', this.splitLabel, this.splitDelta); this.posLabel = s('l'); this.posDelta = s('d'); this.pos = d('split.pos', this.posLabel, this.posDelta);
    this.score = d('score'); this.scoreU = s('pts', 'pts'); this.combo = s('combo'); this.scoreRow = d('scorerow', this.score, this.scoreU, this.combo);
    this.targetL = s('l'); this.targetV = s('d'); this.target = d('split.target', this.targetM = s('m'), this.targetL, this.targetV);
    this.bug = d('bug', d('plate', this.clock, this.penalty), this.scoreRow, this.gateRow, this.split, this.pos, this.target);
    // speed
    this.speed = s('v'); this.arc = svgEl('path', { d: 'M12.79 55.21A30 30 0 1 1 55.21 55.21', class: 'val', 'stroke-dasharray': `${ARC} 400`, 'stroke-dashoffset': ARC });
    this.gauge = d('gauge', svgEl('svg', { viewBox: '0 0 68 68', 'aria-hidden': 'true' }, svgEl('path', { d: 'M12.79 55.21A30 30 0 1 1 55.21 55.21', class: 'trk' }), this.arc), this.speed, s('u', 'km/h')); this.alt = d('alt');
    this.pauseBtn = el('button.pausebtn', { 'aria-label': 'Pause', onclick: () => ui.pause() }, icon('pause')); this.retryBtn = el('button.pausebtn.retry', { 'aria-label': 'Recommencer', onclick: () => ui.restart() }, icon('retry'));      // races and park: one tap and he is back at the start
    this.corner = d('corner', this.gauge, this.pauseBtn, this.alt, this.retryBtn);
    // descent line
    this.dot = el('i.dot'); this.done = el('i.done'); this.ticks = el('div.ticks'); this.line = d('fall', this.done, this.ticks, this.dot);
    // call-outs
    this.msg = d('msg'); this.trickName = s('name'); this.trickPts = s('pts'); this.trick = d('trick', this.trickName, this.trickPts); this.gap = d('gap'); this.count = d('count', this.countN = s('n')); this.danger = d('danger'); this.lesson = d('coach.lesson', d('txt', this.lesN = el('b'), this.lesT = el('p'), this.lesH = el('small'), d('meter', this.lesBar = el('i')), this.lesSkip = el('button.pass', { onclick: () => ui.game.mode?.skip?.() }, 'Passer cet exercice', icon('next'))));
    this.keys = d('keys'); this.live = el('div.sr', { 'aria-live': 'polite' });
    this.root.append(this.danger, this.bug, this.corner, this.line, d('calls', this.gap, this.msg, this.trick), this.lesson, this.count, this.keys, this.live);
    this.reset(); this.watch('--lesson', this.lesson);
  }
  /** The foot of a card (lesson, first descent) goes into a CSS variable: call-outs stand right under it, whatever its text, the width and the way the phone is held. */
  watch(name, card) { if (globalThis.ResizeObserver) new ResizeObserver(() => this.root.style.setProperty(name, `${card.offsetTop + card.offsetHeight + 8}px`)).observe(card); }
  reset() { this.v = 0; this.arcV = -1; this.vi = -1; this.tenth = -1; this.prog = -1; this.trickKey = null; this.msgKey = null; this.countKey = null; this.dangerV = 0; this.goT = 0; this.targetK = null; for (const n of [this.split, this.pos, this.msg, this.trick, this.count, this.gap, this.target, this.lesson]) flag(n, 'on', false); }
  /** Called when a run starts: which rows exist, where the intermediate times are. */
  begin(run) {
    this.reset(); const n = run?.gates ?? 0; this.ticks.replaceChildren(); this.root.dataset.mode = run?.mode ?? '';
    for (const f of run?.marks ?? []) { const t = el('i'); t.style.top = `${(f * 100).toFixed(1)}%`; this.ticks.append(t); } this.total = n;
  }
  show(on) { flag(this.root, 'on', on); }
  /** Start signal: the countdown plate turns red for a moment. */
  go() { text(this.countN, 'Partez'); flag(this.count, 'go', true); flag(this.count, 'on', true); this.goT = 0.9; this.pop(this.countN); }

  update(dt, h, s) {
    if (!h) return;
    // clock: tenths while running, hundredths once stopped
    const hasTime = h.time != null; flag(this.bug, 'timed', hasTime); flag(this.retryBtn, 'on', hasTime && h.time > 2 && h.phase === 'run' && h.gap == null);
    if (hasTime) { const fin = h.phase === 'finished', k = fin ? h.time : Math.floor(h.time * 10 + 1e-6); if (k !== this.tenth) { this.tenth = k; text(this.clock, fmt.time(h.time, fin ? 2 : 1)); } }
    const pen = h.penalty > 0; flag(this.penalty, 'on', pen); if (pen) text(this.penalty, `+${h.penalty}`);
    const hasScore = h.score != null; flag(this.scoreRow, 'on', hasScore); if (hasScore) { const v = Math.round(h.score); if (v !== this.scoreV) { this.scoreV = v; text(this.score, fmt.int(v)); } const c = h.combo > 1; flag(this.combo, 'on', c); if (c && h.combo !== this.comboV) { this.comboV = h.combo; text(this.combo, `×${Number.isInteger(h.combo) ? h.combo : fmt.dec(h.combo)}`); } }
    const g = h.gates > 0; flag(this.gateRow, 'on', g);
    if (g && (h.gate !== this.gateV || h.gates !== this.gatesV || h.missed !== this.missV)) { this.gateV = h.gate; this.gatesV = h.gates; this.missV = h.missed; text(this.gate, String(h.gate ?? 0)); text(this.gates, `/${h.gates}`); const m = h.missed > 0; flag(this.missed, 'on', m); if (m) text(this.missN, String(h.missed)); }
    this.plate(this.split, this.splitLabel, this.splitDelta, h.split, 'Inter'); this.plate(this.pos, this.posLabel, this.posDelta, h.position, h.rival?.name ?? 'Rival', true);
    // the time to beat, shown around the start only
    const tg = h.medalNext, early = Boolean(tg) && !h.split && (h.phase === 'countdown' || h.time < 7); flag(this.target, 'on', early); if (early && this.targetK !== tg.medal) { this.targetK = tg.medal; this.targetM.replaceChildren(medal(tg.medal, 20)); text(this.targetL, MEDALS[tg.medal]); text(this.targetV, fmt.time(tg.target)); }
    const L = h.lesson; flag(this.lesson, 'on', Boolean(L)); if (L) { flag(this.lesson, 'ok', Boolean(L.done)); flag(this.lesSkip, 'on', Boolean(L.stuck)); text(this.lesN, `${L.step}/${L.steps}`); text(this.lesT, L.text ?? L.title); text(this.lesH, L.hint ?? ''); const p = Math.round(clamp01(L.progress) * 100); if (p !== this.lesP) { this.lesP = p; this.lesBar.style.transform = `scaleX(${p / 100})`; } }
    // speed
    const kmh = h.speed ?? (s ? s.speed * 3.6 : 0), vi = Math.round(kmh); if (vi !== this.vi) { this.vi = vi; text(this.speed, String(vi)); }
    const a = Math.round(clamp01(kmh / 140) * 200) / 200; if (a !== this.arcV) { this.arcV = a; this.arc.setAttribute('stroke-dashoffset', (ARC * (1 - a)).toFixed(1)); }
    const alt = h.altitude ?? s?.pos.y; if (alt != null) { const v = Math.round(alt); if (v !== this.altV) { this.altV = v; text(this.alt, fmt.metres(v)); } }
    const p = h.progress; flag(this.line, 'on', p != null); if (p != null) { const q = Math.round(clamp01(p) * 1000); if (q !== this.prog) { this.prog = q; this.dot.style.transform = `translate3d(0,${(q / 10).toFixed(1)}cqh,0)`; this.done.style.transform = `scaleY(${q / 1000})`; } }
    // call-outs
    const t = h.trick; if (t) { const k = t.name + t.points; if (k !== this.trickKey) { this.trickKey = k; text(this.trickName, t.name); text(this.trickPts, t.points ? `+${fmt.int(t.points)}` : ''); this.pop(this.trick); this.live.textContent = t.name; } } flag(this.trick, 'on', Boolean(t)); if (!t) this.trickKey = null;
    const m = h.message; if (m) { const k = m.text + m.kind; if (k !== this.msgKey) { this.msgKey = k; text(this.msg, m.text); this.msg.dataset.kind = m.kind ?? 'info'; this.pop(this.msg); this.live.textContent = m.text; } } flag(this.msg, 'on', Boolean(m) && (!this.ui.coach?.active || m.kind === 'bad') && !(L && L.done)); if (!m) this.msgKey = null;
    const c = h.countdown, show = c != null && c !== false && c > 0; if (show && c !== this.countKey) { this.countKey = c; text(this.countN, String(Math.ceil(c))); flag(this.count, 'go', false); this.pop(this.countN); } if (this.goT > 0) this.goT = h.time > 1.2 ? 0 : this.goT - dt; flag(this.count, 'on', show || this.goT > 0); if (!show) this.countKey = null;
    // avalanche front
    const dg = clamp01(((h.danger ?? 0) - 0.25) / 0.65);      // the cloud reaches the lens before it reaches him
    this.dangerV = damp(this.dangerV, dg, 6, dt); const o = Math.round(this.dangerV * 50) / 50; if (o !== this.dangerO) { this.dangerO = o; this.danger.style.opacity = o; }
    const gap = h.gap ?? null; flag(this.gap, 'on', gap != null); if (gap != null) { const v = Math.round(gap); if (v !== this.gapV) { this.gapV = v; text(this.gap, `Front à ${fmt.metres(v)}`); flag(this.gap, 'near', v < 40); } }
  }
  /** `live`: a figure that changes several times a second. It comes in once and never blinks. */
  plate(n, label, value, data, name, live = false) {
    const on = data != null && Number.isFinite(data.delta), was = n.classList.contains('on'); flag(n, 'on', on); if (!on) return; const k = Math.round(data.delta * 100); if (n.__k === k && n.__l === data.label) return;
    n.__k = k; n.__l = data.label; text(label, data.label ?? name); text(value, fmt.delta(data.delta)); flag(n, 'ahead', data.delta < 0); if (!live || !was) this.pop(n);
  }
  /** Restarts the entry animation of a call-out. */
  pop(n) { if (n.animate && !this.ui.calm) n.animate([{ opacity: 0, transform: 'translateY(-6px)' }, { opacity: 1, transform: 'none' }], { duration: 180, easing: 'cubic-bezier(.2,.8,.2,1)' }); }
  /** One line of key caps, shown when a keyboard or a gamepad is used. */
  hints(source) {
    const K = (k, l) => [el('kbd', null, k), el('span', null, l)], list = source === 'keyboard' ? [['← →', 'tourner'], ['↑', 'schuss'], ['↓', 'freiner'], ['Espace', 'sauter'], ['F', 'grab en vol'], ['Échap', 'pause']] : source === 'gamepad' ? [['L', 'tourner'], ['RT', 'schuss'], ['LT', 'freiner'], ['A', 'sauter'], ['R', 'figures en vol']] : [];
    this.keys.replaceChildren(...list.flatMap(([k, l]) => K(k, l))); flag(this.keys, 'on', list.length > 0); clearTimeout(this.keysT); if (list.length) this.keysT = setTimeout(() => flag(this.keys, 'on', false), 9000);
  }
}
