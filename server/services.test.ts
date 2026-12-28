/** Player-chosen services: the key rules, what each provider is sent, changes while the game runs. */
import { chmod, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import type { IncomingHttpHeaders, IncomingMessage } from 'node:http';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, loadConfig, type ServerConfig } from './config';
import { classify, readError } from './errors';
import { modes } from './files';
import { hostReach, ipReach, scrub, tidyAddress, Upstream } from './net';
import { isAtTheMachine } from './services';
import { ai, api, asked, asWritten, cfg, chat, custom, dir, file, game, json, KEY, logs, modeHere, one, parse, PCM, post, raw, restart, save, say, send, two, useConfig, useGame, WAV, wav } from './testkit';
import { ttsInput } from './text';
import { audioSeconds, repairWav, toWav } from './wav';

useGame();

// ================================================================================================ nothing set up

describe('a fresh clone', () => {
  it('has every service off, says so calmly, and contacts nobody', async () => {
    const fresh = loadConfig({}, path.join(dir, 'no-config'));
    expect([fresh.llm.baseUrl, fresh.tts.baseUrl, fresh.stt.url]).toEqual(['', '', '']);
    const spy = vi.fn(globalThis.fetch);
    vi.stubGlobal('fetch', spy);
    const res = await (await api('/status?refresh=1')).json() as Record<string, unknown>;
    expect(res).toMatchObject({ server: true, llm: false, tts: false, stt: false });
    for (const s of Object.values(res.services as object)) expect(s).toEqual({ provider: 'off', label: 'Off', where: null, state: 'off' });
    expect(await (await chat()).json()).toMatchObject({ error: 'No language model is set up.', code: 'off' });
    expect((await post('/tts', { text: 'Hold.', speaker: 'vesta' })).status).toBe(503);
    expect((await api('/stt', { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: new Uint8Array(WAV) })).status).toBe(503);
    expect(spy.mock.calls.every(([u]) => String(u).startsWith(game.url))).toBe(true);
    expect(await readdir(cfg.dataDir).catch(() => [])).not.toContain('services.json');
  });

  it('ships a configuration without addresses', async () => {
    const shipped = await readFile(path.join(process.cwd(), 'config/ai.config.json'), 'utf8');
    expect(shipped).not.toMatch(/https?:|\d+\.\d+\.\d+\.\d+/);
    expect(await readFile(path.join(process.cwd(), '.gitignore'), 'utf8')).toMatch(/^\/config\/ai\.local\.json$/m);
  });
});

// ================================================================================================ keys

describe('keys', () => {
  it('are kept in one file, out of reach of the store and of the pages; where files have modes, only its owner can read it', async () => {
    const left = async (): Promise<string[]> => (await readdir(cfg.dataDir)).filter((n) => n.startsWith('services'));
    const tightened = vi.spyOn(modes, 'chmod');
    await save({ llm: custom(one, KEY) });
    expect((await stat(file())).mode & 0o777).toBe(modeHere(0o600));
    expect(await left()).toEqual(['services.json']); // no temporary file is left behind
    for (const key of ['services', '../services', '../services.json', 'services.json', '..\\services', '..\\services.json', '..\\..\\data\\services.json', 'store/../../services.json']) expect((await api(`/store/${encodeURIComponent(key)}`)).status, key).toBe(404);
    expect((await (await api('/store')).json()) as unknown).toEqual({ keys: [] });
    expect((await fetch(`${game.url}/../data/services.json`)).status).not.toBe(200);
    // The same as it is written, with the separators of both systems: fetch would have tidied them away.
    for (const url of ['/../data/services.json', '/%2e%2e/data/services.json', '/..%2fdata%2fservices.json', '/..\\data\\services.json', '/..%5cdata%5cservices.json', '/..%5Cdata/services.json']) expect(await asWritten(url), url).toBe(400);
    // Loosened by hand or by a backup program: tightened again when it is read. A leftover of a crash goes.
    await chmod(file(), 0o644);
    expect((await stat(file())).mode & 0o777).toBe(modeHere(0o644));
    await writeFile(`${file()}.x.tmp`, KEY);
    await restart();
    expect((await stat(file())).mode & 0o777).toBe(modeHere(0o600));
    expect(tightened.mock.calls).toEqual(process.platform === 'win32' ? [] : [[file(), 0o600]]); // Windows has no modes: nothing is tried there
    expect(await left()).toEqual(['services.json']);
    expect((await ai.services.read())).toMatchObject({ ok: true, config: { llm: { keySet: true } } });
    // And it can be written again: a file that Windows holds as read-only could not be replaced.
    expect((await save({ llm: { model: 'other' } })).llm).toMatchObject({ model: 'other', keySet: true });
    expect((await stat(file())).mode & 0o777).toBe(modeHere(0o600));
    expect(await left()).toEqual(['services.json']);
  });

  it('never come back: not from any endpoint, not in a log, also when the provider repeats them', async () => {
    // Quotes the key in every way seen in the wild: whole, encoded, in half, and starred.
    const leak = (h: IncomingHttpHeaders): string => {
      const key = String(h.authorization ?? h['xi-api-key'] ?? '').replace('Bearer ', '');
      return `Incorrect API key provided: ${key} / ${encodeURIComponent(key)} / ${key.slice(0, 14)} / ${Buffer.from(key).toString('base64')} / sk-tes***********WXYZ`;
    };
    one.reply = (req, res) => json(res, 401, { error: { message: leak(req.headers), type: 'invalid_request_error', code: 'invalid_api_key' } });
    const bodies: string[] = [];
    const take = async (r: Response): Promise<void> => void bodies.push(await r.text(), JSON.stringify([...r.headers]));
    await take(await send('PUT', '/services', { llm: custom(one, KEY), tts: { ...custom(one, KEY), cast: { vesta: 'v' } }, stt: custom(one, KEY) }));
    await take(await chat());
    await take(await post('/tts', { text: 'Hold.', speaker: 'vesta' }));
    await take(await api('/stt', { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: new Uint8Array(WAV) }));
    for (const service of ['llm', 'tts', 'stt']) {
      await take(await post('/services/test', { service, draft: { key: KEY }, audio: 'AAAA' }));
      await take(await post('/services/models', { service }));
    }
    await take(await post('/services/voices', {}));
    for (const route of ['/services', '/status?refresh=1', '/metrics', '/store']) await take(await api(route));
    // The same with a provider that hands the key back as if it were an answer.
    one.reply = (req, res) => (req.url?.endsWith('/models') ? json(res, 200, { data: [{ id: `m-${leak(req.headers)}` }] }) : req.url?.endsWith('/voices') ? json(res, 200, { voices: [leak(req.headers)] }) : json(res, 200, { ...say(leak(req.headers).slice(0, 60)), text: leak(req.headers).slice(0, 60) }));
    await take(await chat());
    for (const service of ['llm', 'stt']) await take(await post('/services/test', { service, audio: 'AAAA' }));
    await take(await post('/services/models', { service: 'llm' }));
    await take(await post('/services/voices', {}));
    await take(await api('/status?refresh=1'));
    expect(one.seen.filter((s) => (s.headers.authorization ?? '') === `Bearer ${KEY}`).length).toBeGreaterThan(10); // it did arrive
    const everything = [...bodies, ...logs].join('\n');
    expect(everything).toContain('refused the key');
    for (let i = 0; i + 8 <= KEY.length; i++) expect(everything).not.toContain(KEY.slice(i, i + 8));
    expect(everything).not.toContain(Buffer.from(KEY).toString('base64').slice(0, 12));
    expect(everything).not.toContain('sk-tes***');
  });

  it('show their last four characters only when they are long enough', async () => {
    expect((await save({ llm: custom(one, KEY.slice(0, 20)) })).llm).toMatchObject({ keySet: true, keyEnd: KEY.slice(16, 20) });
    const short = (await save({ llm: { key: KEY.slice(0, 19) } })).llm;
    expect(short.keySet).toBe(true);
    expect(short).not.toHaveProperty('keyEnd');
  });

  it('are set by a text, kept when absent or empty, removed by null, and forgotten when the service is switched off', async () => {
    await save({ llm: custom(one, KEY) });
    expect((await save({ llm: { model: 'other' } })).llm.keySet).toBe(true);
    expect((await save({ llm: { key: '' } })).llm.keySet).toBe(true);
    expect((await save({ llm: { key: null } })).llm.keySet).toBe(false);
    expect(await readFile(file(), 'utf8')).not.toContain(KEY);
    await save({ llm: { key: KEY } });
    await save({ llm: { provider: 'off' } });
    expect(await readFile(file(), 'utf8')).not.toContain(KEY);
    expect((await save({ llm: custom(one) })).llm.keySet).toBe(false);
  });

  it('stay with the origin they were entered for', async () => {
    for (const f of [one, two]) f.reply = (_q, res) => json(res, 200, say('ok'));
    await save({ llm: custom(one, KEY) });
    expect((await save({ llm: { address: `${one.base}/other/v1` } })).llm.keySet).toBe(true); // same origin
    expect((await save({ llm: { address: `${two.base}/v1` } })).llm.keySet).toBe(false);
    expect(await readFile(file(), 'utf8')).not.toContain(KEY);
    await chat();
    expect(two.seen).toHaveLength(1);
    expect(two.seen[0].headers.authorization).toBeUndefined();
    // Back again: it is gone for good.
    expect((await save({ llm: { address: `${one.base}/v1` } })).llm.keySet).toBe(false);
    // With a new key in the same request.
    await save({ llm: { address: `${two.base}/v1`, key: KEY } });
    await chat();
    expect(two.seen[1].headers.authorization).toBe(`Bearer ${KEY}`);
    // Another port, scheme or name is another origin.
    expect((await save({ llm: { address: two.base.replace('127.0.0.1', 'localhost') } })).llm.keySet).toBe(false);
  });

  it('are not carried to another address by a draft, a role or an edited file', async () => {
    for (const f of [one, two]) f.reply = (_q, res) => json(res, 200, { ...say('ok'), data: [{ id: 'm' }] });
    await save({ llm: { ...custom(one, KEY), roles: { director: { provider: 'custom', address: `${two.base}/v1`, model: 'm' }, atlas: { model: 'big' } } } });
    await ai.services.test({ service: 'llm', draft: { address: `${two.base}/v1` } });
    await ai.services.models('llm', { address: `${two.base}/v1` });
    await chat('director');
    expect(two.seen.length).toBeGreaterThanOrEqual(4);
    expect(two.seen.every((s) => s.headers.authorization === undefined)).toBe(true);
    // The same provider: the main key is shared, and says so.
    await chat('atlas');
    expect(one.seen.at(-1)!.headers.authorization).toBe(`Bearer ${KEY}`);
    const got = await ai.services.read();
    expect(got?.ok && got.config.llm.roles).toMatchObject({ atlas: { keySet: true, keyShared: true, model: 'big' }, director: { keySet: false }, advisor: null });
    const saved = JSON.parse(await readFile(file(), 'utf8')) as { llm: { address: string } };
    expect(JSON.stringify(saved).split(KEY)).toHaveLength(2); // stored once
    saved.llm.address = `${two.base}/v1`;
    await writeFile(file(), JSON.stringify(saved));
    two.seen = [];
    await restart();
    await chat();
    expect(two.seen).toHaveLength(1);
    expect(two.seen[0].headers.authorization).toBeUndefined();
  });

  it('do not follow a redirect, whichever service sends them', async () => {
    one.reply = (req, res) => void res.writeHead(307, { Location: two.base + (req.url ?? '') }).end();
    two.reply = (_q, res) => json(res, 200, say('ok'));
    await save({ llm: custom(one, KEY), tts: { ...custom(one, KEY), cast: { vesta: 'v' } }, stt: custom(one, KEY) });
    const answers = [
      await chat(), await post('/tts', { text: 'Hold.', speaker: 'vesta' }),
      await api('/stt', { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: new Uint8Array(WAV) }),
    ];
    for (const a of answers) expect(await a.json()).toMatchObject({ code: 'redirect' });
    expect(await ai.services.models('llm')).toMatchObject({ ok: false, code: 'redirect' });
    expect(await ai.services.voices()).toMatchObject({ ok: false, code: 'redirect' });
    expect(two.seen).toHaveLength(0);
    // Not even within the same address, while there is a key.
    one.reply = (req, res) => (req.url?.startsWith('/v2') ? json(res, 200, say('moved')) : void res.writeHead(307, { Location: `/v2${req.url}` }).end());
    expect(await (await chat()).json()).toMatchObject({ code: 'redirect' });
    one.reply = (req, res) => void res.writeHead(307, { Location: two.base + (req.url ?? '') }).end();
    // Without a key there is still what the player says: nobody chose the other address.
    await save({ llm: { key: null }, stt: { key: null } });
    expect(await (await chat()).json()).toMatchObject({ code: 'redirect', error: expect.stringContaining('did not follow') as string });
    expect(await (await api('/stt', { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: new Uint8Array(WAV) })).json()).toMatchObject({ code: 'redirect' });
    expect(two.seen).toHaveLength(0);
    // Within the same address it goes on, with the body.
    one.reply = (req, res) => (req.url?.startsWith('/v2') ? json(res, 200, say('moved')) : void res.writeHead(308, { Location: `/v2${req.url}` }).end());
    expect(await (await chat()).json()).toMatchObject({ text: 'moved' });
    expect(parse(one.seen.at(-1)!)).toMatchObject({ model: 'm' });
  });

  it('are not sent over plain http outside the home', async () => {
    for (const address of ['http://api.example.com/v1', 'http://8.8.8.8/v1', 'http://[2001:4860:4860::8888]/v1', 'http://[::ffff:8.8.8.8]/v1', 'http://172.32.0.1/v1']) {
      expect(await ai.services.save({ llm: { provider: 'custom', address, model: 'm', key: KEY } }), address).toMatchObject({ ok: false, code: 'https', field: 'llm.key', message: expect.stringContaining('https://') as string });
      expect(await ai.services.test({ service: 'llm', draft: { provider: 'custom', address, key: KEY } }), address).toMatchObject({ ok: false, code: 'https' });
    }
    expect(asked).toEqual([]);
    await expect(stat(file())).rejects.toThrow(); // nothing was saved
    for (const address of ['http://192.168.1.9:1234/v1', 'http://10.1.2.3/v1', 'http://172.16.0.9/v1', 'http://localhost:1/v1', 'http://[fd00::1]/v1', 'https://api.example.com/v1']) {
      expect((await save({ llm: { provider: 'custom', address, model: 'm', key: KEY } })).llm.keySet, address).toBe(true);
    }
    // From a file, where nobody checked: held back when it would be sent.
    await writeFile(file(), JSON.stringify({ version: 1, llm: { provider: 'custom', address: 'http://8.8.8.8/v1', model: 'm', key: KEY, keyOrigin: 'http://8.8.8.8' } }));
    await restart();
    expect(await (await chat()).json()).toMatchObject({ code: 'https' });
    expect(asked).toEqual([]);
  });

  it('are refused when they could not be a header, without repeating them', async () => {
    for (const key of [`${KEY}\r\nX-Evil: 1`, 'schlüssel-0123456789', 'two words 0123456789', 'x'.repeat(600)]) {
      const res = await send('PUT', '/services', { llm: custom(one, key) });
      const body = await res.text();
      expect(res.status).toBe(400);
      expect(body).toContain('That is not a key');
      expect(body).not.toContain(key.slice(0, 12));
    }
    // A pasted key often brings a line break along.
    await save({ llm: custom(one, `  ${KEY}\n`) });
    expect((JSON.parse(await readFile(file(), 'utf8')) as { llm: { key: string } }).llm.key).toBe(KEY);
  });

  it('are not accepted as part of an address', async () => {
    for (const address of [`http://user:${KEY}@127.0.0.1/v1`, `https://api.example.com/v1?key=${KEY}`, `https://api.example.com/v1#${KEY}`]) {
      const text = await (await send('PUT', '/services', { llm: { provider: 'custom', address } })).text();
      expect(text).toContain('"code":"address"');
      expect(text).not.toContain(KEY);
    }
  });

  it('are not logged with a body that cannot be read, nor with a damaged file', async () => {
    const res = await api('/services', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: `{"llm": {"key": "${KEY}" oops` });
    expect(res.status).toBe(400);
    expect(await res.text()).not.toContain(KEY.slice(0, 8));
    await mkdir(cfg.dataDir, { recursive: true });
    await writeFile(file(), `{"llm":{"key":${KEY}`);
    await restart();
    expect((await ai.status()).services?.llm.state).toBe('off');
    const configDir = path.join(dir, 'config');
    await mkdir(configDir);
    await writeFile(path.join(configDir, 'ai.local.json'), `{"llm":{"apiKey":${KEY}`);
    loadConfig({}, configDir);
    expect(logs.join('\n')).toContain('damaged');
    expect(logs.join('\n')).not.toContain(KEY.slice(0, 8));
  });

  it('from the environment belong to the address they came with', async () => {
    one.reply = (_q, res) => json(res, 200, say('ok'));
    two.reply = (_q, res) => json(res, 200, say('ok'));
    const env = loadConfig({ EV_LLM_URL: `${one.base}/v1`, EV_LLM_KEY: KEY, EV_LLM_MODEL: 'm', EV_DATA_DIR: cfg.dataDir }, path.join(dir, 'none'));
    useConfig({ ...env, server: cfg.server, distDir: cfg.distDir });
    await restart();
    await chat();
    expect(one.seen[0].headers.authorization).toBe(`Bearer ${KEY}`);
    const got = await ai.services.read();
    expect(got?.ok && got.config.locked).toEqual([
      { field: 'llm.provider', env: 'EV_LLM_URL' }, { field: 'llm.address', env: 'EV_LLM_URL' }, { field: 'llm.model', env: 'EV_LLM_MODEL' }, { field: 'llm.key', env: 'EV_LLM_KEY' },
    ]);
    for (const [change, field] of [[{ address: `${two.base}/v1` }, 'address'], [{ model: 'x' }, 'model'], [{ key: 'another-key' }, 'key'], [{ key: null }, 'key'], [{ provider: 'openai' }, 'provider']] as const) {
      expect(await ai.services.save({ llm: change })).toMatchObject({ ok: false, code: 'locked', field: `llm.${field}`, message: expect.stringContaining('EV_LLM_') as string });
    }
    // One caller may still have a provider of its own; the key does not go along.
    await save({ llm: { roles: { director: custom(two) } } });
    await chat('director');
    expect(two.seen[0].headers.authorization).toBeUndefined();
    expect(await readFile(file(), 'utf8')).not.toContain(KEY);
  });
});

describe('who may change the services', () => {
  const from = (remoteAddress: string, headers: Record<string, string>): boolean => isAtTheMachine({ headers, socket: { remoteAddress } } as unknown as IncomingMessage);

  it('is only somebody at this computer, under a local name', () => {
    const host = '127.0.0.1:8787';
    expect(from('127.0.0.1', { host })).toBe(true);
    expect(from('::1', { host: '[::1]:8787' })).toBe(true);
    expect(from('::ffff:127.0.0.1', { host: 'localhost:8787', origin: 'http://localhost:8787', 'sec-fetch-site': 'same-origin' })).toBe(true);
    expect(from('127.0.0.1', { host: 'localhost:5173', origin: 'http://localhost:5173', 'x-forwarded-for': '127.0.0.1' })).toBe(true); // the dev server passes both on
    expect(from('127.0.0.1', { host, origin: 'http://127.0.0.1:9000' })).toBe(false); // a page of another program on this computer
    expect(from('127.0.0.1', { host, 'sec-fetch-site': 'same-site' })).toBe(false);
    expect(from('192.168.1.20', { host })).toBe(false);
    expect(from('::ffff:192.168.1.20', { host })).toBe(false);
    expect(from('127.0.0.1', { host: '192.168.1.5:8787' })).toBe(false);
    expect(from('127.0.0.1', { host: 'evil.example', origin: 'http://evil.example' })).toBe(false); // its name points at 127.0.0.1
    expect(from('127.0.0.1', { host, origin: 'https://evil.example' })).toBe(false);
    expect(from('127.0.0.1', { host, origin: 'null' })).toBe(false);
    expect(from('127.0.0.1', { host, 'x-forwarded-for': '192.168.1.20' })).toBe(false);
    expect(from('127.0.0.1', { host, 'sec-fetch-site': 'cross-site' })).toBe(false);
  });

  it('holds when the server is open to the network, for every endpoint', async () => {
    cfg.server.host = '0.0.0.0';
    await save({ llm: custom(one, KEY) });
    await restart();
    const lan = Object.values(networkInterfaces()).flat().find((a) => a && a.family === 'IPv4' && !a.internal)?.address;
    const routes = [['GET', '/services'], ['PUT', '/services'], ['POST', '/services/test'], ['POST', '/services/sample'], ['POST', '/services/models'], ['POST', '/services/voices']];
    for (const [method, route] of routes) {
      const local = `http://127.0.0.1:${game.port}/api${route}`;
      expect(await raw(local, { Host: 'evil.example', Origin: 'http://evil.example' }, method), route).toBe(403);
      expect(await raw(local, { Origin: 'https://evil.example' }, method), route).toBe(403);
      if (lan) expect(await raw(`http://${lan}:${game.port}/api${route}`, {}, method), route).toBe(403);
      if (lan) expect(await raw(`http://${lan}:${game.port}/api${route}`, { Host: `127.0.0.1:${game.port}` }, method), route).toBe(403);
    }
    if (lan) expect(await raw(`http://${lan}:${game.port}/api/status`, {})).toBe(200); // others can play
    expect(await raw(`http://127.0.0.1:${game.port}/api/services`, {})).toBe(200);
    expect(one.seen.filter((s) => s.method === 'POST')).toHaveLength(0);
  });
});

// ================================================================================================ changes

describe('changing services while the game runs', () => {
  it('applies at once, drops the cached status and lets requests under way finish where they began', async () => {
    let release = (): void => undefined;
    const held = new Promise<void>((r) => { release = r; });
    one.reply = (req, res) => (req.method === 'GET' ? json(res, 200, { data: [{ id: 'm' }] }) : void held.then(() => json(res, 200, say('from one'))));
    two.reply = (req, res) => (req.method === 'GET' ? json(res, 200, { data: [{ id: 'm2' }] }) : json(res, 200, say('from two')));
    await save({ llm: custom(one) });
    expect(await ai.status()).toMatchObject({ llm: true, model: 'm' });
    const early = chat();
    await vi.waitFor(() => expect(one.seen.some((s) => s.method === 'POST')).toBe(true), { timeout: 60_000 });
    await save({ llm: { ...custom(two), model: 'm2' } });
    expect(await ai.status()).toMatchObject({ llm: true, model: 'm2' });
    expect(await (await chat()).json()).toMatchObject({ text: 'from two' });
    release();
    expect(await (await early).json()).toMatchObject({ text: 'from one' });
    await save({ llm: { provider: 'off' } });
    expect(await ai.status()).toMatchObject({ llm: false, services: { llm: { state: 'off' } } });
  });

  it('goes over the files and survives a restart; what was not changed still comes from the files', async () => {
    cfg.llm = { ...cfg.llm, provider: 'lmstudio', baseUrl: `${one.base}/v1`, model: 'file-model', apiKey: KEY };
    cfg.stt = { ...cfg.stt, url: `${one.base}/stt`, format: 'choom' };
    await restart();
    const before = await ai.services.read();
    expect(before?.ok && before.config).toMatchObject({ llm: { provider: 'lmstudio', where: 'computer', model: 'file-model', keySet: true }, stt: { provider: 'choom', address: `${one.base}/stt` } });
    await save({ llm: { model: 'mine' } });
    await restart();
    const after = await ai.services.read();
    expect(after?.ok && after.config).toMatchObject({ llm: { provider: 'lmstudio', model: 'mine', keySet: true }, stt: { provider: 'choom' } });
    expect(await readFile(file(), 'utf8')).not.toContain(KEY); // the file's key is used, not copied
    expect((await save({ llm: { key: null } })).llm.keySet).toBe(false);
    expect((await save({ llm: { model: 'x' } })).llm.keySet).toBe(false);
  });

  it('changes nothing at all when a part of the change is refused', async () => {
    await save({ llm: custom(one, KEY) });
    const before = await readFile(file(), 'utf8');
    expect(await ai.services.save({ llm: { model: 'new' }, stt: { provider: 'nonsense' } })).toMatchObject({ ok: false, code: 'rejected' });
    expect(await ai.services.save({ llm: { model: 'new' }, tts: { provider: 'custom' } })).toMatchObject({ ok: false, code: 'address', field: 'tts.address' });
    expect(await readFile(file(), 'utf8')).toBe(before);
    for (const bad of [[], 'x', { llm: 1 }, { llm: { key: 5 } }, { llm: { roles: [] } }, { tts: { cast: { vesta: 3 } } }, { tts: { prepareAhead: 'yes' } }]) expect((await send('PUT', '/services', bad)).status).toBe(400);
    const got = await ai.services.read();
    expect(got?.ok && got.config.llm.model).toBe('m');
  });

  it('understands addresses as people type them', () => {
    const v = { version: '/v1' };
    expect(tidyAddress('192.168.1.20:1234', v)).toBe('http://192.168.1.20:1234/v1');
    expect(tidyAddress(' http://nas:8000/ ', v)).toBe('http://nas:8000/v1');
    expect(tidyAddress('localhost:1234/v1/chat/completions', v)).toBe('http://localhost:1234/v1');
    expect(tidyAddress('api.example.com', v)).toBe('https://api.example.com/v1');
    expect(tidyAddress('https://example.com/openai/v1/', v)).toBe('https://example.com/openai/v1');
    expect(tidyAddress('http://localhost:8080/inference', { whole: true })).toBe('http://localhost:8080/inference');
    expect(tidyAddress('http://localhost:1234/v1/v1', v)).toBe('http://localhost:1234/v1');
    expect(tidyAddress('http://localhost:1234/v1/v1/models', v)).toBe('http://localhost:1234/v1');
    for (const bad of ['', 'ftp://x', 'http://', 'file:///etc/passwd', 'http//127.0.0.1:1', 'http:/box:1', 'my computer', '127.0.0.1:89210']) expect(() => tidyAddress(bad, v), bad).toThrow();
  });

  it('knows where a service runs', () => {
    expect(['localhost', '127.0.0.1', '[::1]', 'nas', 'box.local', '192.168.1.4', '169.254.1.1', 'api.openai.com', '8.8.8.8', '172.15.0.1'].map(hostReach)).toEqual(['computer', 'computer', 'computer', 'network', 'network', 'network', 'network', 'internet', 'internet', 'internet']);
    expect(ipReach('::ffff:192.168.0.1')).toBe('network');
  });

  it('gives a model that Ollama passes on to its own servers away as an online one', async () => {
    one.reply = (_q, res) => json(res, 200, { data: [] });
    const set = async (model: string) => (await save({ llm: { provider: 'ollama', address: one.base, model } })).llm.where;
    expect([await set('gemma4:latest'), await set('big-model:cloud')]).toEqual(['computer', 'internet']);
  });
});

// ================================================================================================ language model

describe('language model providers', () => {
  const messages = [{ role: 'system' as const, content: 'Be brief.' }, { role: 'user' as const, content: 'hi' }];
  const ask = (more: object = {}): Promise<Response> => post('/chat', { messages, maxTokens: 100, temperature: 0.5, ...more });

  it('get the request they document, with the right field for the limit and no temperature', async () => {
    one.reply = (_q, res) => json(res, 200, say('ok'));
    const expected: [string, string, string, object][] = [
      ['openai', 'gpt-6-luna', 'https://api.openai.com/v1', { max_completion_tokens: 100, reasoning_effort: 'none' }],
      ['openai', 'gpt-6.2-sol', 'https://api.openai.com/v1', { max_completion_tokens: 4196, reasoning_effort: 'low' }],
      ['gemini', 'gemini-3.5-flash-lite', 'https://generativelanguage.googleapis.com/v1beta/openai', { max_tokens: 4196, reasoning_effort: 'minimal' }],
      ['gemini', 'gemini-4-carbon', 'https://generativelanguage.googleapis.com/v1beta/openai', { max_tokens: 4196, reasoning_effort: 'low' }],
      ['openrouter', 'a/b', 'https://openrouter.ai/api/v1', { max_completion_tokens: 100, reasoning: { effort: 'none' } }],
      ['groq', 'openai/gpt-oss-20b', 'https://api.groq.com/openai/v1', { max_completion_tokens: 4196, reasoning_effort: 'low' }],
      ['groq', 'qwen/qwen3.8-27b', 'https://api.groq.com/openai/v1', { max_completion_tokens: 100, reasoning_effort: 'none' }],
      ['mistral', 'mistral-small-latest', 'https://api.mistral.ai/v1', { max_tokens: 100, reasoning_effort: 'none' }],
      ['mistral', 'mistral-large-latest', 'https://api.mistral.ai/v1', { max_tokens: 4196, reasoning_effort: 'low' }],
      ['xai', 'grok-4.7', 'https://api.grok.com/v1', { max_completion_tokens: 4196, reasoning_effort: 'low' }],
    ];
    for (const [provider, model, address, fields] of expected) {
      one.seen = [];
      await save({ llm: { provider, model, key: KEY } });
      expect((await ask()).status, provider).toBe(200);
      expect(one.seen, provider).toHaveLength(1);
      expect(one.seen[0].url).toBe(`${new URL(address).pathname}/chat/completions`);
      expect(one.seen[0].headers.authorization).toBe(`Bearer ${KEY}`);
      expect(one.seen[0].headers.origin).toBeUndefined();
      expect(parse(one.seen[0]), provider).toEqual({ model, messages, stream: false, ...fields });
      await ask({ json: true });
      const body = parse(one.seen[1]);
      expect(body.response_format, provider).toMatchObject({ type: provider === 'gemini' ? 'json_schema' : 'json_object' });
      expect(JSON.stringify(body.messages)).toContain('JSON'); // refused without the word
    }
    expect([...new Set(asked)]).toHaveLength(6);
  });

  it('leaves the request for a home server as it always was', async () => {
    one.reply = (_q, res) => json(res, 200, say('ok'));
    await save({ llm: { ...custom(one), provider: 'lmstudio' } });
    await ask({ json: true, messages: [{ role: 'user', content: 'JSON please' }] });
    expect(one.seen[0].body).toBe(
      '{"model":"m","messages":[{"role":"user","content":"JSON please"}],"max_tokens":100,"temperature":0.5,"stream":false,"reasoning_effort":"none","chat_template_kwargs":{"enable_thinking":false},' +
        '"response_format":{"type":"json_schema","json_schema":{"name":"reply","schema":{"type":"object"}}}}',
    );
    expect(one.seen[0].headers.authorization).toBeUndefined();
  });

  it('speaks to Anthropic in its own format', async () => {
    const caps = (disabled: boolean) => ({ id: 'claude-x', capabilities: { thinking: { types: { disabled: { supported: disabled } } }, effort: { low: { supported: true } } } });
    let disabled = true;
    one.reply = (req, res) =>
      req.url?.startsWith('/v1/models')
        ? json(res, 200, caps(disabled))
        : json(res, 200, { content: [{ type: 'thinking', thinking: 'hm' }, { type: 'text', text: '{"a":1}' }], stop_reason: 'end_turn', usage: { input_tokens: 20, cache_read_input_tokens: 5, output_tokens: 9 } });
    await save({ llm: { provider: 'anthropic', model: 'claude-x', key: KEY } });
    const talk = [{ role: 'system', content: 'Be brief.' }, { role: 'assistant', content: 'left over' }, { role: 'user', content: 'hi' }];
    expect(await (await ask({ json: true, messages: talk })).json()).toMatchObject({ text: '{"a":1}' });
    expect(one.seen.map((s) => `${s.method} ${s.url}`)).toEqual(['GET /v1/models/claude-x', 'POST /v1/messages']);
    expect(one.seen[1].headers).toMatchObject({ authorization: `Bearer ${KEY}`, 'anthropic-version': '2026-10-21', 'content-type': 'application/json' });
    expect(parse(one.seen[1])).toEqual({
      model: 'claude-x', max_tokens: 100, system: 'Be brief.\n\nReply with one JSON object and nothing else.', messages: [{ role: 'user', content: 'hi' }], thinking: { type: 'disabled' },
    });
    // The model list is read once; a model that cannot stop thinking gets low effort and room for it.
    await ask();
    expect(one.seen).toHaveLength(3);
    disabled = false;
    await save({ llm: { model: 'claude-y' } });
    await ask();
    expect(parse(one.seen.at(-1)!)).toMatchObject({ output_config: { effort: 'low' }, max_tokens: 4196 });
    const got = await ai.services.read();
    expect(got?.ok && got.config.usage.run.llm.anthropic).toMatchObject({ calls: 3, failures: 0, tokensIn: 75, tokensOut: 27 });
  });

  it('leaves out exactly the field that a provider complains about, and remembers', async () => {
    one.reply = (_q, res, body) => (body.includes('"none"') ? json(res, 400, { error: { message: "Unsupported value: 'reasoning_effort' does not support 'none' with this model.", param: 'reasoning_effort', code: 'unsupported_value' } }) : json(res, 200, say('{}')));
    await save({ llm: { provider: 'openai', model: 'gpt-7-new', key: KEY } });
    await ask({ json: true });
    expect(one.seen.map((s) => [parse(s).reasoning_effort, (parse(s).response_format as { type: string }).type])).toEqual([['none', 'json_object'], ['low', 'json_object']]);
    await ask({ json: true });
    expect(one.seen).toHaveLength(3);
  });

  it('corrects the name of the limit field and drops the temperature when told to', async () => {
    one.reply = (_q, res, body) => (body.includes('"max_tokens"') ? json(res, 400, { error: { message: "Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead." } })
      : body.includes('temperature') ? json(res, 400, { error: { message: "Unsupported value: 'temperature' does not support 0.5 with this model." } }) : json(res, 200, say('ok')));
    await save({ llm: custom(one) });
    expect((await ask()).status).toBe(200);
    expect(one.seen).toHaveLength(3);
    expect(parse(one.seen[2])).toMatchObject({ max_completion_tokens: 100, reasoning_effort: 'none' });
    await ask();
    expect(one.seen).toHaveLength(4);
  });

  it('gives a model that used up its room by thinking more of it, once', async () => {
    one.reply = (_q, res) => json(res, 200, one.seen.length < 2 ? say(null, { finish_reason: 'length' }) : say([{ type: 'thinking', thinking: [] }, { type: 'text', text: 'ok' }]));
    await save({ llm: { provider: 'mistral', model: 'x', key: KEY } });
    expect(await (await ask()).json()).toMatchObject({ text: 'ok' });
    expect(parse(one.seen[1]).max_tokens).toBe(100 + 8192);
    one.reply = (_q, res) => json(res, 200, say('', { finish_reason: 'length' }));
    expect(await (await ask()).json()).toMatchObject({ code: 'empty' });
    expect(one.seen).toHaveLength(4);
  });

  it('does not try a dozen variants, nor again, when the account is the problem', async () => {
    const cases: [number, object, string][] = [
      [400, { error: { message: 'Organization has reached its limit', code: 'blocked_api_access' } }, 'credit'],
      [429, { error: { message: 'You exceeded your current quota', type: 'insufficient_quota', code: 'credit_balance_exhausted' } }, 'credit'],
      [401, { detail: 'Invalid API Key' }, 'key'],
      [400, { object: 'error', message: 'Invalid model: nope', type: 'invalid_model', code: '1500' }, 'model'],
      [200, { error: { code: 402, message: 'Insufficient credits' } }, 'credit'],
      [429, { error: { message: 'slow down', code: 'rate_limit_exceeded' } }, 'limit'],
      [529, { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }, 'busy'],
    ];
    await save({ llm: { provider: 'groq', model: 'm', key: KEY } });
    for (const [status, body, code] of cases) {
      one.seen = [];
      one.reply = (_q, res) => json(res, status, body);
      expect(await (await ask({ json: true })).json(), code).toMatchObject({ code, error: expect.stringMatching(/^.*Groq.*\.$/) as string });
      expect(one.seen, code).toHaveLength(1);
    }
    // An unclear refusal gets one bare request more.
    one.seen = [];
    one.reply = (_q, res) => json(res, 400, { error: { message: 'Please reduce the length of the messages' } });
    expect(await (await ask({ json: true })).json()).toMatchObject({ code: 'rejected', detail: expect.stringContaining('reduce the length') as string });
    expect(one.seen).toHaveLength(2);
  });

  it('lets single callers have their own provider, or none', async () => {
    one.reply = (_q, res) => json(res, 200, say('main'));
    two.reply = (_q, res) => json(res, 200, say('quick'));
    const got = await save({ llm: { ...custom(one), roles: { director: { ...custom(two, KEY), model: 'small' }, memory: { provider: 'off' } } } });
    expect(got.llm.roles).toMatchObject({ advisor: null, director: { model: 'small', keySet: true }, memory: { provider: 'off', where: null } });
    expect(await (await chat('director')).json()).toMatchObject({ text: 'quick' });
    expect(await (await chat('advisor')).json()).toMatchObject({ text: 'main' });
    expect((await chat('memory')).status).toBe(503);
    // A caller that says whose model answers is counted under its own label and answered by that one's.
    const asked = (as: string): Promise<Response> => post('/chat', { messages: [{ role: 'user', content: 'hi' }], tag: 'council', as });
    expect(await (await asked('director')).json()).toMatchObject({ text: 'quick' });
    expect(await (await asked('atlas')).json()).toMatchObject({ text: 'main' });
    expect(await (await asked('Not A Role!')).json()).toMatchObject({ text: 'main' });
    expect(Object.keys((await (await api('/metrics')).json() as { llm: object }).llm)).toContain('council');
    expect((await ai.status()).services?.llm.roles).toMatchObject({ director: { label: new URL(two.base).host }, memory: { where: null } });
    await save({ llm: { roles: { director: null } } });
    expect(await (await chat('director')).json()).toMatchObject({ text: 'main' });
    // Only one caller has a model: the game still counts as having one.
    two.reply = (_q, res) => json(res, 200, { data: [{ id: 'm' }] });
    await save({ llm: { provider: 'off', roles: { director: custom(two) } } });
    expect((await ai.status()).llm).toBe(true);
    expect((await chat('advisor')).status).toBe(503);
  });

  it('lists models with a key that is not saved, without the ones that cannot chat, and proposes a quick one', async () => {
    one.reply = (_q, res) => json(res, 200, { data: [{ id: 'claude-opus-9', display_name: 'Claude Opus 9' }, { id: 'claude-haiku-9', display_name: 'Claude Haiku 9' }], has_more: false });
    expect(await ai.services.models('llm', { provider: 'anthropic', key: KEY })).toMatchObject({
      ok: true, models: [{ id: 'claude-opus-9', label: 'Claude Opus 9' }, { id: 'claude-haiku-9', label: 'Claude Haiku 9' }], suggested: 'claude-haiku-9',
    });
    expect(one.seen[0]).toMatchObject({ url: '/v1/models?limit=1000', headers: { authorization: `Bearer ${KEY}` } });
    one.reply = (_q, res) => json(res, 200, { data: [{ id: 'whisper-large-v3' }, { id: 'models/text-embedding-9' }, { id: 'models/gemini-9' }, { id: 'plain', capabilities: { completion_chat: false } }] });
    expect((await ai.services.models('llm', { provider: 'gemini', key: KEY })).models).toEqual([{ id: 'gemini-9', label: 'gemini-9' }]);
    one.reply = (_q, res) => json(res, 200, { data: [{ id: '/home/me/models/Some-Model.gguf' }] });
    expect((await ai.services.models('llm', { provider: 'llamacpp', address: one.base })).models).toEqual([{ id: '/home/me/models/Some-Model.gguf', label: 'Some-Model.gguf' }]);
    await ai.services.models('llm', { provider: 'openrouter', key: KEY });
    expect(one.seen.at(-1)!.url).toBe('/api/v1/models/user');
    await expect(stat(file())).rejects.toThrow(); // drafts leave nothing behind
  });

  it('is tested in one go: list, one sentence, time; or a sentence about what to do', async () => {
    one.reply = (req, res) => (req.method === 'GET' ? json(res, 200, { data: [{ id: 'first' }] }) : json(res, 200, say('Good evening, Warden.')));
    expect(await ai.services.test({ service: 'llm', draft: { provider: 'lmstudio', address: one.base } })).toMatchObject({ ok: true, reply: 'Good evening, Warden.', model: 'first', message: expect.stringMatching(/^LM Studio answered in [\d.]+ seconds\.$/) as string });
    expect((await ai.services.test({ service: 'llm', draft: { provider: 'lmstudio', address: one.base, model: 'other' } })).message).toContain('no model called "other"');
    // An online provider's first model may be its dearest.
    expect(await ai.services.test({ service: 'llm', draft: { provider: 'groq', key: KEY } })).toMatchObject({ ok: false, code: 'model', message: 'Pick a model from the list.' });
    await save({ llm: { provider: 'groq', key: KEY } });
    await ai.status(true); // has seen the list, and must not take the first of it
    expect(await (await chat()).json()).toMatchObject({ code: 'model' });
    expect(one.seen.every((s) => s.method === 'GET' || !s.url.startsWith('/openai'))).toBe(true);
    await save({ llm: { provider: 'off' } });
    expect(await ai.services.test({ service: 'llm', draft: { provider: 'groq' } })).toMatchObject({ ok: false, code: 'key', message: 'Groq asks for a key. Enter one and try again.' });
    expect(await ai.services.test({ service: 'llm' })).toMatchObject({ ok: false, code: 'off' });
    expect(await ai.services.test({ service: 'llm', draft: { provider: 'lmstudio', address: 'http://127.0.0.1:1' } })).toMatchObject({ ok: false, code: 'silent', message: 'Nothing answered at http://127.0.0.1:1/v1. Is the program running there, and is the address right?' });
    one.reply = (_q, res) => json(res, 404, 'nothing here');
    expect(await ai.services.test({ service: 'llm', draft: { provider: 'lmstudio', address: one.base } })).toMatchObject({ ok: false, code: 'address' });
    one.reply = (req, res) => (req.method === 'GET' ? json(res, 200, { data: [{ id: 'first' }] }) : json(res, 404, { error: { message: 'The model `x` does not exist or you do not have access to it.', code: 'model_not_found' } }));
    expect(await ai.services.test({ service: 'llm', draft: { provider: 'lmstudio', address: one.base, model: 'x' } })).toMatchObject({ ok: false, code: 'model', message: 'LM Studio does not know the model "x". Pick one from the list.' });
    expect(await ai.services.test({ service: 'llm', draft: { provider: 'lmstudio', address: one.base.replace('http:', 'https:') } })).toMatchObject({ ok: false, code: 'secure' });
  });
});

// ================================================================================================ voices

describe('voices', () => {
  const line = { text: 'Hold the gate.', speaker: 'rook', cue: 'urgent' };

  it('of the bridge keep the cache keys of the baked script, byte for byte', async () => {
    const tts: ServerConfig['tts'] = {
      ...DEFAULT_CONFIG.tts,
      voices: {
        vesta: { voice: 'alder', engine: 'expressive' }, rook: { voice: 'Flint', engine: 'expressive' }, cantor: { voice: 'Hollow Choir', engine: 'expressive' }, system: { voice: 'linnet', engine: 'plain' },
      },
      takes: { 'vesta||Here they come, Warden. Steady.': '[calm] Here they come, Warden. Steady.' },
    };
    // sha1 of "engine\nvoice\ninput", worked out apart from this code.
    const golden: [string, string, string | undefined, string][] = [
      ['vesta', 'Here they come, Warden. Steady.', undefined, 'a1ef07712be07d9e03ef2706b8a6293d0d5c721d'],
      ['rook', 'One road in, one road out. If that turns out to be complicated, I can paint arrows.', 'dry', '90cdb3f9792953a964f61ca69cac8b539cdccaa5'],
      ['cantor', 'Good evening, Warden. We heard your fire from very far away. May we come in?', undefined, 'a192c559ae013ce5c65e8dbeaa283cef92eb6837'],
      ['system', '[flat] Core lost.', 'urgent', '6033908ebfa814404da93aa58ab1bb99ffd73990'],
    ];
    for (const [speaker, text, cue, key] of golden) expect(ttsInput(tts, speaker, text, cue)?.key).toBe(key);
    // The same through the server, from a file and after the screen has saved something about the bridge.
    cfg.tts = { ...tts, provider: 'choom', baseUrl: one.base };
    one.reply = (_q, res) => wav(res);
    await restart();
    const keys = async (): Promise<(string | null)[]> => Promise.all(golden.map(async ([speaker, text, cue]) => (await post('/tts', { speaker, text, cue })).headers.get('x-tts-key')));
    const want = golden.map((g) => g[3]);
    expect(await keys()).toEqual(want);
    // The four requests are under way at once, and the bridge may see any of them first: on GitHub's Windows it once saw ROOK's.
    expect(one.seen.filter((s) => s.body.startsWith('{')).map((s) => JSON.parse(s.body))).toContainEqual({ input: '[calm] Here they come, Warden. Steady.', voice: 'alder' });
    await save({ tts: { prepareAhead: true } });
    expect(await keys()).toEqual(want);
    await save({ tts: { address: `${two.base}`, cast: { atlas: 'Sable' } } });
    expect(await keys()).toEqual(want);
    // Switched off, the baked lines still play.
    await save({ tts: { provider: 'off' } });
    const res = await post('/tts', { speaker: 'vesta', text: 'Here they come, Warden. Steady.' });
    expect([res.status, res.headers.get('x-cache')]).toEqual([200, 'hit']);
  });

  it('of an OpenAI-style server: asks for WAV, mends its sizes, and lists what the server has', async () => {
    const streamed = Buffer.from(WAV);
    streamed.writeUInt32LE(0xffffffff, 4);
    streamed.writeUInt32LE(0xffffffff, 40);
    one.reply = (req, res) => (req.method === 'GET' ? json(res, 200, { voices: [{ id: 'bf_emma', name: 'bf_emma', gender: 'female' }, 'other'] }) : wav(res, streamed));
    await save({ tts: { provider: 'kokoro', address: one.base } });
    const res = await post('/tts', line);
    expect(Buffer.from(await res.arrayBuffer())).toEqual(WAV);
    expect(one.seen[0]).toMatchObject({ url: '/v1/audio/speech' });
    expect(parse(one.seen[0])).toEqual({ model: 'kokoro', input: 'Hold the gate.', voice: 'am_michael', response_format: 'wav', stream: false });
    expect(await ai.services.voices()).toMatchObject({ ok: true, voices: [{ id: 'bf_emma', label: 'bf_emma', note: 'female' }, { id: 'other', label: 'other' }], cast: { vesta: 'bf_emma', rook: 'other', system: 'other' } });
    expect((await ai.status(true)).voices).toEqual(['bf_emma', 'other']);
    one.reply = (_q, res) => wav(res, Buffer.from('ID3xxxxxxxxxxxxxxxx'), 'audio/mpeg');
    expect(await (await post('/tts', { ...line, text: 'Other.' })).json()).toMatchObject({ code: 'rejected', error: expect.stringContaining('WAV') as string });
    // LocalAI takes direction; the generic server is not sent fields it may not know.
    one.reply = (_q, res) => wav(res);
    await save({ tts: { provider: 'localai', address: one.base, model: 'x', cast: { rook: 'r' } } });
    await post('/tts', line);
    expect(parse(one.seen.at(-1)!)).toEqual({ model: 'x', input: 'Hold the gate.', voice: 'r', response_format: 'wav', instructions: 'Speak in a dry, deadpan, urgent voice.' });
    await save({ tts: { provider: 'custom', address: one.base, model: 'x' } });
    expect(await (await post('/tts', line)).json()).toMatchObject({ code: 'voice', error: 'No voice is picked for ROOK yet. Pick one from the list.' });
  });

  it('of an OpenAI-style server that keeps its list one step up: asked at /voices when /audio/voices is not there', async () => {
    one.reply = (req, res) => (req.method !== 'GET' ? wav(res) : req.url === '/v1/voices' ? json(res, 200, { voices: ['sable', 'wren'] }) : json(res, 404, {}));
    expect(await ai.services.voices(custom(one))).toMatchObject({ ok: true, voices: [{ id: 'sable' }, { id: 'wren' }], cast: { vesta: 'sable' } });
    expect(one.seen.map((s) => s.url)).toEqual(['/v1/audio/voices', '/v1/voices']);
    // Neither is there: what the usual place answered is what the player is told, and nothing else is tried.
    one.reply = (_q, res) => json(res, 404, {});
    expect(await ai.services.voices(custom(one))).toMatchObject({ ok: false, code: 'address', message: expect.stringContaining('not the kind of service') as string });
    expect(one.seen.map((s) => s.url).slice(2)).toEqual(['/v1/audio/voices', '/v1/voices']);
    // Something else that answers there is not a list of voices.
    one.reply = (req, res) => (req.url === '/v1/voices' ? json(res, 200, { hello: 'there' }) : json(res, 404, {}));
    expect(await ai.services.voices(custom(one))).toMatchObject({ ok: false, code: 'address' });
    // A list that is there but refused is not looked for elsewhere.
    one.reply = (_q, res) => json(res, 401, {});
    expect(await ai.services.voices(custom(one))).toMatchObject({ ok: false });
    expect(one.seen.map((s) => s.url).slice(6)).toEqual(['/v1/audio/voices']);
  });

  it('of a private bridge that a file names: picked again on the screen, it is found at the address the screen showed for it', async () => {
    cfg.tts = { ...DEFAULT_CONFIG.tts, provider: 'choom', baseUrl: one.base, voices: { rook: { voice: 'Flint', engine: 'expressive' } } };
    one.reply = (req, res) => (req.method === 'GET' ? json(res, 200, { voices: ['Flint', 'linnet'] }) : wav(res));
    await restart();
    // The player tried another program first. The bridge stays on offer, with the address from the file.
    const tried = await save({ tts: { provider: 'kokoro', address: two.base } });
    expect(tried.presets.find((p) => p.service === 'tts' && p.id === 'choom')).toMatchObject({ address: one.base });
    // The screen sends what differs from what it shows, and this address does not: the change names the provider alone.
    expect(await ai.services.voices({ provider: 'choom' })).toMatchObject({ ok: true, voices: [{ id: 'Flint' }, { id: 'linnet' }] });
    const back = await save({ tts: { provider: 'choom' } });
    expect(back.tts).toMatchObject({ provider: 'choom', address: one.base });
    expect((await post('/tts', line)).status).toBe(200);
    expect(await readFile(file(), 'utf8')).not.toContain(one.base); // it goes on following the file
    // Hearing has a bridge of the same kind.
    cfg.stt = { ...cfg.stt, url: `${one.base}/stt`, format: 'choom' };
    await restart();
    await save({ stt: custom(two) });
    expect((await save({ stt: { provider: 'choom' } })).stt).toMatchObject({ provider: 'choom', address: `${one.base}/stt` });
  });

  it('of ElevenLabs: key header, format in the query, direction as a tag, samples wrapped as WAV', async () => {
    one.reply = (_q, res) => wav(res, PCM, 'audio/pcm');
    await save({ tts: { provider: 'elevenlabs', key: KEY } });
    const res = await post('/tts', line);
    expect(Buffer.from(await res.arrayBuffer())).toEqual(WAV);
    expect(one.seen[0]).toMatchObject({ url: '/v1/text-to-speech/jSuBIjxMKhqIfb0wCK1F?output_format=pcm_24000', headers: { 'xi-api-key': KEY } });
    expect(one.seen[0].headers.authorization).toBeUndefined();
    expect(parse(one.seen[0])).toEqual({ text: '[dry, deadpan, urgent] Hold the gate.', model_id: 'eleven_v4' });
    await save({ tts: { model: 'eleven_multilingual_v2' } });
    await post('/tts', line);
    expect(parse(one.seen[1])).toEqual({ text: 'Hold the gate.', model_id: 'eleven_multilingual_v2' }); // would read a tag aloud
    one.reply = (_q, res) => json(res, 200, { voices: [{ voice_id: 'own', name: 'Mine', labels: { gender: 'male', accent: 'irish' } }], has_more: false });
    const { voices } = await ai.services.voices();
    expect(voices).toContainEqual({ id: 'own', label: 'Mine', note: 'male, irish' });
    expect(voices.some((v) => v.label.startsWith('Elara'))).toBe(true);
    // The key may speak but not list.
    one.reply = (_q, res) => json(res, 401, { detail: { type: 'authorization_error', code: 'insufficient_permissions', message: 'missing voices_read' } });
    expect((await ai.services.voices()).voices.length).toBeGreaterThan(10);
    one.reply = (_q, res) => json(res, 402, { detail: { code: 'insufficient_credits', message: 'x' } });
    expect(await (await post('/tts', { ...line, text: 'New.' })).json()).toMatchObject({ code: 'credit' });
    one.reply = (_q, res) => json(res, 200, [{ model_id: 'eleven_v4', name: 'Eleven v4', can_do_text_to_speech: true }, { model_id: 'x', can_do_text_to_speech: false }]);
    expect((await ai.services.models('tts')).models).toEqual([{ id: 'eleven_v4', label: 'Eleven v4' }]);
  });

  it('of Gemini: direction beside the text, nothing kept there, the last sound taken', async () => {
    const steps = [{ type: 'model_output', content: [{ type: 'text', text: 'x' }, { type: 'audio', data: WAV.toString('base64'), mime_type: 'audio/wav', sample_rate: 24_000, channels: 1 }] }];
    one.reply = (_q, res) => json(res, 200, { status: 'completed', steps });
    await save({ tts: { provider: 'gemini', key: KEY } });
    expect(Buffer.from(await (await post('/tts', line)).arrayBuffer())).toEqual(WAV);
    expect(one.seen[0]).toMatchObject({ url: '/v1beta/interactions', headers: { 'x-goog-api-key': KEY } });
    expect(parse(one.seen[0])).toEqual({
      model: 'gemini-3.8-flash-tts',
      input: [{ type: 'user_input', content: [{ type: 'text', text: 'Hold the gate.', annotations: [{ type: 'speech_metadata', style: 'dry, deadpan, urgent' }] }] }],
      response_format: { type: 'audio' }, generation_config: { speech_config: [{ voice: 'Algenib' }] }, store: false,
    });
    one.reply = (_q, res) => json(res, 200, { status: 'failed', errors: [{ code: 'x', message: 'blocked' }] });
    expect(await (await post('/tts', { ...line, text: 'New.' })).json()).toMatchObject({ code: 'empty', detail: expect.stringContaining('blocked') as string });
  });

  it('are never stale: provider, model, voice and direction are part of the cache key', async () => {
    one.reply = (_q, res) => wav(res);
    const keys: (string | null)[] = [];
    const speak = async (body: object = line): Promise<string | null> => {
      const r = await post('/tts', body);
      expect(r.headers.get('x-cache')).toBe('miss');
      keys.push(r.headers.get('x-tts-key'));
      return r.headers.get('x-tts-key');
    };
    await save({ tts: { provider: 'kokoro', address: one.base, model: 'a', cast: { rook: 'v1' } } });
    await speak();
    await save({ tts: { cast: { rook: 'v2' } } });
    await speak();
    await save({ tts: { model: 'b' } });
    await speak();
    await save({ tts: { provider: 'speaches', address: one.base, model: 'b', cast: { rook: 'v2' } } });
    await speak();
    await save({ tts: { provider: 'localai', address: one.base, model: 'b', cast: { rook: 'v2' } } });
    await speak();
    await speak({ ...line, cue: 'warm' });
    expect(new Set(keys).size).toBe(6);
    // Back to the first: the cast of each provider is kept, and the line is still there.
    await save({ tts: { provider: 'kokoro', address: one.base, model: 'b' } });
    const again = await post('/tts', line);
    expect([again.headers.get('x-cache'), again.headers.get('x-tts-key')]).toEqual(['hit', keys[2]]);
  });

  it('prepared ahead: on at home, off online unless wanted; a warm-up is then declined without asking anybody', async () => {
    one.reply = (_q, res) => wav(res);
    expect((await save({ tts: { provider: 'kokoro', address: one.base } })).tts.prepareAhead).toBe(true);
    expect((await save({ tts: { provider: 'elevenlabs', key: KEY } })).tts.prepareAhead).toBe(false);
    const warm = { ...line, background: true };
    const declined = await post('/tts', warm);
    expect([declined.status, ((await declined.json()) as { code: string }).code]).toEqual([503, 'not-ahead']);
    expect(await ai.tts({ ...line, speaker: 'rook', background: true } as Parameters<typeof ai.tts>[0])).toBeNull();
    expect(one.seen).toHaveLength(0);
    expect((await post('/tts', line)).status).toBe(200); // somebody waits for it
    expect((await post('/tts', warm)).headers.get('x-cache')).toBe('hit');
    await save({ tts: { prepareAhead: true } });
    expect((await post('/tts', { ...warm, text: 'Another.' })).status).toBe(200);
    // A refused key is not tried again for every line of a mission.
    one.seen = [];
    one.reply = (_q, res) => json(res, 401, { detail: { code: 'invalid_api_key' } });
    for (const text of ['1', '2', '3']) expect(await (await post('/tts', { ...warm, text })).json()).toMatchObject({ code: 'key' });
    expect(one.seen).toHaveLength(1);
    expect((await save({ tts: { prepareAhead: null } })).tts.prepareAhead).toBe(false);
  });

  it('can be heard before they are saved, and tested past the cache', async () => {
    one.reply = (_q, res) => wav(res);
    await save({ tts: { provider: 'kokoro', address: one.base } });
    const heard = await ai.services.sample({ speaker: 'cantor', text: 'May we come in?', voice: 'try_me' });
    expect(heard).toMatchObject({ ok: true, message: expect.stringContaining('Kokoro spoke') as string });
    expect(Buffer.from(heard.audio!)).toEqual(WAV);
    expect(parse(one.seen[0])).toMatchObject({ voice: 'try_me', input: 'May we come in?' });
    const got = await ai.services.read();
    expect(got?.ok && got.config.tts.cast.cantor).toBe('af_nicole');
    for (let i = 0; i < 2; i++) expect((await ai.services.test({ service: 'tts' })).ok).toBe(true);
    expect(one.seen).toHaveLength(3); // both tests reached the server
    one.reply = (_q, res) => json(res, 400, { detail: { message: "Voice 'nope' not found" } });
    expect(await ai.services.sample({ speaker: 'cantor', text: 'x', voice: 'nope' })).toMatchObject({ ok: false, code: 'voice', message: 'Kokoro does not know the voice "nope". Pick one from the list.' });
  });

  it("of the browser: the choice is kept and reported, and the server says it is not its job", async () => {
    await save({ tts: { provider: 'browser', cast: { vesta: 'Samantha' } }, stt: { provider: 'browser' } });
    const s = await ai.status();
    expect(s).toMatchObject({ tts: false, stt: false, services: { tts: { where: 'browser', state: 'ready' }, stt: { where: 'browser', state: 'ready' } } });
    expect(await (await post('/tts', line)).json()).toMatchObject({ code: 'browser' });
    const got = await ai.services.read();
    expect(got?.ok && got.config.tts.cast.vesta).toBe('Samantha');
  });

  it('share the queue at one server across a change', async () => {
    let active = 0;
    let peak = 0;
    one.reply = (_q, res) => {
      peak = Math.max(peak, ++active);
      setTimeout(() => { active--; wav(res); }, 40);
    };
    await save({ tts: { provider: 'kokoro', address: one.base } });
    const first = [post('/tts', line), post('/tts', { ...line, text: 'Two.' })];
    await vi.waitFor(() => expect(one.seen.length).toBeGreaterThan(0), { interval: 5, timeout: 60_000 });
    await save({ tts: { cast: { rook: 'other' } } });
    await Promise.all([...first, post('/tts', line), post('/tts', { ...line, text: 'Three.' })]);
    expect([one.seen.length, peak]).toEqual([4, 1]);
  });
});

// ================================================================================================ hearing, usage, parts

describe('hearing', () => {
  const hear = (): Promise<Response> => api('/stt', { method: 'POST', headers: { 'Content-Type': 'audio/webm;codecs=opus' }, body: new Uint8Array(WAV) });

  it('sends each kind of service what it takes', async () => {
    one.reply = (req, res) => (req.method === 'GET' ? json(res, 200, { status: 'ok', data: [{ id: 'gpt-9' }, { id: 'whisper-9' }] }) : json(res, 200, { text: ' build ' }));
    await save({ stt: { provider: 'groq', key: KEY } });
    expect(await (await hear()).json()).toMatchObject({ text: 'build' });
    expect(one.seen[0]).toMatchObject({ url: '/openai/v1/audio/transcriptions', headers: { authorization: `Bearer ${KEY}` } });
    for (const part of ['name="file"; filename="speech.webm"', 'whisper-large-v3-turbo', 'name="response_format"']) expect(one.seen[0].body).toContain(part);
    expect((await ai.services.models('stt')).models).toEqual([{ id: 'whisper-9', label: 'whisper-9' }]);
    await save({ stt: { provider: 'whispercpp', address: one.base } });
    await hear();
    expect(one.seen.at(-1)!.url).toBe('/inference');
    expect(one.seen.at(-1)!.body).not.toContain('name="model"');
    expect((await ai.status(true)).stt).toBe(true);
    expect(one.seen.at(-1)!.url).toBe('/health');
    // An address from an old configuration file is a whole endpoint.
    cfg.stt = { ...cfg.stt, url: `${one.base}/v1/audio/transcriptions`, model: 'w' };
    await rm(file());
    await restart();
    await hear();
    expect(one.seen.at(-1)!.url).toBe('/v1/audio/transcriptions');
  });

  it('is tested with a recording', async () => {
    one.reply = (_q, res) => json(res, 200, { text: 'build a cannon' });
    const draft = custom(one);
    expect(await ai.services.test({ service: 'stt', draft, audio: new Blob([new Uint8Array(WAV)], { type: 'audio/wav' }) })).toMatchObject({ ok: true, transcript: 'build a cannon' });
    expect(one.seen[0].body).toContain('RIFF');
    one.reply = (_q, res) => json(res, 400, { error: 'failed to read audio data' });
    expect(await ai.services.test({ service: 'stt', draft, audio: new Blob(['x']) })).toMatchObject({ ok: false, code: 'rejected', detail: '400 failed to read audio data' });
  });
});

describe('usage', () => {
  it('is counted per provider, for this run and in total', async () => {
    one.reply = (req, res) => (req.url?.includes('speech') ? wav(res) : req.url?.includes('transcriptions') ? json(res, 200, { text: 'x' }) : json(res, 200, say('ok')));
    await save({ llm: custom(one), tts: { provider: 'kokoro', address: one.base }, stt: custom(one) });
    await chat();
    for (let i = 0; i < 2; i++) await post('/tts', { text: '0123456789', speaker: 'vesta' }); // the second is a hit
    await api('/stt', { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: new Uint8Array(WAV) });
    const zero = { calls: 0, failures: 0, tokensIn: 0, tokensOut: 0, characters: 0, seconds: 0 };
    const first = await ai.services.read();
    const expected = { llm: { custom: { ...zero, calls: 1, tokensIn: 11, tokensOut: 7 } }, tts: { kokoro: { ...zero, calls: 1, characters: 10 } }, stt: { custom: { ...zero, calls: 1, seconds: 0.1 } } };
    expect(first?.ok && first.config.usage).toEqual({ run: expected, total: expected });
    await restart();
    one.reply = (_q, res) => json(res, 500, {});
    await chat();
    const second = await ai.services.read();
    expect(second?.ok && [second.config.usage.run.llm.custom, second.config.usage.total.llm.custom]).toMatchObject([{ calls: 1, failures: 1, tokensIn: 0 }, { calls: 2, failures: 1, tokensIn: 11 }]);
  });
});

describe('the parts', () => {
  it('Upstream: the last check before a key leaves', async () => {
    one.reply = (_q, res) => json(res, 200, {});
    const at = (keyOrigin: string): Upstream => new Upstream({ address: `${one.base}/v1`, key: KEY, keyOrigin, label: 'X', failStatus: 502 });
    await at('https://api.example.com').send('/a');
    expect(one.seen[0].headers.authorization).toBeUndefined();
    await expect(at(one.base).send(`${two.base}/a`)).rejects.toMatchObject({ code: 'address' });
    expect(two.seen).toHaveLength(0);
    await at(one.base).send('/a');
    expect(one.seen[1].headers.authorization).toBe(`Bearer ${KEY}`);
  });

  it('scrub: whole, encoded, in pieces, and what looks like a key', () => {
    expect(scrub(`a ${KEY} b ${KEY.slice(3, 15)} c`, KEY)).toBe('a [key] b [key] c');
    expect(scrub('Incorrect key sk-proj-ab***yz and AIzaSyA1234567', '')).toBe('Incorrect key [key] and [key]');
    expect(scrub('The model does not exist.', KEY)).toBe('The model does not exist.');
    expect(scrub('error: pw', 'pw')).toBe('error: [key]');
  });

  it('reads the error shapes of the providers', () => {
    expect(readError('{"detail":[{"loc":["body"],"msg":"extra field","type":"extra_forbidden"}]}')).toEqual({ codes: 'extra_forbidden', message: 'extra field' });
    expect(readError('{"error":"Unauthorized"}').message).toBe('Unauthorized');
    expect(readError('<html>no</html>').message).toBe('');
    const cases: [number, unknown, string][] = [
      [401, { error: { type: 'authentication_error', message: 'invalid x-api-key' } }, 'key'],
      [404, { error: { type: 'not_found_error', message: 'model: claude-nope' } }, 'model'],
      [402, { error: { type: 'billing_error', message: 'x' } }, 'credit'],
      [400, { error: { type: 'invalid_request_error', message: 'You have reached your specified API usage limits.' } }, 'credit'],
      [400, { error: 'Incorrect API key provided: xai-1***2.' }, 'key'],
      [403, { error: { code: 403, message: 'Key limit exceeded', metadata: { limit_source: 'openrouter_key_limit' } } }, 'credit'],
      [429, { detail: { code: 'daily_generation_limit_reached', message: 'x' } }, 'credit'],
      [429, { error: { type: 'rate_limit_error', message: 'x' } }, 'limit'],
      [503, { error: { code: 'service_unavailable' } }, 'busy'],
    ];
    for (const [status, body, code] of cases) expect(classify(status, JSON.stringify(body)), JSON.stringify(body)).toBe(code);
    expect(classify(403, '{"detail":"x"}', false)).toBe('key'); // Speaches
  });

  it('WAV: wraps samples, mends sizes behind other chunks, refuses the rest', () => {
    expect(repairWav(WAV)).toBe(WAV);
    const extra = Buffer.concat([WAV.subarray(0, 36), Buffer.from('LIST\x04\x00\x00\x00abcd', 'latin1'), Buffer.from('data\x00\x00\x00\x00', 'latin1'), PCM]);
    const mended = repairWav(extra)!;
    expect(mended.readUInt32LE(4)).toBe(mended.length - 8);
    expect(mended.readUInt32LE(52)).toBe(PCM.length);
    expect(toWav(Buffer.from('{"error":1}'), 'application/json', 24_000)).toBeNull();
    expect(toWav(PCM)).toBeNull();
    expect(audioSeconds(WAV)).toBeCloseTo(0.1);
  });

  it('length of a browser recording: the time of its last block', () => {
    const block = (at: number): number[] => [0xa3, 0x85, 0x81, at >> 8, at & 255, 0x80, 0];
    const webm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x80, 0x18, 0x53, 0x80, 0x67, 0x01, 255, 255, 255, 255, 255, 255, 255, 0x1f, 0x43, 0xb6, 0x75, 0x01, 255, 255, 255, 255, 255, 255, 255, 0xe7, 0x82, 0x07, 0xd0, ...block(0), ...block(500)]);
    expect(audioSeconds(webm)).toBe(2.5);
    const ogg = Buffer.alloc(40);
    ogg.write('OggS', 0);
    ogg.writeBigInt64LE(96_000n, 6);
    expect(audioSeconds(ogg)).toBe(2);
  });
});
