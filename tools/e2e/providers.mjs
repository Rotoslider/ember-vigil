/**
 * A stand-in for the three kinds of AI service, on localhost, in the format most of them speak (OpenAI's). It wants a key, answers a
 * wrong one the way providers do, and remembers what it was sent. Nothing here ever leaves this computer. The journeys use it for speech and
 * hearing, so that they pass on a computer without such services.
 */
import { createServer } from 'node:http';

/** Made up. Long enough that its last four characters are shown. */
export const FAKE_KEY = 'sk-made-up-for-the-journey-0123456789-wxyz';
export const HELLO = 'Good evening, Warden. I am the stand-in.';
export const UNDERSTOOD = 'Build a mortar by the north gate.';

/** A short tone, as a voice server would send it. */
export function tone(seconds = 0.9, hz = 330, rate = 24000) {
  const n = Math.round(seconds * rate);
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(9000 * Math.sin((2 * Math.PI * hz * i) / rate) * Math.min(1, i / 400, (n - i) / 400)), 44 + i * 2);
  return b;
}

/** `pace`: letters a second, so that a line lasts about as long as a voice needs for it; without it every line is a short tone. */
export async function startProviders({ port = 0, key = FAKE_KEY, delay = 120, pace = 0, heard = UNDERSTOOD } = {}) {
  const seen = [];
  const server = createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => setTimeout(() => {
      const body = Buffer.concat(chunks);
      const json = (status, v) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(v)); };
      const path = req.url.split('?')[0];
      const authorized = req.headers.authorization === `Bearer ${key}`;
      seen.push({ method: req.method, path, authorized, sent: req.headers.authorization ? 'a key' : 'no key', body: /json/.test(req.headers['content-type'] ?? '') ? body.toString('utf8') : `${body.length} bytes` });
      if (!authorized) return json(401, { error: { message: `Incorrect API key provided: ${(req.headers.authorization ?? '').slice(7, 12)}***.`, type: 'invalid_request_error', code: 'invalid_api_key' } });
      if (path === '/v1/models') return json(200, { object: 'list', data: ['stand-in-mini', 'stand-in-large', 'stand-in-tts', 'whisper-stand-in'].map((id) => ({ id, object: 'model' })) });
      if (path === '/v1/chat/completions') return json(200, { id: 'x', object: 'chat.completion', model: 'stand-in-mini', choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: HELLO } }], usage: { prompt_tokens: 40, completion_tokens: 11, total_tokens: 51 } });
      if (path === '/v1/audio/voices') return json(200, { voices: ['amber', 'birch', 'cedar', 'dune', 'elm', 'fir'] });
      if (path === '/v1/audio/speech') { res.writeHead(200, { 'Content-Type': 'audio/wav' }); return res.end(tone(pace ? Math.max(0.9, (JSON.parse(body.toString('utf8')).input ?? '').length / pace) : undefined)); }
      if (path === '/v1/audio/transcriptions') return json(200, { text: heard });
      return json(404, { error: { message: 'no such route' } });
    }, delay));
  });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  return { address: `http://127.0.0.1:${server.address().port}`, seen, close: () => new Promise((r) => { server.close(r); server.closeAllConnections(); }) };
}

/**
 * For addInitScript: voices and recognition as a browser on a desktop computer has them. Headless Chrome has no voices, and its real
 * recognition would send the microphone to Google. `window.__spoken` collects what was said.
 */
export function browserSpeech() {
  const voice = (name, lang, localService) => ({ name, lang, localService, voiceURI: name, default: false });
  const voices = [voice('Microsoft Zira', 'en-US', true), voice('Microsoft David', 'en-US', true), voice('Microsoft Hazel', 'en-GB', true), voice('Google UK English Female', 'en-GB', false)];
  window.__spoken = [];
  let now = null;
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
    getVoices: () => voices,
    speak(u) {
      now = u;
      window.__spoken.push({ text: u.text, voice: u.voice?.name });
      setTimeout(() => { if (now !== u) return; u.onstart?.({}); setTimeout(() => { if (now === u) { now = null; u.onend?.({}); } }, 300 + u.text.length * 30); }, 60);
    },
    cancel() { const u = now; now = null; u?.onerror?.({ error: 'interrupted' }); },
  } });
  window.SpeechRecognition = window.webkitSpeechRecognition = class {
    start() {}
    stop() { setTimeout(() => { this.onresult?.({ results: [Object.assign([{ transcript: 'build a sentry' }], { isFinal: true })] }); this.onend?.(); }, 150); }
    abort() { this.onend?.(); }
  };
}
