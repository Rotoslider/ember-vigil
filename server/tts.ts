/** TTS proxy: speaker → voice/engine, disk cache, in-flight de-duplication, bounded queue, engine fallback. */
import { mkdir, readdir, readFile, rm, stat, utimes } from 'node:fs/promises';
import path from 'node:path';
import type { ServerConfig, TtsEngine, VoiceConfig } from './config';
import { writeAtomic } from './files';
import { deadline, errorText, HttpError } from './http';
import { engineText, ttsCacheKey } from './text';

export interface Speech {
  audio: Buffer;
  cache: 'hit' | 'miss';
  engine: TtsEngine;
  /** Cache file name of the requested take, without the extension. */
  key: string;
}

export interface SpeakOptions {
  /** Nobody is waiting to hear it (warm-ups, baking): lines a player waits for go first. */
  background?: boolean;
  /** Synthesise again even if the line is cached, and replace the cached take. */
  fresh?: boolean;
}

const MAX_TEXT = 2000;
const MAX_QUEUE = 64;
/** After this many expressive failures in a row, go straight to plain for REST_MS. */
const MAX_FAILURES = 2;
const REST_MS = 60_000;
/** X-TTS-Engine values meaning the expressive route answered with its own plain fallback. */
const PLAIN_ENGINE = /chatterbox|fatterbox|fallback|plain/i;

interface Job {
  waiters: number;
  /** Somebody wants to hear it now. A background job is promoted when such a request joins it. */
  urgent: boolean;
  promise: Promise<Speech>;
}

export class TtsService {
  private jobs = new Map<string, Job>();
  private queue: Array<{ job: Job; go: () => void }> = [];
  private running = 0;
  private failures = 0;
  private restUntil = 0;
  readonly dir: string;

  constructor(private cfg: ServerConfig['tts'], dataDir: string) {
    this.dir = path.join(dataDir, 'cache', 'tts');
  }

  get enabled(): boolean {
    return this.cfg.baseUrl !== '';
  }

  /** Voice names, or null when the bridge does not answer. */
  async probe(timeoutMs: number): Promise<string[] | null> {
    if (!this.enabled) return null;
    try {
      const res = await fetch(this.cfg.baseUrl + this.cfg.voicesPath, { signal: deadline(timeoutMs) });
      if (!res.ok) return null;
      const body = (await res.json()) as { voices?: unknown[] };
      return (body.voices ?? []).flatMap((v) => {
        if (typeof v === 'string') return [v];
        const o = v as { id?: unknown; name?: unknown } | null;
        const name = o?.id ?? o?.name;
        return typeof name === 'string' ? [name] : [];
      });
    } catch {
      return null;
    }
  }

  /** Cached lines are served even while the bridge is down or not configured. */
  async speak(text: string, speaker: string, cue: string | undefined, signal: AbortSignal, opts: SpeakOptions = {}): Promise<Speech> {
    const voices = this.cfg.voices;
    const voice = Object.hasOwn(voices, speaker) ? voices[speaker] : voices.system;
    if (!voice) throw new HttpError(400, `no voice configured for speaker "${speaker}"`);
    if (text.length > MAX_TEXT) throw new HttpError(400, `text is longer than ${MAX_TEXT} characters`);
    if (!engineText('plain', text)) throw new HttpError(400, 'nothing to say');

    const input = engineText(voice.engine, text, cue);
    const key = ttsCacheKey(voice.engine, voice.voice, input);
    let job = this.jobs.get(key);
    if (!job) {
      const created: Job = { waiters: 0, urgent: false, promise: Promise.resolve() as never };
      created.promise = this.produce(voice, text, input, key, created, opts.fresh === true).finally(() => this.jobs.delete(key));
      created.promise.catch(() => undefined); // every waiter may have left
      this.jobs.set(key, created);
      job = created;
    }
    if (!opts.background) job.urgent = true;
    return this.join(job, signal);
  }

  /** Wait for a job. A job that nobody waits for any more is dropped if it is still queued. */
  private join(job: Job, signal: AbortSignal): Promise<Speech> {
    return new Promise((resolve, reject) => {
      let left = false;
      job.waiters++;
      const leave = (): void => {
        if (left) return;
        left = true;
        job.waiters--;
        signal.removeEventListener('abort', onAbort);
      };
      const onAbort = (): void => {
        leave();
        reject(new HttpError(499, 'client went away'));
      };
      if (signal.aborted) return onAbort();
      signal.addEventListener('abort', onAbort);
      job.promise.then(resolve, reject).finally(leave);
    });
  }

  private async produce(voice: VoiceConfig, text: string, input: string, key: string, job: Job, fresh: boolean): Promise<Speech> {
    const cached = fresh ? null : await this.readCache(key);
    if (cached) return { audio: cached, cache: 'hit', engine: voice.engine, key };

    const plainInput = engineText('plain', text);
    const plainKey = ttsCacheKey('plain', voice.voice, plainInput);
    const plainCached = async (): Promise<Speech | null> => {
      const audio = voice.engine === 'expressive' ? await this.readCache(plainKey) : null;
      return audio && { audio, cache: 'hit', engine: 'plain', key };
    };
    if (!this.enabled) {
      const stale = await plainCached();
      if (stale) return stale;
      throw new HttpError(503, 'no TTS configured');
    }

    await this.acquire(job);
    try {
      if (job.waiters === 0) throw new HttpError(499, 'client went away');
      if (voice.engine === 'expressive' && Date.now() >= this.restUntil) {
        try {
          const { audio, engine } = await this.synth('expressive', voice.voice, input);
          this.failures = 0;
          // Filed under the engine that really spoke, so the line gets its better take another time.
          await this.writeCache(engine === 'expressive' ? key : plainKey, audio);
          return { audio, cache: 'miss', engine, key };
        } catch (err) {
          console.warn(`[tts] expressive failed, using plain: ${errorText(err)}`);
          if (++this.failures >= MAX_FAILURES) {
            this.failures = 0;
            this.restUntil = Date.now() + REST_MS;
          }
        }
      }
      const known = await plainCached();
      if (known) return known;
      const { audio } = await this.synth('plain', voice.voice, plainInput);
      await this.writeCache(plainKey, audio);
      return { audio, cache: 'miss', engine: 'plain', key };
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw new HttpError(503, `TTS unavailable: ${errorText(err)}`);
    } finally {
      this.release();
    }
  }

  private async synth(engine: TtsEngine, voice: string, input: string): Promise<{ audio: Buffer; engine: TtsEngine }> {
    const start = performance.now();
    const res = await fetch(this.cfg.baseUrl + (engine === 'expressive' ? this.cfg.expressivePath : this.cfg.plainPath), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input, voice }),
      signal: deadline(this.cfg.timeoutMs),
    });
    if (!res.ok) throw new Error(`${engine} answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const audio = Buffer.from(await res.arrayBuffer());
    if (audio.length <= 44 || audio.toString('latin1', 0, 4) !== 'RIFF') throw new Error(`${engine} did not return a WAV file`);
    const spoke: TtsEngine = PLAIN_ENGINE.test(res.headers.get('x-tts-engine') ?? '') ? 'plain' : engine;
    console.log(`[tts] ${voice}/${spoke} ${Math.round(performance.now() - start)}ms ${Math.round(audio.length / 1024)}KB`);
    return { audio, engine: spoke };
  }

  private async acquire(job: Job): Promise<void> {
    if (this.running < Math.max(1, this.cfg.concurrency)) {
      this.running++;
      return;
    }
    if (this.queue.length >= MAX_QUEUE) throw new HttpError(503, 'TTS queue is full');
    await new Promise<void>((go) => this.queue.push({ job, go })); // release() hands its slot over
  }

  private release(): void {
    const at = Math.max(0, this.queue.findIndex((q) => q.job.urgent));
    const [next] = this.queue.splice(at, 1);
    if (next) next.go();
    else this.running--;
  }

  private file(key: string): string {
    return path.join(this.dir, `${key}.wav`);
  }

  private async readCache(key: string): Promise<Buffer | null> {
    try {
      const audio = await readFile(this.file(key));
      const now = new Date();
      utimes(this.file(key), now, now).catch(() => undefined); // recency for prune()
      return audio;
    } catch {
      return null;
    }
  }

  /** A full disk must not cost the player the line that was just spoken. */
  private async writeCache(key: string, audio: Buffer): Promise<void> {
    try {
      await writeAtomic(this.file(key), audio);
    } catch (err) {
      console.warn(`[tts] cache write failed: ${errorText(err)}`);
    }
  }

  /** Delete the least recently used lines until the cache fits its budget. */
  async prune(): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const files: Array<{ file: string; size: number; used: number }> = [];
    for (const name of await readdir(this.dir)) {
      if (!name.endsWith('.wav')) continue;
      const file = path.join(this.dir, name);
      const s = await stat(file).catch(() => null);
      if (s) files.push({ file, size: s.size, used: s.mtimeMs });
    }
    let total = files.reduce((sum, f) => sum + f.size, 0);
    files.sort((a, b) => a.used - b.used);
    for (const f of files) {
      if (total <= this.cfg.maxCacheMb * 1024 * 1024) break;
      await rm(f.file, { force: true });
      total -= f.size;
    }
  }
}
