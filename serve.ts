// Serve game/ locally so SKYFALL can be played and screenshotted.
//
//   node serve.ts                 → http://localhost:8080
//   node serve.ts --port 9000     → another port
//   PORT=9000 node serve.ts       → the same through the environment
//
// Development convenience only: it serves files from game/ and refuses anything outside it.
// Node 22+ with erasable TypeScript, standard library only.

import { createReadStream, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.ico': 'image/x-icon',
};

const GAME_DIR = resolve(fileURLToPath(new URL('./game', import.meta.url)));

function portFrom(argv: string[], env: string | undefined): number {
  const at = argv.indexOf('--port');
  const raw = at === -1 ? env : argv[at + 1];
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 && value < 65536 ? value : 8080;
}

function send(response: ServerResponse, status: number, body: string): void {
  response.writeHead(status, {
    'content-type': 'text/plain; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  });
  response.end(body);
}

/** Map a URL path to a file inside game/, or null when it would escape the directory. */
function resolveFile(pathname: string): string | null {
  const file = resolve(join(GAME_DIR, pathname.replace(/^\/+/, '')));
  if (file !== GAME_DIR && !file.startsWith(GAME_DIR + sep)) return null;
  return file;
}

function handle(request: IncomingMessage, response: ServerResponse): void {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.setHeader('allow', 'GET, HEAD');
    send(response, 405, 'method not allowed');
    return;
  }

  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
  } catch {
    send(response, 400, 'bad path');
    return;
  }
  if (pathname.endsWith('/')) pathname += 'index.html';

  const file = resolveFile(pathname);
  if (!file) {
    send(response, 403, 'outside game/');
    return;
  }

  let size: number;
  try {
    const info = statSync(file);
    if (info.isDirectory()) {
      response.writeHead(301, { location: `${pathname}/`, 'cache-control': 'no-store' });
      response.end();
      return;
    }
    if (!info.isFile()) throw new Error('not a file');
    size = info.size;
  } catch {
    send(response, 404, 'not found');
    return;
  }

  response.writeHead(200, {
    'content-type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
    'content-length': size,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  if (request.method === 'HEAD') {
    response.end();
    return;
  }

  const stream = createReadStream(file);
  stream.on('error', () => {
    // The headers are already out, so the only honest recovery is to drop the connection.
    response.destroy();
  });
  stream.pipe(response);
}

const port = portFrom(process.argv, process.env.PORT);
const server = createServer(handle);

server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EADDRINUSE') console.error(`serve.ts: port ${port} is already in use`);
  else console.error(`serve.ts: ${error.message}`);
  process.exitCode = 1;
});

server.listen(port, '127.0.0.1', () => {
  console.log(`SKYFALL is on http://localhost:${port}`);
});
