/** Routing for the local game server. The API contract is at the bottom of src/core/ai.ts. */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { isIP, type AddressInfo } from 'node:net';
import { hostname } from 'node:os';
import type { ServerConfig } from './config';
import { ServiceError } from './errors';
import { errorText, HttpError, readBody, readJsonBody, sendJson } from './http';
import { parseChatParams } from './llm';
import { hostReach } from './net';
import { leaveNotes } from './notes';
import { readPlaybooks } from './playbook';
import { forOthers, isAtTheMachine, isOwnPage, Services } from './services';
import { serveStatic } from './static';
import { JsonStore } from './store';

export interface GameServer {
  port: number;
  url: string;
  /** Which services are set, for the log. */
  services: string;
  close(): Promise<void>;
}

const MB = 1024 * 1024;
const LOOPBACK = /^(localhost|127(\.\d+){3}|\[::1\]|[\w-]+\.localhost)$/i;

function hostName(host: string): string {
  try {
    return new URL(`http://${host}`).hostname;
  } catch {
    return '';
  }
}

/**
 * A page can point a name of its own at this server (DNS rebinding) and is then "the same origin" for the browser. It needs a
 * name on the internet for that: addresses, home names and the names of `names` are not.
 */
function isOwnName(host: string, names: readonly string[]): boolean {
  const name = hostName(host);
  const known = [hostname(), ...names].some((n) => n.toLowerCase() === name);
  return name !== '' && (known || isIP(name.replace(/^\[|\]$/g, '')) !== 0 || hostReach(name) !== 'internet');
}

/**
 * Other web pages open in the player's browser can reach this server. Refuse requests from foreign origins and requests
 * under a name that is not this computer's: when bound to loopback, any but the local ones. Other ports of this computer are foreign too.
 */
export function isTrustedRequest(headers: IncomingMessage['headers'], boundHost: string, names: readonly string[] = []): boolean {
  const host = headers.host ?? '';
  if (LOOPBACK.test(boundHost === '::1' ? '[::1]' : boundHost) ? !LOOPBACK.test(hostName(host)) : !isOwnName(host, names)) return false;
  // An image on another page sends no Origin, but a plain GET can make the server ask a provider.
  return isOwnPage(headers);
}

export async function createGameServer(cfg: ServerConfig): Promise<GameServer> {
  const services = new Services(cfg);
  const store = new JsonStore(cfg.dataDir);
  services.tts.prune().catch((err: unknown) => console.warn(`[tts] prune failed: ${errorText(err)}`));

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

  /** Choosing the services: only the person at this computer. The bodies hold keys and are never logged. */
  async function handleServices(req: IncomingMessage, res: ServerResponse, route: string, signal: AbortSignal): Promise<void> {
    if (!isAtTheMachine(req)) {
      const { port } = server.address() as AddressInfo;
      throw new ServiceError('not-here', `The AI services can only be changed on the computer that runs the game, at http://127.0.0.1:${port}.`, { status: 403 });
    }
    switch (`${req.method} ${route}`) {
      case 'GET ':
        return sendJson(res, 200, services.config());
      case 'PUT ':
        return sendJson(res, 200, await services.save(await readJsonBody(req, MB)));
      case 'POST /test':
        return sendJson(res, 200, await services.test(await readJsonBody(req, 48 * MB), signal));
      case 'POST /sample':
        return sendJson(res, 200, await services.sample(await readJsonBody(req, MB), signal));
      case 'POST /models':
        return sendJson(res, 200, await services.models(await readJsonBody(req, MB), signal));
      case 'POST /voices':
        return sendJson(res, 200, await services.voices(await readJsonBody(req, MB), signal));
      default:
        throw new HttpError(404, 'no such endpoint');
    }
  }

  async function handleApi(req: IncomingMessage, res: ServerResponse, route: string, query: URLSearchParams): Promise<void> {
    if (!isTrustedRequest(req.headers, cfg.server.host, cfg.server.names)) throw new HttpError(403, 'foreign origin');
    if (route === '/store' || route.startsWith('/store/')) return handleStore(req, res, route.slice(7), query);

    const gone = new AbortController();
    res.once('close', () => {
      if (!res.writableEnded) gone.abort();
    });
    if (route === '/services' || route.startsWith('/services/')) return handleServices(req, res, route.slice(9), gone.signal);
    switch (`${req.method} ${route}`) {
      case 'GET /status':
        return sendJson(res, 200, isAtTheMachine(req) ? await services.status(query.has('refresh')) : forOthers(await services.status(query.has('refresh'))));
      case 'GET /crew':
        // Names, characters and lines. The voices stay here: which voice a member has is nobody's business on another device.
        return sendJson(res, 200, { crew: cfg.crew?.crew ?? {} });
      case 'POST /crew/notes': {
        // After a battle: each member's note goes on to the address the crew file names, if the file switches that on.
        // Only from this computer, and only to members the file itself seats: the page says which seat, the file says who.
        if (!isAtTheMachine(req)) throw new HttpError(403, 'only on the computer that runs the game');
        const { notes } = await readJsonBody(req, MB);
        return sendJson(res, 200, await leaveNotes(cfg.crew, notes));
      }
      case 'GET /crew/playbooks':
        // Before a battle: what each seated member keeps at home for this game, from the address the crew file names, if the
        // file switches that on. Only for the computer that runs the game: it is hers, and it stays in the house.
        if (!isAtTheMachine(req)) throw new HttpError(403, 'only on the computer that runs the game');
        return sendJson(res, 200, await readPlaybooks(cfg.crew));
      case 'GET /metrics':
        return sendJson(res, 200, { llm: services.metrics.table() });
      case 'POST /chat': {
        const params = parseChatParams(await readJsonBody(req, 4 * MB), cfg.llm.timeoutMs);
        return sendJson(res, 200, await services.llm.chat(params, gone.signal));
      }
      case 'POST /tts': {
        const { text, speaker, cue, background, crew } = await readJsonBody(req, MB);
        if (typeof text !== 'string' || typeof speaker !== 'string') throw new HttpError(400, 'text and speaker are required');
        const speech = await services.tts.speak(text, speaker, typeof cue === 'string' ? cue : undefined, gone.signal, { background: background === true, crew: crew === true });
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
        return sendJson(res, 200, await services.stt.transcribe(await readBody(req, 32 * MB), type, gone.signal));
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
      // Addresses, models and the provider's own words are for the person who runs the game, not for every device in the house.
      const far = err instanceof ServiceError && err.code !== 'not-here' && !isAtTheMachine(req);
      const more = err instanceof ServiceError ? { code: err.code, ...(err.detail && !far ? { detail: err.detail } : {}), ...('field' in err ? { field: err.field } : {}) } : {};
      sendJson(res, code, { error: far ? 'An AI service of the game did not answer.' : err instanceof HttpError ? err.message : 'internal error', ...more });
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
    services: services.describe(),
    close: async () => {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
      await services.close();
    },
  };
}
