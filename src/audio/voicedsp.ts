/** Pure-JS voice pre-processing (Node-testable): trim/normalise TTS lines, granular pitch shift, the Cantor's layering. */
import type { Speaker } from '../core/types';
import type { Stereo } from './dsp';

/** Trim leading/trailing silence (keeps a short pad) and normalise the speech level. */
export function trimAndNormalize(x: Float32Array, sr: number, targetRmsDb = -21): Float32Array {
  const hop = Math.round(sr * 0.01);
  const thr = 0.004;
  let first = -1, last = -1;
  for (let s = 0; s + hop <= x.length; s += hop) {
    let e = 0;
    for (let i = s; i < s + hop; i++) e += x[i] * x[i];
    if (Math.sqrt(e / hop) > thr) {
      if (first < 0) first = s;
      last = s + hop;
    }
  }
  if (first < 0) return new Float32Array(Math.min(x.length, hop));
  const a = Math.max(0, first - Math.round(sr * 0.03));
  const b = Math.min(x.length, last + Math.round(sr * 0.08));
  const out = x.slice(a, b);
  // level from active frames only, so pauses don't skew it
  let sq = 0, n = 0, peak = 0;
  for (let s = 0; s + hop <= out.length; s += hop) {
    let e = 0;
    for (let i = s; i < s + hop; i++) e += out[i] * out[i];
    if (Math.sqrt(e / hop) > thr) {
      sq += e;
      n += hop;
    }
  }
  for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]));
  const rms = n ? Math.sqrt(sq / n) : 0;
  let g = rms > 1e-6 ? Math.pow(10, targetRmsDb / 20) / rms : 1;
  if (peak * g > 0.95) g = 0.95 / peak;
  const fade = Math.min(out.length >> 1, Math.round(sr * 0.008));
  for (let i = 0; i < out.length; i++) out[i] *= g;
  for (let i = 0; i < fade; i++) {
    out[i] *= i / fade;
    out[out.length - 1 - i] *= i / fade;
  }
  return out;
}

/**
 * Duration-preserving granular pitch shift (Hann grains, 75 % overlap, each grain re-read at `ratio`).
 * No phase alignment: the slight roughness is part of the Cantor's sound.
 */
export function pitchShift(x: Float32Array, sr: number, semitones: number, grainMs = 50): Float32Array {
  const ratio = Math.pow(2, semitones / 12);
  const grain = Math.max(64, Math.round((sr * grainMs) / 1000) & ~3);
  const hop = grain >> 2;
  const n = x.length;
  const out = new Float32Array(n);
  const win = new Float32Array(grain);
  for (let i = 0; i < grain; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / grain);
  const half = grain / 2;
  for (let o = -grain; o < n; o += hop) {
    const centre = o + half;
    for (let i = 0; i < grain; i++) {
      const oi = o + i;
      if (oi < 0 || oi >= n) continue;
      const p = centre + (i - half) * ratio;
      const i0 = Math.floor(p);
      if (i0 < 0 || i0 + 1 >= n) continue;
      const f = p - i0;
      out[oi] += (x[i0] * (1 - f) + x[i0 + 1] * f) * win[i] * 0.5;
    }
  }
  return out;
}

/** Slow modulated fractional delay: an artefact-free slightly detuned, drifting double of the voice. */
function drift(x: Float32Array, sr: number, baseMs: number, depthMs: number, rateHz: number, phase: number): Float32Array {
  const out = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) {
    const d = ((baseMs + depthMs * Math.sin(2 * Math.PI * rateHz * (i / sr) + phase)) / 1000) * sr;
    const p = i - d;
    const i0 = Math.floor(p);
    if (i0 < 0 || i0 + 1 >= x.length) continue;
    const f = p - i0;
    out[i] = x[i0] * (1 - f) + x[i0 + 1] * f;
  }
  return out;
}

function onePoleLp(x: Float32Array, sr: number, hz: number, passes = 2): Float32Array {
  const a = 1 - Math.exp((-2 * Math.PI * hz) / sr);
  for (let p = 0; p < passes; p++) {
    let z = 0;
    for (let i = 0; i < x.length; i++) {
      z += (x[i] - z) * a;
      x[i] = z;
    }
  }
  return x;
}

/** Relative levels of the Cantor's voices (dry stays dominant so the words survive). */
export const CANTOR_MIX = { dry: 1, sub: 0.55, fourth: 0.2, drift: 0.4 } as const;

/**
 * The many-voiced Chorus: the dry voice in the centre, a sub-octave shadow, a parallel voice a
 * fourth below (organum, like the chant), and two drifting detuned doubles left and right.
 * Returns a stereo pair with a short tail for the late voices.
 */
export function cantorLayers(mono: Float32Array, sr: number): Stereo {
  const tail = Math.round(sr * 0.12);
  const x = new Float32Array(mono.length + tail);
  x.set(mono);
  const sub = onePoleLp(pitchShift(x, sr, -12, 64), sr, 900);
  const fourth = onePoleLp(pitchShift(x, sr, -5, 46), sr, 2400);
  const dl = drift(x, sr, 27, 2.2, 0.23, 0);
  const dr = drift(x, sr, 44, 2.8, 0.17, 1.9);
  const subDelay = Math.round(sr * 0.012);
  const fourthDelay = Math.round(sr * 0.07);
  const l = new Float32Array(x.length);
  const r = new Float32Array(x.length);
  const m = CANTOR_MIX;
  for (let i = 0; i < x.length; i++) {
    const s = i >= subDelay ? sub[i - subDelay] * m.sub : 0;
    const f = i >= fourthDelay ? fourth[i - fourthDelay] * m.fourth : 0;
    const c = x[i] * m.dry + s;
    l[i] = c + dl[i] * m.drift + f * 0.4;
    r[i] = c + dr[i] * m.drift + f * 1;
  }
  let peak = 0;
  for (let i = 0; i < l.length; i++) peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i]));
  if (peak > 0.95) {
    const g = 0.95 / peak;
    for (let i = 0; i < l.length; i++) {
      l[i] *= g;
      r[i] *= g;
    }
  }
  return [l, r];
}

/** Everything a decoded line goes through before it is played: trimmed, level-matched, and the Cantor's extra voices. */
export function prepareVoice(mono: Float32Array, sr: number, speaker: Speaker): Float32Array[] {
  const clean = trimAndNormalize(mono, sr, speaker === 'cantor' ? -23 : -21);
  return speaker === 'cantor' ? cantorLayers(clean, sr) : [clean];
}
