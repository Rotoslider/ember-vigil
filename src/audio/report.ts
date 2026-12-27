/**
 * Measurement harness behind `tools/audio-report.mjs` (docs/AUDIO_REPORT.md): replays sounds and logged battles
 * through the real mixer, SFX player, music engine and voice chains in an OfflineAudioContext and measures the
 * master output. Dev only: imported by src/dev/audio.ts, never by the game.
 */
import type { MusicState, SfxLoopHandle } from '../core/engine';
import type { Speaker, Vec3 } from '../core/types';
import { measureLoudness, spectrogram as spectrogramOf, spectrumStats, toDb, truePeak, type Loudness, type SpectrumStats } from './analysis';
import { SoundBank } from './bank';
import { type Mixer, createMixer } from './mixer';
import { MusicEngine } from './music/engine';
import { SfxPlayer } from './player';
import { SFX_DEFS, SFX_IDS } from './sfx/index';
import { buildVoiceChain, prepareVoiceBuffer } from './voicefx';

const SR = 48000;
const Q = 128 / SR;
/** The game's default Settings volumes. */
const VOLUMES = { master: 0.8, sfx: 0.8, music: 0.55, voice: 1 };

/** One logged call into the audio module (times in seconds from the start of the capture). */
export type LogEvent =
  | { t: number; k: 'sfx'; id: string; pos?: Vec3; gain?: number; pitch?: number; /** A cue. */ until?: number }
  | { t: number; k: 'loop'; h: number; id: string; pos?: Vec3; gain?: number; pitch?: number }
  | { t: number; k: 'set'; h: number; pos?: Vec3; gain?: number; pitch?: number }
  | { t: number; k: 'stop'; h: number; fade?: number }
  | { t: number; k: 'cam'; pos: Vec3; fwd: Vec3; up: Vec3 }
  | { t: number; k: 'state'; v: MusicState }
  | { t: number; k: 'biome'; v: string }
  | { t: number; k: 'mix'; intensity: number; threat: number }
  | { t: number; k: 'speed'; v: number; /** Stood still by a module, not paused by the player (AudioApi.setGameSpeed). */ standStill?: boolean };
export interface BattleLog { name: string; seconds: number; events: LogEvent[]; simEvents: Record<string, number>; info: Record<string, unknown> }

/** Deterministic randomness for the duration of a render (variation picks, jitter). */
async function seeded<T>(fn: () => Promise<T>, seed = 0x2f6e2b1): Promise<T> {
  const real = Math.random;
  let a = seed;
  Math.random = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  try {
    return await fn();
  } finally {
    Math.random = real;
  }
}

let sharedBank: SoundBank | null = null;
/** One bank for every render (AudioBuffers are not tied to a context). */
export function reportBank(): SoundBank {
  if (!sharedBank) {
    sharedBank = new SoundBank(new OfflineAudioContext(2, 1, SR), { worker: false });
    sharedBank.renderSync(Object.keys(SFX_DEFS));
  }
  return sharedBank;
}

/** Same camera as the mission sandbox: pitch 52°, `dist` from the look-at point at the origin. */
export function gameplayCamera(dist = 100): { pos: Vec3; fwd: Vec3; up: Vec3 } {
  const p = (52 * Math.PI) / 180;
  const c = Math.cos(p), s = Math.sin(p);
  return { pos: { x: 0, y: dist * s, z: dist * c }, fwd: { x: 0, y: -s, z: -c }, up: { x: 0, y: c, z: -s } };
}

interface Rig { ctx: OfflineAudioContext; mixer: Mixer; player: SfxPlayer; at(t: number, fn: () => void): void; render(): Promise<Float32Array[]> }

/** Offline context + mixer + player; `at` runs callbacks at a time (block accurate). */
function rig(seconds: number, dist = 100, bank: SoundBank = reportBank()): Rig {
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * SR), SR);
  const mixer = createMixer(ctx);
  mixer.setVolumes(VOLUMES);
  const player = new SfxPlayer(mixer, bank);
  const cam = gameplayCamera(dist);
  player.setListener(cam.pos, cam.fwd, cam.up);
  const slots = new Map<number, (() => void)[]>();
  return {
    ctx, mixer, player,
    at(t, fn) {
      const k = Math.max(1, Math.round(t / Q));
      if (k * Q >= seconds) return;
      const list = slots.get(k);
      if (list) list.push(fn);
      else slots.set(k, [fn]);
    },
    async render() {
      for (const [k, fns] of slots) {
        void ctx.suspend(k * Q).then(() => {
          for (const fn of fns) fn();
          void ctx.resume();
        });
      }
      const b = await ctx.startRendering();
      return [b.getChannelData(0), b.getChannelData(1)];
    },
  };
}

const r1 = (v: number): number => Math.round(v * 10) / 10;
const r3 = (v: number): number => Math.round(v * 1000) / 1000;

function envelope(ch: readonly Float32Array[], hopSec: number): number[] {
  const hop = Math.round(hopSec * SR);
  const out: number[] = [];
  for (let s = 0; s + hop <= ch[0].length; s += hop) {
    let e = 0;
    for (const c of ch) for (let i = s; i < s + hop; i++) e += c[i] * c[i];
    out.push(Math.sqrt(e / hop / ch.length));
  }
  return out;
}

const slice = (ch: readonly Float32Array[], a: number, b: number): Float32Array[] => ch.map((c) => c.subarray(Math.max(0, Math.floor(a * SR)), Math.min(c.length, Math.floor(b * SR))));

// ───────────────────────────────────────────── every sound alone
export interface SfxRow {
  id: string; cat: string; loop: boolean; vars: number;
  /** Loudest variation; spread is max − min over the variations played. */
  loud: number; spread: number; peak: number; truePeak: number;
  duration: number; attack: number; tail: number;
  centroid: number; bands: number[]; harshHz: number; harshShare: number; harshProm: number;
  dc: number; startJump: number; endJump: number; crest: number; flags: string[];
}

export async function measureSfx(id: string): Promise<{ row: SfxRow; channels: Float32Array[] }> {
  return seeded(async () => {
    const d = SFX_DEFS[id];
    const bank = reportBank();
    const dur = bank.pick(id)!.duration;
    const lead = 0.1;
    if (d.loop) {
      const T = Math.max(5, Math.min(12, dur));
      const g = rig(T + 1.5);
      let h: SfxLoopHandle | null = null;
      g.at(lead, () => { h = g.player.loop(id, { pos: d.bus === 'ui' ? undefined : { x: 0, y: 0, z: 0 } }); });
      for (let t = 0.2; t < T; t += 0.1) g.at(t, () => g.player.update());
      g.at(T, () => h?.stop(0.2));
      const ch = await g.render();
      const mid = slice(ch, 0.8, T - 0.1);
      const L = measureLoudness(mid, SR);
      const sp = spectrumStats(mid, SR);
      const env = envelope(mid, 0.05).map((v) => toDb(v));
      const after = toDb(Math.max(...envelope(slice(ch, T + 1, T + 1.5), 0.05)));
      const pk = peakOf(mid);
      const row: SfxRow = {
        id, cat: d.cat, loop: true, vars: d.vars, loud: r1(L.integrated), spread: r1(Math.max(...env) - Math.min(...env)), peak: r1(toDb(pk)), truePeak: r1(toDb(truePeak(mid))),
        duration: r3(dur), attack: 0, tail: 0, centroid: Math.round(sp.centroid), bands: sp.bands.map(r3), harshHz: Math.round(sp.harshHz), harshShare: r3(sp.harshShare), harshProm: r1(sp.harshProminence),
        dc: dcOf(mid), startJump: 0, endJump: 0, crest: r1(toDb(pk) - rmsDb(mid)), flags: [],
      };
      if (after > (d.verb === 'cathedral' ? -42 : -60)) row.flags.push('sounds after stop');
      flag(row);
      return { row, channels: ch };
    }
    const n = Math.min(6, Math.max(2, d.vars));
    const gap = Math.max(1.2, dur * 1.1 + 0.9);
    const g = rig(lead + gap * n);
    for (let i = 0; i < n; i++) g.at(lead + i * gap, () => g.player.play(id, { pos: d.bus === 'ui' ? undefined : { x: 0, y: 0, z: 0 } }));
    const ch = await g.render();
    const loud: number[] = [];
    let best = 0;
    for (let i = 0; i < n; i++) {
      const s = slice(ch, lead + i * gap - 0.05, lead + (i + 1) * gap - 0.05);
      loud.push(measureLoudness(s, SR).momentaryMax);
      if (loud[i] > loud[best]) best = i;
    }
    const seg = slice(ch, lead + best * gap, lead + (best + 1) * gap - 0.05);
    const env = envelope(seg, 0.005);
    const top = Math.max(...env);
    const iTop = env.indexOf(top);
    let last = env.length - 1;
    while (last > 0 && env[last] < top * 0.01) last--;
    const all = slice(ch, lead, lead + n * gap);
    const sp = spectrumStats(all, SR);
    const raw = [bank.pick(id)!, bank.pick(id)!];
    const pk = peakOf(all);
    const row: SfxRow = {
      id, cat: d.cat, loop: false, vars: d.vars, loud: r1(Math.max(...loud)), spread: r1(Math.max(...loud) - Math.min(...loud)), peak: r1(toDb(pk)), truePeak: r1(toDb(truePeak(all))),
      duration: r3(dur), attack: r3(iTop * 0.005), tail: r3((last - iTop) * 0.005), centroid: Math.round(sp.centroid), bands: sp.bands.map(r3),
      harshHz: Math.round(sp.harshHz), harshShare: r3(sp.harshShare), harshProm: r1(sp.harshProminence), dc: dcOf(all),
      startJump: r3(Math.max(...raw.map((b) => edge(b, 0)))), endJump: r3(Math.max(...raw.map((b) => edge(b, 1)))),
      crest: r1(toDb(pk) - rmsDb(slice(seg, 0, 0.4))), flags: [],
    };
    flag(row);
    return { row, channels: ch };
  }, 0x5eed + id.length * 977);
}
/** Step at the very start or end of a buffer relative to its peak (≥ 0.05 would click). */
function edge(b: AudioBuffer, side: 0 | 1): number {
  let e = 0, pk = 1e-9;
  for (let c = 0; c < b.numberOfChannels; c++) {
    const d = b.getChannelData(c);
    e = Math.max(e, Math.abs(d[side ? d.length - 1 : 0]));
    for (let i = 0; i < d.length; i++) pk = Math.max(pk, Math.abs(d[i]));
  }
  return e / pk;
}
function peakOf(ch: readonly Float32Array[]): number {
  let p = 0;
  for (const c of ch) for (let i = 0; i < c.length; i++) p = Math.max(p, Math.abs(c[i]));
  return p;
}
function rmsDb(ch: readonly Float32Array[]): number {
  let e = 0;
  for (const c of ch) for (let i = 0; i < c.length; i++) e += c[i] * c[i];
  return toDb(Math.sqrt(e / (ch.length * ch[0].length)));
}
function dcOf(ch: readonly Float32Array[]): number {
  let m = 0;
  for (const c of ch) {
    let s = 0;
    for (let i = 0; i < c.length; i++) s += c[i];
    m = Math.max(m, Math.abs(s / c.length));
  }
  return Math.round(m * 1e5) / 1e5;
}
function flag(r: SfxRow): void {
  if (r.loud < -50) r.flags.push('silent');
  if (r.truePeak > -1) r.flags.push('over -1 dBTP');
  if (r.bands[3] > 0.5) r.flags.push('mostly above 8 kHz');
  // a single 1/6-octave band that carries a third of the power and towers over its neighbours
  if (r.harshShare > 0.3 && r.harshProm > 12) r.flags.push(`narrow peak ${r.harshHz} Hz`);
  if (r.dc > 0.002) r.flags.push('DC');
  if (r.startJump > 0.05 || r.endJump > 0.05) r.flags.push('click at edge');
}

// ───────────────────────────────────────────── battle replay
export interface ReplayOpts {
  from?: number; to?: number;
  sfx?: boolean; music?: boolean;
  /** Keep only these sound ids. */
  ids?: readonly string[];
  /** Force the duck on during [a, b). */
  duck?: [number, number];
  /** How deep: 1 by default (mixer.setDuck). */
  duckDepth?: number;
  /** Called once the graph exists (voice lines). */
  extra?: (g: Rig) => void;
}
export interface Replay {
  channels: Float32Array[];
  seconds: number;
  /** Compressor / limiter gain reduction every 50 ms, dB (≤ 0). */
  glue: number[]; limiter: number[];
  stats: SfxPlayer['stats'];
  maxVoices: number; maxLoops: number;
  /** Per id: played, and how many started on the same buffer as another copy less than 40 ms earlier. */
  picks: Record<string, { n: number; twins: number }>;
}

export async function replay(log: BattleLog, o: ReplayOpts = {}): Promise<Replay> {
  return seeded(async () => {
    const from = o.from ?? 0, to = Math.min(o.to ?? log.seconds, log.seconds);
    const seconds = to - from;
    const bank = reportBank();
    const picks: Replay['picks'] = {};
    const recent: { b: AudioBuffer; t: number }[] = [];
    let clock = (): number => 0;
    const spy = Object.create(bank) as SoundBank;
    spy.pick = (id: string) => {
      const b = bank.pick(id);
      if (b) {
        const t = clock();
        const p = (picks[id] ??= { n: 0, twins: 0 });
        p.n++;
        while (recent.length && t - recent[0].t > 0.04) recent.shift();
        if (recent.some((r) => r.b === b)) p.twins++;
        recent.push({ b, t });
      }
      return b;
    };
    const g = rig(seconds, 100, spy);
    clock = () => g.ctx.currentTime;
    let music: MusicEngine | null = null;
    if (o.music !== false) music = new MusicEngine(g.ctx, { dry: g.mixer.musicIn, verb: g.mixer.musicVerb }, (id) => bank.pick(id));
    const wanted = o.ids ? new Set(o.ids) : null;
    const live = new Map<number, { id: string; pos?: Vec3; gain?: number; pitch?: number; h?: SfxLoopHandle }>();
    const run = (e: LogEvent, sound: boolean): void => {
      const { player } = g;
      switch (e.k) {
        case 'sfx':
          if (sound && o.sfx !== false && (!wanted || wanted.has(e.id))) {
            if (e.until !== undefined) player.cue(e.id, { ...e, until: e.until });
            else player.play(e.id, e);
          }
          break;
        case 'loop': {
          if (o.sfx === false || (wanted && !wanted.has(e.id))) break;
          const l = { id: e.id, pos: e.pos, gain: e.gain, pitch: e.pitch, h: undefined as SfxLoopHandle | undefined };
          live.set(e.h, l);
          if (sound) l.h = player.loop(e.id, e);
          break;
        }
        case 'set': {
          const l = live.get(e.h);
          if (!l) break;
          if (e.pos) { l.pos = e.pos; l.h?.setPosition(e.pos); }
          if (e.gain !== undefined) { l.gain = e.gain; l.h?.setGain(e.gain); }
          if (e.pitch !== undefined) { l.pitch = e.pitch; l.h?.setPitch(e.pitch); }
          break;
        }
        case 'stop':
          live.get(e.h)?.h?.stop(e.fade);
          live.delete(e.h);
          break;
        case 'cam': player.setListener(e.pos, e.fwd, e.up); break;
        case 'state': music?.setState(e.v); break;
        case 'biome': music?.setBiome(e.v); g.mixer.setEnvReverb(e.v === 'orbital' ? 'room' : 'outdoor'); break;
        case 'mix': music?.setIntensity(e.intensity); music?.setThreat(e.threat); break;
        case 'speed':
          g.mixer.setPaused(e.v <= 0, e.standStill === true);
          player.setGameSpeed(e.v);
          music?.setSpeed(e.v > 0 ? e.v : 1);
      }
    };
    // state before the window: apply silently, then start the loops that are alive
    let i = 0;
    for (; i < log.events.length && log.events[i].t <= from; i++) run(log.events[i], false);
    for (const l of live.values()) l.h = g.player.loop(l.id, l);
    for (; i < log.events.length && log.events[i].t < to; i++) {
      const e = log.events[i];
      g.at(e.t - from, () => run(e, true));
    }
    const glue: number[] = [], limiter: number[] = [];
    let maxVoices = 0, maxLoops = 0;
    music?.scheduleUntil(0.4);
    for (let k = 1; k * 0.05 < seconds; k++) {
      g.at(k * 0.05, () => {
        // Chrome's compressor starts fully closed and takes about a second to open: not a reading
        if (k > 40) glue.push(r1(g.mixer.glue.reduction));
        if (k > 40) limiter.push(r1(g.mixer.limiter.reduction));
        maxVoices = Math.max(maxVoices, g.player.activeOneShots);
        if (k % 2 === 0) {
          g.player.update();
          maxLoops = Math.max(maxLoops, g.player.activeLoops);
        }
        music?.scheduleUntil(k * 0.05 + 0.4);
      });
    }
    if (o.duck) {
      const [a, b] = o.duck;
      g.at(a - from, () => g.mixer.setDuck(o.duckDepth ?? 1));
      g.at(b - from, () => g.mixer.setDuck(0));
    }
    o.extra?.(g);
    const channels = await g.render();
    return { channels, seconds, glue, limiter, stats: { ...g.player.stats }, maxVoices, maxLoops, picks };
  });
}

export interface MixStats {
  seconds: number; lufs: number; range: number; momentaryMax: number; shortMax: number; truePeak: number;
  /** Share of samples above −1 dBFS. */
  hot: number; dc: number; spectrum: SpectrumStats;
  momentary: number[];
}
export function mixStats(ch: readonly Float32Array[]): MixStats {
  const L: Loudness = measureLoudness(ch, SR);
  let hot = 0;
  for (const c of ch) for (let i = 0; i < c.length; i++) if (Math.abs(c[i]) > 0.891) hot++;
  return {
    seconds: r1(ch[0].length / SR), lufs: r1(L.integrated), range: r1(L.range), momentaryMax: r1(L.momentaryMax), shortMax: r1(L.shortMax),
    truePeak: r1(toDb(truePeak(ch))), hot: hot / (ch.length * ch[0].length), dc: dcOf(ch), spectrum: spectrumStats(ch, SR), momentary: L.momentary.map(r1),
  };
}
const quantile = (a: number[], q: number): number => {
  const s = a.slice().sort((x, y) => x - y);
  return s.length ? s[Math.min(s.length - 1, Math.round(q * (s.length - 1)))] : 0;
};
export interface GrStats { median: number; p95: number; max: number; over3: number }
/** Reduction as positive dB: median, 95th percentile, maximum, share of time above 3 dB. */
export function grStats(a: number[]): GrStats {
  const v = a.map((x) => -x);
  return { median: r1(quantile(v, 0.5)), p95: r1(quantile(v, 0.95)), max: r1(Math.max(0, ...v)), over3: r3(v.filter((x) => x > 3).length / Math.max(1, v.length)) };
}

export interface BattleResult {
  name: string; info: Record<string, unknown>; mix: MixStats; sfx: MixStats; music: MixStats;
  glue: GrStats; limiter: GrStats; limiterTimeline: number[]; stats: SfxPlayer['stats']; maxVoices: number; maxLoops: number;
  /** Requests per id, per second over the whole log and in the busiest second. */
  rates: Record<string, { perSec: number; peakSec: number }>;
  simEvents: Record<string, number>;
}
export async function measureBattle(log: BattleLog): Promise<{ result: BattleResult; channels: Float32Array[] }> {
  const full = await replay(log);
  const sfx = await replay(log, { music: false });
  const music = await replay(log, { sfx: false });
  return {
    result: {
      name: log.name, info: log.info, mix: mixStats(full.channels), sfx: mixStats(sfx.channels), music: mixStats(music.channels),
      glue: grStats(full.glue), limiter: grStats(full.limiter),
      limiterTimeline: Array.from({ length: Math.floor(full.seconds) }, (_, s) => r1(Math.max(0, ...full.limiter.slice(Math.max(0, s * 20 - 40), Math.max(0, s * 20 - 20)).map((x) => -x)))),
      stats: full.stats, maxVoices: full.maxVoices, maxLoops: full.maxLoops, rates: ratesOf(log), simEvents: log.simEvents,
    },
    channels: full.channels,
  };
}
export function ratesOf(log: BattleLog): BattleResult['rates'] {
  const out: BattleResult['rates'] = {};
  const secs: Record<string, number[]> = {};
  for (const e of log.events) if (e.k === 'sfx') (secs[e.id] ??= new Array<number>(Math.ceil(log.seconds) + 1).fill(0))[Math.floor(e.t)]++;
  for (const [id, a] of Object.entries(secs)) out[id] = { perSec: r1(a.reduce((x, y) => x + y, 0) / log.seconds), peakSec: Math.max(...a) };
  return out;
}

// ───────────────────────────────────────────── repetition
export interface RepeatRow {
  id: string; source: string; requested: number; played: number; dropped: number; stolen: number; twins: number;
  /** Loudest 400 ms of the run, of one hit alone, and the difference. */
  loud: number; single: number; build: number; integrated: number; truePeak: number; limiterMax: number;
  /** Spectral notch depth typical of comb filtering: std-dev of 1/12-octave levels against one hit, dB. */
  ripple: number;
}
/** Replays one id from the busiest 10 s of a battle, or at a fixed rate when `rate` is given. */
export async function measureRepeat(id: string, log: BattleLog | null, rate?: number): Promise<{ row: RepeatRow; channels: Float32Array[] }> {
  let ev: LogEvent[];
  let source: string;
  const cam = gameplayCamera();
  if (rate) {
    source = `${rate}/s, one tower group`;
    ev = [{ t: 0, k: 'cam', ...cam }];
    for (let k = 0; k * (1 / rate) < 10; k++) ev.push({ t: 0.1 + k / rate, k: 'sfx', id, pos: { x: ((k * 7) % 5) * 6 - 12, y: 0, z: ((k * 3) % 4) * 6 - 9 }, gain: 0.9 });
  } else {
    const hits = log!.events.filter((e) => e.k === 'sfx' && e.id === id).map((e) => e.t);
    let a = 0, best = -1;
    for (const t of hits) {
      const n = hits.filter((x) => x >= t && x < t + 10).length;
      if (n > best) { best = n; a = t; }
    }
    a = Math.max(0, Math.min(a - 0.1, log!.seconds - 10));
    source = `${log!.name}, ${r1(best / 10)}/s`;
    ev = log!.events.filter((e) => (e.k === 'cam' && e.t <= a) || (e.k === 'sfx' && e.id === id && e.t >= a && e.t < a + 10)).map((e) => ({ ...e, t: Math.max(0, e.t - a) }));
  }
  const l: BattleLog = { name: 'repeat', seconds: 11, events: ev, simEvents: {}, info: {} };
  const r = await replay(l, { music: false });
  const one = await seeded(async () => {
    const g = rig(2.5);
    g.at(0.1, () => g.player.play(id, { pos: { x: 0, y: 0, z: 0 }, gain: 0.9 }));
    return g.render();
  });
  const L = measureLoudness(r.channels, SR);
  const single = measureLoudness(one, SR).momentaryMax;
  const p = r.picks[id] ?? { n: 0, twins: 0 };
  const a = fine(r.channels), b = fine(one);
  const diff = a.map((v, i) => v - b[i]).filter((_, i) => b[i] > Math.max(...b) - 30);
  // remove the slow tilt, keep the ripple
  const res = diff.map((v, i) => v - (diff[Math.max(0, i - 1)] + diff[Math.min(diff.length - 1, i + 1)]) / 2);
  return {
    row: {
      id, source, requested: ev.filter((e) => e.k === 'sfx').length, played: r.stats.played, dropped: r.stats.dropped, stolen: r.stats.stolen, twins: p.twins,
      loud: r1(L.momentaryMax), single: r1(single), build: r1(L.momentaryMax - single), integrated: r1(L.integrated), truePeak: r1(toDb(truePeak(r.channels))),
      limiterMax: grStats(r.limiter).max, ripple: r1(Math.sqrt(res.reduce((s, v) => s + v * v, 0) / Math.max(1, res.length))),
    },
    channels: r.channels,
  };
}
/** 1/12-octave levels 150 Hz – 9 kHz of the mono sum. */
function fine(ch: readonly Float32Array[]): number[] {
  const size = 8192;
  const mono = new Float32Array(ch[0].length);
  for (const c of ch) for (let i = 0; i < mono.length; i++) mono[i] += c[i] * 0.5;
  const re = spectrumPower(mono, size);
  const hz = SR / size;
  const out: number[] = [];
  for (let f = 150; f < 9000; f *= 2 ** (1 / 12)) {
    let e = 1e-12;
    for (let k = Math.ceil((f * 2 ** (-1 / 24)) / hz); k <= (f * 2 ** (1 / 24)) / hz; k++) e += re[k];
    out.push(10 * Math.log10(e));
  }
  return out;
}
function spectrumPower(x: Float32Array, size: number): Float64Array {
  const acc = new Float64Array(size / 2);
  for (const f of spectrogramOf(x, size)) for (let k = 0; k < acc.length; k++) acc[k] += f[k];
  return acc;
}

// ───────────────────────────────────────────── spatial
export interface SpatialRow { zoom: number; where: string; left: number; right: number; level: number; rel: number }
export async function measureSpatial(zoom: number, id = 'mortar_fire'): Promise<SpatialRow[]> {
  const rows: SpatialRow[] = [];
  const reach = zoom * 0.62; // about the edge of the screen at this distance
  const spots: [string, Vec3][] = [
    ['centre', { x: 0, y: 0, z: 0 }], ['left edge', { x: -reach, y: 0, z: 0 }], ['right edge', { x: reach, y: 0, z: 0 }],
    ['near edge', { x: 0, y: 0, z: reach * 0.6 }], ['far edge', { x: 0, y: 0, z: -reach * 0.9 }], ['100 m off', { x: 100, y: 0, z: 0 }],
  ];
  let centre = 0;
  for (const [where, pos] of spots) {
    const ch = await seeded(async () => {
      const g = rig(2.2, zoom);
      g.at(0.1, () => g.player.play(id, { pos }));
      return g.render();
    });
    const level = measureLoudness(ch, SR).momentaryMax;
    if (where === 'centre') centre = level;
    rows.push({ zoom, where, left: r1(rmsDb([ch[0]])), right: r1(rmsDb([ch[1]])), level: r1(level), rel: r1(level - centre) });
  }
  return rows;
}

// ───────────────────────────────────────────── music
export interface MusicRow { biome: string; state: string; intensity: number; lufs: number; range: number; momentaryMax: number; truePeak: number; bands: number[]; centroid: number }
export interface TransitionRow { from: string; to: string; before: number; after: number; peakStep: number; click: number }
export async function renderMusic(seconds: number, script: { t: number; state?: MusicState; intensity?: number; threat?: number; biome?: string }[]): Promise<Float32Array[]> {
  const events: LogEvent[] = [];
  for (const s of script) {
    if (s.biome) events.push({ t: s.t, k: 'biome', v: s.biome });
    if (s.intensity !== undefined || s.threat !== undefined) events.push({ t: s.t, k: 'mix', intensity: s.intensity ?? 0.5, threat: s.threat ?? 0 });
    if (s.state) events.push({ t: s.t, k: 'state', v: s.state });
  }
  return (await replay({ name: 'music', seconds, events, simEvents: {}, info: {} }, { sfx: false })).channels;
}
export async function measureMusicState(biome: string, state: MusicState, intensity: number): Promise<{ row: MusicRow; channels: Float32Array[] }> {
  const ch = await renderMusic(34, [{ t: 0, biome, state, intensity, threat: state === 'crisis' ? 0.6 : 0 }]);
  const m = mixStats(slice(ch, state === 'victory' || state === 'defeat' ? 0 : 3, 34));
  return { row: { biome, state, intensity, lufs: m.lufs, range: m.range, momentaryMax: m.momentaryMax, truePeak: m.truePeak, bands: m.spectrum.bands.map(r3), centroid: Math.round(m.spectrum.centroid) }, channels: ch };
}
/** Walks through the states of a mission and looks at each seam: level before / after, and clicks. */
export async function measureTransitions(biome: string): Promise<{ rows: TransitionRow[]; channels: Float32Array[] }> {
  const path: [number, MusicState, number][] = [[0, 'menu', 0.4], [14, 'briefing', 0.4], [28, 'build', 0.3], [42, 'combat', 0.4], [56, 'combat', 0.95], [70, 'crisis', 0.9], [84, 'boss', 0.9], [98, 'combat', 0.4], [112, 'build', 0.2], [126, 'victory', 0.2], [142, 'defeat', 0.2], [158, 'menu', 0.4]];
  const ch = await renderMusic(172, path.map(([t, state, intensity], i) => ({ t, state, intensity, biome: i === 0 ? biome : undefined })));
  const L = measureLoudness(ch, SR);
  const mean = (a: number, b: number): number => 10 * Math.log10(L.momentary.slice(Math.max(0, Math.round(a * 10)), Math.round(b * 10)).reduce((s, v) => s + 10 ** (v / 10), 0) / Math.max(1, Math.round((b - a) * 10)));
  const rows = path.slice(1).map(([t, to], i): TransitionRow => {
    const win = L.momentary.slice(Math.round((t - 1) * 10), Math.round((t + 7) * 10));
    let step = 0;
    for (let k = 4; k < win.length; k++) step = Math.max(step, win[k] - win[k - 4]);
    return { from: path[i][1], to, before: r1(mean(t - 7, t - 0.5)), after: r1(mean(t + 5, t + 13)), peakStep: r1(step), click: r1(clickiness(slice(ch, t - 0.2, t + 5)) - Math.max(clickiness(slice(ch, t - 6, t - 0.5)), clickiness(slice(ch, t + 6, t + 12)))) };
  });
  return { rows, channels: ch };
}
/** Largest isolated sample-to-sample jump against the local 5 ms level of jumps, dB. Drum hits reach about 30, so seams are compared with steady music. */
function clickiness(ch: readonly Float32Array[]): number {
  let worst = 0;
  const w = 240;
  for (const c of ch) {
    let sum = 0;
    const d = new Float32Array(c.length);
    for (let i = 1; i < c.length; i++) d[i] = Math.abs(c[i] - c[i - 1]);
    for (let i = 0; i < c.length; i++) {
      if (i > w && d[i] > 0.02) worst = Math.max(worst, d[i] / (sum / w + 1e-4));
      sum += d[i] - (i >= w ? d[i - w] : 0);
    }
  }
  return toDb(worst);
}

// ───────────────────────────────────────────── voice over battle
export interface VoiceRow {
  speaker: string; seconds: number; lufs: number; bed: number; bedDucked: number; duckDb: number;
  /** 500 Hz – 4 kHz level of the voice minus the ducked bed, over the frames where the voice is active. */
  margin: number; marginUnducked: number;
  /** Seconds until the bed has dropped by 80 % of the duck / come back by 80 % after the line. */
  attack: number; release: number; truePeak: number; limiterP95: number;
}
/** `level`: the trim and the duck of a crew member whose voice the player turned up or down (voicefx.ts crewLevel). */
export async function measureVoice(log: BattleLog, at: number, wav: ArrayBuffer, speaker: Speaker, level: { trimDb?: number; duck?: number } = {}): Promise<{ row: VoiceRow; channels: Float32Array[] }> {
  const decoded = await new OfflineAudioContext(1, 1, SR).decodeAudioData(wav.slice(0));
  const probe = new OfflineAudioContext(2, 1, SR);
  const buf = prepareVoiceBuffer(probe, decoded, speaker);
  const from = Math.max(0, Math.min(at, log.seconds - buf.duration - 8)), start = 3;
  const to = from + buf.duration + 7;
  const talk = (g: Rig): void => {
    g.at(start, () => {
      if (speaker !== 'cantor') g.player.play('comms_open');
      const chain = buildVoiceChain(g.ctx, speaker, { dry: g.mixer.voiceIn, room: g.mixer.voiceRoom, cathedral: g.mixer.voiceCathedral }, level.trimDb ?? 0);
      const src = g.ctx.createBufferSource();
      src.buffer = buf;
      src.connect(chain.input);
      src.start(g.ctx.currentTime + 0.09);
    });
  };
  const duckDepth = level.duck ?? 1;
  const duck: [number, number] = [from + start, from + start + buf.duration + 0.27];
  const win = (ch: Float32Array[]): Float32Array[] => slice(ch, start + 0.2, start + buf.duration);
  const open = await replay(log, { from, to });
  const ducked = await replay(log, { from, to, duck, duckDepth });
  const both = await replay(log, { from, to, duck, duckDepth, extra: talk });
  const solo = await replay({ ...log, events: [] }, { from, to, sfx: false, music: false, extra: talk });
  const env = (r: Replay): number[] => envelope(r.channels.map(speech), 0.05);
  const eo = env(open), ed = env(ducked), ev = env(solo);
  const top = Math.max(...ev);
  const act = ev.map((v, i) => (v > top * 0.12 ? i : -1)).filter((i) => i >= 0);
  const power = (a: number[]): number => 10 * Math.log10(act.reduce((s, i) => s + a[i] * a[i], 0) / Math.max(1, act.length) + 1e-12);
  const lvl = (r: Replay): number => measureLoudness(win(r.channels), SR).integrated;
  // duck depth over time, smoothed over 150 ms
  const depth = eo.map((v, i) => toDb((ed[i] + 1e-6) / (v + 1e-6)));
  const smooth = depth.map((_, i) => (depth[Math.max(0, i - 1)] + depth[i] + depth[Math.min(depth.length - 1, i + 1)]) / 3);
  const i0 = Math.round(start / 0.05), i1 = Math.round((start + buf.duration + 0.27) / 0.05);
  const full = quantile(smooth.slice(i0 + 10, i1), 0.5);
  const down = smooth.findIndex((v, i) => i >= i0 && v < full * 0.8);
  const up = smooth.findIndex((v, i) => i >= i1 && v > full * 0.2);
  const m = mixStats(both.channels);
  return {
    row: {
      speaker, seconds: r1(buf.duration), lufs: r1(lvl(solo)), bed: r1(lvl(open)), bedDucked: r1(lvl(ducked)), duckDb: r1(lvl(ducked) - lvl(open)),
      margin: r1(power(ev) - power(ed)), marginUnducked: r1(power(ev) - power(eo)), attack: r3((down - i0) * 0.05), release: r3((up - i1) * 0.05),
      truePeak: m.truePeak, limiterP95: grStats(both.limiter).p95,
    },
    channels: both.channels,
  };
}
/** 500 Hz – 4 kHz band (one-pole pairs are steep enough for a level comparison). */
function speech(x: Float32Array): Float32Array {
  const hp = 1 - Math.exp((-2 * Math.PI * 500) / SR), lp = 1 - Math.exp((-2 * Math.PI * 4000) / SR);
  const out = new Float32Array(x.length);
  let a = 0, b = 0, c = 0, d = 0;
  for (let i = 0; i < x.length; i++) {
    a += (x[i] - a) * hp;
    const h = x[i] - a;
    b += (h - b) * hp;
    const h2 = h - b;
    c += (h2 - c) * lp;
    d += (c - d) * lp;
    out[i] = d;
  }
  return out;
}

// ───────────────────────────────────────────── alarms against the loudest battle
export interface CutRow { id: string; margin: number; band: string }
/** For key cues: level over the battle bed in the third-octave where the cue sticks out most (needs ≥ 3 dB to be heard, 10 to grab). */
export async function measureCut(log: BattleLog, at: number, ids: readonly string[]): Promise<CutRow[]> {
  const from = Math.max(0, Math.min(at, log.seconds - 5));
  const plain = await replay(log, { from, to: from + 4 });
  const rows: CutRow[] = [];
  for (const id of ids) {
    const { dip, loop } = SFX_DEFS[id];
    // cues that push the music back are judged against the mix they leave
    const bed = dip > 0 && !loop ? await replay(log, { from, to: from + 4, extra: (x) => x.at(0.1, () => x.mixer.dip(dip, 2)) }) : plain;
    const ch = await seeded(async () => {
      const g = rig(4);
      if (SFX_DEFS[id].loop) {
        g.at(0.05, () => g.player.loop(id));
        for (let t = 0.1; t < 4; t += 0.1) g.at(t, () => g.player.update());
      } else g.at(0.1, () => g.player.play(id));
      return g.render();
    });
    let best = -99, band = '';
    for (let i = -4; i <= 8; i++) {
      const lo = 1000 * 2 ** ((i - 0.5) / 2), hi = 1000 * 2 ** ((i + 0.5) / 2);
      const a = bandPeak(ch, lo, hi), b = bandMean(bed.channels, lo, hi);
      if (a - b > best) { best = a - b; band = `${Math.round(1000 * 2 ** (i / 2))} Hz`; }
    }
    rows.push({ id, margin: r1(best), band });
  }
  return rows;
}
function bandFrames(ch: readonly Float32Array[], lo: number, hi: number): number[] {
  const size = 4096;
  const out: number[] = [];
  for (const c of ch) spectrogramOf(c, size).forEach((f, j) => {
    let e = 0;
    for (let k = Math.ceil((lo * size) / SR); k <= (hi * size) / SR; k++) e += f[k];
    out[j] = (out[j] ?? 0) + e;
  });
  return out;
}
/** Second-loudest 85 ms frame, so that a 50 ms click is judged on its own length. */
const bandPeak = (ch: readonly Float32Array[], lo: number, hi: number): number => 10 * Math.log10((bandFrames(ch, lo, hi).sort((a, b) => b - a)[1] ?? 0) + 1e-12);
const bandMean = (ch: readonly Float32Array[], lo: number, hi: number): number => {
  const f = bandFrames(ch, lo, hi);
  return 10 * Math.log10(f.reduce((a, b) => a + b, 0) / f.length + 1e-12);
};

/** 16-bit WAV, base64 (the page hands files to Node this way). */
export function wavBase64(ch: readonly Float32Array[]): string {
  const n = ch[0].length, c = ch.length;
  const v = new DataView(new ArrayBuffer(44 + n * c * 2));
  const str = (o: number, s: string): void => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * c * 2, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, c, true);
  v.setUint32(24, SR, true); v.setUint32(28, SR * c * 2, true); v.setUint16(32, c * 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * c * 2, true);
  for (let i = 0; i < n; i++) for (let k = 0; k < c; k++) v.setInt16(44 + (i * c + k) * 2, Math.max(-1, Math.min(1, ch[k][i])) * 32767, true);
  const u = new Uint8Array(v.buffer);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}

export const reportIds = (): string[] => [...SFX_IDS];

// ───────────────────────────────────────────── settings sliders and game speed
export interface VolumeRow { slider: number; master: number; sfx: number; music: number; voice: number }
/** Loudness of a steady signal on each bus against the slider position (dB relative to the slider at 1). */
export async function measureVolumes(): Promise<VolumeRow[]> {
  const steps = [0, 0.05, 0.1, 0.25, 0.5, 0.75, 1];
  const level = async (bus: 'master' | 'sfx' | 'music' | 'voice', v: number): Promise<number> => {
    const ctx = new OfflineAudioContext(2, SR * 1.5, SR);
    const mixer = createMixer(ctx);
    mixer.setVolumes({ master: 1, sfx: 1, music: 1, voice: 1, [bus]: v });
    const o = ctx.createOscillator();
    o.frequency.value = 440;
    const g = ctx.createGain();
    g.gain.value = 0.02; // below every threshold, so only the taper shows
    o.connect(g).connect(bus === 'music' ? mixer.musicIn : bus === 'voice' ? mixer.voiceIn : mixer.worldIn);
    o.start();
    const b = await ctx.startRendering();
    return rmsDb(slice([b.getChannelData(0), b.getChannelData(1)], 1, 1.5));
  };
  const ref = { master: await level('master', 1), sfx: await level('sfx', 1), music: await level('music', 1), voice: await level('voice', 1) };
  const rows: VolumeRow[] = [];
  for (const v of steps) {
    rows.push({ slider: v, master: r1((await level('master', v)) - ref.master), sfx: r1((await level('sfx', v)) - ref.sfx), music: r1((await level('music', v)) - ref.music), voice: r1((await level('voice', v)) - ref.voice) });
  }
  return rows;
}
