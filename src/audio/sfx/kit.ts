/** Shared sound-design building blocks for the SFX recipes (all built on the DSP kit). */
import { type Curve, type Stereo, type Synth, ad, dec } from '../dsp';

export const TAU = Math.PI * 2;
export type Band = [freq: Curve, q: number, gain: number];

/** Pitched sine drop: the low "body" of impacts, shots, kicks. */
export function thump(s: Synth, dur: number, f0: number, f1: number, pitchK: number, ampK: number): Float32Array {
  return s.osc('sine', dur, (t) => f1 + (f0 - f1) * Math.exp(-pitchK * t), dec(ampK));
}

/** Very short high-passed noise transient. */
export function snap(s: Synth, hpHz = 3000, k = 500, dur = 0.008): Float32Array {
  return s.hp(s.noise('white', dur, dec(k)), hpHz);
}

/** Modal (struck metal / crystal) synthesis: sum of decaying inharmonic partials [freq, decayK, gain]. */
export function modal(s: Synth, dur: number, partials: readonly [number, number, number][]): Float32Array {
  const out = s.buf(dur);
  for (const [f, k, g] of partials) {
    s.add(out, s.osc('sine', dur, f, (t) => g * Math.exp(-k * t), { phase: s.rng.next() * 0.25 }));
  }
  return out;
}

/** 2-op FM bell / chime: the modulation index decays faster than the amplitude. */
export function bell(s: Synth, dur: number, freq: Curve, ratio = 3.5, index = 2, k = 6, attack = 0.002): Float32Array {
  return s.osc('sine', dur, freq, ad(attack, k), { fm: { ratio, index: (t) => index * Math.exp(-k * 1.6 * t) } });
}

/** Cloud of tiny band-passed noise grains (debris, chitin crunch, fire crackle, sparks).
 *  `bias` > 1 packs grains toward the start, < 1 toward the end. */
export function crackle(s: Synth, dur: number, count: number, fLo: number, fHi: number, grainK = 400, q = 3, bias = 1): Float32Array {
  const out = s.buf(dur);
  const glen = Math.min(dur, 6 / grainK + 0.004);
  const span = Math.max(0.001, dur - glen);
  for (let i = 0; i < count; i++) {
    const f = fLo * Math.pow(fHi / fLo, s.rng.next());
    const g = s.bp(s.noise('white', glen, dec(grainK)), f, q);
    s.add(out, g, span * Math.pow(s.rng.next(), bias), s.r(0.3, 1));
  }
  return out;
}

export interface ScreechOpts {
  /** AM roughness rate in Hz (growl) and depth. */
  rough?: number;
  roughDepth?: number;
  formants?: readonly Band[];
  fmIndex?: number;
  /** Breath/noise amount mixed into the source. */
  noise?: number;
}

/** Chorus creature voice: saw + FM source, rough AM, resonant formants. */
export function screech(s: Synth, dur: number, f: Curve, amp: Curve, o: ScreechOpts = {}): Float32Array {
  const fF = typeof f === 'function' ? f : (): number => f;
  const src = s.osc('saw', dur, fF, amp);
  const fmv = s.osc('sine', dur, (t) => fF(t) * 2, amp, { fm: { ratio: 1.41, index: o.fmIndex ?? 2.5 } });
  s.add(src, fmv, 0, 0.6);
  if (o.noise) s.add(src, s.noise('white', dur, amp), 0, o.noise);
  if (o.rough) s.am(src, o.rough, o.roughDepth ?? 0.7);
  s.formants(src, o.formants ?? [[900, 4, 1], [2100, 6, 0.7], [3400, 8, 0.4]], 0.12);
  return src;
}

/** Insectile chitter: a run of resonant clicks. */
export function chitter(s: Synth, count: number, gap: number, freq: number, q = 6): Float32Array {
  const out = s.buf(count * gap + 0.04);
  for (let i = 0; i < count; i++) {
    const g = s.bp(s.noise('white', 0.014, dec(330)), s.j(freq, 0.18), q);
    s.add(out, g, i * gap * s.j(1, 0.2), s.r(0.5, 1));
  }
  return out;
}

export const VOWELS = {
  a: [[800, 8, 1], [1150, 9, 0.6], [2900, 10, 0.25]],
  e: [[400, 8, 1], [1700, 10, 0.5], [2600, 10, 0.25]],
  i: [[280, 8, 1], [2250, 11, 0.4], [3000, 11, 0.2]],
  o: [[450, 8, 1], [800, 9, 0.5], [2830, 10, 0.15]],
  u: [[325, 8, 1], [700, 9, 0.35], [2700, 10, 0.1]],
} as const satisfies Record<string, readonly [number, number, number][]>;
export type Vowel = keyof typeof VOWELS;

/** Many-voiced choir tone: detuned saw unison through vowel formants morphing va → vb. */
export function choir(s: Synth, dur: number, freq: Curve, amp: Curve, va: Vowel, vb: Vowel = va, voices = 5, cents = 16): Float32Array {
  const src = s.stack('saw', dur, freq, amp, voices, cents);
  const A = VOWELS[va];
  const B = VOWELS[vb];
  const bands: Band[] = A.map((a, i): Band => [
    va === vb ? a[0] : (t: number): number => a[0] + ((B[i][0] - a[0]) * Math.min(1, t / dur)),
    a[1],
    (a[2] + B[i][2]) * 0.5,
  ]);
  return s.formants(src, bands, 0.04);
}

/** Band-passed noise sweep (air movement, whooshes, risers). */
export function whoosh(s: Synth, dur: number, freq: Curve, amp: Curve, q = 1.5, color: 'white' | 'pink' = 'pink'): Float32Array {
  return s.bp(s.noise(color, dur, amp), freq, q);
}

/** Quantise a frequency so a whole number of cycles fits a loop of `L` seconds. */
export const qf = (f: number, L: number): number => Math.max(1, Math.round(f * L)) / L;

/** Periodic control curve in [-1, 1] that repeats exactly every `L` seconds (sum of 3 slow sines). */
export function loopLfo(s: Synth, L: number, maxCycles = 5): (t: number) => number {
  const k = [1, 2, 3].map(() => 1 + Math.floor(s.rng.next() * maxCycles));
  const p = [0, 0, 0].map(() => s.rng.next() * TAU);
  const a = [0.5, 0.3, 0.2];
  return (t) =>
    a[0] * Math.sin((TAU * k[0] * t) / L + p[0]) + a[1] * Math.sin((TAU * k[1] * t) / L + p[1]) + a[2] * Math.sin((TAU * k[2] * t) / L + p[2]);
}

/** Build a seamless loop of exactly `L` s: `noisy` (rendered L + xf long) is cross-faded,
 *  `tonal` (rendered exactly L long from loop-quantised frequencies) is added untouched. */
export function mkLoop(s: Synth, L: number, xf: number, noisy: Float32Array | null, tonal?: Float32Array | null): Float32Array {
  const n = s.n(L);
  const out = new Float32Array(n);
  if (noisy) {
    const src = noisy.length >= n + s.n(xf) ? noisy.subarray(0, n + s.n(xf)) : noisy;
    const lp = s.loopify(Float32Array.from(src), xf);
    out.set(lp.subarray(0, Math.min(n, lp.length)));
  }
  if (tonal) for (let i = 0; i < n && i < tonal.length; i++) out[i] += tonal[i];
  return out;
}

/** Last `L` seconds of a buffer rendered 2·L long: the filter-settled period of a periodic signal. */
export function lastL(s: Synth, buf: Float32Array, L: number): Float32Array {
  const n = s.n(L);
  return buf.slice(Math.max(0, buf.length - n));
}

/** Render both channels from independent random streams (wide noise beds). */
export function stereoOf(fn: (ch: 0 | 1) => Float32Array): Stereo {
  return [fn(0), fn(1)];
}

/** Apply a mono→mono processor to both channels. */
export function both(st: Stereo, fn: (b: Float32Array) => Float32Array): Stereo {
  return [fn(st[0]), fn(st[1])];
}
