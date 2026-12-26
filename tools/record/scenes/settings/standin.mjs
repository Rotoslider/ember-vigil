/**
 * Two stand-ins for the AI services screen of the "settings" video, both on 127.0.0.1 only: port 1234 where a program for language models usually
 * listens (no key), and port 8827 (wants the made-up key; language model and voices). Lines are really spoken: they come from a game server
 * with voices (VOICE_SOURCE, or EV_SERVER from film.mjs) started for this recording.
 *   node standin.mjs <program> [arguments…]   runs a program while they listen
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';

import { KEY } from './key.mjs';
const VOICE_SOURCE = process.env.VOICE_SOURCE ?? process.env.EV_SERVER;
const GREETING = 'Channel open, Warden. I am a stand-in, and I am listening.';
const VOICES = ['vesta', 'rook', 'atlas', 'cantor', 'hearth'];
const serve = (port, wantsKey) => new Promise((ready, fail) => {
  const server = createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => setTimeout(async () => {
      const json = (status, v) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(v)); };
      const path = req.url.split('?')[0];
      if (wantsKey && req.headers.authorization !== `Bearer ${KEY}`) return json(401, { error: { message: 'Incorrect API key provided.', code: 'invalid_api_key' } });
      if (path === '/v1/models') return json(200, { object: 'list', data: ['stand-in-mini', 'stand-in-large'].map((id) => ({ id, object: 'model' })) });
      if (path === '/v1/chat/completions') return json(200, { id: 'x', object: 'chat.completion', model: 'stand-in-mini', choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: GREETING } }], usage: { prompt_tokens: 40, completion_tokens: 13, total_tokens: 53 } });
      if (wantsKey && path === '/v1/audio/voices') return json(200, { voices: VOICES });
      if (wantsKey && path === '/v1/audio/speech') {
        const { input, voice } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        const cue = /bolted down/.test(input) ? 'dry' : undefined;
        const r = await fetch(`${VOICE_SOURCE}/api/tts`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: input, speaker: voice === 'hearth' ? 'system' : voice, ...(cue ? { cue } : {}) }) });
        if (!r.ok) return json(502, { error: { message: `voice source answered ${r.status}` } });
        res.writeHead(200, { 'Content-Type': 'audio/wav' });
        return res.end(Buffer.from(await r.arrayBuffer()));
      }
      return json(404, { error: { message: 'no such route' } });
    }, 150));
  });
  server.on('error', fail);
  server.listen(port, '127.0.0.1', () => ready(server));
});
await serve(1234, false);
await serve(8827, true);
const [cmd, ...argv] = process.argv.slice(2);
spawn(cmd, argv, { stdio: 'inherit' }).on('close', (code) => process.exit(code ?? 1));
