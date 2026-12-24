/**
 * Offline verification harnesses (OfflineAudioContext): render the real mixer / music engine /
 * voice chains / SFX player faster than real time and measure the result. Used by dev/audio.html
 * (`window.__dev.audio.*`) so the module can be checked numerically without anyone listening.
 */
import type { MusicState } from '../core/engine';
import type { Speaker } from '../core/types';
import { Rng } from '../core/util';
import { type AudioMetrics, analyze, envelopeCorrelation, toDb } from './analysis';
import { SoundBank } from './bank';
import { createMixer } from './mixer';
import { MusicEngine, type MusicInfo } from './music/engine';
import { SfxPlayer } from './player';
import { SFX_DEFS } from './sfx/index';
import { buildVoiceChain, prepareVoiceBuffer } from './voicefx';
import { trimAndNormalize } from './voicedsp';

const SR = 48000;
const DRUM_IDS = Object.keys(SFX_DEFS).filter((id) => id.startsWith('drum_'));
const DEFAULT_VOLUMES = { master: 0.8, sfx: 0.8, music: 0.55, voice: 1 };

export interface MusicScriptEvent { t: number; state?: MusicState; intensity?: number; threat?: number; biome?: string; speed?: number }
export interface MusicRender {
  metrics: AudioMetrics;
  /** RMS (dBFS) of each second of output. */
  timeline: number[];
  /** Engine state sampled every second. */
  info: MusicInfo[];
  channels: Float32Array[];
  sampleRate: number;
}

function channelsOf(buf: AudioBuffer): Float32Array[] {
  const out: Float32Array[] = [];
  for (let c = 0; c < buf.numberOfChannels; c++) out.push(buf.getChannelData(c));
  return out;
}
function timelineOf(ch: Float32Array[], sr: number): number[] {
  const out: number[] = [];
  for (let s = 0; s + sr <= ch[0].length; s += sr) {
    let e = 0;
    for (const c of ch) for (let i = s; i < s + sr; i++) e += c[i] * c[i];
    out.push(Math.round(toDb(Math.sqrt(e / (sr * ch.length))) * 10) / 10);
  }
  return out;
}

/** Render the adaptive score through the real mixer while a script changes state/intensity/biome. */
export async function renderMusicOffline(o: { seconds: number; script: MusicScriptEvent[] }): Promise<MusicRender> {
  const ctx = new OfflineAudioContext(2, Math.ceil(o.seconds * SR), SR);
  const mixer = createMixer(ctx);
  mixer.setVolumes(DEFAULT_VOLUMES);
  const bank = new SoundBank(ctx, { worker: false });
  bank.renderSync(DRUM_IDS);
  const engine = new MusicEngine(ctx, { dry: mixer.musicIn, verb: mixer.musicVerb }, (id) => bank.pick(id));
  const script = o.script.slice().sort((a, b) => a.t - b.t);
  const info: MusicInfo[] = [];
  let si = 0;
  const apply = (now: number): void => {
    while (si < script.length && script[si].t <= now + 1e-6) {
      const e = script[si++];
      if (e.biome !== undefined) engine.setBiome(e.biome);
      if (e.intensity !== undefined) engine.setIntensity(e.intensity);
      if (e.threat !== undefined) engine.setThreat(e.threat);
      if (e.speed !== undefined) engine.setSpeed(e.speed);
      if (e.state !== undefined) engine.setState(e.state);
    }
  };
  const STEP = 0.2;
  apply(0);
  engine.scheduleUntil(STEP + 0.25);
  for (let k = 1; k * STEP < o.seconds; k++) {
    const t = k * STEP;
    void ctx.suspend(t).then(() => {
      apply(t);
      engine.scheduleUntil(t + STEP + 0.25);
      if (k % 5 === 0) info.push(engine.info());
      void ctx.resume();
    });
  }
  const buf = await ctx.startRendering();
  bank.dispose();
  const channels = channelsOf(buf);
  return { metrics: analyze(channels, SR), timeline: timelineOf(channels, SR), info, channels, sampleRate: SR };
}

export interface VoiceRender {
  speaker: Speaker;
  /** Metrics of the processed output (through the voice bus and master chain). */
  metrics: AudioMetrics;
  /** Metrics of the trimmed, level-matched dry line. */
  dry: AudioMetrics;
  /** Envelope correlation dry ↔ processed (1 = syllable rhythm fully preserved). */
  envCorr: number;
  /** Share of output power in the 250–2000 Hz + >2 kHz bands that carry speech cues. */
  speechBand: number;
  channels: Float32Array[];
  sampleRate: number;
}

/** Run one encoded voice line through a speaker's full chain offline. */
export async function renderVoiceOffline(wav: ArrayBuffer, speaker: Speaker): Promise<VoiceRender> {
  const decoded = await new OfflineAudioContext(1, 1, SR).decodeAudioData(wav.slice(0));
  const mono = new Float32Array(decoded.length);
  for (let c = 0; c < decoded.numberOfChannels; c++) {
    const d = decoded.getChannelData(c);
    for (let i = 0; i < mono.length; i++) mono[i] += d[i] / decoded.numberOfChannels;
  }
  const dry = trimAndNormalize(mono, decoded.sampleRate, speaker === 'cantor' ? -23 : -21);
  const tail = speaker === 'cantor' ? 4.5 : 0.8;
  const ctx = new OfflineAudioContext(2, Math.ceil((dry.length / decoded.sampleRate + tail) * SR), SR);
  const mixer = createMixer(ctx);
  mixer.setVolumes(DEFAULT_VOLUMES);
  const chain = buildVoiceChain(ctx, speaker, { dry: mixer.voiceIn, room: mixer.voiceRoom, cathedral: mixer.voiceCathedral });
  const src = ctx.createBufferSource();
  src.buffer = prepareVoiceBuffer(ctx, decoded, speaker);
  src.connect(chain.input);
  src.start(0);
  const out = channelsOf(await ctx.startRendering());
  const sum = new Float32Array(out[0].length);
  for (let i = 0; i < sum.length; i++) sum[i] = (out[0][i] + out[1][i]) * 0.5;
  const metrics = analyze(out, SR);
  return {
    speaker, metrics, dry: analyze([dry], decoded.sampleRate),
    envCorr: envelopeCorrelation(dry, sum.subarray(0, Math.min(sum.length, dry.length + SR * 0.2)), SR, 0.15),
    speechBand: metrics.bands[1] + metrics.bands[2],
    channels: out, sampleRate: SR,
  };
}

export interface StressResult {
  seconds: number;
  enemies: number;
  towers: number;
  peak: number;
  rmsDb: number;
  /** Fraction of output samples above 0.9 (limiter + soft clip working hard). */
  hot: number;
  requested: number;
  played: number;
  dropped: number;
  stolen: number;
  culled: number;
  maxOneShots: number;
  maxRealLoops: number;
  loopsRequested: number;
}

/**
 * Worst-case battle: hundreds of enemies with footstep loops, dozens of towers firing, hits, deaths and
 * explosions every tick, plus the score at full combat intensity — through the real player + mixer.
 */
export async function stressOffline(o: { seconds?: number; enemies?: number; towers?: number; music?: boolean } = {}): Promise<StressResult> {
  const seconds = o.seconds ?? 8;
  const enemies = o.enemies ?? 300;
  const towers = o.towers ?? 60;
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * SR), SR);
  const mixer = createMixer(ctx);
  mixer.setVolumes(DEFAULT_VOLUMES);
  const bank = new SoundBank(ctx, { worker: false });
  const shots = ['sentry_fire', 'sentry_fire', 'sentry_fire', 'arc_zap', 'rail_fire', 'mortar_fire', 'javelin_launch', 'quake_slam'];
  const hits = ['hit_kinetic', 'hit_kinetic', 'hit_energy', 'hit_shield', 'death_small', 'death_medium', 'heavy_step', 'explosion_small'];
  const big = ['explosion_medium', 'explosion_large', 'death_large', 'shield_break', 'core_grab', 'core_drop'];
  const loopIds = ['skitter_steps', 'wing_loop', 'scorch_loop', 'lance_loop', 'drone_loop', 'core_hum', 'stasis_loop', 'wind_loop', 'alarm_core'];
  bank.renderSync([...new Set([...shots, ...hits, ...big, ...loopIds, ...DRUM_IDS])]);
  const player = new SfxPlayer(mixer, bank);
  player.setListener({ x: 0, y: 70, z: 45 }, { x: 0, y: -0.84, z: -0.54 }, { x: 0, y: 1, z: 0 });
  const rng = new Rng(1234);
  const where = (): { x: number; y: number; z: number } => ({ x: rng.range(-70, 70), y: 0, z: rng.range(-70, 70) });
  let loopsRequested = 0;
  for (let i = 0; i < enemies; i++) {
    player.loop(i % 5 === 0 ? 'wing_loop' : 'skitter_steps', { pos: where() });
    loopsRequested++;
  }
  for (let i = 0; i < towers / 3; i++) {
    player.loop(['scorch_loop', 'lance_loop', 'drone_loop', 'stasis_loop'][i % 4], { pos: where() });
    loopsRequested++;
  }
  for (let i = 0; i < 5; i++) player.loop('core_hum', { pos: where() });
  player.loop('wind_loop');
  player.loop('alarm_core');
  loopsRequested += 7;
  let engine: MusicEngine | null = null;
  if (o.music !== false) {
    engine = new MusicEngine(ctx, { dry: mixer.musicIn, verb: mixer.musicVerb }, (id) => bank.pick(id));
    engine.setBiome('caldera');
    engine.setIntensity(1);
    engine.setThreat(1);
    engine.setState('crisis');
    engine.scheduleUntil(0.5);
  }
  let requested = 0, maxOneShots = 0, maxRealLoops = 0;
  const STEP = 0.05;
  const tick = (): void => {
    for (let i = 0; i < towers; i++) if (rng.chance(0.35)) { player.play(rng.pick(shots), { pos: where() }); requested++; }
    for (let i = 0; i < enemies; i++) if (rng.chance(0.12)) { player.play(rng.pick(hits), { pos: where() }); requested++; }
    if (rng.chance(0.5)) { player.play(rng.pick(big), { pos: where() }); requested++; }
    player.update();
    maxOneShots = Math.max(maxOneShots, player.activeOneShots);
    maxRealLoops = Math.max(maxRealLoops, player.activeLoops);
  };
  tick();
  for (let k = 1; k * STEP < seconds; k++) {
    const t = k * STEP;
    void ctx.suspend(t).then(() => {
      tick();
      engine?.scheduleUntil(t + 0.5);
      void ctx.resume();
    });
  }
  const out = channelsOf(await ctx.startRendering());
  bank.dispose();
  const m = analyze(out, SR);
  let hot = 0;
  for (const c of out) for (let i = 0; i < c.length; i++) if (Math.abs(c[i]) > 0.9) hot++;
  return {
    seconds, enemies, towers, peak: m.peak, rmsDb: m.rmsDb, hot: hot / (out[0].length * out.length), requested,
    ...player.stats, maxOneShots, maxRealLoops, loopsRequested,
  };
}

/** Small- and large-signal gain of the master chain (checks the compressor make-up compensation and the ceiling). */
export async function masterCalibration(): Promise<{ smallSignalGainDb: number; fullScalePeak: number; overdrivePeak: number }> {
  const run = async (amp: number): Promise<Float32Array> => {
    const ctx = new OfflineAudioContext(2, SR * 2, SR);
    const mixer = createMixer(ctx);
    // slider² × 1.75 = 1 → unity bus gains
    mixer.setVolumes({ master: Math.sqrt(1 / 1.75), sfx: Math.sqrt(1 / 1.75), music: 0.5, voice: 1 });
    const osc = ctx.createOscillator();
    osc.frequency.value = 1000;
    const g = ctx.createGain();
    g.gain.value = amp;
    osc.connect(g).connect(mixer.uiIn);
    osc.start();
    return (await ctx.startRendering()).getChannelData(0).subarray(SR);
  };
  const rms = (x: Float32Array): number => Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length);
  const peak = (x: Float32Array): number => x.reduce((a, v) => Math.max(a, Math.abs(v)), 0);
  const small = await run(0.02);
  return {
    smallSignalGainDb: toDb(rms(small) / (0.02 / Math.SQRT2)),
    fullScalePeak: peak(await run(1)),
    overdrivePeak: peak(await run(4)),
  };
}
