/** Skis a course by itself: demo mode, medal calibration, headless tests. Returns a function(dt, input) for Input.override. (bootstrap) */
import { clamp, headingOf, wrapAngle } from '../core/math.js';
export function createAutopilot(getState, course, piste, { skill = 1 } = {}) {
  const pts = course?.gates?.length ? [...course.gates.map((g) => [g.x, g.z]), course.finish] : piste.points; let i = 0;
  return (dt, input) => {
    const s = getState(); while (i < pts.length - 1 && Math.hypot(pts[i][0] - s.pos.x, pts[i][1] - s.pos.z) < 9 + s.speed * 0.25) i++;
    const e = wrapAngle(headingOf(pts[i][0] - s.pos.x, pts[i][1] - s.pos.z) - s.heading); input.steer = clamp(e * 2.6, -1, 1); input.tuck = Math.abs(e) < 0.12 ? 1 : 0; input.brake = s.speed > 26 * skill ? 0.6 : 0; input.jump = false;
  };
}
