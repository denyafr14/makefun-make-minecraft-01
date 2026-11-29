// Serve game/ locally so SKYFALL can be played and screenshotted: `node serve.ts` puts it on
// http://localhost:8080 (override with --port N). Development convenience only: it reads files
// from game/ and refuses everything outside it. Node 22+, standard library only.

import { readFileSync, statSync } from 'node:fs';
import { createServer, type ServerResponse } from 'node:http';
import { extname, join, resolve } from 'node:path';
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
};

const GAME_DIR = resolve(fileURLToPath(new URL('./game', import.meta.url)));

function portFrom(argv: string[]): number {
  const at = argv.findIndex((a) => a === '--port');
  const value = at === -1 ? Number.NaN : Number(argv[at + 1]);
  return Number.isInteger(value) && value > 0 && value < 65536 ? value : 8080;
}

function send(response: ServerResponse, status: number, body: string, type = 'text/plain; charset=utf-8'): void {
  response.writeHead(status, { 'content-type': type, 'content-length': Buffer.byteLength(body) });
  response.end(body);
}

createServer((request, response) => {
  const target = new URL(request.url ?? '/', 'http://localhost');
  let pathname: string;
  try {
    pathname = decodeURIComponent(target.pathname);
  } catch {
    send(response, 400, 'bad path');
    return;
  }
  if (pathname.endsWith('/')) pathname += 'index.html';
  const file = resolve(join(GAME_DIR, pathname.replace(/^\/+/, '')));
  if (!file.startsWith(GAME_DIR)) {
    send(response, 403, 'outside game/');
    return;
  }
  try {
    const info = statSync(file);
    if (!info.isFile()) throw new Error('not a file');
    const body = readFileSync(file);
    response.writeHead(200, {
      'content-type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
      'content-length': body.byteLength,
      'cache-control': 'no-store',
    });
    response.end(body);
  } catch {
    send(response, 404, 'not found');
  }
}).listen(portFrom(process.argv), '127.0.0.1', () => {
  console.log(`SKYFALL is on http://localhost:${portFrom(process.argv)}`);
});
