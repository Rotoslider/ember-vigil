/** SFX registry + the offline renderer (pure JS: usable from a Worker, Node and the main thread). */
import { hashString } from '../../core/util';
import { loudness } from '../analysis';
import { Synth, isStereo } from '../dsp';
import { CHORUS_SFX } from './chorus';
import { CORE_SFX } from './cores';
import type { SfxDef } from './defs';
import { DRUM_SFX } from './drums';
import { IMPACT_SFX } from './impacts';
import { TOWER_SFX } from './towers';
import { INTERNAL_SFX, UI_SFX } from './ui';
import { WORLD_SFX } from './world';

export { SFX_IDS, SFX_LOOP_IDS, type SfxId } from './ids';
export { CHORUS_MOTIF } from './chorus';
export type { SfxDef, SfxCategory, ReverbKind } from './defs';

export const SFX_DEFS: Readonly<Record<string, SfxDef>> = Object.fromEntries(
  [...TOWER_SFX, ...IMPACT_SFX, ...CHORUS_SFX, ...CORE_SFX, ...WORLD_SFX, ...UI_SFX, ...INTERNAL_SFX, ...DRUM_SFX].map((d) => [d.id, d]),
);

/** Sample rate the bank is rendered at (WebAudio resamples on playback if the context differs). */
export const BANK_SAMPLE_RATE = 48000;
/** Hard ceiling for any rendered sample. */
export const BANK_PEAK = 0.92;

export interface RenderedSfx {
  id: string;
  variation: number;
  sampleRate: number;
  /** 1 (mono, pannable) or 2 channels. */
  channels: Float32Array[];
  loop: boolean;
}

/** Synthesize one variation of one sound, loudness-normalised to its def's target level. Deterministic. */
export function renderSfx(id: string, variation = 0, sampleRate = BANK_SAMPLE_RATE): RenderedSfx {
  const d = SFX_DEFS[id];
  if (!d) throw new Error(`unknown sfx id: ${id}`);
  const v = ((variation % d.vars) + d.vars) % d.vars;
  const s = new Synth(hashString(id) ^ Math.imul(v + 1, 0x9e3779b1), sampleRate);
  const r = d.render(s, v);
  const channels = isStereo(r) ? [r[0], r[1]] : [r];
  for (const c of channels) {
    let mean = 0;
    for (let i = 0; i < c.length; i++) {
      if (!Number.isFinite(c[i])) c[i] = 0;
      mean += c[i];
    }
    mean /= c.length;
    if (d.loop) for (let i = 0; i < c.length; i++) c[i] -= mean;
    else {
      s.hp(c, 22);
      s.fade(c, 0.0003, Math.min(0.02, (c.length / sampleRate) * 0.2));
    }
  }
  let peak = 0;
  for (const c of channels) for (let i = 0; i < c.length; i++) peak = Math.max(peak, Math.abs(c[i]));
  if (peak > 1e-9) {
    let g = Math.pow(10, (d.level - loudness(channels, sampleRate)) / 20);
    if (peak * g > BANK_PEAK) g = BANK_PEAK / peak;
    for (const c of channels) for (let i = 0; i < c.length; i++) c[i] *= g;
  }
  return { id, variation: v, sampleRate, channels, loop: d.loop };
}
