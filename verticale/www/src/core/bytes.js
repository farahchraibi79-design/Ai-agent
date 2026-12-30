/** Every binary file of the game (.bin, .glb, pictures of textures) is read here, on the page and in the workers: the one place to change if they are ever packed differently. */
export async function bytes(url) { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status} ${url}`); return r.arrayBuffer(); }
export const gunzip = (buffer) => new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
/** Same, unpacked when the file is a gzip archive. */
export async function unpacked(url) { const b = await bytes(url), h = new Uint8Array(b, 0, 2); return h[0] === 0x1f && h[1] === 0x8b ? gunzip(b) : b; }
