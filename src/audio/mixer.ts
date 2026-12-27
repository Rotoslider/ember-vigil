/**
 * Mixer: buses, send reverbs, voice ducking, pause low-pass, master glue compressor + limiter + soft clip.
 * Written against BaseAudioContext so the same graph renders in an OfflineAudioContext for tests.
 *
 *   world sfx ─┬─► cue dip ───► sfxSum ─► duck + speech dip ─► pause LP ─► sfxVol ─┐
 *              └─► env/room/outdoor/cathedral convolvers ─┘          │
 *   big command sfx (stageIn) ─► duck + speech dip ─► uiVol
 *   ui sfx ───────────────────────────────────────────────► uiVol ───┤
 *   music ─► (+ hall convolver) ─► duck ─► cue dip ─► speech dip ─► pause LP ─► musicVol ─────┼─► glue comp ─► limiter ─► soft clip ─► ceiling ─► out
 *   voice ─► (+ room / cathedral convolvers) ─────────► voiceVol ────┘
 */
import type { ReverbKind } from './sfx/defs';
import { type IrKind, makeImpulse } from './impulses';

export interface Volumes { master: number; sfx: number; music: number; voice: number }

export interface Mixer {
  readonly ctx: BaseAudioContext;
  /** Dry input for world (positional / battlefield) sfx. */
  readonly worldIn: GainNode;
  /** Dry input for world sfx that must read through a battle (core events, boss roars): not touched by `dip`. */
  readonly cueIn: GainNode;
  /** Dry input for interface sfx (never ducked or pause-filtered). */
  readonly uiIn: GainNode;
  /** Dry input for big command moments (horn, wave clear, lance, stings): like `uiIn`, but they make room for a voice. */
  readonly stageIn: GainNode;
  readonly musicIn: GainNode;
  /** Music reverb send (big hall). */
  readonly musicVerb: GainNode;
  readonly voiceIn: GainNode;
  readonly voiceRoom: GainNode;
  readonly voiceCathedral: GainNode;
  /** SFX reverb sends by kind. */
  readonly sends: Record<Exclude<ReverbKind, 'none'>, GainNode>;
  /** Post-limiter analyser (meters). */
  readonly analyser: AnalyserNode;
  /** Master dynamics, for gain-reduction metering (`reduction`, dB). */
  readonly glue: DynamicsCompressorNode;
  readonly limiter: DynamicsCompressorNode;
  setVolumes(v: Volumes): void;
  /** 0 = no ducking … 1 = the duck of music + sfx under a voice line … 1.5 = the deepest, for a voice that was turned up. */
  setDuck(amount: number): void;
  /** Music steps back by `amount` (0–1), the battlefield by half of that, for `holdSec` (core lost, horn, lance strike). */
  dip(amount: number, holdSec: number): void;
  /** `musicOpen`: the battle stands still without the player having paused it (AudioApi.setGameSpeed): no filter on the music, no step down. */
  setPaused(paused: boolean, musicOpen?: boolean): void;
  /** Which impulse the 'env' send uses (outdoor biomes vs. the orbital station interior). */
  setEnvReverb(kind: IrKind): void;
  dispose(): void;
}

/** Soft-clip curve over an input range of ±2 (pre-scaled by 0.5): linear to 0.8, then tanh knee to 1.0. */
function softClipCurve(): Float32Array<ArrayBuffer> {
  const n = 4097;
  const c = new Float32Array(new ArrayBuffer(n * 4));
  const knee = 0.8;
  for (let i = 0; i < n; i++) {
    const x = ((i / (n - 1)) * 2 - 1) * 2;
    const a = Math.abs(x);
    const y = a <= knee ? a : knee + (1 - knee) * Math.tanh((a - knee) / (1 - knee));
    c[i] = Math.sign(x) * Math.min(0.999, y);
  }
  return c;
}

/** Overall make-up gain, dB. The one number to turn if the whole game is too loud or too quiet. */
const LOUDNESS_DB = 3.2;
/** Output ceiling after the soft clip: keeps inter-sample peaks below −1 dBTP. */
const CEILING = 0.86;

/** Chrome's DynamicsCompressorNode adds automatic make-up gain; this undoes it (hard-knee estimate, dB). */
const makeupDb = (threshold: number, ratio: number): number => -0.6 * threshold * (1 - 1 / ratio);

export function createMixer(ctx: BaseAudioContext): Mixer {
  const sr = ctx.sampleRate;
  const irBuf = (kind: IrKind): AudioBuffer => {
    const [l, r] = makeImpulse(kind, sr);
    const b = ctx.createBuffer(2, l.length, sr);
    b.copyToChannel(l as Float32Array<ArrayBuffer>, 0);
    b.copyToChannel(r as Float32Array<ArrayBuffer>, 1);
    return b;
  };
  const irs: Record<IrKind, AudioBuffer> = { room: irBuf('room'), outdoor: irBuf('outdoor'), cathedral: irBuf('cathedral') };
  const gain = (v = 1): GainNode => {
    const g = ctx.createGain();
    g.gain.value = v;
    return g;
  };
  const conv = (kind: IrKind): ConvolverNode => {
    const c = ctx.createConvolver();
    c.buffer = irs[kind];
    return c;
  };
  const lowpass = (): BiquadFilterNode => {
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 20000;
    f.Q.value = 0.5;
    return f;
  };

  /** Dips the 0.7–4.5 kHz speech band while someone talks, so the full-band duck can stay shallow enough to keep the battle alive. */
  const speechDip = (): BiquadFilterNode => {
    const f = ctx.createBiquadFilter();
    f.type = 'peaking';
    f.frequency.value = 1800;
    f.Q.value = 0.55;
    f.gain.value = 0;
    return f;
  };

  // ── master chain
  const master = gain(1.12); // initial values = the default Settings through setVolumes()
  const glue = ctx.createDynamicsCompressor();
  glue.threshold.value = -16;
  glue.knee.value = 10;
  glue.ratio.value = 2.5;
  glue.attack.value = 0.012;
  glue.release.value = 0.22;
  // +1.77 dB: measured error of the hard-knee estimate over both stages (offline.ts masterCalibration)
  // LOUDNESS_DB: make-up after the compressor that puts a heavy battle at about −15 LUFS
  const glueTrim = gain(Math.pow(10, (1.77 + LOUDNESS_DB - makeupDb(-16, 2.5)) / 20));
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -3;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.001;
  limiter.release.value = 0.09;
  const limTrim = gain(Math.pow(10, -makeupDb(-3, 20) / 20) * 0.5); // ×0.5: pre-scale for the ±2 soft-clip curve
  const clip = ctx.createWaveShaper();
  clip.curve = softClipCurve();
  clip.oversample = '2x';
  const ceiling = gain(CEILING);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 2048;
  master.connect(glue).connect(glueTrim).connect(limiter).connect(limTrim).connect(clip).connect(ceiling);
  ceiling.connect(ctx.destination);
  ceiling.connect(analyser);

  // ── sfx
  const worldIn = gain();
  const uiIn = gain();
  const sfxSum = gain();
  const sfxDuck = gain();
  const sfxSpeech = speechDip();
  const sfxLp = lowpass();
  const sfxVol = gain(1.12);
  const uiVol = gain(1.12);
  const worldDip = gain();
  const cueIn = gain();
  // explosions, mortars and slams pile up below 100 Hz and would steer the whole mix through the compressor
  const sfxLow = ctx.createBiquadFilter();
  sfxLow.type = 'lowshelf';
  sfxLow.frequency.value = 95;
  sfxLow.gain.value = -3;
  worldIn.connect(worldDip).connect(sfxSum);
  cueIn.connect(sfxSum);
  sfxSum.connect(sfxLow).connect(sfxDuck).connect(sfxSpeech).connect(sfxLp).connect(sfxVol).connect(master);
  uiIn.connect(uiVol).connect(master);
  const stageIn = gain();
  const stageDuck = gain();
  const stageSpeech = speechDip();
  stageIn.connect(stageDuck).connect(stageSpeech).connect(uiVol);
  const envConv = conv('outdoor');
  const mkSend = (c: ConvolverNode, ret: number): GainNode => {
    const send = gain();
    send.connect(c).connect(gain(ret)).connect(sfxSum);
    return send;
  };
  const sends = { env: mkSend(envConv, 0.9), room: mkSend(conv('room'), 0.9), outdoor: mkSend(conv('outdoor'), 0.9), cathedral: mkSend(conv('cathedral'), 1) };

  // ── music
  const musicIn = gain();
  const musicDuck = gain();
  const musicDip = gain();
  const musicSpeech = speechDip();
  const musicLp = lowpass();
  const musicVol = gain(0.236);
  // tone: the pads/bass measure ~70–80 % below 250 Hz; tilt so arps and leads read on small speakers and sfx keep the lows
  const musicLow = ctx.createBiquadFilter();
  musicLow.type = 'lowshelf';
  musicLow.frequency.value = 160;
  musicLow.gain.value = -4;
  const musicHigh = ctx.createBiquadFilter();
  musicHigh.type = 'highshelf';
  musicHigh.frequency.value = 1400;
  musicHigh.gain.value = 5.5;
  musicIn.connect(musicLow).connect(musicHigh).connect(musicDuck).connect(musicDip).connect(musicSpeech).connect(musicLp).connect(musicVol).connect(master);
  const musicVerb = gain();
  musicVerb.connect(conv('outdoor')).connect(gain(0.9)).connect(musicIn);

  // ── voice
  const voiceIn = gain();
  const voiceVol = gain(1.3);
  voiceIn.connect(voiceVol).connect(master);
  const voiceRoom = gain();
  voiceRoom.connect(conv('room')).connect(gain(0.9)).connect(voiceVol);
  const voiceCathedral = gain();
  voiceCathedral.connect(conv('cathedral')).connect(gain(1)).connect(voiceVol);

  let paused = false;
  /** Paused, but not by the player: the music keeps its level and its top end. */
  let musicOpen = false;
  let duck = 0;
  let dipUntil = 0;
  let dipDepth = 0;
  const applyDuck = (): void => {
    const t = ctx.currentTime;
    const tc = duck > 0 ? 0.07 : 0.3;
    // Above 1 (a voice that the player turned up, voicefx.ts) the beds go further down, but never out: the battle stays audible.
    musicDuck.gain.setTargetAtTime(Math.max(0.12, 1 - 0.7 * duck) * (paused && !musicOpen ? 0.8 : 1), t, tc);
    sfxDuck.gain.setTargetAtTime(Math.max(0.25, 1 - 0.45 * duck) * (paused ? 0.6 : 1), t, tc);
    musicSpeech.gain.setTargetAtTime(-5 * duck, t, tc);
    sfxSpeech.gain.setTargetAtTime(-6 * duck, t, tc);
    stageDuck.gain.setTargetAtTime(Math.max(0.25, 1 - 0.5 * duck), t, tc);
    stageSpeech.gain.setTargetAtTime(-6 * duck, t, tc);
  };

  return {
    ctx, worldIn, cueIn, uiIn, stageIn, musicIn, musicVerb, voiceIn, voiceRoom, voiceCathedral, sends, analyser, glue, limiter,
    setVolumes(v) {
      const t = ctx.currentTime;
      const c = (x: number): number => Math.max(0, Math.min(1.5, x));
      // perceptual taper: slider² so the low end of the slider is usable
      master.gain.setTargetAtTime(c(v.master) ** 2 * 1.75, t, 0.03);
      sfxVol.gain.setTargetAtTime(c(v.sfx) ** 2 * 1.75, t, 0.03);
      uiVol.gain.setTargetAtTime(c(v.sfx) ** 2 * 1.75, t, 0.03);
      musicVol.gain.setTargetAtTime(c(v.music) ** 2 * 0.78, t, 0.03);
      voiceVol.gain.setTargetAtTime(c(v.voice) ** 2 * 1.3, t, 0.03);
    },
    setDuck(amount) {
      duck = Math.max(0, Math.min(1.5, amount));
      applyDuck();
    },
    dip(amount, holdSec) {
      const t = ctx.currentTime;
      const depth = Math.max(0, Math.min(0.9, amount));
      // a second cue inside the first keeps the deeper, longer dip
      if (t < dipUntil && depth < dipDepth) return;
      dipDepth = depth;
      dipUntil = Math.max(dipUntil, t + holdSec);
      for (const [g, k] of [[musicDip.gain, 1], [worldDip.gain, 0.55]] as const) {
        g.cancelScheduledValues(t);
        g.setTargetAtTime(1 - depth * k, t, 0.05);
        g.setTargetAtTime(1, dipUntil, 0.45);
      }
    },
    setPaused(p, open = false) {
      if (p === paused && open === musicOpen) return;
      paused = p;
      musicOpen = open;
      const t = ctx.currentTime;
      const muffled = p && !open;
      sfxLp.frequency.cancelScheduledValues(t);
      musicLp.frequency.cancelScheduledValues(t);
      sfxLp.frequency.setTargetAtTime(p ? 520 : 20000, t, p ? 0.12 : 0.08);
      musicLp.frequency.setTargetAtTime(muffled ? 900 : 20000, t, muffled ? 0.15 : 0.1);
      applyDuck();
    },
    setEnvReverb(kind) {
      if (envConv.buffer !== irs[kind]) envConv.buffer = irs[kind];
    },
    dispose() {
      for (const n of [master, worldIn, cueIn, uiIn, stageIn, musicIn, voiceIn, ceiling, sfxSum]) n.disconnect();
    },
  };
}
