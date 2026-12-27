/** The whole server and the browser client against fake upstream services. */
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, request, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAiClient, type SpeechRequest } from '../src/ai/client';
import { createGameServer, type GameServer } from './app';
import { DEFAULT_CONFIG, type ServerConfig } from './config';
import { busy } from './files';
import { GONE } from './testkit';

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
  await rm(dir, GONE);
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

  it('does not give up thinking control over one passing 400', async () => {
    let calls = 0;
    // A thinking model: without reasoning_effort it uses up its tokens and says nothing.
    reply = (_q, res, body) => (++calls === 1 ? json(res, 400, { error: 'Model unloaded.' }) : json(res, 200, say(body.includes('reasoning_effort') ? 'ok' : '')));
    expect((await post('/chat', { messages })).status).toBe(502);
    for (let i = 0; i < 3; i++) expect((await post('/chat', { messages })).status).toBe(200);
  });

  it('tries the full request again some time after an unclear 400, but not after a clear one', async () => {
    const clock = vi.spyOn(Date, 'now');
    const start = Date.now();
    for (const [error, tries] of [['Model unloaded.', 1], ["Unrecognized request argument supplied: reasoning_effort", 0]] as const) {
      clock.mockReturnValue(start);
      const fresh = await createGameServer(cfg);
      const ask = (): Promise<Response> => fetch(`${fresh.url}/api/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages }) });
      let first = true;
      reply = (_q, res) => { if (first) json(res, 400, { error }); else json(res, 200, say('ok')); first = false; };
      seen = [];
      await ask();
      await ask();
      clock.mockReturnValue(start + 61_000);
      await ask();
      expect(seen).toHaveLength(4);
      expect(seen.slice(2).filter((s) => s.body.includes('reasoning_effort')), error).toHaveLength(tries);
      await fresh.close();
    }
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
    await vi.waitFor(() => expect(seen).toHaveLength(1), { timeout: 60_000 });
    ctrl.abort();
    expect(await pending).toBeNull();
    await closed;
  });
});

describe('tts', () => {
  const line = { text: 'Hold.', speaker: 'vesta', cue: 'urgent' };
  /** What was sent, or taken back, has reached the queue, which cannot be seen from outside. Long, for a busy computer. */
  const arrived = (): Promise<void> => new Promise((r) => setTimeout(r, 600));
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
    await vi.waitFor(() => expect(seen).toHaveLength(1), { timeout: 60_000 });
    said.push(ask('warm 1', true), ask('warm 2', true));
    await arrived();
    said.push(ask('warm 2'));
    await arrived();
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

  it('drops a queued line when the browser does not want it any more', async () => {
    let open = (): void => undefined;
    const held = new Promise<void>((done) => { open = done; });
    reply = (_q, res) => void held.then(() => wav(res));
    const client = createAiClient(api());
    const first = client.tts({ text: 'first', speaker: 'system' });
    await vi.waitFor(() => expect(seen).toHaveLength(1), { timeout: 60_000 });
    const ctrl = new AbortController();
    const stale: SpeechRequest = { text: 'stale', speaker: 'system', signal: ctrl.signal };
    const second = client.tts(stale);
    await arrived();
    ctrl.abort();
    expect(await second).toBeNull();
    await arrived();
    open();
    expect(await first).not.toBeNull();
    expect((await post('/tts', { text: 'last', speaker: 'system' })).status).toBe(200);
    expect(seen.map((s) => JSON.parse(s.body).input)).toEqual(['first', 'last']);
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

  it("sends the game's words with the recording, and leaves them out for a service that will not have them", async () => {
    reply = (_q, res, body) => (body.includes('name="prompt"') ? json(res, 400, { error: 'unknown field: prompt' }) : json(res, 200, { text: 'upgrade the sentry' }));
    const ai = createAiClient(api());
    expect(await ai.stt(new Blob([WAV], { type: 'audio/webm' }))).toBe('upgrade the sentry');
    expect(seen).toHaveLength(2);
    expect(seen[0].body).toMatch(/name="prompt"\r\n\r\nEmber Vigil, a tower defence game\..*Sentry, Scorch, Lance.*the Hearth/s);
    expect(seen[1].body).not.toContain('name="prompt"');
    // Asked once: the next recording goes without them from the start.
    expect(await ai.stt(new Blob([WAV], { type: 'audio/webm' }))).toBe('upgrade the sentry');
    expect(seen).toHaveLength(3);
  });

  it('caches probes', async () => {
    reply = (req, res) =>
      req.url === '/v1/models' ? json(res, 200, { data: [{ id: 'm' }] }) : req.url === '/v1/voices' ? json(res, 200, { voices: ['v'] }) : json(res, 400, {});
    const client = createAiClient(api());
    const expected = { server: true, llm: true, tts: true, stt: true, model: 'm', voices: ['v'] };
    expect(await client.status()).toMatchObject(expected);
    await client.status();
    await fetch(`${api()}/status`);
    expect(seen).toHaveLength(3);
  });
});

describe('store', () => {
  function fakeLocalStorage(): void {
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
  }
  const onDisk = async (key: string): Promise<unknown> => ((await (await fetch(`${api()}/store/${encodeURIComponent(key)}`)).json()) as { value?: unknown }).value;

  it('does not let a document begun without the server replace the one it has', async () => {
    const start = createAiClient(api());
    await start.store.set('profile', [1, 2]);
    await start.store.set('settings', 'old');
    const merge = (a: unknown, b: unknown): unknown => [...new Set([...(a as number[]), ...(b as number[])])].sort();
    const options = { reconcile: { profile: merge } };
    const { port } = game;
    await game.close();
    // Another browser: nothing mirrored. Its reader is told "nothing" and starts afresh.
    fakeLocalStorage();
    const { store } = createAiClient(api(), options);
    expect(await store.get('profile')).toBeNull();
    expect(await store.set('profile', [3])).toBe(true);
    expect(await store.set('settings', 'new')).toBe(true);
    cfg.server.port = port;
    game = await createGameServer(cfg);
    await store.list('');
    expect(await onDisk('profile')).toEqual([1, 2, 3]);
    // The game still holds its own short version and goes on saving it.
    await store.set('profile', [3, 4]);
    expect(await onDisk('profile')).toEqual([1, 2, 3, 4]);
    // Without a rule for merging, the old document is kept aside.
    expect(await onDisk('settings')).toBe('new');
    expect(await onDisk('backup:settings')).toBe('old');
    // Once read, the document is the reader's to replace; and erasing means erasing.
    expect(await store.get('profile')).toEqual([1, 2, 3, 4]);
    await store.set('profile', [9]);
    expect(await onDisk('profile')).toEqual([9]);
  });

  it('merges when only the first read failed, and still lets the player erase', async () => {
    await createAiClient(api()).store.set('profile', [1]);
    const { port } = game;
    await game.close();
    const { store } = createAiClient(api(), { reconcile: { profile: (a, b) => [...(a as number[]), ...(b as number[])] } });
    expect(await store.get('profile')).toBeNull();
    cfg.server.port = port;
    game = await createGameServer(cfg);
    await store.set('profile', [2]);
    expect(await onDisk('profile')).toEqual([1, 2]);
    await store.remove('profile');
    await store.set('profile', []);
    expect(await onDisk('profile')).toEqual([]);
  });

  it('does not lose the copy in the browser when the file on the server is damaged or gone', async () => {
    fakeLocalStorage();
    const { store } = createAiClient(api(), { restore: ['profile'] });
    const file = (key: string): string => path.join(cfg.dataDir, 'store', `${key}.json`);
    for (const key of ['profile', 'settings']) {
      await store.set(key, { level: 7 });
      await writeFile(file(key), '{"level": 7, "na');
      expect(await store.get(key)).toEqual({ level: 7 });
      expect(await store.get(key)).toEqual({ level: 7 });
      await store.set(key, { level: 8 });
      expect(await onDisk(key)).toEqual({ level: 8 });
      expect(await readFile(`${file(key)}.damaged`, 'utf8')).toBe('{"level": 7, "na'); // for repair by hand
      await rm(file(key));
    }
    expect(await store.get('profile')).toEqual({ level: 8 });
    expect(await onDisk('profile')).toEqual({ level: 8 });
    expect(await store.get('settings')).toBeNull(); // removed elsewhere, as far as anyone can tell
    // Erased by the player: stays erased.
    await store.remove('profile');
    expect(await store.get('profile')).toBeNull();
    // A browser without a copy starts afresh, and what it saves does arrive.
    await writeFile(file('profile'), 'x');
    vi.unstubAllGlobals();
    fakeLocalStorage();
    const other = createAiClient(api(), { restore: ['profile'], reconcile: { profile: () => 'merged' } }).store;
    expect(await other.get('profile')).toBeNull();
    await other.set('profile', { level: 1 });
    expect(await onDisk('profile')).toEqual({ level: 1 });
  });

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

  it('removes a document also when another program holds its file for a moment, as happens on Windows', async () => {
    const { store } = createAiClient(api());
    const files = (): Promise<string[]> => readdir(path.join(cfg.dataDir, 'store'));
    await store.set('gone', 1);
    expect(await files()).toEqual(['gone.json']);
    const waitMs = busy.waitMs;
    busy.waitMs = 2000; // as on Windows
    try {
      let refusals = 2;
      const tried = vi.spyOn(busy, 'rm').mockImplementation(async (file, options) => {
        if (refusals-- > 0) throw Object.assign(new Error('EBUSY: resource busy or locked, unlink'), { code: 'EBUSY' });
        await rm(file, options);
      });
      expect((await fetch(`${api()}/store/gone`, { method: 'DELETE' })).ok).toBe(true);
      expect(tried).toHaveBeenCalledTimes(3); // two refusals and the one that worked
      expect(await files()).toEqual([]);
      expect((await fetch(`${api()}/store/gone`)).status).toBe(404);
    } finally {
      busy.waitMs = waitMs;
    }
  });

  it('keeps changes made offline and sends them when the server is back', async () => {
    fakeLocalStorage();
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
    for (const r of [glb, await fetch(game.url)]) expect([r.headers.get('content-security-policy'), r.headers.get('x-frame-options')]).toEqual(["frame-ancestors 'self'", 'SAMEORIGIN']);
    expect((await fetch(`${game.url}/models/a.glb`, { headers: { 'If-None-Match': glb.headers.get('etag')! } })).status).toBe(304);
    expect((await fetch(`${game.url}/models/missing.glb`)).status).toBe(404);
    expect((await fetch(`${game.url}/%2e%2e%2fsecret.txt`)).status).toBe(400);
    // Sent as written: fetch would tidy a backslash and dots away. What Windows reads as another file is refused before the disk is asked.
    const status = (url: string): Promise<number | undefined> =>
      new Promise((resolve, reject) => {
        request({ host: '127.0.0.1', port: game.port, path: url }, (res) => { res.resume(); resolve(res.statusCode); }).on('error', reject).end();
      });
    expect(await status('/models/a.glb')).toBe(200);
    for (const url of ['/../secret.txt', '/..%5csecret.txt', '/..\\secret.txt', '/models\\a.glb', '/index.html.', '/index.html%20', '/index.html::$DATA', '/models/a.glb:x', '/nul', '/models/CON.glb', '/nul.%0a', '/nul.txt%0a', '/con.x%0d', '/com1.%E2%80%A8x', '/NUL.%0A.glb']) expect(await status(url), url).toBe(400);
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
    expect(await get({ Origin: 'http://127.0.0.1:5173' })).toBe(403); // a page of another program on this computer
    expect(await get({ Origin: game.url })).toBe(200);
  });
});
