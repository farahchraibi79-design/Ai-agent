/** One worker of core/pool.js: runs the exported function named by each message. Return value: anything, or { value, transfer }. */
const GROUPS = { near: 'map', scatter: 'map', shade: 'map', far: 'map', sun: 'map', farGround: 'map', farColour: 'map', lateral: 'map', texture: 'texture', light: 'light' };
const LOAD = { map: () => import('./jobs/map.js'), texture: () => import('./jobs/texture.js'), light: () => import('./jobs/light.js') };

onmessage = async ({ data: { id, task, data } }) => {
  const start = performance.now(), emit = (name, value, transfer = []) => postMessage({ id, name, value }, transfer);
  try { const r = await (await LOAD[GROUPS[task]]())[task](data, emit), packed = r && typeof r === 'object' && 'value' in r && 'transfer' in r; postMessage({ id, value: packed ? r.value : r, clock: [performance.timeOrigin, start, performance.now()] }, packed ? r.transfer : []); }
  catch (e) { postMessage({ id, error: String(e?.stack ?? e) }); }
};
