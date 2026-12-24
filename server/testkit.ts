/**
 * For the tests of the player-chosen services: fake providers on port 0. Hosted addresses are fixed, so `fetch` is pointed at the
 * first fake; anything else that is not this computer is an error.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, request, type IncomingHttpHeaders, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, vi } from 'vitest';
import { createAiClient, type GameAiClient } from '../src/ai/client';
import type { ServicesChange, ServicesConfig } from '../src/core/ai';
import { createGameServer, type GameServer } from './app';
import { DEFAULT_CONFIG, type ServerConfig } from './config';
import { PRESETS } from './presets';
import { wrapPcm } from './wav';

export const KEY = ['sk', 'test', '0123456789abcdefWXYZ'].join('-'); // made up for the tests; written in parts so that secret scanners do not take it for a real key
export const PCM = Buffer.alloc(4800, 1);
export const WAV = wrapPcm(PCM, 24_000);

interface Seen { method: string; url: string; headers: IncomingHttpHeaders; body: string }
export interface Fake { base: string; seen: Seen[]; reply: (req: IncomingMessage, res: ServerResponse, body: string) => void; server: Server }

export const json = (res: ServerResponse, status: number, value: unknown, headers: Record<string, string> = {}): void => void res.writeHead(status, { 'Content-Type': 'application/json', ...headers }).end(JSON.stringify(value));
export const wav = (res: ServerResponse, data = WAV, type = 'audio/wav'): void => void res.writeHead(200, { 'Content-Type': type }).end(data);
export const say = (content: unknown, more: object = {}) => ({ choices: [{ message: { content }, finish_reason: 'stop', ...more }], usage: { prompt_tokens: 11, completion_tokens: 7 } });
const realFetch = globalThis.fetch;

export async function fake(): Promise<Fake> {
  const f: Fake = { base: '', seen: [], reply: (_q, res) => json(res, 500, {}), server: createServer() };
  f.server.on('request', (req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('latin1');
      f.seen.push({ method: req.method ?? '', url: req.url ?? '', headers: req.headers, body });
      f.reply(req, res, body);
    });
  });
  await new Promise<void>((r) => f.server.listen(0, '127.0.0.1', r));
  f.base = `http://127.0.0.1:${(f.server.address() as AddressInfo).port}`;
  return f;
}

export let one: Fake;
export let two: Fake;
export let dir: string;
export let cfg: ServerConfig;
export const useConfig = (next: ServerConfig): void => { cfg = next; };
export let game: GameServer;
export let ai: GameAiClient;
export let logs: string[];
/** Hosts that were asked for, before they were pointed at the fake. */
export let asked: string[];

/** Call once per test file: two fake providers, a game server without services and its client, new for every test. */
export function useGame(): void {
  beforeEach(async () => {
    logs = [];
    for (const level of ['log', 'warn', 'error', 'info', 'debug'] as const) vi.spyOn(console, level).mockImplementation((...a: unknown[]) => void logs.push(a.map(String).join(' ')));
    [one, two] = [await fake(), await fake()];
    asked = [];
    vi.stubGlobal('fetch', (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') return realFetch(input, init);
      asked.push(url.origin);
      const known = Object.values(PRESETS).flat().some((p) => p.group === 'online' && new URL(p.address).origin === url.origin);
      if (!known) throw new Error(`the test would have called ${url.origin}`);
      return realFetch(one.base + url.pathname + url.search, init);
    });
    dir = await mkdtemp(path.join(tmpdir(), 'ev-services-'));
    cfg = structuredClone(DEFAULT_CONFIG);
    Object.assign(cfg, { dataDir: path.join(dir, 'data'), distDir: path.join(dir, 'dist') });
    cfg.server.port = 0;
    await start();
  });

  afterEach(async () => {
    await game.close();
    for (const f of [one, two]) {
      f.server.closeAllConnections();
      await new Promise((r) => f.server.close(r));
    }
    await rm(dir, { recursive: true, force: true });
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
}

export async function start(): Promise<void> {
  game = await createGameServer(cfg);
  ai = createAiClient(`${game.url}/api`);
}
export async function restart(): Promise<void> {
  await game.close();
  await start();
}
export const api = (route: string, init?: RequestInit): Promise<Response> => fetch(`${game.url}/api${route}`, init);
export const send = (method: string, route: string, body: unknown): Promise<Response> => api(route, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export const post = (route: string, body: unknown): Promise<Response> => send('POST', route, body);
export async function save(change: ServicesChange): Promise<ServicesConfig> {
  const r = await ai.services.save(change);
  if (!r?.ok) throw new Error(r ? `${r.code}: ${r.message}` : 'no answer');
  return r.config;
}
export const chat = (tag?: string): Promise<Response> => post('/chat', { messages: [{ role: 'user', content: 'hi' }], ...(tag ? { tag } : {}) });
export const file = (): string => path.join(cfg.dataDir, 'services.json');
export const custom = (f: Fake, key?: string | null) => ({ provider: 'custom', address: `${f.base}/v1`, model: 'm', ...(key !== undefined ? { key } : {}) });
export const parse = (s: Seen): Record<string, unknown> => JSON.parse(s.body) as Record<string, unknown>;

/** Status of a raw request, with headers that fetch would not send. */
export const raw = (url: string, headers: Record<string, string>, method = 'GET'): Promise<number | undefined> =>
  new Promise((resolve, reject) => {
    request(url, { method, headers }, (res) => { res.resume(); resolve(res.statusCode); }).on('error', reject).end();
  });
