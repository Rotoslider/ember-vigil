/**
 * VoiceDirector: one mouth for the whole cast. Queues lines by priority, fetches speech ahead of time,
 * plays it through AudioApi.voice and reports subtitles. Without TTS the same queue runs on timed
 * subtitles, so callers never need to know which mode they are in.
 */
import type { AiClient } from '../core/ai';
import type { AudioApi } from '../core/engine';
import type { DialogueLine, Speaker } from '../core/types';
import type { SpeechRequest } from './client';
import { wordCount } from './text';

/** Suggested priorities. Higher speaks first. */
export const VOICE_PRIORITY = { ambient: 0, comms: 1, taunt: 2, dialogue: 3, reply: 4, critical: 5 } as const;

export interface SpeakOptions {
  /** Default VOICE_PRIORITY.comms. */
  priority?: number;
  /** Cut off a line of lower priority instead of waiting for it, and drop waiting lines of lower priority. */
  interrupt?: boolean;
  /** Drop the line if it has not started within this time. Default: never. */
  maxWaitMs?: number;
  /**
   * Written a moment ago, so no speech exists yet: it is fetched and played sentence by sentence, and the first
   * one is heard as soon as it is ready. Leave it off for scripted lines, which are cached whole.
   */
  live?: boolean;
}

/** 'voiced' and 'subtitled' lines ran to the end; 'cut' ones were interrupted; 'dropped' never started. */
export type SpeakOutcome = 'voiced' | 'subtitled' | 'cut' | 'dropped';

export interface Subtitle {
  id: number;
  speaker: Speaker;
  text: string;
  cue?: string;
  /** False when nobody is heard: no TTS, or it was too slow. */
  voiced: boolean;
  /** Expected time on screen. */
  durationMs: number;
}

export interface VoiceDirectorOptions {
  client: AiClient;
  /** Null for a silent run. Only `voice` is used. */
  audio: Pick<AudioApi, 'voice'> | null;
  /** A line starts. Show it until onSubtitleEnd with the same id. */
  onSubtitle?: (s: Subtitle) => void;
  onSubtitleEnd?: (id: number) => void;
  /** Settings.aiVoices. Default true. */
  voices?: boolean;
  /** How long a line at the head of the queue waits for its speech before going out as a subtitle. Default 5 s. */
  ttsWaitMs?: number;
  /** Pause between two lines. Default 250 ms. */
  gapMs?: number;
  /** In-memory cache limit. Default 96 MB; the server keeps everything on disk anyway. */
  cacheBytes?: number;
}

interface Item {
  id: number;
  line: DialogueLine;
  priority: number;
  expires: number;
  /** What is fetched and played one after the other: the whole line, or its sentences if it is live. */
  parts: DialogueLine[];
  resolve: (o: SpeakOutcome) => void;
  /** Set while playing. */
  stop?: () => void;
  cut?: boolean;
  /** Speech is being heard. */
  audible?: boolean;
}

const MAX_QUEUE = 24;
/** A live line goes on without its next sentence when that takes longer than this. */
const NEXT_PART_MS = 6000;
/** Speech requests under way at once, for lines somebody waits for and for warm-ups. The browser has six connections for everything. */
const MAX_FETCHES = { urgent: 2, background: 1 };
/** A shorter opening would be over before the next sentence is ready. */
const MIN_PART_WORDS = 4;

/** Sentences of a line for speaking; very short ones stay with a neighbour. */
export function speechParts(text: string): string[] {
  const out: string[] = [];
  for (const s of text.trim().split(/(?<=[.!?…]["')\]]?)\s+(?=["'(]?[A-Z0-9])/)) {
    const prev = out[out.length - 1];
    if (prev !== undefined && (wordCount(prev) < MIN_PART_WORDS || wordCount(s) < MIN_PART_WORDS)) out[out.length - 1] = `${prev} ${s}`;
    else out.push(s);
  }
  return out;
}

/** Comfortable reading time. */
export const subtitleMs = (text: string): number => Math.round(Math.min(12_000, Math.max(1800, 900 + wordCount(text) * 340)));

/** Length of a PCM WAV in ms, or null if the header is not understood. */
export function wavMs(data: ArrayBuffer): number | null {
  if (data.byteLength < 44) return null;
  const v = new DataView(data);
  const tag = (at: number): string => String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
  let rate = 0;
  for (let at = 12; at + 8 <= data.byteLength; ) {
    const size = v.getUint32(at + 4, true);
    if (tag(at) === 'fmt ' && at + 20 <= data.byteLength) rate = v.getUint32(at + 16, true);
    // Streaming encoders write 0 or 0xffffffff as the data size.
    if (tag(at) === 'data') return rate > 0 ? (1000 * Math.min(size || Infinity, data.byteLength - at - 8)) / rate : null;
    at += 8 + size + (size & 1);
  }
  return null;
}

interface CacheEntry {
  data: Promise<ArrayBuffer | null>;
  bytes: number;
  /** Asked for as a warm-up and still on its way. */
  waiting: 'background' | 'urgent' | null;
  /** Lines and warm-ups that want it. When the last one leaves while it is under way, it is cancelled. */
  users: Set<object>;
  abort: AbortController;
}

export class VoiceDirector {
  private queue: Item[] = [];
  private current: Item | null = null;
  private nextId = 1;
  private voices: boolean;
  /** Lines of lower priority wait. */
  private floor = -Infinity;
  private readonly cache = new Map<string, CacheEntry>();
  private cached = 0;
  private readonly slots = { urgent: { busy: 0, queue: [] as (() => void)[] }, background: { busy: 0, queue: [] as (() => void)[] } };
  private disposed = false;
  private running = false;

  constructor(private readonly opts: VoiceDirectorOptions) {
    this.voices = opts.voices ?? true;
  }

  /** Settings.aiVoices. Switching it off also ends the line being heard; what follows is subtitled. */
  setVoices(on: boolean): void {
    if (this.voices && !on && this.current?.audible) this.cut(this.current);
    this.voices = on;
  }

  /**
   * Lines of a priority below `floor` do not start until a lower floor is set; one whose speech is still on its way goes
   * back into the queue. The line being heard goes on (see skip()). maxWaitMs keeps counting.
   */
  hold(floor: number): void {
    this.floor = floor;
    void this.run();
  }

  /** Who has the floor, voiced or not. */
  speaking(): Speaker | null {
    return this.current?.line.speaker ?? null;
  }

  get pending(): number {
    return this.queue.length;
  }

  /** Queue a line. The promise resolves when it is over, whatever happened to it. */
  speak(line: DialogueLine, opts: SpeakOptions = {}): Promise<SpeakOutcome> {
    if (this.disposed || !line.text.trim()) return Promise.resolve('dropped');
    const priority = opts.priority ?? VOICE_PRIORITY.comms;
    return new Promise((resolve) => {
      const parts = opts.live ? speechParts(line.text).map((text) => ({ ...line, text })) : [line];
      const item: Item = { id: this.nextId++, line, parts, priority, expires: Date.now() + (opts.maxWaitMs ?? Infinity), resolve };
      if (opts.interrupt) {
        this.drop((q) => q.priority < priority);
        if (this.current && this.current.priority < priority) this.cut(this.current);
      }
      const at = this.queue.findIndex((q) => q.priority < priority);
      this.queue.splice(at < 0 ? this.queue.length : at, 0, item);
      if (this.queue.length > MAX_QUEUE) this.finish(this.queue.pop()!, 'dropped');
      if (this.queue[0] === item) void this.fetchAll(item); // start early; it may be next
      void this.run();
    });
  }

  /** Several lines in order. A cut or cleared line ends the sequence, so skipping a briefing works. */
  async speakAll(lines: readonly DialogueLine[], opts: SpeakOptions = {}): Promise<SpeakOutcome[]> {
    const out: SpeakOutcome[] = [];
    let ahead = {};
    for (let i = 0; i < lines.length; i++) {
      const said = this.speak(lines[i], opts);
      this.release(ahead); // the line itself wants it now
      ahead = {};
      if (lines[i + 1]) void this.fetch(lines[i + 1], ahead);
      out.push(await said);
      if (out[i] === 'cut' || out[i] === 'dropped') break;
    }
    this.release(ahead);
    return out;
  }

  /**
   * Fetch speech for lines that will be needed, one at a time (the TTS is single-stream). Returns how many are ready.
   * Lines being shown overtake these in the server's queue, unless `urgent` says somebody waits for them.
   */
  async prewarm(lines: readonly DialogueLine[], opts: { onProgress?: (done: number, total: number) => void; signal?: AbortSignal; urgent?: boolean } = {}): Promise<number> {
    let ready = 0;
    let missed = 0;
    const user = {};
    const leave = (): void => this.release(user);
    opts.signal?.addEventListener('abort', leave);
    for (let i = 0; i < lines.length; i++) {
      if (opts.signal?.aborted || this.disposed || missed >= 3) break; // the service is gone: do not hold up loading
      if (await this.fetch(lines[i], user, !opts.urgent)) {
        ready++;
        missed = 0;
      } else missed++;
      opts.onProgress?.(i + 1, lines.length);
    }
    opts.signal?.removeEventListener('abort', leave);
    leave();
    return ready;
  }

  /** Skip the line being spoken. */
  skip(): void {
    if (this.current) this.cut(this.current);
  }

  /** Silence now: cut the current line and forget the queue. */
  clear(): void {
    this.drop(() => true);
    this.skip();
  }

  dispose(): void {
    this.disposed = true;
    this.clear();
    for (const e of this.cache.values()) if (e.waiting) e.abort.abort();
    this.cache.clear();
    this.cached = 0;
  }

  // ------------------------------------------------------------------------------ internals

  private drop(which: (q: Item) => boolean): void {
    const gone = this.queue.filter(which);
    this.queue = this.queue.filter((q) => !which(q));
    for (const q of gone) this.finish(q, 'dropped');
  }

  /** The line is over: speech still on its way for it is not needed any more. */
  private finish(item: Item, outcome: SpeakOutcome): void {
    this.release(item);
    item.resolve(outcome);
  }

  private release(user: object): void {
    for (const [key, e] of [...this.cache]) {
      if (!e.users.delete(user) || e.users.size || !e.waiting) continue;
      e.abort.abort();
      this.cache.delete(key);
    }
  }

  private cut(item: Item): void {
    item.cut = true;
    item.stop?.();
  }

  private async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      for (let item = this.take(); item; item = this.take()) {
        if (Date.now() > item.expires) {
          this.finish(item, 'dropped');
          continue;
        }
        this.current = item;
        let outcome: SpeakOutcome | 'held';
        try {
          outcome = await this.perform(item);
        } catch {
          outcome = 'subtitled'; // a subscriber or the audio layer threw: carry on with the next line
        }
        this.current = null;
        if (outcome === 'held') {
          const { priority } = item;
          const at = this.queue.findIndex((q) => q.priority <= priority);
          this.queue.splice(at < 0 ? this.queue.length : at, 0, item);
          continue;
        }
        this.finish(item, outcome);
        if (this.queue.length && !item.cut) await sleep(this.opts.gapMs ?? 250);
      }
    } finally {
      this.running = false;
      this.current = null;
    }
  }

  /** The next line that may start now. */
  private take(): Item | undefined {
    return this.queue.length && this.queue[0].priority >= this.floor ? this.queue.shift() : undefined;
  }

  private async perform(item: Item): Promise<SpeakOutcome | 'held'> {
    const { line } = item;
    const stopped = new Promise<void>((r) => { item.stop = r; });
    const wait = this.opts.ttsWaitMs ?? 5000;
    const first = this.fetchAll(item);
    if (this.queue[0]) void first.then(() => this.queue[0] && this.fetchAll(this.queue[0]));
    const data = await Promise.race([first, sleep(wait).then(() => null), stopped.then(() => null)]);
    if (item.cut) return 'dropped';
    if (item.priority < this.floor) return 'held';
    const audio = this.opts.audio;
    if (!data || !audio || !this.voices) {
      const ms = subtitleMs(line.text);
      return this.show(item, false, ms, Promise.race([sleep(ms), stopped]));
    }
    const ms = wavMs(data) ?? subtitleMs(line.text);
    const shown = item.parts.length > 1 ? Math.max(ms, subtitleMs(line.text)) : ms;
    item.audible = true;
    return this.show(item, true, shown, this.playParts(item, data, audio));
  }

  private async playParts(item: Item, first: ArrayBuffer, audio: Pick<AudioApi, 'voice'>): Promise<void> {
    const { parts, line } = item;
    let data: ArrayBuffer | null = first;
    let ended: (() => void) | undefined;
    for (let i = 0; data && !item.cut; i++) {
      const ms = wavMs(data) ?? subtitleMs(parts[i].text);
      // One transmission: the radio opens before the first sentence and closes after the last.
      const how: { interrupt: boolean; joined: boolean; more: boolean } = { interrupt: i === 0, joined: i > 0, more: i + 1 < parts.length };
      // The audio layer decodes in place, which empties the buffer: hand it a copy.
      const playback = audio.voice.play(data.slice(0), line.speaker, how);
      item.stop = () => { playback.stop(); ended?.(); };
      // A suspended AudioContext never finishes a line; the queue must not hang on it.
      await Promise.race([playback.done, sleep(ms + 4000).then(() => playback.stop())]);
      if (i + 1 >= parts.length || item.cut) return;
      const cut = new Promise<null>((r) => { ended = () => r(null); });
      const started = Date.now();
      data = await Promise.race([this.fetch(parts[i + 1], item), sleep(NEXT_PART_MS).then(() => null), cut]);
      // The rest stays unspoken: leave the words up long enough to be read.
      if (!data && !item.cut) await Promise.race([sleep(Math.max(0, subtitleMs(parts.slice(i + 1).map((p) => p.text).join(' ')) - (Date.now() - started))), cut]);
    }
  }

  private async show(item: Item, voiced: boolean, durationMs: number, end: Promise<void>): Promise<SpeakOutcome> {
    const { line, id } = item;
    this.opts.onSubtitle?.({ id, speaker: line.speaker, text: line.text, ...(line.cue ? { cue: line.cue } : {}), voiced, durationMs });
    try {
      await end;
    } catch {
      // playback failed; the subtitle was still shown
    } finally {
      this.opts.onSubtitleEnd?.(id);
    }
    return item.cut ? 'cut' : voiced ? 'voiced' : 'subtitled';
  }

  /** Ask for everything a line needs, in order; resolves with the first part. */
  private fetchAll(item: Item): Promise<ArrayBuffer | null> {
    const [first] = item.parts.map((p) => this.fetch(p, item));
    return first;
  }

  /** Speech for a line, from memory if possible. Null without TTS. */
  private fetch(line: DialogueLine, user: object, background = false): Promise<ArrayBuffer | null> {
    if (!this.voices || !this.opts.audio) return Promise.resolve(null);
    const key = `${line.speaker}|${line.cue ?? ''}|${line.text}`;
    const hit = this.cache.get(key);
    // Wanted now but still under way as a warm-up: ask again. The server moves the synthesis up and shares it.
    if (hit && (background || hit.waiting !== 'background')) {
      this.cache.delete(key); // move to the back: least recently used goes first
      this.cache.set(key, hit);
      hit.users.add(user);
      return hit.data;
    }
    const abort = new AbortController();
    const entry: CacheEntry = {
      data: this.synthesize(line, background, abort.signal), bytes: 0, waiting: background ? 'background' : 'urgent', users: new Set([user]), abort,
    };
    this.cache.set(key, entry);
    void entry.data.then((d) => {
      entry.waiting = null;
      if (this.cache.get(key) !== entry) return;
      if (!d) return void this.cache.delete(key); // try again next time
      entry.bytes = d.byteLength;
      this.cached += d.byteLength;
      for (const [k, e] of this.cache) {
        if (this.cached <= (this.opts.cacheBytes ?? 96 * 1024 * 1024) || k === key) break;
        this.cached -= e.bytes;
        this.cache.delete(k);
      }
    });
    return entry.data;
  }

  private async synthesize(line: DialogueLine, background: boolean, signal: AbortSignal): Promise<ArrayBuffer | null> {
    const kind = background ? 'background' : 'urgent';
    const slot = this.slots[kind];
    if (slot.busy < MAX_FETCHES[kind]) slot.busy++;
    else await new Promise<void>((go) => slot.queue.push(go)); // whoever is done hands the place over
    try {
      const { client } = this.opts;
      if (signal.aborted || !(await client.status()).tts || signal.aborted) return null;
      const req: SpeechRequest = { text: line.text, speaker: line.speaker, ...(line.cue ? { cue: line.cue } : {}), ...(background ? { background } : {}), signal };
      const gone = new Promise<null>((r) => signal.addEventListener('abort', () => r(null)));
      const data = await Promise.race([client.tts(req), gone]);
      return data && data.byteLength > 44 ? data : null;
    } catch {
      return null;
    } finally {
      const next = slot.queue.shift();
      if (next) next();
      else slot.busy--;
    }
  }
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
