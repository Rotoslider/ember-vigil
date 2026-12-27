/**
 * Voice lines: decode → pre-process (trim/normalise; Cantor layering) → per-speaker FX chain → voice bus.
 * Queue / interrupt semantics, ducking of music + sfx, and a smoothed level for portraits.
 */
import { crewMember } from '../core/crew';
import type { VoicePlayback } from '../core/engine';
import type { Speaker } from '../core/types';
import type { Mixer } from './mixer';
import { prepareVoice } from './voicedsp';

export interface VoiceOutputs { dry: AudioNode; room: AudioNode; cathedral: AudioNode }

function shaper(ctx: BaseAudioContext, fn: (x: number) => number): WaveShaperNode {
  const n = 2049;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  for (let i = 0; i < n; i++) curve[i] = fn((i / (n - 1)) * 2 - 1);
  const w = ctx.createWaveShaper();
  w.curve = curve;
  w.oversample = '2x';
  return w;
}
const drive = (d: number) => (x: number): number => Math.tanh(x * d) / Math.tanh(d);

function biquad(ctx: BaseAudioContext, type: BiquadFilterType, freq: number, q = 0.707, gainDb = 0): BiquadFilterNode {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  f.gain.value = gainDb;
  return f;
}
function comp(ctx: BaseAudioContext, threshold: number, ratio: number): AudioNode {
  const c = ctx.createDynamicsCompressor();
  c.threshold.value = threshold;
  c.knee.value = 8;
  c.ratio.value = ratio;
  c.attack.value = 0.006;
  c.release.value = 0.16;
  // undo Chrome's automatic make-up gain so chains stay level-matched
  const trim = ctx.createGain();
  trim.gain.value = Math.pow(10, (0.6 * threshold * (1 - 1 / ratio)) / 20);
  c.connect(trim);
  return Object.assign(trim, { __head: c });
}
function gain(ctx: BaseAudioContext, v: number): GainNode {
  const g = ctx.createGain();
  g.gain.value = v;
  return g;
}

/** Connect nodes in series; returns [first, last]. Handles `comp()`'s two-node unit. */
function series(nodes: AudioNode[]): [AudioNode, AudioNode] {
  const head = (n: AudioNode): AudioNode => (n as AudioNode & { __head?: AudioNode }).__head ?? n;
  for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(head(nodes[i + 1]));
  return [head(nodes[0]), nodes[nodes.length - 1]];
}

/**
 * How a member of the player's own crew is heard, by the trim that the crew file gives her (`volume`, decibels): her level,
 * and how far the battle steps back while she speaks. A voice that the player turned up is one that the battle covered, so
 * the music and the effects are pushed down a little further for it as well: a third of the way to the deepest duck for
 * every 2 dB. A voice that was turned down, or left alone, gets the duck that every voice gets.
 */
export function crewLevel(speaker: Speaker): { trimDb: number; duck: number } {
  const trimDb = crewMember(speaker)?.volume ?? 0;
  return { trimDb, duck: 1 + Math.min(DEEPEST_DUCK - 1, Math.max(0, trimDb) / 12) };
}
/** The mixer takes a duck up to this (mixer.ts); 1 is what a voice line gets. */
export const DEEPEST_DUCK = 1.5;

/**
 * Build one speaker's chain. Comms voices (vesta / rook / atlas) are clean and intimate with slightly
 * different band-shaping and grit; `system` is a narrow PA voice; `cantor` gets throat formants and the cathedral.
 */
export function buildVoiceChain(ctx: BaseAudioContext, speaker: Speaker, out: VoiceOutputs, trimDb = 0): { input: AudioNode; stop(): void } {
  const stops: (() => void)[] = [];
  let first: AudioNode, last: AudioNode;
  // levels are matched on real TTS output: every speaker lands at −16…−18 dBFS loudness (offline.ts renderVoiceOffline)
  let room = 0, cathedral = 0, level = 1.75;
  switch (speaker) {
    case 'vesta':
      [first, last] = series([
        biquad(ctx, 'highpass', 110), biquad(ctx, 'peaking', 2800, 0.9, 3), biquad(ctx, 'highshelf', 9000, 0.7, -4),
        shaper(ctx, drive(1.4)), comp(ctx, -20, 3),
      ]);
      room = 0.1;
      break;
    case 'rook':
      [first, last] = series([
        biquad(ctx, 'highpass', 150), biquad(ctx, 'peaking', 320, 1, 2.5), biquad(ctx, 'lowpass', 6000, 0.7),
        shaper(ctx, drive(3)), biquad(ctx, 'peaking', 1800, 1, 3), comp(ctx, -20, 3.5),
      ]);
      room = 0.07;
      level = 1.3;
      break;
    case 'atlas': {
      const [a, b] = series([biquad(ctx, 'highpass', 90), biquad(ctx, 'highshelf', 7000, 0.7, 3), shaper(ctx, drive(1.2))]);
      // synthetic shimmer: a quiet, slowly modulated short delay doubling the voice
      const dl = ctx.createDelay(0.05);
      dl.delayTime.value = 0.017;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.31;
      const depth = gain(ctx, 0.0022);
      lfo.connect(depth).connect(dl.delayTime);
      lfo.start();
      stops.push(() => lfo.stop());
      const sum = comp(ctx, -20, 3);
      const head = (sum as AudioNode & { __head?: AudioNode }).__head ?? sum;
      b.connect(head);
      b.connect(dl).connect(gain(ctx, 0.22)).connect(head);
      first = a;
      last = sum;
      room = 0.05;
      cathedral = 0.035;
      break;
    }
    case 'cantor':
      [first, last] = series([
        biquad(ctx, 'highpass', 70), biquad(ctx, 'peaking', 480, 2.5, 4), biquad(ctx, 'peaking', 1450, 3, 3),
        biquad(ctx, 'peaking', 2600, 3, 3), biquad(ctx, 'highshelf', 6000, 0.7, -3), comp(ctx, -22, 4),
      ]);
      cathedral = 0.4;
      level = 2.3;
      break;
    default: {
      // 'system': narrow-band public-address voice with a touch of quantisation
      const steps = 48;
      [first, last] = series([
        biquad(ctx, 'highpass', 400), biquad(ctx, 'lowpass', 3400), shaper(ctx, (x) => Math.round(Math.tanh(x * 2) * steps) / steps),
        biquad(ctx, 'lowpass', 5000), comp(ctx, -18, 3),
      ]);
      room = 0.12;
      level = 1.5;
    }
  }
  // The trim sits after the chain's own compressor and before the sends, so that level, room and cathedral move together.
  const post = gain(ctx, level * 10 ** (trimDb / 20));
  last.connect(post);
  post.connect(out.dry);
  if (room > 0) post.connect(gain(ctx, room)).connect(out.room);
  if (cathedral > 0) {
    const pre = ctx.createDelay(0.2);
    pre.delayTime.value = 0.05;
    post.connect(pre).connect(gain(ctx, cathedral)).connect(out.cathedral);
  }
  return {
    input: first,
    stop() {
      for (const s of stops) s();
      post.disconnect();
    },
  };
}

function toMono(decoded: AudioBuffer): Float32Array {
  const n = decoded.length;
  const mono = new Float32Array(n);
  for (let c = 0; c < decoded.numberOfChannels; c++) {
    const d = decoded.getChannelData(c);
    for (let i = 0; i < n; i++) mono[i] += d[i] / decoded.numberOfChannels;
  }
  return mono;
}
function toBuffer(ctx: BaseAudioContext, chans: readonly Float32Array[], sampleRate: number): AudioBuffer {
  const buf = ctx.createBuffer(chans.length, chans[0].length, sampleRate);
  chans.forEach((c, i) => buf.copyToChannel(c as Float32Array<ArrayBuffer>, i));
  return buf;
}

/** Decoded TTS → ready-to-play buffer: mono-summed, trimmed, level-matched; the Cantor gets its extra voices. */
export function prepareVoiceBuffer(ctx: BaseAudioContext, decoded: AudioBuffer, speaker: Speaker): AudioBuffer {
  return toBuffer(ctx, prepareVoice(toMono(decoded), decoded.sampleRate, speaker), decoded.sampleRate);
}

/** prepareVoice() somewhere else than on this thread; null when that is not possible. */
export type OffThread = (mono: Float32Array, sampleRate: number, speaker: Speaker) => Promise<Float32Array[] | null>;

interface Line {
  speaker: Speaker;
  buffer: Promise<AudioBuffer | null>;
  resolve: () => void;
  finished: boolean;
  /** Goes on from the line before (no opening blip), or has another piece coming (no closing one). */
  joined: boolean;
  more: boolean;
  src: AudioBufferSourceNode | null;
  chain: { input: AudioNode; stop(): void } | null;
  fade: GainNode | null;
}

export class VoiceManager {
  private readonly ctx: BaseAudioContext;
  private readonly tap: GainNode;
  private readonly analyser: AnalyserNode;
  private readonly scratch: Float32Array<ArrayBuffer>;
  private readonly queue: Line[] = [];
  private now: Line | null = null;
  private smoothed = 0;
  private lastLevelT = 0;
  private duckTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly mixer: Mixer, private readonly blip: (id: 'comms_open' | 'comms_close') => void, private readonly offThread?: OffThread) {
    this.ctx = mixer.ctx;
    this.tap = this.ctx.createGain();
    this.tap.connect(mixer.voiceIn);
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.tap.connect(this.analyser);
    this.scratch = new Float32Array(new ArrayBuffer(this.analyser.fftSize * 4));
  }

  /** `joined` / `more`: pieces of one transmission, played without radio blips in between. */
  play(data: ArrayBuffer, speaker: Speaker, opts?: { interrupt?: boolean; joined?: boolean; more?: boolean }): VoicePlayback {
    let resolve!: () => void;
    const done = new Promise<void>((r) => (resolve = r));
    const buffer = this.ctx
      .decodeAudioData(data.slice(0))
      .then(async (d) => {
        // the Cantor's layers take 0.1 s, usually in the middle of a wave
        const chans = await this.offThread?.(toMono(d), d.sampleRate, speaker);
        return chans ? toBuffer(this.ctx, chans, d.sampleRate) : prepareVoiceBuffer(this.ctx, d, speaker);
      })
      .catch((e: unknown) => {
        console.warn('[audio] could not decode voice line', e);
        return null;
      });
    const line: Line = { speaker, buffer, resolve, finished: false, joined: opts?.joined === true, more: opts?.more === true, src: null, chain: null, fade: null };
    if (opts?.interrupt) this.stopAll();
    this.queue.push(line);
    if (!this.now) void this.next();
    return { done, stop: () => this.finish(line, true) };
  }

  private async next(): Promise<void> {
    const line = this.queue.shift();
    if (!line) {
      this.now = null;
      // release the duck a moment after the last line
      this.duckTimer = setTimeout(() => this.mixer.setDuck(0), 180);
      return;
    }
    this.now = line;
    if (this.duckTimer) clearTimeout(this.duckTimer);
    this.duckTimer = null;
    const buf = await line.buffer;
    if (line.finished) return; // stopped while decoding (finish() already advanced the queue)
    if (!buf) {
      this.finish(line, false);
      return;
    }
    const ctx = this.ctx;
    const { trimDb, duck } = crewLevel(line.speaker);
    this.mixer.setDuck(duck);
    const comms = line.speaker !== 'cantor';
    const opens = comms && !line.joined;
    if (opens) this.blip('comms_open');
    const fade = ctx.createGain();
    fade.connect(this.tap);
    const chain = buildVoiceChain(ctx, line.speaker, { dry: fade, room: this.mixer.voiceRoom, cathedral: this.mixer.voiceCathedral }, trimDb);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(chain.input);
    line.src = src;
    line.chain = chain;
    line.fade = fade;
    src.onended = () => {
      if (comms && !line.more && !line.finished) this.blip('comms_close');
      this.finish(line, false);
    };
    src.start(ctx.currentTime + (opens ? 0.09 : 0.02));
  }

  private finish(line: Line, cut: boolean): void {
    if (line.finished) return;
    line.finished = true;
    const qi = this.queue.indexOf(line);
    if (qi >= 0) this.queue.splice(qi, 1);
    const { src, chain, fade } = line;
    if (src && fade) {
      const t = this.ctx.currentTime;
      if (cut) {
        fade.gain.setTargetAtTime(0, t, 0.015);
        try {
          src.stop(t + 0.08);
        } catch {
          /* not started */
        }
      }
      src.onended = null;
      // let reverb sends ring out, then drop the chain
      setTimeout(() => {
        chain?.stop();
        fade.disconnect();
        src.disconnect();
      }, cut ? 200 : 60);
    }
    line.resolve();
    if (this.now === line) {
      this.now = null;
      void this.next();
    }
  }

  level(): number {
    const t = this.ctx.currentTime;
    const dt = Math.min(0.25, Math.max(0, t - this.lastLevelT));
    this.lastLevelT = t;
    let target = 0;
    if (this.now?.src) {
      this.analyser.getFloatTimeDomainData(this.scratch);
      let sq = 0;
      for (let i = 0; i < this.scratch.length; i++) sq += this.scratch[i] * this.scratch[i];
      target = Math.min(1, Math.sqrt(sq / this.scratch.length) * 5.5);
    }
    const k = target > this.smoothed ? 38 : 9; // fast attack, gentle release
    this.smoothed += (target - this.smoothed) * (1 - Math.exp(-k * dt));
    return this.smoothed < 0.002 ? 0 : this.smoothed;
  }

  current(): Speaker | null {
    return this.now && !this.now.finished ? this.now.speaker : null;
  }

  stopAll(): void {
    const pending = this.queue.splice(0);
    for (const l of pending) {
      l.finished = true;
      l.resolve();
    }
    const cur = this.now;
    if (cur) {
      this.now = null;
      this.finish(cur, true);
    }
    this.mixer.setDuck(0);
  }

  dispose(): void {
    this.stopAll();
    if (this.duckTimer) clearTimeout(this.duckTimer);
    this.tap.disconnect();
  }
}
