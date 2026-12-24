/** Routing for the local game server. The API contract is at the bottom of src/core/ai.ts. */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { AiStatus } from '../src/core/ai';
import type { ServerConfig } from './config';
import { errorText, HttpError, readBody, readJsonBody, sendJson } from './http';
import { LlmService, parseChatParams } from './llm';
import { serveStatic } from './static';
import { JsonStore } from './store';
import { SttService } from './stt';
import { TtsService } from './tts';

export interface GameServer {
  port: number;
  url: string;
  close(): Promise<void>;
}

const MB = 1024 * 1024;
const STATUS_TTL_MS = 10_000;
const PROBE_MS = 2500;
const LOOPBACK = /^(localhost|127(\.\d+){3}|\[::1\]|[\w-]+\.localhost)$/i;

function hostName(host: string): string {
  try {
    return new URL(`http://${host}`).hostname;
  } catch {
    return '';
  }
}

/**
 * Other web pages open in the player's browser can reach a localhost port. Refuse requests from
 * foreign origins and, when bound to loopback, foreign Host headers (DNS rebinding).
 */
export function isTrustedRequest(headers: IncomingMessage['headers'], boundHost: string): boolean {
  const host = headers.host ?? '';
  if (LOOPBACK.test(boundHost === '::1' ? '[::1]' : boundHost) && !LOOPBACK.test(hostName(host))) return false;
  const origin = headers.origin;
  if (origin === undefined) return true;
  try {
    const o = new URL(origin);
    return o.host === host || LOOPBACK.test(o.hostname);
  } catch {
    return false; // "null" origins (sandboxed frames, file://)
  }
}

export async function createGameServer(cfg: ServerConfig): Promise<GameServer> {
  const llm = new LlmService(cfg.llm);
  const tts = new TtsService(cfg.tts, cfg.dataDir);
  const stt = new SttService(cfg.stt);
  const store = new JsonStore(cfg.dataDir);
  tts.prune().catch((err: unknown) => console.warn(`[tts] prune failed: ${errorText(err)}`));

  let status: { at: number; value: Promise<AiStatus> } | null = null;
  const probeAll = async (): Promise<AiStatus> => {
    const [model, voices, sttUp] = await Promise.all([llm.probe(PROBE_MS), tts.probe(PROBE_MS), stt.probe(PROBE_MS)]);
    return {
      server: true,
      llm: model !== null,
      tts: voices !== null,
      stt: sttUp,
      ...(model !== null ? { model } : {}),
      ...(voices !== null ? { voices } : {}),
    };
  };
  const getStatus = (refresh: boolean): Promise<AiStatus> => {
    const age = status ? Date.now() - status.at : Infinity;
    // A refresh still shares a probe started within the last second.
    if (!status || age > (refresh ? 1000 : STATUS_TTL_MS)) status = { at: Date.now(), value: probeAll() };
    return status.value;
  };

  async function handleStore(req: IncomingMessage, res: ServerResponse, rawKey: string, query: URLSearchParams): Promise<void> {
    if (!rawKey) {
      if (req.method !== 'GET') throw new HttpError(405, 'method not allowed');
      return sendJson(res, 200, { keys: await store.list(query.get('prefix') ?? '') });
    }
    let key: string;
    try {
      key = decodeURIComponent(rawKey);
    } catch {
      throw new HttpError(400, 'malformed key');
    }
    if (req.method === 'GET') {
      const value = await store.get(key);
      if (value === undefined) throw new HttpError(404, 'no such key');
      return sendJson(res, 200, { value });
    }
    if (req.method === 'PUT') {
      const body = await readJsonBody(req, 16 * MB);
      if (!('value' in body)) throw new HttpError(400, 'body needs a "value"');
      await store.set(key, body.value);
      return sendJson(res, 200, { ok: true });
    }
    if (req.method === 'DELETE') {
      await store.remove(key);
      return sendJson(res, 200, { ok: true });
    }
    throw new HttpError(405, 'method not allowed');
  }

  async function handleApi(req: IncomingMessage, res: ServerResponse, route: string, query: URLSearchParams): Promise<void> {
    if (!isTrustedRequest(req.headers, cfg.server.host)) throw new HttpError(403, 'foreign origin');
    if (route === '/store' || route.startsWith('/store/')) return handleStore(req, res, route.slice(7), query);

    const gone = new AbortController();
    res.once('close', () => {
      if (!res.writableEnded) gone.abort();
    });
    switch (`${req.method} ${route}`) {
      case 'GET /status':
        return sendJson(res, 200, await getStatus(query.has('refresh')));
      case 'GET /metrics':
        return sendJson(res, 200, { llm: llm.metrics() });
      case 'POST /chat': {
        const params = parseChatParams(await readJsonBody(req, 4 * MB), cfg.llm.timeoutMs);
        return sendJson(res, 200, await llm.chat(params, gone.signal));
      }
      case 'POST /tts': {
        const { text, speaker, cue, background, fresh } = await readJsonBody(req, MB);
        if (typeof text !== 'string' || typeof speaker !== 'string') throw new HttpError(400, 'text and speaker are required');
        const speech = await tts.speak(text, speaker, typeof cue === 'string' ? cue : undefined, gone.signal, {
          background: background === true, fresh: fresh === true,
        });
        if (res.destroyed) return;
        res.writeHead(200, {
          'Content-Type': 'audio/wav',
          'Content-Length': speech.audio.length,
          'Cache-Control': 'no-store',
          'X-Cache': speech.cache,
          'X-TTS-Engine': speech.engine,
          'X-TTS-Key': speech.key,
        });
        res.end(speech.audio);
        return;
      }
      case 'POST /stt': {
        const type = req.headers['content-type'] ?? '';
        if (!/^(audio\/|video\/webm|application\/octet-stream)/i.test(type)) throw new HttpError(415, 'send the audio itself with an audio/* content type');
        return sendJson(res, 200, await stt.transcribe(await readBody(req, 32 * MB), type, gone.signal));
      }
      default:
        throw new HttpError(404, 'no such endpoint');
    }
  }

  const server = createServer((req, res) => {
    const handle = async (): Promise<void> => {
      // Split by hand: URL() would collapse "..", which the static resolver must see and refuse.
      const [rawPath, search = ''] = (req.url ?? '/').split(/\?(.*)/s);
      if (rawPath === '/api' || rawPath.startsWith('/api/')) {
        await handleApi(req, res, rawPath.slice(4), new URLSearchParams(search));
      } else await serveStatic(cfg.distDir, req, res, rawPath);
    };
    handle().catch((err: unknown) => {
      const code = err instanceof HttpError ? err.status : 500;
      if (code === 500 && !res.destroyed) console.error(`[server] ${req.method} ${req.url}: ${errorText(err)}`);
      sendJson(res, code, { error: err instanceof HttpError ? err.message : 'internal error' });
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(cfg.server.port, cfg.server.host, () => {
      server.off('error', reject);
      resolve();
    });
  });
  const { port } = server.address() as AddressInfo;
  const shown = cfg.server.host === '0.0.0.0' || cfg.server.host === '::' ? '127.0.0.1' : cfg.server.host;
  return {
    port,
    url: `http://${shown.includes(':') ? `[${shown}]` : shown}:${port}`,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
