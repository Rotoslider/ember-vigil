/**
 * End-to-end check against the services in the config:  npx tsx server/smoke.ts
 * Starts the real server on a spare port (EV_SMOKE_PORT, default 8799) with a temporary data
 * directory, calls every endpoint, prints a table. A service that is switched off counts as skipped. What was chosen on the
 * AI services screen is in the real data directory and does not count here.
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createAiClient, type ThinkingChatRequest } from '../src/ai/client';
import { loadConfig, PROJECT_ROOT } from './config';

const PORT = Number(process.env.EV_SMOKE_PORT ?? 8799);
const rows: Array<{ check: string; result: string; ms: number; detail: string }> = [];

async function check(name: string, enabled: boolean, run: () => Promise<string>): Promise<void> {
  if (!enabled) {
    rows.push({ check: name, result: 'skip', ms: 0, detail: 'not configured' });
    return;
  }
  const start = performance.now();
  let result = 'PASS';
  let detail: string;
  try {
    detail = await run();
  } catch (err) {
    result = 'FAIL';
    detail = err instanceof Error ? err.message : String(err);
  }
  rows.push({ check: name, result, ms: Math.round(performance.now() - start), detail: detail.slice(0, 90) });
}

function expect(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}

const dataDir = await mkdtemp(path.join(tmpdir(), 'ev-smoke-'));
const child = spawn(process.execPath, ['--import', 'tsx', path.join(PROJECT_ROOT, 'server/index.ts')], {
  cwd: PROJECT_ROOT,
  env: { ...process.env, EV_PORT: String(PORT), EV_HOST: '127.0.0.1', EV_DATA_DIR: dataDir },
  stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
});
const exited = once(child, 'exit');

try {
  const up = await Promise.race([once(child, 'message').then(() => true), exited.then(() => false)]);
  if (!up) throw new Error('the server did not start');
  const base = `http://127.0.0.1:${PORT}/api`;
  const client = createAiClient(base);
  const cfg = loadConfig();
  const [llm, tts, stt] = [cfg.llm.baseUrl !== '', cfg.tts.baseUrl !== '', cfg.stt.url !== ''];
  /** The bridge has two engines, other providers one. */
  const best = tts && cfg.tts.provider && cfg.tts.provider !== 'choom' ? 'service' : 'expressive';
  const messages = [{ role: 'user' as const, content: 'One short radio warning about enemy fliers, as JSON {"text": string}.' }];
  const speak = async (body: object): Promise<Response> => {
    const res = await fetch(`${base}/tts`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    expect(res.ok, `${res.status} ${await res.clone().text().catch(() => '')}`);
    return res;
  };
  const order = 'Build two cannon towers near the north gate.';
  const line = { text: order, speaker: 'vesta', cue: 'urgent' };
  let recording: Buffer | null = null;

  await check('GET status', true, async () => {
    const s = await client.status();
    expect(s.server, 'server not reachable');
    const down = Object.entries({ llm: llm && !s.llm, tts: tts && !s.tts, stt: stt && !s.stt }).filter(([, bad]) => bad);
    expect(down.length === 0, `down: ${down.map(([n]) => n).join(', ')}`);
    return `llm=${s.llm} (${s.model}) tts=${s.tts} (${s.voices?.length} voices) stt=${s.stt}`;
  });
  await check('POST chat (text)', llm, async () => {
    const r = await client.chat({ messages: [{ role: 'user', content: 'Greet the Warden in five words.' }], maxTokens: 60, tag: 'smoke' });
    expect(r, 'no reply');
    return r.text;
  });
  await check('POST chat (json)', llm, async () => {
    const r = await client.chat({ messages, json: true, maxTokens: 200, tag: 'smoke' });
    expect(r?.json, `no JSON in: ${r?.text}`);
    return JSON.stringify(r.json);
  });
  await check('POST chat (json, think)', llm, async () => {
    const req: ThinkingChatRequest = { messages, json: true, maxTokens: 300, timeoutMs: 60_000, tag: 'smoke-think', think: true };
    const r = await client.chat(req);
    expect(r?.json, `no JSON in: ${r?.text}`);
    return JSON.stringify(r.json);
  });
  for (const pass of ['miss', 'hit']) {
    await check(`POST tts expressive (${pass})`, tts, async () => {
      const res = await speak(line);
      const audio = Buffer.from(await res.arrayBuffer());
      const [cache, engine] = [res.headers.get('x-cache'), res.headers.get('x-tts-engine')];
      expect(engine === best, `spoken by the ${engine} engine`);
      expect(cache === pass, `X-Cache: ${cache}`);
      return `${engine}, ${Math.round(audio.length / 1024)} KB`;
    });
  }
  await check('POST tts plain', tts, async () => {
    const res = await speak({ text: order, speaker: 'system' });
    recording = Buffer.from(await res.arrayBuffer());
    return `${res.headers.get('x-tts-engine')}, ${Math.round(recording.length / 1024)} KB`;
  });
  await check('POST stt', stt && tts, async () => {
    expect(recording, 'needs the plain TTS clip');
    const text = await client.stt(new Blob([new Uint8Array(recording)], { type: 'audio/wav' }));
    expect(text && /cannon/i.test(text), `heard: ${text}`);
    return text;
  });
  await check('GET services', true, async () => {
    const r = await client.services.read();
    expect(r, 'no answer');
    expect(r.ok, r.ok ? '' : r.message);
    expect(!cfg.llm.apiKey || !JSON.stringify(r).includes(cfg.llm.apiKey), 'the key came back');
    return (['llm', 'tts', 'stt'] as const).map((s) => `${s} ${r.config[s].label} (${r.config[s].where ?? 'off'})`).join(', ');
  });
  await check('store put/get/list/delete', true, async () => {
    const key = '../maps/Smoke 1';
    expect(await client.store.set(key, { n: 1 }), 'put failed');
    expect((await client.store.get<{ n: number }>(key))?.n === 1, 'get failed');
    expect((await client.store.list('../maps/')).length === 1, 'list failed');
    expect(await client.store.remove(key), 'delete failed');
    expect((await fetch(`${base}/store/${encodeURIComponent(key)}`)).status === 404, 'still there');
    return 'ok';
  });
  await check('GET metrics', true, async () => JSON.stringify(((await (await fetch(`${base}/metrics`)).json()) as { llm: unknown }).llm));
  await check('GET / (static)', true, async () => {
    const res = await fetch(`http://127.0.0.1:${PORT}/`);
    expect(res.ok || res.status === 503, String(res.status));
    return res.ok ? 'build served' : 'no build in dist/ (notice page)';
  });
} finally {
  if (child.exitCode === null) child.kill('SIGTERM');
  await exited;
  await rm(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); // on Windows a file may be held for a moment after the server is gone
}

console.table(rows);
process.exit(rows.some((r) => r.result === 'FAIL') ? 1 : 0);
