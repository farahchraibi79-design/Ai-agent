/** Menu navigation for arrow keys and gamepads: moves the focus to the nearest control in a direction. Touch users never see it. */
import { reveal } from './dom.js';
const SEL = 'button:not([disabled]),a[href],input:not([disabled]),[tabindex="0"]';
export const focusables = (root) => [...root.querySelectorAll(SEL)].filter((n) => { const r = n.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !n.closest('[inert]'); });

export function moveFocus(root, dir) {
  const list = focusables(root); if (!list.length) return false; const cur = document.activeElement;
  if (!cur || !root.contains(cur)) { (root.querySelector('[data-first]') ?? list[0]).focus({ preventScroll: true }); return true; }
  // A slider or a segmented control keeps left/right for itself.
  if ((dir === 'left' || dir === 'right') && cur.type === 'range') { const s = Number(cur.step) || 0.1; cur.value = Number(cur.value) + (dir === 'right' ? s : -s); cur.dispatchEvent(new Event('input', { bubbles: true })); return true; }
  const a = cur.getBoundingClientRect(), cx = (a.left + a.right) / 2, cy = (a.top + a.bottom) / 2; let best = null, score = Infinity;
  for (const n of list) {
    if (n === cur) continue; const b = n.getBoundingClientRect(), x = (b.left + b.right) / 2, y = (b.top + b.bottom) / 2;
    // Distance along the direction, plus a heavier sideways distance measured from the edges so that wide buttons are easy to reach.
    let along, side; if (dir === 'left' || dir === 'right') { along = dir === 'right' ? x - cx : cx - x; side = Math.max(0, b.top - a.bottom, a.top - b.bottom) + Math.abs(y - cy) * 0.25; } else { along = dir === 'down' ? y - cy : cy - y; side = Math.max(0, b.left - a.right, a.left - b.right) + Math.abs(x - cx) * 0.15; }
    if (along < 4) continue; const s = (along + side * 2.6) * (n.parentElement === cur.parentElement && side < 30 ? 0.4 : 1); /* stay in the same row or group first */ if (s < score) { score = s; best = n; }
  }
  if (!best) return false; best.focus({ preventScroll: true }); reveal(best); return true;
}
