/**
 * Undoes planes() of tools/nature/trees.py and tools/props/build.py: rows of small integers stored column by column as zigzag differences from the row above,
 * all low bytes first, which gzip packs a third tighter. src: the bytes, out: Uint8Array or Uint16Array of rows * cols numbers (signed ones come out right too).
 */
export function unplane(src, out, rows, cols) {
  const wide = out.BYTES_PER_ELEMENT === 2, step = wide ? 2 : 1;
  for (let c = 0; c < cols; c++) for (let i = 0, o = c, p = c * step * rows, q = p + rows, x = 0; i < rows; i++, o += cols) { const z = wide ? src[p + i] | (src[q + i] << 8) : src[p + i]; x += (z >> 1) ^ -(z & 1); out[o] = x; }
  return out;
}
