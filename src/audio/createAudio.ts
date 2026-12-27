/** `createAudio()` — assembles mixer, sound bank, SFX player, music engine and voice chain into the AudioApi. */
import { OUTPUT_BUFFER_S, readOutput } from './output';
import type { OutputGaps } from './output';
import type { AudioApi, MusicState, SfxCueHandle, SfxLoopHandle, VoicePlayback } from '../core/engine';
import type { Speaker, Vec3 } from '../core/types';
import { SoundBank } from './bank';
import { type Mixer, createMixer } from './mixer';
import { MusicEngine, type MusicInfo } from './music/engine';
import { SfxPlayer } from './player';
import { SFX_DEFS } from './sfx/index';
import { VoiceManager } from './voicefx';

export interface AudioDebugInfo {
  contextState: AudioContextState;
  sampleRate: number;
  bank: { done: number; total: number };
  oneShots: number;
  loopsReal: number;
  loopsTotal: number;
  /** Unstopped loop handles by id. */
  loopIds: Record<string, number>;
  stats: { played: number; dropped: number; stolen: number; culled: number };
  music: MusicInfo;
  speaking: Speaker | null;
  /** The output buffer in ms, and what the browser counted as lost because the output was not fed in time (output.ts). */
  outputBufferMs: number;
  output: OutputGaps | null;
}

/** AudioApi plus a few module-local extras (see README "contract requests"). */
export interface AudioApiEx extends AudioApi {
  readonly context: AudioContext;
  readonly mixer: Mixer;
  music: AudioApi['music'] & {
    /** 0–1: how threatened the cores are — fades the Chorus motif into the score. */
    setThreat(v: number): void;
    info(): MusicInfo;
  };
  /** Resolves when the given sounds (default: everything) have been synthesized. */
  whenReady(ids?: readonly string[]): Promise<void>;
  /** Stop every sfx and loop (mission end). Music and voice are untouched. */
  stopAllSfx(fadeSec?: number): void;
  debug(): AudioDebugInfo;
}

export interface CreateAudioOptions {
  /** Render the bank in a Worker (default true). */
  worker?: boolean;
}

export function createAudio(opts: CreateAudioOptions = {}): AudioApiEx {
  // Not the smallest buffer the browser has: a busy computer must be able to keep the audio thread waiting for a moment (output.ts).
  const ctx = new AudioContext({ latencyHint: OUTPUT_BUFFER_S });
  const mixer = createMixer(ctx);
  const bank = new SoundBank(ctx, { worker: opts.worker });
  bank.preloadAll();
  const player = new SfxPlayer(mixer, bank);
  const voice = new VoiceManager(mixer, (id) => player.play(id), (mono, sr, who) => bank.prepareVoice(mono, sr, who));
  const music = new MusicEngine(ctx, { dry: mixer.musicIn, verb: mixer.musicVerb }, (id) => bank.pick(id));
  let disposed = false;
  let speed = 1;

  music.start();
  const ticker = setInterval(() => player.update(), 100);

  // Safety net: browsers only start audio after a gesture; the game should call resume(), but do it anyway.
  const unlock = (): void => {
    if (ctx.state === 'suspended') void ctx.resume();
  };
  const gestureEvents = ['pointerdown', 'keydown', 'touchstart'] as const;
  if (typeof window !== 'undefined') for (const e of gestureEvents) window.addEventListener(e, unlock, { passive: true });

  const api: AudioApiEx = {
    context: ctx,
    mixer,
    async resume() {
      if (disposed) return;
      if (ctx.state !== 'running') await ctx.resume();
    },
    setVolumes(v) {
      mixer.setVolumes(v);
    },
    sfx(id: string, o?: { pos?: Vec3; gain?: number; pitch?: number }) {
      // a suspended context has a frozen clock: everything would pile up and fire at once on resume
      if (disposed || ctx.state !== 'running') return;
      player.play(id, o);
    },
    loop(id: string, o?: { pos?: Vec3; gain?: number; pitch?: number }): SfxLoopHandle {
      return player.loop(id, o);
    },
    cue(id, o): SfxCueHandle {
      if (disposed || ctx.state !== 'running') return { stop() {} };
      return player.cue(id, o);
    },
    setListener(pos, forward, up) {
      player.setListener(pos, forward, up);
    },
    music: {
      setState(s: MusicState) {
        music.setState(s);
        if (s === 'victory' || s === 'defeat') player.hushBattle(true);
        else if (s !== 'menu' && s !== 'briefing' && s !== 'silent') player.hushBattle(false);
      },
      setIntensity(v: number) {
        music.setIntensity(v);
      },
      setBiome(b: string) {
        music.setBiome(b);
        mixer.setEnvReverb(b === 'orbital' ? 'room' : 'outdoor');
      },
      setThreat(v: number) {
        music.setThreat(v);
      },
      info: () => music.info(),
    },
    voice: {
      play(data: ArrayBuffer, speaker: Speaker, o?: { interrupt?: boolean }): VoicePlayback {
        if (disposed) return { done: Promise.resolve(), stop() {} };
        return voice.play(data, speaker, o);
      },
      level: () => voice.level(),
      current: () => voice.current(),
      stopAll: () => voice.stopAll(),
    },
    setGameSpeed(s: number, standStill = false) {
      speed = s;
      mixer.setPaused(speed <= 0, standStill);
      player.setGameSpeed(speed);
      music.setSpeed(speed > 0 ? speed : 1);
    },
    async whenReady(ids) {
      const list = ids ?? Object.keys(SFX_DEFS);
      await Promise.all(list.map((id) => bank.whenReady(id)));
    },
    stopAllSfx(fadeSec) {
      player.stopAll(fadeSec);
    },
    outputGaps: () => readOutput(ctx),
    debug() {
      return {
        contextState: ctx.state, sampleRate: ctx.sampleRate, bank: bank.progress,
        oneShots: player.activeOneShots, loopsReal: player.activeLoops, loopsTotal: player.totalLoops, loopIds: player.loopIds(),
        stats: { ...player.stats }, music: music.info(), speaking: voice.current(),
        outputBufferMs: Math.round(ctx.baseLatency * 1000), output: readOutput(ctx),
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      clearInterval(ticker);
      if (typeof window !== 'undefined') for (const e of gestureEvents) window.removeEventListener(e, unlock);
      music.setState('silent');
      music.stop();
      voice.dispose();
      player.stopAll(0.02);
      bank.dispose();
      mixer.dispose();
      void ctx.close();
    },
  };
  return api;
}
