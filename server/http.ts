/** Small helpers over node:http and fetch. */
import type { IncomingMessage, ServerResponse } from 'node:http';

export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export async function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, `body larger than ${limit} bytes`);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/**
 * The body of an answer, counted after unpacking: whoever answers decides how much comes. Stops at `limit` bytes; `cut` says that
 * there was more.
 */
export async function readSome(res: Response, limit: number): Promise<{ data: Buffer; cut: boolean }> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (res.body) {
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = (await reader.read()) as { done: boolean; value?: Uint8Array };
      if (done || !value) break;
      const room = limit - size;
      chunks.push(value.length > room ? value.subarray(0, room) : value);
      size += Math.min(value.length, room);
      if (value.length > room) {
        reader.cancel().catch(() => undefined);
        return { data: Buffer.concat(chunks), cut: true };
      }
    }
  }
  return { data: Buffer.concat(chunks), cut: false };
}

export async function readJsonBody(req: IncomingMessage, limit: number): Promise<Record<string, unknown>> {
  // Any page may send a form or plain text here without the browser asking first; not this type.
  if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'send JSON with Content-Type: application/json');
  const raw = await readBody(req, limit);
  let value: unknown;
  try {
    value = JSON.parse(raw.toString('utf8'));
  } catch {
    throw new HttpError(400, 'body is not valid JSON');
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new HttpError(400, 'body must be a JSON object');
  return value as Record<string, unknown>;
}

export function sendJson(res: ServerResponse, status: number, value: unknown): void {
  if (res.headersSent || res.destroyed) return;
  const body = Buffer.from(JSON.stringify(value));
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    // An unread upload (413, refused origin) must not be parsed as the next request.
    ...(status >= 400 ? { Connection: 'close' } : {}),
  });
  res.end(body);
}

export const errorText = (err: unknown): string => {
  if (!(err instanceof Error)) return String(err);
  const cause = err.cause instanceof Error ? ` (${err.cause.message || (err.cause as NodeJS.ErrnoException).code || ''})` : '';
  return err.message + cause;
};

/** Timeout, optionally combined with the caller's own signal. */
export const deadline = (ms: number, signal?: AbortSignal): AbortSignal =>
  signal ? AbortSignal.any([AbortSignal.timeout(ms), signal]) : AbortSignal.timeout(ms);

export const isTimeout = (err: unknown): boolean => err instanceof Error && err.name === 'TimeoutError';

/** fetch rejects with a TypeError when the connection itself failed. */
export const isNetworkError = (err: unknown): boolean => err instanceof TypeError;

export const bearer = (key: string): Record<string, string> => (key ? { Authorization: `Bearer ${key}` } : {});
