/** Hearing: raw audio in, multipart out in the format of the configured service. */
import type { ServerConfig } from './config';
import { explainNetwork, logText, noAnswer, sentence, ServiceError, type Upset } from './errors';
import { deadline, HttpError, isTimeout } from './http';
import { MOST_LISTED, Upstream } from './net';
import type { Setup } from './setup';
import type { Usage } from './usage';
import { audioSeconds } from './wav';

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
/**
 * The game's own words, for a recogniser that takes a prompt (Whisper's `prompt`): its towers are then heard as towers, not
 * "the century" for the Sentry. With the names of a crew of the player's own, which are said in every order to them.
 */
export function hearingPrompt(names: readonly string[] = []): string {
  return 'Ember Vigil, a tower defence game. The Warden gives orders to the crew: build, place, put, upgrade, sell, send the next wave. '
    + 'Towers: Sentry, Scorch, Lance, Stasis, Rail, Javelin, Mortar, Quake, Arc, Beacon, Drone Bay. '
    + 'Places: the north gate, the east gate, the south gate, the west gate, the Hearth. Abilities: Orbital Lance, Overclock, Recall Pulse. '
    + `The crew: ${['VESTA', 'ROOK', 'ATLAS', ...names].join(', ')}.`;
}

const HEARING_MODEL = /whisper|transcri|parakeet|canary|\basr\b|\bstt\b|speech-to-text|wav2vec|moonshine/i;

export class SttService {
  readonly upstream: Upstream;
  /** A service that refused the prompt once is not sent it again. */
  private bare = false;

  constructor(readonly slot: Setup['stt'], private readonly cfg: Pick<ServerConfig['stt'], 'timeoutMs'>, private readonly usage: Usage, private readonly words = hearingPrompt()) {
    this.upstream = new Upstream({ address: slot.address, key: slot.key, keyOrigin: slot.keyOrigin, label: slot.preset.label, failStatus: 503, fixed: !slot.preset.addressEditable });
  }

  get enabled(): boolean {
    return this.slot.address !== '';
  }

  private get upset(): Upset {
    return { ...this.upstream.upset, ...(this.slot.model ? { model: this.slot.model } : {}) };
  }

  private get bridge(): boolean {
    return this.slot.preset.kind === 'choom';
  }

  /** The address is a base ("…/v1") or, from a file or for the bridge and whisper.cpp, the whole endpoint. */
  private get path(): string {
    return !this.bridge && /^\/?$|\/v\d+$/.test(new URL(this.slot.address).pathname) ? '/audio/transcriptions' : '';
  }

  /** Throws a ServiceError when the service does not answer or refuses the key. */
  async probe(timeoutMs: number): Promise<void> {
    const { preset } = this.slot;
    if (preset.key === 'required' && !this.upstream.hasKey) throw new ServiceError('key', sentence('key', this.upset), { status: 503 });
    try {
      await this.ask(timeoutMs);
    } catch (raw) {
      const err = isTimeout(raw) ? noAnswer(this.upstream.upset, timeoutMs) : explainNetwork(raw, this.upstream.upset, timeoutMs);
      // The list being busy says nothing about hearing. A home server in trouble is in trouble with everything.
      if (!this.upstream.upset.online || !(err instanceof ServiceError) || (err.code !== 'limit' && err.code !== 'busy')) throw err;
    }
  }

  private async ask(timeoutMs: number): Promise<void> {
    const { preset, address } = this.slot;
    if (preset.check === '/health') {
      const res = await this.upstream.send(`${new URL(address).origin}/health`, {}, deadline(timeoutMs));
      await res.body?.cancel();
      if (res.status >= 400 && res.status !== 404) throw await ServiceError.from(res, this.upset);
      return;
    }
    if (preset.check && this.path) return void (await this.upstream.getJson(preset.check, timeoutMs));
    // No health check is defined; any answer below 500 to a GET means the route is there.
    const res = await this.upstream.send(this.path, {}, deadline(timeoutMs));
    await res.body?.cancel();
    if (res.status === 404 && this.path) return void (await this.upstream.getJson('/models', timeoutMs));
    if (res.status >= 500 || res.status === 404 || res.status === 401) throw await ServiceError.from(new Response('', { status: res.status }), this.upset);
  }

  async models(timeoutMs: number): Promise<{ id: string; label: string }[]> {
    if (this.slot.preset.model === 'none' || !this.path) return [];
    const body = (await this.upstream.getJson('/models', timeoutMs)) as { data?: unknown[] } | unknown[] | null;
    const rows = Array.isArray(body) ? body : Array.isArray(body?.data) ? body.data : [];
    const all = rows.flatMap((m) => { const id = (m as { id?: unknown } | null)?.id; return typeof id === 'string' && this.upstream.listed({ id, label: id }) ? [id] : []; }).slice(0, MOST_LISTED);
    const hearing = all.filter((id) => HEARING_MODEL.test(id));
    return (hearing.length ? hearing : all).map((id) => ({ id, label: id }));
  }

  async transcribe(audio: Buffer, contentType: string, signal: AbortSignal): Promise<{ text: string; ms: number }> {
    if (this.slot.preset.kind === 'browser') throw new ServiceError('browser', 'This browser listens itself.', { status: 503 });
    if (!this.enabled) throw new ServiceError('off', 'No speech recognition is set up.', { status: 503 });
    if (audio.length === 0) throw new HttpError(400, 'empty recording');
    const { preset, model, provider } = this.slot;
    if (preset.key === 'required' && !this.upstream.hasKey) throw new ServiceError('key', sentence('key', this.upset), { status: 503 });
    const start = performance.now();
    const type = contentType.split(';')[0].trim().toLowerCase();
    const blob = new Blob([new Uint8Array(audio)], { type });
    const name = `speech.${EXTENSIONS[type] ?? 'webm'}`;
    const form = (prompt: boolean): FormData => {
      const f = new FormData();
      if (this.bridge) f.append('audio', blob, name);
      else {
        f.append('file', blob, name);
        if (model && preset.model !== 'none') f.append('model', model);
        f.append('response_format', 'json');
      }
      if (prompt) f.append('prompt', this.words);
      return f;
    };
    let sent = false;
    const leaving = (): void => {
      sent = true;
      this.usage.add('stt', provider, { calls: 1, seconds: audioSeconds(audio) });
    };
    try {
      let res = await this.upstream.send(this.path, { method: 'POST', body: form(!this.bare) }, deadline(this.cfg.timeoutMs, signal), leaving);
      // A service that will not have a field it does not know is asked again without the prompt, and from then on always.
      if (!this.bare && (res.status === 400 || res.status === 422)) {
        await res.body?.cancel();
        this.bare = true;
        res = await this.upstream.send(this.path, { method: 'POST', body: form(false) }, deadline(this.cfg.timeoutMs, signal));
      }
      if (!res.ok) throw await ServiceError.from(res, this.upset);
      const body = (await this.upstream.json(res)) as { text?: unknown } | null;
      if (typeof body?.text !== 'string') throw new ServiceError('empty', `${this.upstream.label} answered without a transcript.`, { status: 503 });
      const ms = Math.round(performance.now() - start);
      console.log(`[stt] ok ${ms}ms`);
      return { text: this.upstream.cleanReply(body.text.trim()), ms };
    } catch (err) {
      if (signal.aborted) throw err;
      if (sent) this.usage.add('stt', provider, { failures: 1 });
      const failure = explainNetwork(err, this.upset, this.cfg.timeoutMs);
      console.warn(`[stt] failed: ${logText(failure)}`);
      throw failure;
    }
  }
}
