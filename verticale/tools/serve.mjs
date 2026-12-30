// Tiny static server for www/. Usage: node tools/serve.mjs [port] [folder]   (exported for the capture tool and tests)
import http from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// The folder can be given only on the command line of this file: other tools import serve() and have arguments of their own.
const MAIN = import.meta.url === pathToFileURL(process.argv[1] ?? '').href;
const ROOT = MAIN && process.argv[3] ? join(process.cwd(), process.argv[3], '/') : fileURLToPath(new URL('../www/', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2', '.bin': 'application/octet-stream', '.wasm': 'application/wasm' };

export function serve(port = 0) {
  const server = http.createServer((req, res) => {
    let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    if (path.endsWith('/')) path += 'index.html';
    const file = join(ROOT, path);
    try {
      const { size } = statSync(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'content-length': size, 'cache-control': 'no-store' });
      createReadStream(file).pipe(res);
    } catch { res.writeHead(404).end('not found'); }
  });
  return new Promise((ok) => server.listen(port, () => ok({ server, url: `http://localhost:${server.address().port}/` })));
}

if (MAIN) {
  const { url } = await serve(Number(process.argv[2] ?? 8080));
  console.log(`Verticale : ${url}`);
}
