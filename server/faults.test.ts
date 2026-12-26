/** Faults that three reviews found in the player-chosen services, each as it was met, so that none comes back. */
import dns from 'node:dns';
import { chmod, copyFile, lstat, mkdir, readdir, readFile, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { createAiClient } from '../src/ai/client';
import { modelReady, type AiStatus } from '../src/core/ai';
import { isTrustedRequest } from './app';
import { loadConfig } from './config';
import { classify, explainAnswer, readError } from './errors';
import { busy } from './files';
import { isKeyLike, isKeyShaped, scrub, tidyKey, Upstream } from './net';
import { PRESETS, presetOf } from './presets';
import { forOthers, isAtTheMachine } from './services';
import { listVoiceModels, type Casting } from './speech';
import { ai, api, cfg, chat, custom, dir, driveWithoutModes, file, game, json, KEY, logs, modeHere, MODES_BIND, one, parse, PCM, post, raw, restart, save, say, send, two, useGame, WAV, wav } from './testkit';
import { stripReasoning } from './text';
import { audioSeconds, wrapPcm } from './wav';

/** A key of no known shape. Made up for the tests; written in parts so that secret scanners do not take it for a real key. */
const SHAPELESS = ['Zq81mVnn20', 'RtLpXw77'].join('');

useGame();

const line = { text: 'Hold the gate.', speaker: 'rook' };
const hear = (): Promise<Response> => api('/stt', { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: new Uint8Array(WAV) });
const models = (...ids: string[]) => ({ data: ids.map((id) => ({ id })) });
const usage = async () => { const r = await ai.services.read(); if (!r?.ok) throw new Error('no configuration'); return r.config.usage.run; };
/** Answers lists with one model and everything else with a sentence. */
const works = (text = 'ok') => (req: IncomingMessage, res: ServerResponse): void => (req.method === 'GET' ? json(res, 200, models('m')) : json(res, 200, say(text)));
const reads = (part: string): number => one.seen.filter((s) => s.method === 'GET' && s.url.includes(part)).length;
/** How long something took. Asserted with EV_PERF=1 only: a slow or busy computer is not a fault of the game. */
const took = (what: string, start: number, limit: number): void => {
  const ms = performance.now() - start;
  if (process.env.EV_PERF === '1') expect(ms, what).toBeLessThan(limit);
  else process.stdout.write(`[speed] ${what}: ${Math.round(ms)} ms (${limit} with EV_PERF=1)\n`);
};
/** Instead of the general limit where a fault would not hang for ever, only far too long: many times what a slow computer needs. */
const FROZEN = 20_000;
/** A gigabyte of nothing, as fast as it is taken. Tells how much was. */
const endless = (type: string, status = 200) => {
  const sent = { bytes: 0 };
  const reply = (_q: IncomingMessage, res: ServerResponse): void => {
    const block = Buffer.alloc(256 * 1024, 32);
    res.writeHead(status, { 'Content-Type': type });
    const more = (): void => {
      while (sent.bytes < 1024 ** 3 && !res.destroyed) {
        sent.bytes += block.length;
        if (!res.write(block)) return void res.once('drain', more);
      }
      res.end();
    };
    more();
  };
  return { sent, reply };
};

// ================================================================================================ what a provider sends back

describe('a provider that sends odd things', () => {
  it('cannot put the key on the screen or in the log through the type of its sound', async () => {
    one.reply = (req, res) => wav(res, Buffer.from('nothing like sound'), `audio/mpeg; trace=${String(req.headers.authorization).slice(7)}`);
    await save({ tts: { ...custom(one, KEY), cast: { rook: 'v' } } });
    const texts = [await (await post('/tts', line)).text(), await (await post('/services/sample', { speaker: 'rook', text: 'x' })).text(), await (await post('/services/test', { service: 'tts', speaker: 'rook' })).text(), logs.join('\n')];
    for (const t of texts) {
      expect(t).toContain('audio/mpeg; trace=[key]');
      expect(t).not.toContain(KEY.slice(0, 10));
    }
    one.reply = (_q, res) => wav(res, Buffer.from('nothing like sound'), `audio/x-${'y'.repeat(2000)}`);
    expect(((await (await post('/tts', line)).json()) as { detail: string }).detail.length).toBeLessThanOrEqual(300);
  });

  it('is read up to a limit, whatever is asked for', async () => {
    const small = { tts: { ...custom(one), cast: { rook: 'v' } }, llm: custom(one), stt: custom(one) };
    await save(small);
    const MB = 1024 * 1024;
    const cases: [string, number, () => Promise<Response>, string, number?][] = [
      ['chat', 8 * MB, chat, 'application/json'], ['list', 8 * MB, () => post('/services/models', { service: 'llm' }), 'application/json'], ['voices', 8 * MB, () => post('/services/voices', {}), 'application/json'],
      ['speech', 64 * MB, () => post('/tts', line), 'audio/wav'], ['hearing', 8 * MB, hear, 'application/json'], ['error', MB, chat, 'text/plain', 500],
    ];
    for (const [name, limit, ask, type, status] of cases) {
      const { sent, reply } = endless(type, status);
      one.reply = reply;
      const body = (await (await ask()).json()) as { error?: string; message?: string };
      expect(body.error ?? body.message, name).toMatch(name === 'error' ? /fault of its own/ : /far more than the game asked for/);
      expect(sent.bytes, name).toBeLessThan(limit + 24 * MB); // what is still on its way is taken by the sockets
    }
    // Counted after unpacking.
    const bomb = gzipSync(Buffer.alloc(200 * MB, 32));
    one.reply = (_q, res) => void res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' }).end(bomb);
    expect(await (await chat()).json()).toMatchObject({ error: expect.stringContaining('far more') as string });
  });

  it('cannot freeze the server with a reply full of tags, nor hand on one without end', async () => {
    const start = performance.now();
    expect(stripReasoning('<think>'.repeat(600_000))).toBe('');
    expect(stripReasoning(`${'<think>'.repeat(200_000)}</think>Yes.`)).toBe('Yes.');
    expect(stripReasoning(`${'</think>'.repeat(200_000)}Yes.`)).toBe('Yes.');
    took('reading a reply full of tags', start, 1000);
    // The same results as before the change.
    for (const [text, want] of [['a<think>b</think>c', 'ac'], ['a<think>b<think>c</think>d</think>e', 'e'], ['a</think>b<thinking>c</THINKING>d<think>e', 'bd'], ['x<think>y', 'x'], ['', '']]) expect(stripReasoning(text)).toBe(want);
    await save({ llm: custom(one) });
    one.reply = works('word '.repeat(60_000));
    expect(await (await chat()).json()).toMatchObject({ code: 'rejected', error: expect.stringContaining('far too long') as string });
  }, FROZEN);

  it('gets its names back unchanged', async () => {
    const list = models('mixtral-8x7b', 'ollama/llama3', 'sk-SK-LukasNeural');
    one.reply = (req, res) => json(res, 200, req.url?.endsWith('/voices') ? { voices: ['sk-SK-LukasNeural', 'sk-SK-ViktoriaNeural'] } : list);
    for (const key of ['x', 'ollama', 'lm-studio', null]) {
      const got = await ai.services.models('llm', custom(one, key));
      expect(got.models.map((m) => m.id), String(key)).toEqual(['mixtral-8x7b', 'ollama/llama3', 'sk-SK-LukasNeural']);
    }
    const { voices, cast } = await ai.services.voices(custom(one));
    expect(voices.map((v) => [v.id, v.label])).toEqual([['sk-SK-LukasNeural', 'sk-SK-LukasNeural'], ['sk-SK-ViktoriaNeural', 'sk-SK-ViktoriaNeural']]);
    expect(new Set(Object.values(cast)).size).toBe(2);
    // A name with a real key in it is not offered at all.
    one.reply = (_q, res) => json(res, 200, models(`echo-${KEY}`, 'good'));
    expect((await ai.services.models('llm', custom(one, KEY))).models.map((m) => m.id)).toEqual(['good']);
    expect(scrub('error: x marks max', 'x')).toBe('error: [key] marks max');
  });

  it('does not get the key into a label of the ElevenLabs models', async () => {
    one.reply = (req, res) => json(res, 200, [{ model_id: 'eleven_v4', name: `Eleven ${String(req.headers['xi-api-key'])}`, can_do_text_to_speech: true }]);
    const up = new Upstream({ address: one.base, key: KEY, keyOrigin: one.base, keyHeader: 'xi-api-key', label: 'ElevenLabs', failStatus: 503 });
    expect(await listVoiceModels({ preset: presetOf('tts', 'elevenlabs')! } as Casting, up, 60_000)).toEqual([{ id: 'eleven_v4', label: 'eleven_v4' }]);
  });

  it('cannot smuggle the key out in another spelling', () => {
    const b64 = (s: string): string => Buffer.from(s).toString('base64');
    const spellings: Record<string, string> = {
      bearer64: b64(`Bearer ${KEY}`), user64: b64(`user:${KEY}`), odd64: b64(`ab${KEY}`), url64: Buffer.from(`Bearer ${KEY}`).toString('base64url'), hex: Buffer.from(KEY).toString('hex'), hexColons: Buffer.from(KEY).toString('hex').replace(/..(?=.)/g, '$&:'),
      percent: [...KEY].map((c) => `%${c.charCodeAt(0).toString(16)}`).join(''), reversed: [...KEY].reverse().join(''), spaced: [...KEY].join(' '), hiddenGaps: [...KEY].join('\u200b'),
      pieces: KEY.replace(/.{5}/g, '$&.'), upper: KEY.toUpperCase(), entities: [...KEY].map((c) => `&#${c.charCodeAt(0)};`).join(''), escapes: [...KEY].map((c) => `\\u00${c.charCodeAt(0).toString(16)}`).join(''),
    };
    for (const [name, text] of Object.entries(spellings)) expect(scrub(`Forbidden for ${text}!`, KEY), name).toMatch(/^(?:What the provider said is not shown.*|Forbidden for \[key\]!)$/);
    for (const text of ['The model does not exist.', 'Please reduce the length of the messages or completion. Your messages resulted in 200123 tokens.', 'a'.repeat(5000)]) expect(scrub(text, KEY)).toBe(text);
    // Half a key where a very long message is cut.
    const upset = { label: 'X', address: '', hasKey: true, status: 502, online: true, scrub: (t: string) => scrub(t, KEY) };
    expect(explainAnswer(500, `a${' '.repeat(19_990)}${KEY}`, upset).detail).not.toMatch(/sk-/);
  });

  it('cannot write to the terminal, forge a log line, or send lists without end', async () => {
    await save({ llm: custom(one) });
    one.reply = (_q, res) => json(res, 400, { error: { message: 'bad \u001b]0;evil\u0007\u001b[2J \u202egnp.exe' } });
    const body = await (await chat('director\n[server] all is well')).text();
    expect(body).not.toMatch(/\\u001b|\\u0007|\u202e/);
    expect(logs.join('')).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u202e]/);
    expect(logs.some((l) => /\n/.test(l))).toBe(false);
    one.reply = (_q, res) => json(res, 200, { data: [{ id: 'evil\u0007' }, { id: 'x'.repeat(600) }, { id: 'long', name: `N\u001b[31m${'n'.repeat(900)}` }, ...Array.from({ length: 5000 }, (_, i) => ({ id: `m${i}` }))] });
    const list = await ai.services.models('llm');
    expect(list.models).toHaveLength(2000);
    expect(list.message).toContain('More than 2000 models');
    expect(list.models[0]).toMatchObject({ id: 'long', label: expect.stringMatching(/^N \[31mn{190,}$/) as string });
    expect(list.models[0].label.length).toBeLessThanOrEqual(200);
  });

  it('is blamed with the right sentence', async () => {
    const deep = '['.repeat(200_000) + ']'.repeat(200_000);
    expect(readError(deep).codes).toBe('');
    await save({ llm: custom(one), stt: custom(one) });
    one.reply = (_q, res) => void res.writeHead(400, { 'Content-Type': 'application/json' }).end(deep);
    expect(await (await chat()).json()).toMatchObject({ code: 'rejected' });
    expect(audioSeconds(Buffer.from('RIFF\0\0\0\0WAVEdata', 'latin1'))).toBe(0);
    one.reply = (_q, res) => json(res, 200, { text: 'yes' });
    expect((await api('/stt', { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: new Uint8Array(Buffer.from('RIFF\0\0\0\0WAVEdata\0\0\0\0', 'latin1')) })).status).toBe(200);
  });

  it('that stalls half way is late, not silent about the words', async () => {
    cfg.stt.timeoutMs = cfg.tts.timeoutMs = 200;
    await restart();
    one.reply = (_q, res) => void res.writeHead(200, { 'Content-Type': 'application/json' }).write('{"te');
    await save({ stt: custom(one), tts: { provider: 'gemini', key: KEY } });
    expect(await (await hear()).json()).toMatchObject({ code: 'timeout' });
    expect(await (await post('/tts', line)).json()).toMatchObject({ code: 'timeout' });
  });
});

// ================================================================================================ where a key and a voice go

describe('names on the network', () => {
  /** A resolver that says these addresses one after the other; the last one stays. */
  const resolver = (...answers: (string | Error)[]) => {
    let at = 0;
    return vi.spyOn(dns.promises, 'lookup').mockImplementation((async () => {
      const a = answers[Math.min(at++, answers.length - 1)];
      if (a instanceof Error) throw a;
      return [{ address: a, family: 4 }];
    }) as never);
  };
  const at = (name: string): string => `${one.base.replace('127.0.0.1', name)}/v1`;

  it('a key goes to the address that was checked, and only there', async () => {
    one.reply = works();
    const spy = resolver('127.0.0.1');
    await save({ llm: { provider: 'custom', address: at('box.home'), model: 'm', key: KEY }, stt: { provider: 'custom', address: at('box.home'), key: KEY } });
    expect(await (await chat()).json()).toMatchObject({ text: 'ok' });
    expect(one.seen[0].headers).toMatchObject({ host: at('box.home').slice(7, -3), authorization: `Bearer ${KEY}`, 'content-type': 'application/json' });
    expect(parse(one.seen[0])).toMatchObject({ model: 'm' });
    one.reply = (_q, res) => json(res, 200, { text: 'heard' });
    expect(await (await hear()).json()).toMatchObject({ text: 'heard' }); // a form survives the way
    expect(one.seen[1].body).toContain('name="file"; filename="speech.wav"');
    // One look for each request: there is no second one that could say something else.
    expect(spy).toHaveBeenCalledTimes(2 + 2);
    one.seen = [];
    spy.mockRestore();
    resolver('203.0.113.7');
    expect(await (await chat()).json()).toMatchObject({ code: 'https' });
    expect(await ai.services.save({ llm: { key: `${KEY}2` } })).toMatchObject({ ok: false, code: 'https' });
    vi.mocked(dns.promises.lookup).mockRestore();
    // Nobody knows the name: that is no permission.
    resolver(Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' }));
    expect(await (await chat()).json()).toMatchObject({ code: 'silent' });
    expect(one.seen).toHaveLength(0);
  });

  it('a slow name server does not hold up the game', async () => {
    one.reply = works();
    vi.spyOn(dns.promises, 'lookup').mockImplementation((() => new Promise(() => undefined)) as never);
    const start = performance.now();
    await save({ llm: { provider: 'custom', address: at('nas'), model: 'm', key: KEY } });
    took('saving while the name server is silent', start, 3000);
    const asked = performance.now();
    expect(await (await post('/chat', { messages: [{ role: 'user', content: 'x' }], timeoutMs: 300 })).json()).toMatchObject({ code: 'timeout' });
    took('a request with a limit of 300 ms', asked, 1000);
    expect(await ai.status()).toMatchObject({ server: true, llm: false });
  }, FROZEN); // below the 25 s that a request may take when nobody sets a limit

  it('a stalled answer over such a connection ends in time', async () => {
    resolver('127.0.0.1');
    one.reply = (_q, res) => void res.writeHead(200, { 'Content-Type': 'application/json' }).write('{');
    await save({ llm: { provider: 'custom', address: at('nas'), model: 'm', key: KEY } });
    expect(await (await post('/chat', { messages: [{ role: 'user', content: 'x' }], timeoutMs: 300 })).json()).toMatchObject({ code: 'timeout' });
  });
});

describe('who may ask', () => {
  it('open to the network, only under a name that no web page can have', async () => {
    const trusted = (host: string, more: Record<string, string> = {}, names?: string[]): boolean => isTrustedRequest({ host, ...more }, '0.0.0.0', names);
    for (const host of ['192.168.1.5:8787', '[fd00::1]:8787', 'localhost:8787', 'gamebox:8787', 'gamebox.local:8787']) expect(trusted(host, { origin: `http://${host}` }), host).toBe(true);
    for (const host of ['evil.com:8787', 'evil.com', '127.0.0.1.nip.io', '']) expect(trusted(host, { origin: `http://${host}` }), host).toBe(false);
    expect(trusted('game.tail1234.ts.net', {}, ['game.tail1234.ts.net'])).toBe(true);
    expect(loadConfig({ EV_HOST_NAMES: 'a.example, b.example' }, path.join(dir, 'none')).server.names).toEqual(['a.example', 'b.example']);
    cfg.server.host = '0.0.0.0';
    await restart();
    for (const route of ['/status?refresh=1', '/metrics', '/store']) {
      expect(await raw(`http://127.0.0.1:${game.port}/api${route}`, { Host: `evil.com:${game.port}`, Origin: `http://evil.com:${game.port}` }), route).toBe(403);
      expect(await raw(`http://127.0.0.1:${game.port}/api${route}`, {}), route).toBe(200);
    }
  });

  it('not an image on somebody else\'s page', async () => {
    expect(await raw(`${game.url}/api/status?refresh=1`, { 'Sec-Fetch-Site': 'cross-site' })).toBe(403);
    expect(await raw(`${game.url}/api/status`, { 'Sec-Fetch-Site': 'same-origin' })).toBe(200);
  });

  it('through the dev server, still only this computer', async () => {
    const from = (via: string): boolean => isAtTheMachine({ headers: { host: 'localhost:5173', 'x-forwarded-for': via }, socket: { remoteAddress: '127.0.0.1' } } as unknown as IncomingMessage);
    expect([from('127.0.0.1'), from('::ffff:127.0.0.1'), from('::1')]).toEqual([true, true, true]);
    expect([from('192.168.1.20'), from('127.0.0.1, 192.168.1.20'), from('localhost'), from('')]).toEqual([false, false, false, false]);
    for (const f of ['vite.config.ts', 'tools/start.mjs']) expect(await readFile(path.join(process.cwd(), f), 'utf8'), f).toMatch(/'\/api': \{[^}]*xfwd: true/);
  });
});

describe('keys in the wrong place', () => {
  it('pasted into another field are refused, not stored and shown', async () => {
    for (const [change, field] of [
      [{ llm: { provider: 'custom', address: KEY } }, 'llm.address'], [{ llm: { provider: 'custom', address: `${one.base}/${KEY}` } }, 'llm.address'], [{ llm: { ...custom(one), model: KEY } }, 'llm.model'],
      [{ llm: { roles: { director: { ...custom(one), model: KEY } } } }, 'llm.model'], [{ tts: { ...custom(one), cast: { vesta: KEY } } }, 'tts.cast'],
      [{ llm: { ...custom(one), model: SHAPELESS, key: SHAPELESS } }, 'llm.model'], // no known shape, but the same as the key
    ] as const) expect(await ai.services.save(change), JSON.stringify(field)).toMatchObject({ ok: false, field, message: 'That looks like a key. It goes into the key field.' });
    await expect(stat(file())).rejects.toThrow();
    for (const fine of ['sk-SK-LukasNeural', 'gpt-6-luna', 'vendor/model-35b-a3b', 'WQP7cQUF5aAS6Axh5yaa', 'http://desk-top-computer-of-anna-2:1234', 'task-model-2026-10-01-preview']) expect(isKeyShaped(fine), fine).toBe(false);
  });

  it('in ai.local.json are read on every system, and made private where files have modes', async () => {
    const conf = path.join(dir, 'config');
    await mkdir(conf);
    const local = path.join(conf, 'ai.local.json');
    const mode = async (): Promise<number> => (await stat(local)).mode & 0o777;
    await writeFile(local, '{"llm":{"model":"x"}}');
    await chmod(local, 0o644);
    loadConfig({}, conf);
    expect(await mode()).toBe(modeHere(0o644)); // nothing to protect
    const withKey = JSON.stringify({ llm: { provider: 'openai', apiKey: KEY } });
    await writeFile(local, withKey);
    expect(loadConfig({}, conf).llm.apiKey).toBe(KEY);
    expect(await mode()).toBe(modeHere(0o600));
    // Nothing else happened to the file, and nothing was said: on Windows too, where nothing can be done.
    expect(await readFile(local, 'utf8')).toBe(withKey);
    expect(await readdir(conf)).toEqual(['ai.local.json']);
    expect(logs.join('\n')).not.toMatch(/ai\.local\.json/);
    // On a drive without modes the key is read all the same, and the game says who may read the file.
    const refused = driveWithoutModes();
    await chmod(local, 0o644);
    expect(loadConfig({}, conf).llm.apiKey).toBe(KEY);
    expect(refused).toHaveBeenCalledWith(local, 0o600);
    expect(logs.join('\n')).toMatch(/ai\.local\.json holds a key, and other users of this computer may be able to read it/);
    expect(logs.join('\n')).not.toContain(KEY);
  });
});

// ================================================================================================ voices

describe('voices', () => {
  const answer = (req: IncomingMessage, res: ServerResponse): void =>
    (req.url?.includes('/interactions') ? json(res, 200, { steps: [{ type: 'model_output', content: [{ type: 'audio', data: WAV.toString('base64'), mime_type: 'audio/wav' }] }] }) : wav(res, PCM, 'audio/pcm'));

  it('online can be tested, although their lines are not prepared ahead', async () => {
    one.reply = answer;
    const hosted = PRESETS.tts.filter((p) => p.group === 'online');
    expect(hosted.length).toBeGreaterThan(1);
    for (const { id } of hosted) {
      one.seen = [];
      expect(await ai.services.test({ service: 'tts', draft: { provider: id, key: KEY } }), id).toMatchObject({ ok: true, audio: expect.anything() as ArrayBuffer });
      expect(one.seen, id).toHaveLength(1);
      await save({ tts: { provider: id, key: KEY } });
      expect((await ai.services.test({ service: 'tts' })).ok, id).toBe(true);
    }
  });

  it('refuse a text that is too long before they look at it', async () => {
    const start = performance.now();
    expect((await post('/tts', { speaker: 'vesta', text: '['.repeat(300_000) })).status).toBe(400);
    expect((await post('/tts', { speaker: 'vesta', text: 'x', cue: '['.repeat(300_000) })).status).toBe(400);
    took('refusing a text that is too long', start, 1000);
    expect((await post('/tts', { speaker: 'vesta', text: 'x'.repeat(2001) })).status).toBe(400);
  }, FROZEN);

  it('that were waiting are not sent with a key that has been removed', async () => {
    let free = (): void => undefined;
    const held = new Promise<void>((r) => { free = r; });
    one.reply = (_q, res) => void held.then(() => wav(res));
    await save({ tts: { ...custom(one, KEY), cast: { rook: 'a' } } });
    const asked = ['1', '2', '3', '4'].map((text) => post('/tts', { ...line, text }));
    await vi.waitFor(() => expect(one.seen).toHaveLength(1), { timeout: 60_000 });
    await new Promise((r) => setTimeout(r, 50));
    await save({ tts: { cast: { vesta: 'b' } } }); // a change in between must not hide the later one
    await save({ tts: { key: null } });
    await save({ tts: { cast: { vesta: 'c' } } }); // nor one after it
    free();
    expect((await Promise.all(asked)).map((r) => r.status)).toEqual([200, 200, 200, 200]);
    expect(one.seen.map((s) => s.headers.authorization !== undefined)).toEqual([true, false, false, false]);
  });

  it('leave a provider alone that asks for a pause, for as long as it says', async () => {
    let wait: Record<string, string> = { 'Retry-After': '120' };
    one.reply = (_q, res) => json(res, 429, { error: 'slow down' }, wait);
    await save({ tts: { ...custom(one), cast: { rook: 'v' } } });
    const warm = (n: number) => Promise.all(Array.from({ length: n }, (_, i) => post('/tts', { ...line, text: `Line ${i}.`, background: true })));
    expect((await warm(20)).every((r) => r.status === 503)).toBe(true);
    expect(one.seen).toHaveLength(1);
    const clock = vi.spyOn(Date, 'now');
    const now = performance.timeOrigin + performance.now();
    clock.mockReturnValue(now + 100_000);
    await warm(3);
    expect(one.seen).toHaveLength(1);
    clock.mockReturnValue(now + 125_000);
    wait = {};
    await warm(3);
    expect(one.seen).toHaveLength(2);
    expect((await post('/tts', line)).status).toBe(503); // somebody waits for it: tried
    expect(one.seen).toHaveLength(3);
  });

  it('are not paid for twice around a save, and leave no queue behind for addresses that were only tried', async () => {
    one.reply = (_q, res) => void setTimeout(() => wav(res), 60);
    await save({ tts: { provider: 'elevenlabs', key: KEY } }); // two at a time: the queue alone does not help
    const early = post('/tts', line);
    await vi.waitFor(() => expect(one.seen).toHaveLength(1), { timeout: 60_000 });
    await save({ tts: { cast: { vesta: 'other' } } });
    expect((await Promise.all([early, post('/tts', line)])).map((r) => r.status)).toEqual([200, 200]);
    expect(one.seen).toHaveLength(1);
    const { Services } = await import('./services');
    const own = new Services(cfg);
    for (let i = 0; i < 20; i++) await own.sample({ draft: { ...custom(one), address: `${one.base}/v${i}`, cast: { vesta: 'v' } } }, new AbortController().signal);
    expect((own as unknown as { lanes: Map<string, unknown> }).lanes.size).toBeLessThanOrEqual(1);
    await own.close();
  });

  it('of the bridge: the expressive engine rests for a minute after two failures', async () => {
    cfg.tts = { ...cfg.tts, provider: 'choom', baseUrl: one.base, voices: { rook: { voice: 'r', engine: 'expressive' } } };
    await restart();
    one.reply = (req, res) => (req.url?.includes('drama') ? json(res, 500, {}) : wav(res));
    const tried = (): number => one.seen.filter((s) => s.url.includes('drama')).length;
    for (const text of ['One.', 'Two.', 'Three.', 'Four.']) expect((await post('/tts', { ...line, text })).status).toBe(200);
    expect(tried()).toBe(2);
    vi.spyOn(Date, 'now').mockReturnValue(performance.timeOrigin + performance.now() + 61_000);
    await post('/tts', { ...line, text: 'Five.' });
    expect(tried()).toBe(3);
  });

  it('keep a bounded queue and a bounded cache, and whole samples', async () => {
    let free = (): void => undefined;
    const held = new Promise<void>((r) => { free = r; });
    one.reply = (_q, res) => void held.then(() => wav(res));
    await save({ tts: { ...custom(one), cast: { rook: 'v' } } });
    let refused = 0;
    const all = Array.from({ length: 70 }, async (_, i) => { const r = await post('/tts', { ...line, text: `Line ${i}.` }); if (r.status === 503) refused++; return r; });
    await vi.waitFor(() => expect(refused).toBe(5), { timeout: 60_000 }); // all have arrived: one is being spoken, 64 wait
    free();
    const status = (await Promise.all(all)).map((r) => r.status);
    expect([status.filter((s) => s === 200).length, status.filter((s) => s === 503).length]).toEqual([65, 5]);
    expect(wrapPcm(Buffer.alloc(5), 24_000).readUInt32LE(40)).toBe(4);
    // Pruned at the start: the least recently used go.
    const cache = path.join(cfg.dataDir, 'cache', 'tts');
    const old = (await readdir(cache))[0];
    await utimes(path.join(cache, old), 1, 1);
    cfg.tts.maxCacheMb = (64 * WAV.length) / 1024 / 1024;
    await restart();
    await vi.waitFor(async () => expect(await readdir(cache)).toHaveLength(64), { timeout: 60_000 });
    expect(await readdir(cache)).not.toContain(old);
  });
});

// ================================================================================================ language model

describe('language models', () => {
  it('Anthropic gets its version header with every request, also for lists and lookups', async () => {
    one.reply = (req, res) => (req.headers['anthropic-version'] !== '2026-10-21' ? json(res, 400, { type: 'error', error: { type: 'invalid_request_error', message: 'anthropic-version: header is required' } })
      : req.url === '/v1/models?limit=1000' ? json(res, 200, models('claude-x')) : req.method === 'GET' ? json(res, 200, { id: 'claude-x', capabilities: { thinking: { types: { disabled: { supported: true } } } } })
        : json(res, 200, { content: [{ type: 'text', text: 'Good evening.' }], stop_reason: 'end_turn' }));
    const draft = { provider: 'anthropic', key: KEY, model: 'claude-x' };
    expect((await ai.services.models('llm', draft)).models).toHaveLength(1);
    expect(await ai.services.test({ service: 'llm', draft })).toMatchObject({ ok: true, reply: 'Good evening.' });
    await save({ llm: draft });
    expect((await ai.status()).llm).toBe(true);
    expect(one.seen.map((s) => s.headers['anthropic-version'])).toEqual(one.seen.map(() => '2026-10-21'));
    expect(one.seen.some((s) => s.method === 'GET' && s.url === '/v1/models/claude-x')).toBe(true);
  });

  it('of single characters work while the main one is down, and the status says who has one', async () => {
    two.reply = works('role');
    const dead = { provider: 'custom', address: 'http://127.0.0.1:1/v1', model: 'm' };
    await save({ llm: { ...dead, roles: { director: { ...custom(two), model: 'own' }, memory: { provider: 'off' } } } });
    const ready = (s: AiStatus) => [modelReady(s, 'advisor'), modelReady(s, 'director'), modelReady(s, 'memory')];
    const s = await ai.status();
    expect(s).toMatchObject({ llm: true, model: 'own', services: { llm: { state: 'down', problem: expect.stringContaining('Nothing answered') as string, roles: { director: { state: 'ready', where: 'computer' }, memory: { state: 'off', where: null } } } } });
    expect(ready(s)).toEqual([false, true, false]);
    // The main one off, one character down, another up.
    await save({ llm: { provider: 'off', roles: { director: dead, atlas: custom(two) } } });
    const t = await ai.status();
    expect(t).toMatchObject({ llm: true, services: { llm: { state: 'ready', roles: { director: { state: 'down', problem: expect.any(String) as string }, atlas: { state: 'ready' } } } } });
    expect([...ready(t), modelReady(t, 'atlas')]).toEqual([false, false, false, true]);
    // The main one up, a character's down.
    await save({ llm: { ...custom(two), roles: { director: dead, atlas: null } } });
    expect(ready(await ai.status())).toEqual([true, false, false]);
    // An older server says less.
    expect(modelReady({ server: true, llm: true, tts: false, stt: false }, 'atlas')).toBe(true);
    expect(modelReady({ server: false, llm: false, tts: false, stt: false }, 'atlas')).toBe(false);
  });

  it('online are asked for their health every few minutes, however often the game looks', async () => {
    one.reply = (req, res) => (req.method === 'GET' ? json(res, 200, { ...models('m'), voices: [] }) : json(res, 200, say('ok')));
    await save({ llm: { provider: 'openai', model: 'gpt-x', key: KEY, roles: { atlas: { model: 'gpt-y' } } }, tts: { provider: 'elevenlabs', key: KEY }, stt: { provider: 'groq', key: KEY } });
    const clock = vi.spyOn(Date, 'now');
    const now = performance.timeOrigin + performance.now();
    for (let s = 0; s < 280; s += 20) {
      clock.mockReturnValue(now + s * 1000);
      expect(await ai.status(true)).toMatchObject({ llm: true, tts: true, stt: true });
    }
    expect(one.seen).toHaveLength(3); // and the two models of one account are one question
    clock.mockReturnValue(now + 301_000);
    await ai.status(true);
    expect(one.seen).toHaveLength(6);
    // With the main model off, a character's provider is still an online one.
    await save({ llm: { provider: 'off', roles: { atlas: { provider: 'openai', model: 'gpt-y', key: KEY } } }, tts: { provider: 'off' }, stt: { provider: 'off' } });
    one.seen = [];
    for (let s = 0; s < 100; s += 20) {
      clock.mockReturnValue(now + (400 + s) * 1000);
      await ai.status(true);
    }
    expect(one.seen).toHaveLength(1);
    // At home a refresh asks again.
    await save({ llm: { ...custom(one), roles: { atlas: null } } });
    one.seen = [];
    for (let s = 0; s < 3; s++) {
      clock.mockReturnValue(now + (900 + 2 * s) * 1000);
      await ai.status(true);
    }
    expect(one.seen).toHaveLength(3);
  });

  it('are not given up because the list is busy', async () => {
    one.reply = (req, res) => (req.method === 'GET' ? json(res, 429, { error: { message: 'slow down', code: 'rate_limit_exceeded' } }) : json(res, 200, say('ok')));
    await save({ llm: { provider: 'groq', model: 'qwen-x', key: KEY }, stt: { provider: 'groq', key: KEY }, tts: { provider: 'elevenlabs', key: KEY } });
    expect(await ai.status()).toMatchObject({ llm: true, model: 'qwen-x', stt: true, tts: true });
    one.reply = (_q, res) => json(res, 401, { error: { message: 'Invalid API Key' } });
    await save({ llm: { model: 'other' } });
    expect(await ai.status()).toMatchObject({ llm: false, stt: false, tts: false });
  });

  it('at home answer without a list of models, or with a slow one', async () => {
    one.reply = (req, res) => (req.method === 'GET' ? json(res, 404, 'nothing') : json(res, 200, say('hello')));
    cfg.llm = { ...cfg.llm, baseUrl: `${one.base}/v1` };
    await restart();
    for (let i = 0; i < 2; i++) expect(await (await chat()).json()).toMatchObject({ text: 'hello' });
    expect(parse(one.seen[1]).model).toBe('');
    expect(reads('/models')).toBe(1); // not asked before every sentence
  });

  it('that cannot chat over this interface are not offered', async () => {
    const pick = async (provider: string, ...ids: string[]) => {
      one.reply = (_q, res) => json(res, 200, models(...ids));
      const r = await ai.services.models('llm', { provider, key: KEY });
      return [r.models.map((m) => m.id), r.suggested];
    };
    expect(await pick('openai', 'gpt-5.5-pro', 'gpt-5.5-pro-2026-04-23', 'gpt-live-1.1', 'gpt-live-1.2', 'gpt-6-luna')).toEqual([['gpt-6-luna'], 'gpt-6-luna']);
    expect(await pick('gemini', 'models/gemini-live-1', 'gemini-4-live-translate', 'gemini-nano-banana-3', 'gemini-omni-1.2-flash', 'gemini-robotics-er-2-preview', 'gemini-4-pro')).toEqual([['gemini-4-pro'], undefined]);
    expect(await pick('xai', 'grok-voice-3.0', 'grok-4.3')).toEqual([['grok-4.3'], 'grok-4.3']);
    expect(await pick('mistral', 'voxtral-small-2507', 'mistral-ocr-latest', 'mistral-small-2603')).toEqual([['voxtral-small-2507', 'mistral-small-2603'], 'mistral-small-2603']);
  });

  it('count what was sent: thinking that a provider leaves out, and nothing that never left', async () => {
    one.reply = (_q, res) => json(res, 200, { ...say('ok'), usage: { prompt_tokens: 32, completion_tokens: 9, total_tokens: 135, completion_tokens_details: { reasoning_tokens: 94 } } });
    await save({ llm: { provider: 'xai', model: 'grok-4.7', key: KEY } });
    await chat();
    expect((await usage()).llm.xai).toMatchObject({ calls: 1, tokensIn: 32, tokensOut: 103 });
    await save({ llm: { provider: 'openai', model: 'gpt-x' }, tts: { provider: 'elevenlabs' } });
    await mkdir(cfg.dataDir, { recursive: true });
    for (let i = 0; i < 3; i++) await chat();
    await post('/tts', line);
    const saved = JSON.parse(await readFile(file(), 'utf8')) as Record<string, unknown>;
    await writeFile(file(), JSON.stringify({ ...saved, stt: { provider: 'custom', address: 'http://8.8.8.8/v1', model: '', key: KEY, keyOrigin: 'http://8.8.8.8' } }));
    await restart();
    for (let i = 0; i < 3; i++) await chat();
    expect(await (await hear()).json()).toMatchObject({ code: 'https' });
    expect(await usage()).toEqual({ llm: {}, tts: {}, stt: {} });
    // A line that was lost on the way and sent again is one call.
    one.reply = (req, res) => (one.seen.length < 2 ? void req.socket.destroy() : json(res, 200, say('ok')));
    one.seen = [];
    await save({ llm: custom(one) });
    expect((await chat()).status).toBe(200);
    expect((await usage()).llm.custom).toMatchObject({ calls: 1, failures: 0 });
  });

  it('says how many free requests are left', async () => {
    one.reply = (req, res) => (req.method === 'GET' ? json(res, 200, { data: { free_model_daily_requests: { used: 38, limit: 50, remaining: 12 } } }) : json(res, 200, say('Good evening.')));
    expect((await ai.services.test({ service: 'llm', draft: { provider: 'openrouter', key: KEY, model: 'a/b:free' } })).message).toMatch(/seconds\. 12 free requests are left today\.$/);
    expect((await ai.services.test({ service: 'llm', draft: { provider: 'openrouter', key: KEY, model: 'a/b' } })).message).toMatch(/seconds\.$/);
  });

  it('keeps the table of callers short', async () => {
    one.reply = works();
    await save({ llm: custom(one) });
    for (let i = 0; i < 60; i++) await chat(`tag ${i}`);
    const { llm } = (await (await api('/metrics')).json()) as { llm: Record<string, { calls: number }> };
    expect(Object.keys(llm)).toHaveLength(51);
    expect(llm.other.calls).toBe(10);
  });
});

describe('errors as the providers document them', () => {
  const hosted = (more: object = {}) => ({ label: 'X', address: 'https://x', hasKey: true, status: 502, online: true, fixed: true, scrub: (t: string) => t, ...more });
  it('get the sentence that helps', () => {
    const cases: [string, number, unknown, string, RegExp?][] = [
      ['Google', 429, { error: { code: 'quota_exceeded', message: 'You have exceeded your daily quota.' } }, 'credit', /for one day is used up\. It starts again tomorrow/],
      ['Google', 429, { error: { code: 'rate_limit_exceeded', message: 'x' } }, 'limit', /one day is gone/],
      ['Google', 400, { error: { code: 'failed_precondition', message: 'Billing is disabled' } }, 'plan'],
      ['Anthropic', 400, { type: 'error', error: { type: 'invalid_request_error', message: 'This API key is not scoped to a workspace, so this request must include the anthropic-workspace-id header with the ID of the workspace to use.' } }, 'key', /pick one workspace/],
      ['Anthropic', 429, { type: 'error', error: { type: 'rate_limit_error', message: 'x', details: { error_code: 'enforced_spend_limit_reached' } } }, 'credit'],
      ['OpenRouter', 429, { error: { code: 429, message: 'x', metadata: { limit_source: 'openrouter_guardrail_rate_limit' } } }, 'limit'],
      ['OpenRouter', 402, { error: { code: 402, message: 'x', metadata: { limit_source: 'openrouter_in_flight_budget' } } }, 'limit'],
      ['OpenRouter', 402, { error: { code: 402, message: 'x', metadata: { limit_source: 'openrouter_credits' } } }, 'credit'],
      ['OpenRouter', 403, { error: { code: 403, message: 'x', metadata: { limit_source: 'openrouter_workspace_budget' } } }, 'credit'],
      ['OpenRouter', 403, { error: { code: 403, message: 'x', metadata: { error_type: 'refusal' } } }, 'refused'],
      ['OpenRouter', 403, { error: { code: 403, message: 'x', metadata: { error_type: 'content_policy_violation' } } }, 'refused'],
      ['ElevenLabs', 400, { detail: { type: 'validation_error', code: 'invalid_voice_id', message: 'x' } }, 'voice'],
      ['Mistral', 429, { message: 'Not enough capacity available for this request, please retry later.', type: 'backend_out_of_capacity', code: '3505' }, 'busy', /Too many people/],
      ['Mistral', 402, { message: 'You need a subscription to access this API.', type: 'billing_no_api_budget_configured', code: '2314' }, 'plan', /add credit there or take a paid plan/],
    ];
    for (const [who, status, body, code, words] of cases) {
      const text = JSON.stringify(body);
      expect(classify(status, text), `${who} ${text}`).toBe(code);
      if (words) expect(explainAnswer(status, text, hosted()).message, who).toMatch(words);
    }
  });

  it('do not blame an address that nobody can change', () => {
    const anthropic = JSON.stringify({ type: 'error', error: { type: 'not_found_error', message: 'The requested resource could not be found.' } });
    const openrouter = JSON.stringify({ error: { code: 404, message: 'x', metadata: { error_type: 'not_found' } } });
    for (const body of [anthropic, openrouter]) expect(explainAnswer(404, body, hosted({ model: 'nope' }))).toMatchObject({ code: 'model', message: 'X does not know the model "nope". Pick one from the list.' });
    expect(explainAnswer(404, '{}', hosted({ model: 'm', voice: 'v' })).code).toBe('voice');
    expect(explainAnswer(404, '{}', hosted()).message).not.toContain('address');
    expect(explainAnswer(404, '{}', { ...hosted({ model: 'm' }), fixed: false }).code).toBe('address');
  });
});

// ================================================================================================ files and saves

describe('the configuration', () => {
  const read = async () => { const r = await ai.services.read(); if (!r?.ok) throw new Error('no configuration'); return r.config; };

  it('hearing at a full address, as files had it before, is up and is used', async () => {
    one.reply = (req, res) => (req.url === '/v1/models' || req.url === '/openai/v1/models' ? json(res, 200, models('whisper-1')) : req.method === 'GET' ? json(res, 405, {}) : json(res, 200, { text: 'yes' }));
    for (const stt of [{ url: 'https://api.openai.com/v1/audio/transcriptions', apiKey: KEY }, { url: 'https://api.groq.com/openai/v1/audio/transcriptions', apiKey: KEY }, { url: `${one.base}/v1/audio/transcriptions`, provider: 'speaches' }, { url: `${one.base}/v1/audio/transcriptions` }]) {
      cfg.stt = { ...cfg.stt, provider: '', apiKey: '', model: 'w', ...stt };
      await restart();
      expect((await ai.status()).stt, stt.url).toBe(true);
      expect(await (await hear()).json(), stt.url).toMatchObject({ text: 'yes' });
      expect(one.seen.at(-1)!.url).toBe(new URL(stt.url).pathname);
    }
  });

  it('a provider named in a file brings its default model', async () => {
    one.reply = (_q, res) => json(res, 200, { text: 'x' });
    const conf = path.join(dir, 'config');
    await mkdir(conf);
    await copyFile(path.join(process.cwd(), 'config/ai.config.json'), path.join(conf, 'ai.config.json'));
    await writeFile(path.join(conf, 'ai.local.json'), JSON.stringify({ stt: { provider: 'groq', apiKey: KEY }, tts: { provider: 'elevenlabs', apiKey: KEY } }));
    const loaded = loadConfig({}, conf);
    Object.assign(cfg, { stt: loaded.stt, tts: loaded.tts });
    await restart();
    expect(await read()).toMatchObject({ stt: { model: 'whisper-large-v3-turbo' }, tts: { model: 'eleven_v4' } });
    await hear();
    expect(one.seen[0].body).toContain('whisper-large-v3-turbo');
    expect((await save({ stt: { model: '' } })).stt.model).toBe('whisper-large-v3-turbo');
    await rm(file());
    await writeFile(path.join(conf, 'ai.local.json'), JSON.stringify({ tts: { provider: 'kokoro' }, stt: { url: 'http://127.0.0.1:1/v1' } }));
    const home = loadConfig({}, conf);
    Object.assign(cfg, { stt: home.stt, tts: home.tts });
    await restart();
    expect(await read()).toMatchObject({ stt: { model: 'whisper-1' }, tts: { model: 'kokoro' } });
  });

  it('a character whose provider is gone uses the main model; a newer file is kept aside without its keys', async () => {
    one.reply = works('main');
    await save({ llm: custom(one, KEY) });
    const saved = JSON.parse(await readFile(file(), 'utf8')) as { llm: object };
    await writeFile(file(), JSON.stringify({ ...saved, version: 2, extra: { apiKey: KEY, wish: 'x' }, llm: { ...saved.llm, roles: { director: { provider: 'gone', address: '', model: 'm' } } } }));
    await restart();
    expect(await (await chat('director')).json()).toMatchObject({ text: 'main' });
    expect((await read()).llm.roles.director).toBeNull();
    expect(logs.join('\n')).toContain('"director"');
    const copy = await readFile(path.join(cfg.dataDir, 'services.v2.json'), 'utf8');
    expect(copy).toContain('"wish": "x"');
    expect(copy).not.toContain(KEY);
    // For the main model the files are used.
    await writeFile(file(), JSON.stringify({ version: 1, llm: { provider: 'gone', address: '', model: 'm' } }));
    cfg.llm = { ...cfg.llm, baseUrl: `${one.base}/v1`, model: 'from-file' };
    await restart();
    expect((await read()).llm).toMatchObject({ provider: 'custom', model: 'from-file' });
  });

  it('services.json is used also where its mode cannot be changed', async () => {
    one.reply = works();
    await save({ llm: custom(one, KEY) });
    // A chmod that is refused stands for a drive without modes: on every system, with or without the right to make links.
    const refused = driveWithoutModes();
    await chmod(file(), 0o644); // where there are modes: something to tighten
    logs.length = 0;
    await restart();
    expect(refused).toHaveBeenCalledWith(file(), 0o600);
    expect(logs.join('\n')).toContain('cannot be made private');
    expect(logs.join('\n')).not.toContain(KEY);
    // It is in use: the game has the provider and sends it the key.
    expect((await read()).llm).toMatchObject({ provider: 'custom', keySet: true });
    expect(await (await chat()).json()).toMatchObject({ text: 'ok' });
    expect(one.seen.at(-1)!.headers.authorization).toBe(`Bearer ${KEY}`);
    // And the next change is saved.
    expect((await save({ llm: { model: 'other' } })).llm).toMatchObject({ model: 'other', keySet: true });
    expect(await readFile(file(), 'utf8')).toContain('"other"');
  });

  it.skipIf(!MODES_BIND)('the same with a real file whose mode cannot be changed: one of root that everybody may read (not run on Windows, which has no file modes, nor as root, who may change any)', async () => {
    await mkdir(cfg.dataDir, { recursive: true });
    await symlink('/etc/passwd', file()); // there on Linux, macOS and every other Unix
    await restart();
    expect(logs.join('\n')).toContain('cannot be made private');
    // The game goes on, and the next save puts a file of the player's own in its place.
    await save({ llm: custom(one, KEY) });
    expect((await lstat(file())).isFile()).toBe(true);
    expect((await stat(file())).mode & 0o777).toBe(0o600);
  });

  it('a services.json that cannot be read is mentioned, and the game starts without it', async () => {
    await save({ llm: custom(one, KEY) });
    const kept = await readFile(file(), 'utf8');
    // On every system: a folder of that name cannot be read as a file.
    await rm(file());
    await mkdir(file());
    logs.length = 0;
    await restart();
    expect(logs.join('\n')).toMatch(/data\/services\.json cannot be read \(E[A-Z]+\)/);
    expect(logs.join('\n')).not.toContain(KEY);
    expect((await read()).llm).toMatchObject({ provider: 'off', keySet: false });
    await rm(file(), { recursive: true });
    await writeFile(file(), kept);
    await restart();
    expect((await read()).llm).toMatchObject({ provider: 'custom', keySet: true });
  });

  it.skipIf(!MODES_BIND)('the same with a real file that its owner may not read (not run on Windows, where chmod cannot take reading away, nor as root, who may read any file)', async () => {
    await save({ llm: custom(one, KEY) });
    logs.length = 0;
    await chmod(file(), 0o000);
    await restart();
    expect(logs.join('\n')).toContain('cannot be read (EACCES)');
    expect(logs.join('\n')).not.toContain(KEY);
    expect((await read()).llm).toMatchObject({ provider: 'off', keySet: false });
  });

  it('what is the same as in the files goes on following them', async () => {
    cfg.llm = { ...cfg.llm, provider: 'lmstudio', baseUrl: `${one.base}/v1`, model: 'a' };
    await restart();
    await save({ llm: { model: 'b' } });
    cfg.llm.baseUrl = `${two.base}/v1`;
    await restart();
    expect((await read()).llm).toMatchObject({ provider: 'lmstudio', address: `${two.base}/v1`, model: 'b' });
    // An address of the player's own stays.
    await save({ llm: { address: `${one.base}/v1` } });
    cfg.llm.baseUrl = 'http://127.0.0.1:1/v1';
    await restart();
    expect((await read()).llm.address).toBe(`${one.base}/v1`);
  });

  it('mentions a key without an address, wants a real yes or no, and mends an address without a scheme', async () => {
    const conf = path.join(dir, 'config');
    await mkdir(conf);
    await writeFile(path.join(conf, 'ai.local.json'), JSON.stringify({ tts: { prepareAhead: 'off', provider: 'elevenlabs' }, llm: { baseUrl: one.base.replace('http://127.0.0.1', 'localhost') } }));
    const loaded = loadConfig({}, conf);
    expect(loaded.tts.prepareAhead).toBeNull();
    Object.assign(cfg, { llm: loaded.llm, tts: loaded.tts });
    await restart();
    expect(await read()).toMatchObject({ llm: { address: `${one.base.replace('127.0.0.1', 'localhost')}/v1`, where: 'computer' }, tts: { prepareAhead: false } });
    Object.assign(cfg, { llm: loadConfig({ EV_LLM_KEY: KEY }, path.join(dir, 'none')).llm });
    await restart();
    expect(logs.join('\n')).toMatch(/EV_LLM_KEY.*no address/);
    expect(logs.join('\n')).not.toContain(KEY);
  });

  describe('that cannot be written says so, and that the key is still there', () => {
    const left = async (): Promise<string[]> => (await readdir(cfg.dataDir)).filter((n) => n.startsWith('services'));
    const refused = async (): Promise<void> => {
      const r = await ai.services.save({ llm: { key: null } });
      expect(r).toMatchObject({ ok: false, message: expect.stringMatching(/^Nothing was changed: .*data folder.*still there\.$/) as string });
      expect((await read()).llm.keySet).toBe(true);
    };
    /** The file is as it was, and once the way is free the same change is saved. */
    const savedAfterwards = async (kept: string): Promise<void> => {
      expect(await readFile(file(), 'utf8')).toBe(kept);
      expect((await save({ llm: { key: null } })).llm.keySet).toBe(false);
      expect(await readFile(file(), 'utf8')).not.toContain(KEY);
      expect(await left()).toEqual(['services.json']);
    };

    it('with a folder in the way of the file, which cannot be replaced on any system, whatever the rights are', async () => {
      await save({ llm: custom(one, KEY) });
      const kept = await readFile(file(), 'utf8');
      await rm(file());
      await mkdir(path.join(file(), 'in the way'), { recursive: true });
      await refused();
      expect(await left()).toEqual(['services.json']); // the temporary file with the keys in it is gone
      expect(await readdir(file())).toEqual(['in the way']);
      await rm(file(), { recursive: true });
      await writeFile(file(), kept);
      await savedAfterwards(kept);
    });

    it('with a file that the system will not let be replaced, as Windows does with one marked read-only or closed by its access rights: stood in for by a rename that is refused', async () => {
      await save({ llm: custom(one, KEY) });
      const kept = await readFile(file(), 'utf8');
      busy.waitMs = 2000; // as on Windows
      const tried = vi.spyOn(busy, 'rename').mockImplementation(() => Promise.reject(Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' })));
      // Marked read-only: that does not pass, so the answer comes at once.
      await chmod(file(), 0o444);
      try {
        const start = Date.now();
        await refused();
        expect(Date.now() - start).toBeLessThan(1500);
        expect(tried).toHaveBeenCalledTimes(1);
      } finally {
        await chmod(file(), 0o600);
      }
      expect(await left()).toEqual(['services.json']);
      // Refused although nothing can be seen on the file: it may be busy, so the save waits its time, and then says the same.
      busy.waitMs = 120;
      tried.mockClear();
      await refused();
      expect(tried.mock.calls.length).toBeGreaterThan(1);
      expect(await left()).toEqual(['services.json']);
      expect(logs.join('\n')).not.toContain(KEY);
      tried.mockRestore();
      await savedAfterwards(kept);
    });

    it.skipIf(!MODES_BIND)('with a data folder that may not be written (not run on Windows, where chmod does nothing to a folder, nor as root, who may write anywhere)', async () => {
      await save({ llm: custom(one, KEY) });
      const kept = await readFile(file(), 'utf8');
      await chmod(cfg.dataDir, 0o500);
      try {
        await refused();
      } finally {
        await chmod(cfg.dataDir, 0o700);
      }
      expect(await left()).toEqual(['services.json']);
      await savedAfterwards(kept);
    });
  });

  it('a temporary file that a save left behind goes at the next start, also when another one cannot be removed, and that one is named', async () => {
    await save({ llm: custom(one, KEY) });
    // A folder of such a name cannot be removed as a file: it stands for a file that another program holds.
    await mkdir(`${file()}.held.tmp`);
    for (const n of ['a', 'b', 'c', 'd']) await writeFile(`${file()}.${n}.tmp`, KEY);
    logs.length = 0;
    await restart();
    await vi.waitFor(() => expect(logs.join('\n')).toMatch(/data\/services\.json\.held\.tmp is left over from a save and cannot be removed/));
    expect((await readdir(cfg.dataDir)).filter((n) => n.startsWith('services')).sort()).toEqual(['services.json', 'services.json.held.tmp']);
    expect(logs.join('\n')).not.toContain(KEY);
    expect((await read()).llm).toMatchObject({ provider: 'custom', keySet: true });
  });

  it('applies changes one after the other', async () => {
    // Each of these reads what is there and adds to it: at the same time, all but one would be lost.
    await save({ tts: { provider: 'kokoro', address: one.base } });
    const speakers = ['vesta', 'rook', 'atlas', 'cantor', 'system'] as const;
    await Promise.all(speakers.map((s) => send('PUT', '/services', { tts: { cast: { [s]: `voice-${s}` } } })));
    expect((await read()).tts.cast).toEqual(Object.fromEntries(speakers.map((s) => [s, `voice-${s}`])));
  });

  it('mentions counters that cannot be read', async () => {
    await mkdir(cfg.dataDir, { recursive: true });
    await writeFile(path.join(cfg.dataDir, 'usage.json'), '{"llm": oops');
    await restart();
    expect(logs.join('\n')).toContain('usage.json cannot be read');
  });
});

describe('the rest', () => {
  it('length of a recording with another chunk before its format', () => {
    const second = wrapPcm(Buffer.alloc(48_000), 24_000);
    const junk = Buffer.concat([second.subarray(0, 12), Buffer.from('JUNK\x10\x00\x00\x00', 'latin1'), Buffer.alloc(16), second.subarray(12)]);
    expect([audioSeconds(second), audioSeconds(junk)]).toEqual([1, 1]);
  });

  it('the client does not throw when sound arrives damaged', async () => {
    one.reply = (_q, res) => json(res, 200, { ok: true, message: 'Spoken.', audio: '***', ms: 1 });
    const client = createAiClient(one.base);
    for (const r of [await client.services.test({ service: 'tts' }), await client.services.sample({ speaker: 'vesta', text: 'x' })]) {
      expect(r).toMatchObject({ ok: false, message: 'The sound arrived damaged. Try again.' });
      expect(r).not.toHaveProperty('audio');
    }
  });

  it('other devices do not get the provider\'s own words', async () => {
    one.reply = (_q, res) => json(res, 500, { error: 'account of Mr. Example' });
    cfg.server.host = '0.0.0.0';
    await restart();
    await save({ llm: custom(one) });
    expect(await (await chat()).json()).toMatchObject({ detail: expect.stringContaining('Mr. Example') as string });
    expect(await (await api('/metrics')).text()).not.toContain('Mr. Example');
    const far = await new Promise<string>((resolve) => {
      void import('node:http').then(({ request }) => request(`http://127.0.0.1:${game.port}/api/chat`, { method: 'POST', headers: { Host: '192.168.1.5:8787', 'Content-Type': 'application/json' } }, (res) => {
        let text = '';
        res.on('data', (c: Buffer) => { text += c.toString(); }).on('end', () => resolve(text));
      }).end(JSON.stringify({ messages: [{ role: 'user', content: 'x' }] })));
    });
    expect(JSON.parse(far)).toEqual({ error: 'An AI service of the game did not answer.', code: 'busy' });
  });
});

// ================================================================================================ the newcomer and the key hunt

describe('a page of another program on this computer', () => {
  it('cannot spend anything: neither from its origin nor with a type that needs no permission', async () => {
    one.reply = works();
    await save({ llm: custom(one, KEY) });
    const body = JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] });
    for (const route of ['/chat', '/services/test']) {
      expect((await api(route, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body })).status, route).toBe(415);
      expect((await api(route, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1:9000' }, body })).status, route).toBe(403);
    }
    expect(one.seen).toHaveLength(0);
  });
});

describe('a key without a known beginning', () => {
  const plain = 'q7Zk29LmXw4Tb81RnVd06YcHs35JpGfA';
  const lower = 'k3v9x1q7m2z8r4t6w0b5n3c7j1h9f2d8';
  it('is refused in the address and the model', async () => {
    for (const k of [plain, lower, 'AQ.Ab8RN6Kq_x2Vd7-Lm41TzW9cYpE3sHuGfJ0', `${plain}-x`]) {
      expect(await ai.services.save({ llm: { provider: 'custom', address: one.base, model: k } }), k).toMatchObject({ ok: false, field: 'llm.model', message: 'That looks like a key. It goes into the key field.' });
      expect(await ai.services.save({ llm: { provider: 'custom', address: k } }), k).toMatchObject({ ok: false, field: 'llm.address' });
    }
    await expect(stat(file())).rejects.toThrow();
  });
  it('is not seen in names that people give', () => {
    for (const m of ['Systran/faster-distil-whisper-small.en', 'speaches-ai/Kokoro-82M-v1.0-ONNX', 'DeepSeekCoderV2LiteInstruct16B', 'meta-llama/llama-4-maverick-17b-128e-instruct', 'gpt-6-luna-2026-11-02', 'mistral-small-latest', 'hf.co/unsloth/Qwen4-35B-A3B-GGUF:Q4_K_M', 'grok-4.3'])
      expect(isKeyLike(m, 'model'), m).toBe(false);
    for (const a of ['http://192.168.1.20:1234/v1', 'https://api.cloudflare.com/client/v4/accounts/0a1b2c3d4e5f60718293a4b5c6d7e8f9/ai/v1', 'https://p8h3k2xyz0abcdef.us-east-1.aws.endpoints.example.com/v1', 'desk-top-computer-of-anna-2:1234'])
      expect(isKeyLike(a, 'address'), a).toBe(false);
  });
  it('but a model that the provider lists itself may be called anything', async () => {
    one.reply = (_q, res) => json(res, 200, models(plain));
    expect(await ai.services.save({ llm: { ...custom(one), model: plain } })).toMatchObject({ ok: false });
    await post('/services/models', { service: 'llm', draft: custom(one) });
    expect((await save({ llm: { ...custom(one), model: plain } })).llm.model).toBe(plain);
  });
  it('and may come with quotation marks around it', () => {
    for (const typed of [`"${plain}"`, ` '${plain}' `, `\u201c${plain}\u201d`, plain]) expect(tidyKey(typed)).toBe(plain);
  });
});

describe('what other devices are told', () => {
  it('has no address, model, voice or problem in it', async () => {
    one.reply = (req, res) => (req.url!.endsWith('/models') ? json(res, 200, models('secret-model')) : json(res, 500, {}));
    await save({ llm: { ...custom(one), model: 'secret-model', roles: { atlas: { ...custom(two), model: 'other-model' } } } });
    const near = await (await api('/status')).text();
    expect(near).toContain('secret-model');
    const status = await (await api('/status')).json() as AiStatus;
    const far = JSON.stringify(forOthers(status));
    for (const word of ['secret-model', 'other-model', '127.0.0.1', 'problem']) expect(far, word).not.toContain(word);
    expect(forOthers(status)).toMatchObject({ llm: true, services: { llm: { label: 'Another server', state: 'ready', roles: { atlas: { label: 'Another server', state: 'down' } } } } });
  });
});

describe('a server that accepts the connection and says nothing', () => {
  it('is described as stuck, with the time', async () => {
    one.reply = () => undefined;
    const up = new Upstream({ address: one.base, key: '', keyOrigin: '', label: 'nas:1', failStatus: 502 });
    await expect(up.getJson('/models', 300)).rejects.toMatchObject({ code: 'timeout', message: 'nas:1 did not answer within 0.3 seconds. If the program is running there, restarting it may help.' });
  });
});

describe('the catalogue', () => {
  it('sends players to key pages over https only', () => {
    for (const p of Object.values(PRESETS).flat()) if (p.keyPage || p.key === 'required') expect(p.keyPage, p.id).toMatch(/^https:\/\/[\w.-]+\//);
  });
});
