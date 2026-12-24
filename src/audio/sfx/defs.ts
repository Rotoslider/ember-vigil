/** SFX definition record + the `def()` helper used by the recipe files. */
import type { Rendered, Synth } from '../dsp';

export type SfxCategory = 'tower' | 'impact' | 'chorus' | 'core' | 'world' | 'ui' | 'internal';
/** Which send reverb a sound feeds: 'env' follows the biome (outdoor / metal room). */
export type ReverbKind = 'env' | 'room' | 'outdoor' | 'cathedral' | 'none';

export interface SfxDef {
  id: string;
  cat: SfxCategory;
  loop: boolean;
  /** Number of pre-rendered variations (each from its own seed). */
  vars: number;
  /** Target loudness in dBFS (K-weighted RMS of the loudest 400 ms) the bank normalises to. */
  level: number;
  /** 0–10. Higher survives voice stealing. */
  prio: number;
  /** Max simultaneous instances of this id. */
  max: number;
  /** Minimum seconds between two triggers of this id (machine-gun guard). */
  minGap: number;
  /** Random pitch spread at playback, ± semitones. */
  pitchVar: number;
  /** Random gain spread at playback, ± dB. */
  gainVar: number;
  verb: ReverbKind;
  /** Reverb send amount 0–1. */
  send: number;
  /** World-unit distance at which a positional instance has dropped to about −12 dB. */
  range: number;
  /** Loops only: playback rate follows the game speed (footsteps, wings, flames…). */
  timeScaled: boolean;
  /** 0–1: how far the music (and, less, the battle) steps back while this one-shot plays (moments the player must not miss). */
  dip: number;
  /** 'ui' sounds bypass positional processing, ducking and the pause low-pass. */
  bus: 'world' | 'ui';
  render: (s: Synth, variation: number) => Rendered;
}

type Opts = Partial<Omit<SfxDef, 'id' | 'cat' | 'render'>>;

const CAT_DEFAULTS: Record<SfxCategory, Opts> = {
  tower: { prio: 4, max: 5, verb: 'env', send: 0.16, range: 90 },
  impact: { prio: 3, max: 6, verb: 'env', send: 0.14, range: 80 },
  chorus: { prio: 3, max: 5, verb: 'env', send: 0.2, range: 80 },
  core: { prio: 8, max: 4, verb: 'env', send: 0.25, range: 140 },
  world: { prio: 6, max: 3, verb: 'none', send: 0, range: 200 },
  ui: { prio: 9, max: 4, verb: 'room', send: 0.06, bus: 'ui', pitchVar: 0, gainVar: 0 },
  internal: { prio: 9, max: 8, verb: 'none', send: 0, bus: 'ui', pitchVar: 0, gainVar: 0 },
};

export function def(id: string, cat: SfxCategory, o: Opts, render: SfxDef['render']): SfxDef {
  const loop = o.loop ?? false;
  return {
    id,
    cat,
    loop,
    vars: loop ? 1 : 3,
    level: -22,
    prio: 4,
    max: 5,
    minGap: loop ? 0 : 0.04,
    pitchVar: loop ? 0 : 0.6,
    gainVar: loop ? 0 : 1.2,
    verb: 'env',
    send: 0.15,
    range: 90,
    timeScaled: false,
    dip: 0,
    bus: 'world',
    ...CAT_DEFAULTS[cat],
    ...o,
    render,
  };
}
