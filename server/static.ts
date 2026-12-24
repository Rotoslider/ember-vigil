/** Static hosting of the production build. */
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { pipeline } from 'node:stream';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.ktx2': 'image/ktx2',
  '.hdr': 'image/vnd.radiance',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
};

export const mimeType = (file: string): string => MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream';

/** Absolute path inside `root` for a URL path, or null if it is malformed or escapes. */
export function resolveStatic(root: string, urlPath: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  const file = path.resolve(root, `.${path.sep}${decoded}`);
  return file === root || file.startsWith(root + path.sep) ? file : null;
}

/** Vite's hashed bundles never change under one name; models and HTML do, so those revalidate. */
export const cacheControl = (urlPath: string): string =>
  /^\/assets\/.+-[\w-]{8}\.\w+(\.map)?$/.test(urlPath) ? 'public, max-age=31536000, immutable' : 'no-cache';

/** Nobody may show the game inside another page: that page could have the player press Save or Test without knowing. */
const OWN_FRAME = { 'Content-Security-Policy': "frame-ancestors 'self'", 'X-Frame-Options': 'SAMEORIGIN' };

const NOT_BUILT =
  '<!doctype html><title>EMBER VIGIL</title><p>The game server is running, but there is no build yet.' +
  '<p>Run <code>npm run build</code> and reload, or start with <code>npm start -- --dev</code>.';

const fileInfo = async (file: string) => {
  const s = await stat(file).catch(() => null);
  return s?.isFile() ? s : null;
};

function sendText(res: ServerResponse, status: number, type: string, text: string): void {
  res.writeHead(status, { ...OWN_FRAME, 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(text);
}

export async function serveStatic(root: string, req: IncomingMessage, res: ServerResponse, urlPath: string): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'HEAD') return sendText(res, 405, 'text/plain', 'method not allowed');
  let file = resolveStatic(root, urlPath);
  if (!file) return sendText(res, 400, 'text/plain', 'bad path');
  if (urlPath.endsWith('/')) file = path.join(file, 'index.html');
  let info = await fileInfo(file);
  if (!info && !path.extname(urlPath)) {
    file = path.join(root, 'index.html'); // SPA route
    info = await fileInfo(file);
    if (!info) return sendText(res, 503, 'text/html; charset=utf-8', NOT_BUILT);
  }
  if (!info) return sendText(res, 404, 'text/plain', 'not found');

  const etag = `W/"${info.size.toString(16)}-${Math.round(info.mtimeMs).toString(16)}"`;
  const headers = { ...OWN_FRAME, ETag: etag, 'Cache-Control': cacheControl(urlPath), 'X-Content-Type-Options': 'nosniff' };
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, headers);
    res.end();
    return;
  }
  res.writeHead(200, { ...headers, 'Content-Type': mimeType(file), 'Content-Length': info.size });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  pipeline(createReadStream(file), res, () => undefined);
}
