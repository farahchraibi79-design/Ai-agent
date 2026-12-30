/** Tiny DOM helpers. No framework: screens are plain functions that build nodes once and mutate them. */
import { ICONS } from './icons.js';
import { typo } from './format.js';

/** el('button.btn.primary', { onclick, 'aria-label': '…' }, ...children). Children: node | string | null | array. */
export function el(spec, props, ...kids) {
  const [tag, ...cls] = spec.split('.'), n = document.createElement(tag || 'div');
  if (cls.length) n.className = cls.join(' ');
  if (props) for (const k in props) {
    const v = props[k]; if (v == null || v === false) continue;
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'style') n.style.cssText = v;
    else if (k in n && typeof v !== 'string') n[k] = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  if (tag === 'button' && !props?.type) n.type = 'button';
  add(n, kids); return n;
}
function add(n, kids) { for (const k of kids) { if (k == null || k === false) continue; if (Array.isArray(k)) add(n, k); else n.append(typeof k === 'string' ? typo(k) : k); } }

const NS = 'http://www.w3.org/2000/svg';
export function svgEl(tag, attrs, ...kids) {
  const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); for (const c of kids.flat()) if (c) n.append(c); return n;
}
/** Icon drawn for the game (24 px grid, see icons.js). */
export function icon(name, size) {
  const s = svgEl('svg', { viewBox: '0 0 24 24', class: `ic ic-${name}`, 'aria-hidden': 'true', focusable: 'false' }); if (size) { s.style.width = s.style.height = `${size}px`; }
  s.innerHTML = ICONS[name] ?? ''; return s;
}
/** Sets text only when it changed: the HUD calls this every frame. */
export function text(n, s) { if (n.__t !== s) { n.__t = s; n.textContent = typo(s); } }
/** Toggles a class only when it changed. */
export function flag(n, c, on) { const k = `__${c}`; if (n[k] !== on) { n[k] = on; n.classList.toggle(c, on); } }
export const clear = (n) => { n.replaceChildren(); return n; };
/** Replaces the content of a node (null children are skipped). */
export const put = (n, ...kids) => { n.replaceChildren(); add(n, kids); return n; };
/** Resolves on the next painted frame (never hangs when the page is hidden). */
export const nextFrame = () => new Promise((ok) => { let done = false; const f = () => { if (!done) { done = true; ok(); } }; requestAnimationFrame(() => requestAnimationFrame(f)); setTimeout(f, 80); });
export const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
/** Class `more` on a scrolling box while something is hidden below: the style sheet fades its lower edge. Returns a function that stops watching. */
export function hintMore(n, onChange) {
  const f = () => { const room = n.scrollHeight - n.clientHeight; flag(n, 'more', room - n.scrollTop > 6 && /auto|scroll/.test(getComputedStyle(n).overflowY)); onChange?.(room > 6); }; n.addEventListener('scroll', f, { passive: true }); if (!globalThis.ResizeObserver) { f(); return () => {}; }
  const ro = new ResizeObserver(f); ro.observe(n); for (const k of n.children) ro.observe(k); return () => ro.disconnect();
}
/** Brings a control into view inside its own scrolling lists only. (scrollIntoView also shifts clipped ancestors, which moves whole screens.) */
export function reveal(n, { centre = false, smooth = false } = {}) {
  if (!n) return; for (let p = n.parentElement; p && !p.classList.contains('screens'); p = p.parentElement) {
    const x = p.scrollWidth > p.clientWidth + 1, y = p.scrollHeight > p.clientHeight + 1; if (!x && !y) continue; const c = getComputedStyle(p); if (!/auto|scroll/.test(c.overflowX + c.overflowY)) continue; const a = p.getBoundingClientRect(), b = n.getBoundingClientRect(), pad = 18; let dx = 0, dy = 0;
    if (x) dx = centre ? (b.left + b.right - a.left - a.right) / 2 : b.left < a.left + pad ? b.left - a.left - pad : b.right > a.right - pad ? b.right - a.right + pad : 0; if (y) dy = b.top < a.top + pad ? b.top - a.top - pad : b.bottom > a.bottom - pad ? b.bottom - a.bottom + pad : 0;
    if (dx || dy) p.scrollBy({ left: dx, top: dy, behavior: smooth ? 'smooth' : 'auto' });
  }
}
