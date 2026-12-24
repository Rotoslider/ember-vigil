/** The whole server and the browser client against fake upstream services. */
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer, request, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAiClient } from '../src/ai/client';
import { createGameServer, type GameServer } from './app';
import { DEFAULT_CONFIG, type ServerConfig } from './config';

const WAV = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(100)]);
interface Seen {
  url: string;
  body: string;
}
let seen: Seen[];
let upstream: Server;
let reply: (req: IncomingMessage, res: ServerResponse, body: string) => void;
let game: GameServer;
let dir: string;
let cfg: ServerConfig;

const json = (res: ServerResponse, status: number, value: unknown): void => {
  res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(value));
};
const say = (content: string) => ({ choices: [{ message: { content }, finish_reason: 'stop' }] });
const calls = (part: string): Seen[] => seen.filter((s) => s.url.includes(part));
const api = (): string => `${game.url}/api`;
const post = (route: string, body: unknown): Promise<Response> =>
  fetch(api() + route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

beforeEach(async () => {
  for (const level of ['log', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
  seen = [];
  upstream = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('latin1');
      seen.push({ url: req.url ?? '', body });
      reply(req, res, body);
    });
  });
  await new Promise<void>((r) => upstream.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`;
  dir = await mkdtemp(path.join(tmpdir(), 'ev-server-'));
  cfg = structuredClone(DEFAULT_CONFIG);
  Object.assign(cfg, { dataDir: path.join(dir, 'data'), distDir: path.join(dir, 'dist') });
  cfg.server.port = 0;
  cfg.llm = { ...cfg.llm, baseUrl: `${base}/v1`, model: 'm' };
  cfg.tts = { ...cfg.tts, baseUrl: base, voices: { vesta: { voice: 'v', engine: 'expressive' }, system: { voice: 's', engine: 'plain' } } };
  cfg.stt = { ...cfg.stt, url: `${base}/stt`, format: 'choom' };
  game = await createGameServer(cfg);
});

afterEach(async () => {
  await game.close();
  upstream.closeAllConnections();
  await new Promise((r) => upstream.close(r));
  await rm(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('chat', () => {
  const messages = [{ role: 'user' as const, content: 'hi' }];

  it('turns thinking off unless asked, and parses JSON in the client', async () => {
    reply = (_q, res) => json(res, 200, say('<think>x</think>```json\n{"a":1}\n```'));
    const client = createAiClient(api());
    expect((await client.chat({ messages, json: true }))?.json).toEqual({ a: 1 });
    expect(JSON.parse(seen[0].body)).toMatchObject({ reasoning_effort: 'none', response_format: { type: 'json_schema' } });
    await post('/chat', { messages, think: true });
    expect(JSON.parse(seen[1].body)).not.toHaveProperty('reasoning_effort');
  });

  it('steps down for backends that reject optional fields, and remembers', async () => {
    reply = (_q, res, body) => (body.includes('response_format') ? json(res, 400, { error: 'no' }) : json(res, 200, say('{}')));
    expect((await post('/chat', { messages, json: true })).status).toBe(200);
    expect(seen).toHaveLength(3);
    await post('/chat', { messages, json: true });
    expect(seen).toHaveLength(4);
  });

  it('retries a dropped connection once, but not an HTTP error', async () => {
    reply = (req, res) => (seen.length === 1 ? void req.socket.destroy() : json(res, 200, say('ok')));
    expect(await (await post('/chat', { messages })).json()).toMatchObject({ text: 'ok' });
    expect(seen).toHaveLength(2);
    reply = (_q, res) => json(res, 500, {});
    expect((await post('/chat', { messages })).status).toBe(502);
    expect(seen).toHaveLength(3);
  });

  it('times out, reports metrics per tag and rejects bad input', async () => {
    reply = () => undefined;
    expect((await post('/chat', { messages, timeoutMs: 100, tag: 'director' })).status).toBe(504);
    const metrics = (await (await fetch(`${api()}/metrics`)).json()) as unknown;
    expect(metrics).toMatchObject({ llm: { director: { calls: 1, timeouts: 1 } } });
    expect((await post('/chat', { messages: [] })).status).toBe(400);
  });

  it('cancels the upstream call when the browser aborts', async () => {
    const closed = new Promise<void>((resolve) => {
      reply = (_q, res) => void res.on('close', () => resolve());
    });
    const ctrl = new AbortController();
    const pending = createAiClient(api()).chat({ messages, signal: ctrl.signal });
    await vi.waitFor(() => expect(seen).toHaveLength(1));
    ctrl.abort();
    expect(await pending).toBeNull();
    await closed;
  });
});

describe('tts', () => {
  const line = { text: 'Hold.', speaker: 'vesta', cue: 'urgent' };
  const wav = (res: ServerResponse, engine?: string): void =>
    void res.writeHead(200, { 'Content-Type': 'audio/wav', ...(engine ? { 'X-TTS-Engine': engine } : {}) }).end(WAV);

  it('shares one synthesis between simultaneous requests, then hits the cache', async () => {
    reply = (_q, res) => void setTimeout(() => wav(res, 'drama3'), 50);
    const all = await Promise.all([post('/tts', line), post('/tts', line), post('/tts', line)]);
    expect(all.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(seen).toHaveLength(1);
    expect(JSON.parse(seen[0].body)).toEqual({ input: '[urgent] Hold.', voice: 'v' });
    expect((await post('/tts', line)).headers.get('x-cache')).toBe('hit');
    expect(seen).toHaveLength(1);
  });

  it('sends one request at a time to the bridge', async () => {
    let active = 0;
    let peak = 0;
    reply = (_q, res) => {
      peak = Math.max(peak, ++active);
      setTimeout(() => {
        active--;
        wav(res);
      }, 20);
    };
    await Promise.all(['a', 'b', 'c', 'd'].map((text) => post('/tts', { text, speaker: 'system' })));
    expect(seen).toHaveLength(4);
    expect(peak).toBe(1);
  });

  it('does lines a player waits for before background ones, and promotes a warm-up that is needed now', async () => {
    // The bridge is held on the first line until all requests are in.
    let open = (): void => undefined;
    const held = new Promise<void>((done) => { open = done; });
    reply = (_q, res) => void held.then(() => wav(res));
    const ask = (text: string, background?: boolean): Promise<Response> => post('/tts', { text, speaker: 'system', background });
    const said = [ask('first', true)];
    await vi.waitFor(() => expect(seen).toHaveLength(1));
    said.push(ask('warm 1', true), ask('warm 2', true));
    await new Promise((r) => setTimeout(r, 100));
    said.push(ask('warm 2'));
    await new Promise((r) => setTimeout(r, 100));
    open();
    await Promise.all(said);
    expect(seen.map((s) => JSON.parse(s.body).input)).toEqual(['first', 'warm 2', 'warm 1']);
  });

  it('gives the engine the corrected input of a line it gets wrong', async () => {
    cfg.tts.takes['vesta|urgent|Hold.'] = '[alert] Hold!';
    reply = (_q, res) => wav(res, 'drama3');
    await post('/tts', line);
    await post('/tts', { ...line, cue: undefined });
    expect(seen.map((x) => JSON.parse(x.body).input)).toEqual(['[alert] Hold!', 'Hold.']);
  });

  it('falls back to plain without the cue, and retries expressive for that line later', async () => {
    reply = (req, res) => (req.url?.includes('drama') ? json(res, 500, {}) : wav(res));
    const first = await post('/tts', line);
    expect([first.status, first.headers.get('x-tts-engine')]).toEqual([200, 'plain']);
    expect(JSON.parse(calls('/v1/audio/speech').at(-1)!.body)).toEqual({ input: 'Hold.', voice: 'v' });
    reply = (_q, res) => wav(res, 'drama3');
    const second = await post('/tts', line);
    expect([second.headers.get('x-cache'), second.headers.get('x-tts-engine')]).toEqual(['miss', 'expressive']);
  });

  it("does not file the bridge's own fallback as an expressive take", async () => {
    reply = (_q, res) => wav(res, 'chatterbox');
    expect((await post('/tts', line)).headers.get('x-tts-engine')).toBe('plain');
    expect((await post('/tts', line)).headers.get('x-cache')).toBe('miss');
    expect(await readdir(path.join(cfg.dataDir, 'cache', 'tts'))).toHaveLength(1);
  });

  it('answers 503 when both engines fail; the client gives null', async () => {
    reply = (_q, res) => json(res, 500, {});
    expect((await post('/tts', line)).status).toBe(503);
    expect(await createAiClient(api()).tts({ text: 'Hold.', speaker: 'vesta' })).toBeNull();
  });
});

describe('stt and status', () => {
  it('sends the recording as multipart "audio"', async () => {
    reply = (_q, res) => json(res, 200, { success: true, text: ' build ' });
    expect(await createAiClient(api()).stt(new Blob([WAV], { type: 'audio/webm;codecs=opus' }))).toBe('build');
    expect(seen[0].body).toContain('name="audio"; filename="speech.webm"');
  });

  it('caches probes', async () => {
    reply = (req, res) =>
      req.url === '/v1/models' ? json(res, 200, { data: [{ id: 'm' }] }) : req.url === '/v1/voices' ? json(res, 200, { voices: ['v'] }) : json(res, 400, {});
    const client = createAiClient(api());
    const expected = { server: true, llm: true, tts: true, stt: true, model: 'm', voices: ['v'] };
    expect(await client.status()).toEqual(expected);
    await client.status();
    await fetch(`${api()}/status`);
    expect(seen).toHaveLength(3);
  });
});

describe('store', () => {
  it('stores, lists and removes documents, even with hostile keys', async () => {
    const { store } = createAiClient(api());
    expect(await store.set('../../evil', { n: 1 })).toBe(true);
    expect(await store.set('maps/a', null)).toBe(true);
    expect(await store.get('../../evil')).toEqual({ n: 1 });
    expect(await store.list('maps/')).toEqual(['maps/a']);
    expect(await readdir(path.join(cfg.dataDir, 'store'))).toHaveLength(2);
    expect(await store.remove('maps/a')).toBe(true);
    expect((await fetch(`${api()}/store/maps%2Fa`)).status).toBe(404);
  });

  it('keeps changes made offline and sends them when the server is back', async () => {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
      key: (i: number) => [...data.keys()][i] ?? null,
      get length() {
        return data.size;
      },
    });
    const client = createAiClient(api());
    await client.store.set('gone', 1);
    await client.store.set('profile', { level: 1 });
    await game.close();
    expect((await client.status(true)).server).toBe(false);
    expect(await client.store.get('profile')).toEqual({ level: 1 });
    expect(await client.store.set('profile', { level: 2 })).toBe(true);
    expect(await client.store.remove('gone')).toBe(true);
    expect(await client.store.list('')).toEqual(['profile']);

    cfg.server.port = game.port;
    game = await createGameServer(cfg);
    expect(await client.store.list('')).toEqual(['profile']);
    expect(await (await fetch(`${api()}/store/profile`)).json()).toEqual({ value: { level: 2 } });
    expect((await fetch(`${api()}/store/gone`)).status).toBe(404);
  });
});

describe('hosting', () => {
  it('serves the build with the SPA fallback, MIME types and revalidation', async () => {
    expect((await fetch(game.url)).status).toBe(503);
    await mkdir(path.join(cfg.distDir, 'models'), { recursive: true });
    await writeFile(path.join(cfg.distDir, 'index.html'), 'GAME');
    await writeFile(path.join(cfg.distDir, 'models/a.glb'), 'glTF');
    await writeFile(path.join(dir, 'secret.txt'), 'no');
    expect(await (await fetch(`${game.url}/some/route`)).text()).toBe('GAME');
    const glb = await fetch(`${game.url}/models/a.glb`);
    expect(glb.headers.get('content-type')).toBe('model/gltf-binary');
    expect((await fetch(`${game.url}/models/a.glb`, { headers: { 'If-None-Match': glb.headers.get('etag')! } })).status).toBe(304);
    expect((await fetch(`${game.url}/models/missing.glb`)).status).toBe(404);
    expect((await fetch(`${game.url}/%2e%2e%2fsecret.txt`)).status).toBe(400);
  });

  it('refuses foreign origins and rebound host names', async () => {
    const get = (headers: Record<string, string>): Promise<number | undefined> =>
      new Promise((resolve, reject) => {
        request(`${api()}/store`, { headers }, (res) => {
          res.resume();
          resolve(res.statusCode);
        }).on('error', reject).end();
      });
    expect(await get({ Origin: 'https://evil.example' })).toBe(403);
    expect(await get({ Host: 'evil.example' })).toBe(403);
    expect(await get({ Origin: 'http://127.0.0.1:5173' })).toBe(200);
  });
});
