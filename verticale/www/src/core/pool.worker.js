/** One worker of core/pool.js: runs the exported function named by each message. Return value: anything, or { value, transfer }. */
import { pulse } from './bytes.js';

const GROUPS = { near: 'map', scatter: 'map', shade: 'map', far: 'map', sun: 'map', farGround: 'map', farColour: 'map', lateral: 'map', texture: 'texture', light: 'light' };
const LOAD = { map: () => import('./jobs/map.js'), texture: () => import('./jobs/texture.js'), light: () => import('./jobs/light.js') };
let told = 0; pulse.hook = () => { if (pulse.at - told > 2000) { told = pulse.at; postMessage({ alive: true }); } };      // a long download is not a dead one

onmessage = async ({ data: { id, task, data } }) => {
  const start = performance.now(), emit = (name, value, transfer = []) => postMessage({ id, name, value }, transfer); let jobs;
  try { jobs = await LOAD[GROUPS[task]](); } catch (e) { postMessage({ id, error: String(e?.message ?? e), kind: 'network', dead: true }); return; }      // the browser may remember the failure: this worker is replaced
  try { const r = await jobs[task](data, emit), packed = r && typeof r === 'object' && 'value' in r && 'transfer' in r; postMessage({ id, value: packed ? r.value : r, clock: [performance.timeOrigin, start, performance.now()] }, packed ? r.transfer : []); }
  catch (e) { postMessage({ id, error: String(e?.stack ?? e), kind: e?.kind }); }
};
postMessage({ ready: true });
