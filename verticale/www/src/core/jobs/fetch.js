/** Pictures, decoded in a worker. */
import { bytes } from '../bytes.js';

/** Pixels of a picture as {width, height, data: RGBA}, optionally resampled (h left out: same proportions). */
export async function pixels(file, w = 0, h = 0) {
  const bmp = await bitmap(file);
  w ||= bmp.width; h ||= Math.round((w * bmp.height) / bmp.width); const g = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, w, h); bmp.close(); const d = g.getImageData(0, 0, w, h); return { width: w, height: h, data: d.data };
}
/** file: url, or the bytes of a picture that is already here. */
export async function bitmap(file) {
  const blob = new Blob([typeof file === 'string' ? await bytes(file) : file]); return createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
}
