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

/**
 * Names that Windows keeps for itself: a device (CON, NUL, COM1, also with spaces and an extension after it: "nul.txt"), and any name
 * that ends in a dot or a space. `.` and `..` are not names; the check below deals with them. The extension may be anything, a line
 * break included, so the rule says only where the name ends.
 */
const DEVICE = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$) *(\.|$)/i;
const notPlain = (name: string): boolean => (/[. ]$/.test(name) && name !== '.' && name !== '..') || DEVICE.test(name);

/**
 * Absolute path inside `root` for a URL path, or null if it is malformed or escapes. `flavour` is the path rules of one system
 * (`path.posix`, `path.win32`); the tests give both, the server uses those of the system it runs on.
 *
 * Refused on every system, so that there is one behaviour to test:
 * - a backslash, which is a separator on Windows, and a colon, which is a drive or another stream of a file ("index.html::$DATA").
 *   On Windows those mean another file than the one they spell.
 * - device names, and names that end in a dot or a space. This is a precaution, not a fault that was seen: Node hands every path to
 *   Windows in the form that switches the name rules of Windows off (`\\?\C:\...`), so the server would look for a file of exactly
 *   that name and not find it. Other Windows programs read such a name as the device, or cannot open the file at all.
 * No file of the game has such a name.
 */
export function resolveStatic(root: string, urlPath: string, flavour: typeof path = path): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (/[\0\\:]/.test(decoded) || decoded.split('/').some(notPlain)) return null;
  // The root as the system writes it: with its own separators and none at the end, except for the top of a drive and "/".
  const base = flavour.resolve(root);
  const file = flavour.resolve(base, `.${flavour.sep}${decoded}`);
  return file === base || file.startsWith(base.endsWith(flavour.sep) ? base : base + flavour.sep) ? file : null;
}

/** Vite's hashed bundles never change under one name; models and HTML do, so those revalidate. */
export const cacheControl = (urlPath: string): string =>
  /^\/assets\/.+-[\w-]{8}\.\w+(\.map)?$/.test(urlPath) ? 'public, max-age=31536000, immutable' : 'no-cache';

/** Nobody may show the game inside another page: that page could have the player press Save or Test without knowing. */
const OWN_FRAME = { 'Content-Security-Policy': "frame-ancestors 'self'", 'X-Frame-Options': 'SAMEORIGIN' };

const NOT_BUILT =
  '<!doctype html><title>EMBER VIGIL</title><p>The game server is running, but there is no build yet.' +
  '<p>Run <code>npm run build</code> and reload, or start with <code>npm start dev</code>.';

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
