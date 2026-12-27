/**
 * VoiceDirector: one mouth for the whole cast. Queues lines by priority, fetches speech ahead of time,
 * plays it through AudioApi.voice and reports subtitles. Without TTS the same queue runs on timed
 * subtitles, so callers never need to know which mode they are in.
 *
 * The second half of the file is the browser's own speech, for players who chose that: `builtinSpeech` (the mouth),
 * `builtinEar` (push-to-talk) and `withBuiltinSpeech`, which makes both look like any other service to the rest of the game.
 */
import type { AiClient, ServiceStatus } from '../core/ai';
import type { AudioApi } from '../core/engine';
import type { DialogueLine, Speaker } from '../core/types';
import type { BuiltinVoiceInfo } from '../core/ui';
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
  /**
   * How long this line waits for its speech once it is its turn, before it goes out as a subtitle. Default: the director's
   * `ttsWaitMs`. A line that has to be heard (an answer, a council that the battle stands still for) gives a longer time.
   */
  ttsWaitMs?: number;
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
  /** SpeakOptions.ttsWaitMs. */
  wait?: number;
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
  /** The player chose the browser's own voices: nothing is fetched, the browser speaks the text itself. */
  private builtin = false;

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
      const item: Item = { id: this.nextId++, line, parts, priority, expires: Date.now() + (opts.maxWaitMs ?? Infinity), resolve, ...(opts.ttsWaitMs !== undefined ? { wait: opts.ttsWaitMs } : {}) };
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
    const wait = item.wait ?? this.opts.ttsWaitMs ?? 5000;
    const first = this.fetchAll(item);
    if (this.queue[0]) void first.then(() => this.queue[0] && this.fetchAll(this.queue[0]));
    const data = await Promise.race([first, sleep(wait).then(() => null), stopped.then(() => null)]);
    if (item.cut) return 'dropped';
    if (item.priority < this.floor) return 'held';
    const audio = this.opts.audio;
    if (!data && audio && this.voices && this.builtin) {
      const said = await this.sayBuiltin(item, stopped);
      if (said) return said;
    }
    if (!data || !audio || !this.voices) {
      const ms = subtitleMs(line.text);
      return this.show(item, false, ms, Promise.race([sleep(ms), stopped]));
    }
    const ms = wavMs(data) ?? subtitleMs(line.text);
    const shown = item.parts.length > 1 ? Math.max(ms, subtitleMs(line.text)) : ms;
    item.audible = true;
    return this.show(item, true, shown, this.playParts(item, data, audio));
  }

  /** Null when the browser does not speak: the line goes out as a subtitle. */
  private async sayBuiltin(item: Item, stopped: Promise<void>): Promise<SpeakOutcome | 'held' | null> {
    const { line } = item;
    const said = builtinSpeech.say(line.text, line.speaker);
    const started = await Promise.race([said.started, stopped.then(() => false)]);
    if (item.cut || item.priority < this.floor) {
      said.stop();
      return item.cut ? 'dropped' : 'held';
    }
    if (!started) return null;
    item.stop = said.stop;
    item.audible = true;
    return this.show(item, true, spokenMs(line.text), said.done);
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
      data = await Promise.race([this.fetch(parts[i + 1], item), sleep(Math.max(NEXT_PART_MS, item.wait ?? 0)).then(() => null), cut]);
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
    const key = `${generation}|${line.speaker}|${line.cue ?? ''}|${line.text}`;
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
      if (signal.aborted) return null;
      const status = await client.status();
      this.builtin = status.services?.tts.where === 'browser';
      if (!status.tts || this.builtin || signal.aborted) return null;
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

/** Part of every cache key, so that lines spoken by the voices chosen before are not heard again. */
let generation = 0;
/** The player chose other voices. */
export function voicesChanged(): void {
  generation++;
}

// ------------------------------------------------------------------------------------ the browser's own voices


/** What to look for in the voices of Windows, macOS, Chrome and Edge, best first, and how to bend a voice towards the character. */
const CHARACTER: Record<Speaker, { names: RegExp[]; pitch: number; rate: number }> = {
  vesta: { names: [/sonia|libby|hazel|serena|kate|martha/i, /uk english female/i, /samantha|jenny|aria|zira/i, /(?<!\w)female/i], pitch: 1, rate: 1 },
  cantor: { names: [/ryan|thomas|daniel|george|arthur/i, /uk english male/i, /(?<!\w)male/i], pitch: 0.7, rate: 0.85 },
  rook: { names: [/\bguy\b|christopher|davis|\bmark\b|david|\balex\b|aaron|\btom\b/i, /us english/i, /(?<!\w)male/i], pitch: 0.85, rate: 1.03 },
  atlas: { names: [/natasha|clara|karen|moira|fiona|tessa|susan|catherine/i, /(?<!\w)female/i], pitch: 1.12, rate: 0.97 },
  system: { names: [/michelle|emma|allison|victoria|zira|samantha/i, /us english/i], pitch: 1, rate: 1.1 },
};
/** A long text in one piece is cut off by some of Chrome's voices after about fifteen seconds. */
const MAX_UTTERANCE = 200;
const VOICES_WAIT_MS = 1500;
const START_WAIT_MS = 3000;

/** How long a voice needs for a text, roughly. */
export const spokenMs = (text: string): number => Math.round(600 + wordCount(text) * 390);

/** A voice for each character out of what the browser has. Better the same local voice twice, at another pitch, than one that sends the text away. */
export function castBuiltin(voices: readonly BuiltinVoiceInfo[]): Record<Speaker, string> {
  const out: Record<Speaker, string> = { vesta: '', rook: '', atlas: '', cantor: '', system: '' };
  const used = new Set<string>();
  const local = voices.filter((v) => !v.online);
  const ranked = [...local, ...voices.filter((v) => v.online)];
  for (const who of Object.keys(CHARACTER) as Speaker[]) {
    const free = ranked.filter((v) => !used.has(v.id));
    const byName = (list: readonly BuiltinVoiceInfo[]): BuiltinVoiceInfo | undefined => CHARACTER[who].names.map((re) => list.find((v) => re.test(v.label))).find((v) => v);
    const near = free.filter((v) => !v.online);
    const pick = byName(near) ?? near[0] ?? byName(local) ?? local[0] ?? byName(free) ?? free[0] ?? ranked[0];
    if (!pick) continue;
    out[who] = pick.id;
    used.add(pick.id);
  }
  return out;
}

/** Sentences short enough for every voice. */
export function utterances(text: string): string[] {
  return speechParts(text).flatMap((s) => {
    const out: string[] = [];
    let rest = s;
    while (rest.length > MAX_UTTERANCE) {
      const head = rest.slice(0, MAX_UTTERANCE);
      const at = Math.max(head.lastIndexOf(', '), head.lastIndexOf('; '), head.lastIndexOf(': ')) + 1 || head.lastIndexOf(' ') + 1 || MAX_UTTERANCE;
      out.push(rest.slice(0, at).trim());
      rest = rest.slice(at).trim();
    }
    return rest ? [...out, rest] : out;
  });
}

export interface BuiltinLine {
  /** False when nothing is heard. */
  started: Promise<boolean>;
  done: Promise<void>;
  stop(): void;
}

/**
 * speechSynthesis with one mouth. Its sound cannot be routed anywhere: no radio effect, no measured level. The app lowers music and
 * effects itself while `onTalking` says so, and `level()` makes the portraits move.
 */
class BuiltinSpeech {
  /** Voice ids the player picked. Empty or gone: the default for that character. */
  cast: Partial<Record<Speaker, string>> = {};
  /** 0–1, from the volume sliders. */
  volume = 1;
  onTalking?: (on: boolean) => void;
  /** Why the last line was not heard, as a sentence. */
  problem = '';
  private waited: Promise<void> | null = null;
  private now: BuiltinLine | null = null;
  /** Chrome forgets an utterance that nothing refers to, and then never says that it has ended. */
  private utterance: SpeechSynthesisUtterance | null = null;
  private talking = false;

  private get synth(): SpeechSynthesis | null {
    return typeof speechSynthesis === 'undefined' || typeof SpeechSynthesisUtterance === 'undefined' ? null : speechSynthesis;
  }

  /** The English voices, or all of them when there is no English one. The first call may take a moment. */
  async voices(): Promise<BuiltinVoiceInfo[]> {
    const { synth } = this;
    if (!synth) return [];
    if (!synth.getVoices().length) {
      // Chrome and Safari fill the list after they were asked for it once.
      this.waited ??= (async () => {
        for (const end = Date.now() + VOICES_WAIT_MS; Date.now() < end && !synth.getVoices().length; ) await sleep(60);
      })();
      await this.waited;
    }
    const all = synth.getVoices();
    const english = all.filter((v) => /^en\b/i.test(v.lang));
    return (english.length ? english : all).map((v) => ({
      id: v.voiceURI, label: `${v.name.replace(/^Microsoft /, '').replace(/ - .*$/, '')} (${v.lang.replace('_', '-')})`, online: !v.localService || /\bonline\b/i.test(v.name),
    }));
  }

  /** Which voice each character has. */
  async casting(): Promise<Record<Speaker, string>> {
    const list = await this.voices();
    const cast = castBuiltin(list);
    for (const who of Object.keys(cast) as Speaker[]) {
      const own = this.cast[who];
      if (own && list.some((v) => v.id === own)) cast[who] = own;
    }
    return cast;
  }

  /** 0–1: a made-up level at the pace of syllables, since the real one cannot be measured. */
  level(): number {
    if (!this.talking) return 0;
    const t = performance.now() / 1000;
    return 0.18 + 0.3 * Math.abs(Math.sin(t * 13)) * (0.6 + 0.4 * Math.sin(t * 5.3 + 1));
  }

  stop(): void {
    this.now?.stop();
  }

  say(text: string, speaker: Speaker, voice?: string): BuiltinLine {
    this.now?.stop();
    let begin!: (ok: boolean) => void;
    let end!: () => void;
    let over = false;
    const started = new Promise<boolean>((r) => { begin = r; });
    const done = new Promise<void>((r) => { end = r; });
    const finish = (): void => {
      if (over) return;
      over = true;
      if (this.now === line) {
        this.now = this.utterance = null;
        this.talk(false);
      }
      begin(false);
      end();
    };
    const line: BuiltinLine = {
      started, done,
      stop: () => {
        if (over) return;
        finish();
        this.synth?.cancel();
      },
    };
    this.now = line;
    this.problem = '';
    void (async () => {
      const id = voice || (await this.casting())[speaker];
      for (const part of utterances(text)) {
        if (over) return;
        if (!(await this.utter(part, id, speaker, () => begin(true)))) break;
      }
      finish();
    })().catch(finish);
    return line;
  }

  /** One sentence; false when it was not spoken to the end. */
  private utter(text: string, id: string, speaker: Speaker, onStart: () => void): Promise<boolean> {
    const { synth } = this;
    const voice = synth?.getVoices().find((v) => v.voiceURI === id);
    if (!synth || !voice) {
      this.problem = 'This browser has no voices of its own.';
      return Promise.resolve(false);
    }
    const u = new SpeechSynthesisUtterance(text);
    this.utterance = u;
    const { pitch, rate } = CHARACTER[speaker];
    Object.assign(u, { voice, lang: voice.lang, pitch, rate, volume: Math.min(1, Math.max(0, this.volume)) });
    return new Promise((resolve) => {
      let timer = setTimeout(() => give(false, 'The browser did not start speaking.'), START_WAIT_MS);
      const give = (ok: boolean, problem = ''): void => {
        clearTimeout(timer);
        if (problem) {
          this.problem = problem;
          if (this.utterance === u) synth.cancel();
        }
        resolve(ok);
      };
      u.onstart = () => {
        clearTimeout(timer);
        if (this.utterance === u) this.talk(true);
        onStart();
        // Some voices never report their end.
        timer = setTimeout(() => give(true), spokenMs(text) * 2.5 + 3000);
      };
      u.onend = () => give(true);
      u.onerror = (e) => give(false, SPEECH_ERRORS[e.error] ?? (e.error === 'canceled' || e.error === 'interrupted' ? '' : 'The browser could not speak this line.'));
      synth.speak(u);
    });
  }

  private talk(on: boolean): void {
    if (this.talking === on) return;
    this.talking = on;
    this.onTalking?.(on);
  }
}

const SPEECH_ERRORS: Partial<Record<SpeechSynthesisErrorCode, string>> = {
  'not-allowed': 'The browser only speaks after you have clicked something on the page. Try again.',
  network: 'This voice needs the internet, and the browser could not reach it. Pick one that stays on this computer.',
  'audio-busy': 'The sound output is in use by another program.',
  'audio-hardware': 'The browser found no sound output.',
};

export const builtinSpeech = new BuiltinSpeech();

// ------------------------------------------------------------------------------------ the browser's own ears

/** The parts of the Web Speech API used here; TypeScript does not know the constructor. */
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  processLocally?: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
interface RecognitionClass {
  new (): Recognition;
  available?(o: { langs: string[]; processLocally: boolean }): Promise<string>;
  install?(o: { langs: string[]; processLocally: boolean }): Promise<boolean>;
}

const EAR_ERRORS: Record<string, string> = {
  network: 'The browser could not reach its speech service.',
  'not-allowed': 'The microphone is blocked. Allow it for this page in the browser.',
  'service-not-allowed': 'This browser does not allow speech recognition here.',
  'audio-capture': 'No microphone found.',
  'language-not-supported': 'This browser does not understand English speech.',
};
const EAR_WAIT_MS = 6000;

const recognitionClass = (): RecognitionClass | null => {
  const g = globalThis as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass };
  return g.SpeechRecognition ?? g.webkitSpeechRecognition ?? null;
};

/** SpeechRecognition for push-to-talk. It has its own microphone and listens while the key is held; it cannot be given a recording. */
class BuiltinEar {
  /** Why nothing was understood, as a sentence. */
  problem = '';
  private now: { rec: Recognition; text: string; error: string; released: boolean; over: Promise<void> } | null = null;
  /** The browser has what it needs to understand speech without its servers. */
  private local: Promise<boolean> | null = null;

  get available(): boolean {
    return recognitionClass() !== null;
  }
  get listening(): boolean {
    return this.now !== null;
  }
  private get lang(): string {
    return typeof navigator !== 'undefined' && /^en\b/i.test(navigator.language) ? navigator.language : 'en-US';
  }

  /** Does what is said stay on this computer? Asked of the browser once, except Firefox, which knows no other way. */
  staysHere(): Promise<boolean> {
    const SR = recognitionClass();
    if (typeof navigator !== 'undefined' && /Firefox\//.test(navigator.userAgent)) return Promise.resolve(true);
    this.local ??= (async () => {
      try {
        return (await SR?.available?.({ langs: [this.lang], processLocally: true })) === 'available';
      } catch {
        return false;
      }
    })();
    return this.local;
  }

  /** The key goes down. */
  start(): void {
    this.cancel();
    const SR = recognitionClass();
    if (!SR) return;
    this.problem = '';
    const rec = new SR();
    let end!: () => void;
    const now = { rec, text: '', error: '', released: false, over: new Promise<void>((r) => { end = r; }) };
    this.now = now;
    rec.lang = this.lang;
    rec.continuous = true; // a pause in the sentence is not its end: the key says when
    rec.interimResults = true;
    rec.onresult = (e) => { now.text = Array.from(e.results, (r) => r[0]?.transcript.trim() ?? '').filter(Boolean).join(' '); };
    rec.onerror = (e) => { now.error = e.error; };
    rec.onend = () => end();
    void this.staysHere().then((here) => {
      if (this.now !== now || now.released) return end();
      try {
        if (here && 'processLocally' in rec) rec.processLocally = true;
        rec.start();
      } catch {
        now.error = 'service-not-allowed';
        end();
      }
    });
  }

  /** The key goes up. What was said is there for finish(). */
  release(): void {
    if (!this.now || this.now.released) return;
    this.now.released = true;
    try { this.now.rec.stop(); } catch { /* it never started */ }
  }

  /** What was said. An empty text when there were no words, null when it did not work (see `problem`). */
  async finish(): Promise<string | null> {
    const { now } = this;
    if (!now) return null;
    this.release();
    await Promise.race([now.over, sleep(EAR_WAIT_MS)]);
    if (this.now === now) this.now = null;
    if (now.text) return now.text;
    if (!now.error || now.error === 'no-speech' || now.error === 'aborted') return '';
    this.problem = EAR_ERRORS[now.error] ?? 'The browser could not understand speech just now.';
    return null;
  }

  cancel(): void {
    const { now } = this;
    this.now = null;
    try { now?.rec.abort(); } catch { /* it never started */ }
  }
}

export const builtinEar = new BuiltinEar();

/**
 * The client as the game uses it. `tts` and `stt` of its status are also true when the browser does that job and can: nobody else has
 * to know who speaks and who listens. The app calls `builtinEar.start()` and `release()` with the talk key; the recording that push-to-talk
 * hands over afterwards is then answered with what the browser understood meanwhile.
 */
export function withBuiltinSpeech<T extends AiClient>(client: T): T {
  const settle = (s: ServiceStatus, ok: boolean, problem: string): ServiceStatus => (ok ? { ...s, state: 'ready' } : { ...s, state: 'down', problem });
  return {
    ...client,
    async status(refresh) {
      const s = await client.status(refresh);
      if (!s.services) return s;
      const { tts, stt } = s.services;
      const out = { ...s, services: { ...s.services } };
      if (tts.where === 'browser') {
        out.tts = (await builtinSpeech.voices()).length > 0;
        out.services.tts = settle(tts, out.tts, 'This browser has no voices of its own.');
      }
      if (stt.where === 'browser') {
        out.stt = builtinEar.available;
        out.services.stt = settle(stt, out.stt, 'This browser cannot understand speech by itself.');
      }
      return out;
    },
    stt: (audio) => (builtinEar.listening ? builtinEar.finish() : client.stt(audio)),
  };
}
