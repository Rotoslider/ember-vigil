/**
 * What the app's window may do. `origin` is the address of the game server inside the app, as in `http://127.0.0.1:49152`.
 * No Electron in here: main.ts hands these to the window, and rules.test.ts asks them directly.
 */

function parse(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

/** Is this the game's own page, or something it made itself (a blob, a data address)? Everything else is never loaded. */
export function isOwn(url: string, origin: string): boolean {
  const u = parse(url);
  if (!u) return false;
  if (u.protocol === 'data:') return true;
  if (u.protocol === 'blob:') return parse(u.pathname)?.origin === origin;
  return u.origin === origin;
}

/** A link that the system's browser is asked to open: a web address and nothing else, never a file or another program. */
export function isOutsideLink(url: string, origin: string): boolean {
  const u = parse(url);
  return u !== null && (u.protocol === 'https:' || u.protocol === 'http:') && u.origin !== origin && !u.username && !u.password;
}

/**
 * A request of a page for a permission. The microphone for the game's own page, for talking to VESTA; the camera never, nor a request
 * for both. Writing text to the clipboard, for the two Copy buttons of the game. Nothing else: no notifications, no location, no
 * screen capture, no devices.
 */
export function mayAsk(permission: string, url: string, origin: string, mediaTypes: readonly string[] = []): boolean {
  if (parse(url)?.origin !== origin) return false;
  if (permission === 'media') return mediaTypes.length > 0 && mediaTypes.every((t) => t === 'audio');
  return permission === 'clipboard-sanitized-write';
}

/** The same rule where a page only asks whether it has a permission. */
export function mayHave(permission: string, url: string, origin: string, mediaType?: string): boolean {
  return mayAsk(permission, url, origin, permission === 'media' && mediaType ? [mediaType] : []);
}
