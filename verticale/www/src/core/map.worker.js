/** Loading worker: fetches and decodes the height grids off the main thread. The maths live in mapdecode.js. */
import { decodeHeights, buildNear } from './mapdecode.js';

async function heights(job) {
  const res = await fetch(job.url);
  if (!res.ok) throw new Error(`${res.status} ${job.url}`);
  return decodeHeights(new Uint8Array(await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()), job);
}

async function pixels(url) {
  const bmp = await createImageBitmap(await (await fetch(url)).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const g = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d', { willReadFrequently: true });
  g.drawImage(bmp, 0, 0); return g.getImageData(0, 0, bmp.width, bmp.height);
}

onmessage = async ({ data: job }) => {
  try {
    if (job.kind !== 'near') { const data = await heights(job); postMessage({ id: job.id, data }, [data.buffer]); return; }
    const [base, masks] = await Promise.all([heights(job), pixels(job.masks)]), near = buildNear(base, job, masks);
    postMessage({ id: job.id, ...near }, [near.data.buffer, near.normals.buffer, masks.data.buffer]);
  } catch (e) { postMessage({ id: job.id, error: String(e?.stack ?? e) }); }
};
