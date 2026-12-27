/** Speech: speaker → voice, disk cache, in-flight de-duplication, bounded queue; for the bridge also its engine fallback. */
import { mkdir, readdir, readFile, rm, stat, utimes } from 'node:fs/promises';
import path from 'node:path';
import type { VoiceList } from '../src/core/ai';
import type { ServerConfig, TtsEngine } from './config';
import { explainNetwork, logText, sentence, ServiceError, type Upset } from './errors';
import { writeAtomic } from './files';
import { deadline, errorText, HttpError } from './http';
import { MOST, Upstream } from './net';
import type { Setup } from './setup';
import { castingOf, listVoiceModels, listVoices, synthesize, utterance, type Casting, type SpeechEngine, type Utterance } from './speech';
import { engineText, ttsCacheKey } from './text';
import type { Usage } from './usage';

export interface Speech {
  audio: Buffer;
  cache: 'hit' | 'miss';
  engine: SpeechEngine;
  /** Cache file name of the requested take, without the extension. */
  key: string;
}

export interface SpeakOptions {
  /** Nobody is waiting to hear it (warm-ups, baking): lines a player waits for go first. */
  background?: boolean;
  /** Ask the provider even if the line is in the cache: a test has to reach it. */
  fresh?: boolean;
  /** The player's own crew is speaking: the member in the speaker's seat says it in their own voice, if they brought one. */
  crew?: boolean;
}

const MAX_TEXT = 2000;
const MAX_QUEUE = 64;
/** After this many expressive failures in a row, go straight to plain for REST_MS. */
const MAX_FAILURES = 2;
const REST_MS = 60_000;
/** X-TTS-Engine values meaning the expressive route answered with its own plain fallback. */
const PLAIN_ENGINE = /chatterbox|fatterbox|fallback|plain/i;

/** After a refusal that will not go away by itself, background requests are not sent on for this long, or as long as the provider says. */
const REFUSED_MS = 60_000;
const LONGEST_REST_MS = 3_600_000;
const LASTING: ReadonlySet<string> = new Set(['key', 'plan', 'credit', 'model', 'https', 'redirect', 'limit']);

interface Job {
  waiters: number;
  /** Somebody wants to hear it now. A background job is promoted when such a request joins it. */
  urgent: boolean;
  promise: Promise<Speech>;
}

/** Turns at one server, shared by everything that talks to it: also by the old and the new service while a change takes over. */
export class Lane {
  private queue: Array<{ job: Job; go: () => void }> = [];
  private running = 0;

  constructor(private readonly width: number) {}

  async acquire(job: Job): Promise<void> {
    if (this.running < Math.max(1, this.width)) {
      this.running++;
      return;
    }
    if (this.queue.length >= MAX_QUEUE) throw new HttpError(503, 'TTS queue is full');
    await new Promise<void>((go) => this.queue.push({ job, go })); // release() hands its slot over
  }

  get idle(): boolean {
    return this.running === 0 && this.queue.length === 0;
  }

  release(): void {
    const at = Math.max(0, this.queue.findIndex((q) => q.job.urgent));
    const [next] = this.queue.splice(at, 1);
    if (next) next.go();
    else this.running--;
  }
}

export interface TtsDeps {
  usage: Usage;
  /** By address. */
  lanes: Map<string, Lane>;
}

export class TtsService {
  private jobs = new Map<string, Job>();
  /** What took over from this one, and whether it sends somewhere else or with another key. */
  private next: { service: TtsService; moved: boolean } | undefined;
  private failures = 0;
  private restUntil = 0;
  private refused: { error: ServiceError; until: number } | null = null;
  readonly dir: string;
  readonly casting: Casting;
  /** The same with the voices that the crew brought. */
  private readonly crewCasting: Casting;
  readonly upstream: Upstream;
  private readonly lane: Lane;
  private readonly cfg: ServerConfig['tts'];

  constructor(cfg: ServerConfig, readonly setup: Setup['tts'], private readonly deps: TtsDeps, before?: TtsService) {
    this.dir = path.join(cfg.dataDir, 'cache', 'tts');
    this.casting = castingOf(cfg, setup);
    this.crewCasting = castingOf(cfg, setup, cfg.crew?.voices);
    this.cfg = this.casting.bridge;
    this.upstream = new Upstream({
      address: setup.address, key: setup.key, keyOrigin: setup.keyOrigin, label: setup.preset.label, failStatus: 503, ...(setup.preset.keyHeader ? { keyHeader: setup.preset.keyHeader } : {}), fixed: !setup.preset.addressEditable,
    });
    let lane = deps.lanes.get(setup.address);
    if (!lane) deps.lanes.set(setup.address, (lane = new Lane(setup.preset.concurrency ?? cfg.tts.concurrency)));
    this.lane = lane;
    if (!before) return;
    const same = (['provider', 'address', 'key', 'keyOrigin'] as const).every((f) => before.setup[f] === setup[f]);
    // A line on its way to the same place with the same key is the same line: it is not paid for twice.
    if (same) this.jobs = before.jobs;
    before.next = { service: this, moved: !same };
  }

  /** The service now in use, when it does not send to the same place with the same key: lines that have not left yet are for it to say. */
  private get heir(): TtsService | undefined {
    let last: TtsService = this;
    let moved = false;
    for (; last.next; last = last.next.service) moved ||= last.next.moved;
    return moved ? last : undefined;
  }

  get enabled(): boolean {
    return this.setup.address !== '';
  }

  private get bridge(): boolean {
    return this.setup.preset.kind === 'choom';
  }

  private get upset(): Upset {
    return this.upstream.upset;
  }

  private error(code: ServiceError['code'], upset: Upset = this.upset): ServiceError {
    return new ServiceError(code, sentence(code, upset), { status: 503 });
  }

  /** Voices of the provider. Throws a ServiceError when it does not answer or refuses the key. */
  async voices(timeoutMs: number): Promise<VoiceList['voices']> {
    if (this.setup.preset.key === 'required' && !this.upstream.hasKey) throw this.error('key');
    return listVoices(this.casting, this.upstream, timeoutMs);
  }

  models(timeoutMs: number): Promise<{ id: string; label: string }[]> {
    return listVoiceModels(this.casting, this.upstream, timeoutMs);
  }

  /** Names of the voices for the status. A server without such a list still counts as up. */
  async probe(timeoutMs: number): Promise<string[]> {
    try {
      return (await this.voices(timeoutMs)).map((v) => (this.bridge ? v.id : v.label));
    } catch (err) {
      // A key may be allowed to speak but not to list; only a clear refusal means that nothing will work.
      if (this.bridge || !(err instanceof ServiceError) || !(['address', 'plan', 'rejected', 'limit'].includes(err.code) || (err.code === 'busy' && this.upset.online))) throw err;
      return [];
    }
  }

  /** Cached lines are served even while the bridge is down or not configured. */
  async speak(text: string, speaker: string, cue: string | undefined, signal: AbortSignal, opts: SpeakOptions = {}): Promise<Speech> {
    if (this.setup.preset.kind === 'browser') throw new ServiceError('browser', 'This browser speaks the lines itself.', { status: 503 });
    // Before anything looks at the text: some of what follows takes time in the square of its length.
    if (text.length > MAX_TEXT || (cue ?? '').length > MAX_TEXT) throw new HttpError(400, `text is longer than ${MAX_TEXT} characters`);
    const cast = utterance(opts.crew ? this.crewCasting : this.casting, speaker, text, cue);
    if (!cast) {
      if (!this.enabled) throw new ServiceError('off', 'No voices are set up.', { status: 503 });
      throw new ServiceError('voice', `No voice is picked for ${speaker.toUpperCase().slice(0, 20)} yet. Pick one from the list.`, { status: 400 });
    }
    if (!engineText('plain', text)) throw new HttpError(400, 'nothing to say');

    const { key } = cast;
    let job = this.jobs.get(key);
    if (!job) {
      const created: Job = { waiters: 0, urgent: !opts.background, promise: Promise.resolve() as never };
      const again = (heir: TtsService): Promise<Speech> => heir.speak(text, speaker, cue, new AbortController().signal, { ...opts, background: !created.urgent });
      created.promise = this.produce(cast, text, created, opts, again).finally(() => this.jobs.delete(key));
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

  private async produce(line: Utterance, text: string, job: Job, opts: SpeakOptions, again: (heir: TtsService) => Promise<Speech>): Promise<Speech> {
    const { key } = line;
    const cached = opts.fresh ? null : await this.readCache(key);
    if (cached) return { audio: cached, cache: 'hit', engine: line.engine, key };

    const plainInput = engineText('plain', text);
    const plainKey = ttsCacheKey('plain', line.voice, plainInput);
    const plainCached = async (): Promise<Speech | null> => {
      const audio = line.engine === 'expressive' ? await this.readCache(plainKey) : null;
      return audio && { audio, cache: 'hit', engine: 'plain', key };
    };
    if (!this.enabled) {
      const stale = await plainCached();
      if (stale) return stale;
      throw new ServiceError('off', 'No voices are set up.', { status: 503 });
    }
    // Somebody may have joined who waits for it; then it is not a warm-up any more.
    if (!job.urgent) {
      if (!this.setup.prepareAhead) throw new ServiceError('not-ahead', 'Lines are not prepared ahead with these voices.', { status: 503 });
      this.checkRefused();
    }

    await this.lane.acquire(job);
    let heir: TtsService | undefined;
    try {
      if (job.waiters === 0) throw new HttpError(499, 'client went away');
      // The key may have been removed while the line was waiting.
      heir = this.heir;
      if (!heir && !job.urgent) this.checkRefused(); // others in the queue may have been refused meanwhile
      if (!heir) return await this.make(line, plainInput, plainKey, plainCached, opts);
    } catch (err) {
      const failure = err instanceof HttpError ? err : explainNetwork(err, this.upset, this.cfg.timeoutMs);
      if (failure instanceof ServiceError && failure !== this.refused?.error) {
        console.warn(`[tts] failed: ${logText(failure)}`);
        if (LASTING.has(failure.code) && !this.bridge) this.refused = { error: failure, until: Date.now() + Math.min(LONGEST_REST_MS, failure.retryAfter ? failure.retryAfter * 1000 : REFUSED_MS) };
      }
      throw failure;
    } finally {
      this.lane.release();
    }
    return again(heir);
  }

  private checkRefused(): void {
    if (this.refused && Date.now() < this.refused.until) throw this.refused.error;
  }

  /** It is this line's turn. */
  private async make(line: Utterance, plainInput: string, plainKey: string, plainCached: () => Promise<Speech | null>, opts: SpeakOptions): Promise<Speech> {
    const { key } = line;
    // The same line may have been spoken while this one was waiting.
    const meanwhile = opts.fresh ? null : await this.readCache(key);
    if (meanwhile) return { audio: meanwhile, cache: 'hit', engine: line.engine, key };
    if (line.engine === 'service') {
      const audio = await this.say(line);
      await this.writeCache(key, audio);
      return { audio, cache: 'miss', engine: 'service', key };
    }
    if (line.engine === 'expressive' && Date.now() >= this.restUntil) {
      try {
        const { audio, engine } = await this.synth('expressive', line.voice, line.input);
        this.failures = 0;
        // Filed under the engine that really spoke, so the line gets its better take another time.
        await this.writeCache(engine === 'expressive' ? key : plainKey, audio);
        return { audio, cache: 'miss', engine, key };
      } catch (err) {
        console.warn(`[tts] expressive failed, using plain: ${logText(err)}`);
        if (++this.failures >= MAX_FAILURES) {
          this.failures = 0;
          this.restUntil = Date.now() + REST_MS;
        }
      }
    }
    const known = await plainCached();
    if (known) return known;
    const { audio } = await this.synth('plain', line.voice, plainInput);
    await this.writeCache(plainKey, audio);
    return { audio, cache: 'miss', engine: 'plain', key };
  }

  /** One line from a provider with one engine. */
  private async say(line: Utterance): Promise<Buffer> {
    const { preset, provider, model } = this.setup;
    if (preset.key === 'required' && !this.upstream.hasKey) throw this.error('key');
    if (preset.key === 'required' && !model) throw this.error('model');
    const start = performance.now();
    const signal = deadline(this.cfg.timeoutMs);
    let sent = false;
    const leaving = (): void => {
      sent = true;
      this.deps.usage.add('tts', provider, { calls: 1, characters: line.input.length + line.style.length });
    };
    try {
      const audio = await synthesize(this.casting, this.upstream, line, signal, leaving);
      this.refused = null;
      console.log(`[tts] ${line.voice}/${provider} ${Math.round(performance.now() - start)}ms ${Math.round(audio.length / 1024)}KB`);
      return audio;
    } catch (err) {
      if (sent) this.deps.usage.add('tts', provider, { failures: 1 });
      throw explainNetwork(err, { ...this.upset, voice: line.voice, model }, this.cfg.timeoutMs);
    }
  }

  /** One line from the bridge. */
  private async synth(engine: TtsEngine, voice: string, input: string): Promise<{ audio: Buffer; engine: TtsEngine }> {
    const start = performance.now();
    let sent = false;
    const leaving = (): void => {
      sent = true;
      this.deps.usage.add('tts', this.setup.provider, { calls: 1, characters: input.length });
    };
    try {
      const res = await this.upstream.send(engine === 'expressive' ? this.cfg.expressivePath : this.cfg.plainPath, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input, voice }),
      }, deadline(this.cfg.timeoutMs), leaving);
      if (!res.ok) throw await ServiceError.from(res, { ...this.upset, voice });
      const audio = await this.upstream.body(res, MOST.sound);
      if (audio.length <= 44 || audio.toString('latin1', 0, 4) !== 'RIFF') throw new ServiceError('rejected', `${this.upstream.label} did not send a WAV file.`, { status: 503, detail: this.upstream.said(engine) });
      const spoke: TtsEngine = PLAIN_ENGINE.test(res.headers.get('x-tts-engine') ?? '') ? 'plain' : engine;
      console.log(`[tts] ${voice}/${spoke} ${Math.round(performance.now() - start)}ms ${Math.round(audio.length / 1024)}KB`);
      return { audio, engine: spoke };
    } catch (err) {
      if (sent) this.deps.usage.add('tts', this.setup.provider, { failures: 1 });
      throw err;
    }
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
