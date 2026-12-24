/** STT proxy: raw audio in, multipart out in the format of the configured service. */
import type { ServerConfig } from './config';
import { bearer, deadline, errorText, HttpError, isTimeout } from './http';

const EXTENSIONS: Record<string, string> = {
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/wave': 'wav',
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/mpeg': 'mp3',
  'audio/flac': 'flac',
};

export class SttService {
  constructor(private cfg: ServerConfig['stt']) {}

  get enabled(): boolean {
    return this.cfg.url !== '';
  }

  /** Neither format defines a health check; any answer below 500 to a GET means the route is there. */
  async probe(timeoutMs: number): Promise<boolean> {
    if (!this.enabled) return false;
    try {
      const res = await fetch(this.cfg.url, { headers: bearer(this.cfg.apiKey), signal: deadline(timeoutMs) });
      await res.body?.cancel();
      return res.status < 500 && res.status !== 404;
    } catch {
      return false;
    }
  }

  async transcribe(audio: Buffer, contentType: string, signal: AbortSignal): Promise<{ text: string; ms: number }> {
    if (!this.enabled) throw new HttpError(503, 'no STT configured');
    if (audio.length === 0) throw new HttpError(400, 'empty recording');
    const start = performance.now();
    const type = contentType.split(';')[0].trim().toLowerCase();
    const form = new FormData();
    const blob = new Blob([new Uint8Array(audio)], { type });
    const name = `speech.${EXTENSIONS[type] ?? 'webm'}`;
    if (this.cfg.format === 'choom') form.append('audio', blob, name);
    else {
      form.append('file', blob, name);
      form.append('model', this.cfg.model);
      form.append('response_format', 'json');
    }
    try {
      const res = await fetch(this.cfg.url, {
        method: 'POST',
        headers: bearer(this.cfg.apiKey),
        body: form,
        signal: deadline(this.cfg.timeoutMs, signal),
      });
      if (!res.ok) throw new Error(`STT answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
      const body = (await res.json()) as { text?: unknown };
      if (typeof body.text !== 'string') throw new Error('STT reply has no text');
      const ms = Math.round(performance.now() - start);
      console.log(`[stt] ok ${ms}ms`);
      return { text: body.text.trim(), ms };
    } catch (err) {
      if (!signal.aborted) console.warn(`[stt] failed: ${errorText(err)}`);
      throw new HttpError(isTimeout(err) ? 504 : 503, `STT unavailable: ${errorText(err)}`);
    }
  }
}
