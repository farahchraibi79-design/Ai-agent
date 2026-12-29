/** Photo mode: time stands still, a finger turns around the skier, the interface leaves the frame. */
import { el, flag, wait } from '../dom.js';
import { iconButton, slider, seg } from '../parts.js';
import { catalog } from '../data.js';

/** Another time of day over the same mountain: only the light system is rebuilt. */
async function relight(game, time) {
  const c = game.ctx, old = c.sky, i = game.systems.indexOf(old); if (!old || i < 0 || c.env.time === time) return; const was = game.paused; game.paused = true; c.env.time = time; old.dispose(); const sky = (c.sky = new old.constructor(c)); try { await sky.init(); } finally { game.systems[i] = sky; game.paused = was; game.dirty = true; }
}

export function photo(ui) {
  const g = ui.game, ctx = ui.ctx, view = el('div.view', { 'aria-label': 'Faire glisser pour tourner autour du skieur, pincer pour zoomer' }), hint = el('p.hint', null, 'Glisser pour tourner, pincer pour zoomer'); let blur = false, busy = false; const env0 = ctx.env.time;
  const zoom = slider('Focale', 0.5, (v) => { ui.stage.fov = 68 - 56 * v; }, { ends: ['Large', 'Serrée'] }), sharp = el('button.txbtn', { 'aria-pressed': 'false', onclick: () => { blur = !blur; flag(sharp, 'on', blur); sharp.setAttribute('aria-pressed', blur); } }, 'Flou');
  const times = seg('Lumière', catalog.TIMES.map((t) => ({ ...t, icon: t.id })), env0, async (v) => { if (busy) return times.set(ctx.env.time); busy = true; flag(root, 'busy', true); await wait(40); try { await relight(g, v); } catch (e) { console.error(e); ui.toast('Cette lumière n’est pas disponible', 'bad'); } busy = false; flag(root, 'busy', false); times.set(ctx.env.time); }, { icons: true, cls: 'iconly' });
  async function shoot() {
    flag(root, 'hide', true); ui.haptic('medium'); ctx.audio?.play?.('shutter'); const blob = await g.capturePhoto('image/jpeg', 0.94); flag(flash, 'on', true); await wait(60); flag(flash, 'on', false); flag(root, 'hide', false); if (!blob) return ui.toast('Photo impossible sur cet appareil', 'bad');
    if (ctx.native?.isApp) { await ctx.native.share(blob, 'Verticale'); return; }
    // Browser: show the picture. Sharing needs its own tap, and a sandboxed page may refuse both sharing and downloads: a long press still saves it.
    const url = URL.createObjectURL(blob), close = () => { box.remove(); URL.revokeObjectURL(url); }, box = el('div.shotbox', null, el('img', { src: url, alt: 'Votre photo' }), el('p', null, el('button.btn.sec', { onclick: () => ctx.native?.share?.(blob, 'Verticale') }, 'Enregistrer'), el('button.btn.sec', { onclick: close, 'data-first': '' }, 'Continuer'))); root.append(box);
  }
  const flash = el('div.flash'), root = el('section', null, view, el('header.bar', null, iconButton('close', 'Quitter le mode photo', () => ui.back()), el('h1', null, 'Photo')), hint, el('div.tools', null, times, el('div.line', null, sharp, zoom, el('button.shutter', { onclick: shoot, 'aria-label': 'Prendre la photo', 'data-first': '' }, el('i')))), flash);
  ui.stage.bind(view);
  return { root, title: 'Mode photo', enter() { g.startPhoto(); ui.stage.begin({ photo: true, min: 1.5, max: 60, fov: 40 }); setTimeout(() => flag(hint, 'gone', true), 3500); },
    update(dt) { ui.stage.update(dt); g.fx.focus = blur ? ui.stage.dist : null; },
    key(a) { if (['left', 'right', 'up', 'down'].includes(a) && !root.querySelector('.tools').contains(document.activeElement)) { ui.stage.key(a); return true; } return false; },
    back() { if (busy) return true; if (ctx.env.time === env0) return false; ui.fade(() => relight(g, env0)).then(() => ui.back()); return true; },
    leave() { g.fx.focus = null; ui.stage.end(); g.stopPhoto(); } };
}
