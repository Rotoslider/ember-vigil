/**
 * Pure-JS offline DSP kit used to synthesize the whole SFX bank, the drum kit and the reverb
 * impulse responses. No WebAudio / DOM here, so it runs in a Worker, in Node (tests, metrics)
 * and on the main thread alike. Everything is deterministic for a given seed.
 *
 * Authoring model: generators return a fresh mono Float32Array, processors work in place and
 * return the same array so calls chain:  s.lp(s.noise('pink', 0.4, dec(12)), 900)
 * Time-varying parameters are `Curve`s: a number or a function of seconds since buffer start.
 */
import { Rng } from '../core/util';

export type Curve = number | ((t: number) => number);
export type Wave = 'sine' | 'saw' | 'square' | 'tri';
export type NoiseColor = 'white' | 'pink' | 'brown';
export type Stereo = [Float32Array, Float32Array];
export type Rendered = Float32Array | Stereo;
export type Layer = [buf: Float32Array, gain?: number, offsetSec?: number];

const TAU = Math.PI * 2;

// ───────────────────────────────────────────────────────────── curve helpers
/** Exponential decay, time constant 1/k seconds. */
export const dec = (k: number) => (t: number): number => Math.exp(-k * t);
/** Linear attack over `a` seconds, then exponential decay. */
export const ad = (a: number, k: number) => (t: number): number => (t < a ? t / a : Math.exp(-k * (t - a)));
/** Attack / hold / release (linear segments). */
export const ahr = (a: number, h: number, r: number) => (t: number): number =>
  t < a ? t / a : t < a + h ? 1 : Math.max(0, 1 - (t - a - h) / r);
/** Exponential glide a→b over `dur` seconds, then holds b. */
export const xsweep = (a: number, b: number, dur: number): ((t: number) => number) => {
  const k = Math.log(b / a) / dur;
  return (t) => (t >= dur ? b : a * Math.exp(k * t));
};
/** Linear glide a→b over `dur` seconds, then holds b. */
export const lsweep = (a: number, b: number, dur: number) => (t: number): number =>
  t >= dur ? b : a + ((b - a) * t) / dur;
/** Piecewise-linear breakpoints [[t, v], …] (holds the ends). */
export const pts = (...p: [number, number][]) => (t: number): number => {
  if (t <= p[0][0]) return p[0][1];
  for (let i = 1; i < p.length; i++) {
    if (t < p[i][0]) {
      const [t0, v0] = p[i - 1];
      const [t1, v1] = p[i];
      return v0 + ((v1 - v0) * (t - t0)) / (t1 - t0);
    }
  }
  return p[p.length - 1][1];
};
/** Raised-cosine window over [0, dur]. */
export const hann = (dur: number) => (t: number): number => (t <= 0 || t >= dur ? 0 : 0.5 - 0.5 * Math.cos((TAU * t) / dur));
/** Semitones → frequency ratio. */
export const st = (semi: number): number => Math.pow(2, semi / 12);
/** MIDI note → Hz. */
export const mtof = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);

function polyblep(t: number, dt: number): number {
  if (t < dt) {
    const x = t / dt;
    return x + x - x * x - 1;
  }
  if (t > 1 - dt) {
    const x = (t - 1) / dt;
    return x * x + x + x + 1;
  }
  return 0;
}

export interface OscOpts {
  /** Start phase in cycles (0–1). */
  phase?: number;
  /** Phase-modulation (classic 2-op FM) for sine carriers: modulator = sin at freq·ratio. */
  fm?: { ratio: number; index: Curve };
  /** Pulse width for 'square'. */
  pw?: number;
}

export interface VerbOpts {
  /** RT60 in seconds. */
  time: number;
  /** 0–1 high-frequency damping in the feedback paths. */
  damp?: number;
  /** Wet level added on top of the dry signal. */
  mix?: number;
  /** Pre-delay in seconds. */
  pre?: number;
  /** Room size scale (1 ≈ medium hall). */
  size?: number;
}

export class Synth {
  readonly sr: number;
  readonly rng: Rng;

  constructor(seed: number, sr = 48000) {
    this.sr = sr;
    this.rng = new Rng(seed);
  }

  // ─────────────────────────────────────────────── random helpers
  /** Uniform in [a, b). */
  r(a: number, b: number): number {
    return a + (b - a) * this.rng.next();
  }
  /** `center` jittered by ±pct (0.1 = ±10 %). */
  j(center: number, pct: number): number {
    return center * (1 + pct * (this.rng.next() * 2 - 1));
  }
  pick<T>(arr: readonly T[]): T {
    return arr[Math.floor(this.rng.next() * arr.length)];
  }

  n(sec: number): number {
    return Math.max(1, Math.round(sec * this.sr));
  }
  buf(sec: number): Float32Array {
    return new Float32Array(this.n(sec));
  }

  // ─────────────────────────────────────────────── generators
  osc(wave: Wave, dur: number, freq: Curve, amp: Curve = 1, o?: OscOpts): Float32Array {
    const n = this.n(dur);
    const out = new Float32Array(n);
    const sr = this.sr;
    const fF = typeof freq === 'function' ? freq : null;
    const f0 = fF ? 0 : (freq as number);
    const aF = typeof amp === 'function' ? amp : null;
    const a0 = aF ? 0 : (amp as number);
    let ph = o?.phase ?? (wave === 'saw' ? 0.5 : wave === 'tri' ? 0.25 : 0);
    const fm = o?.fm;
    const iF = fm && typeof fm.index === 'function' ? fm.index : null;
    const i0 = fm && !iF ? (fm.index as number) : 0;
    const ratio = fm ? fm.ratio : 0;
    const pw = o?.pw ?? 0.5;
    let mph = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const f = fF ? fF(t) : f0;
      const dt = f / sr;
      let v: number;
      if (wave === 'sine') {
        if (fm) {
          v = Math.sin(TAU * ph + (iF ? iF(t) : i0) * Math.sin(TAU * mph));
          mph += dt * ratio;
          mph -= Math.floor(mph);
        } else v = Math.sin(TAU * ph);
      } else if (wave === 'saw') {
        v = 2 * ph - 1 - polyblep(ph, dt);
      } else if (wave === 'square') {
        v = (ph < pw ? 1 : -1) + polyblep(ph, dt) - polyblep((ph + 1 - pw) % 1, dt);
      } else {
        v = 4 * Math.abs(ph - 0.5) - 1;
      }
      out[i] = v * (aF ? aF(t) : a0);
      ph += dt;
      ph -= Math.floor(ph);
    }
    return out;
  }

  /** `voices` detuned saws spread over ±cents (unison stack), normalised by √voices. */
  stack(wave: Wave, dur: number, freq: Curve, amp: Curve, voices: number, cents: number): Float32Array {
    const out = this.buf(dur);
    const fF = typeof freq === 'function' ? freq : null;
    for (let v = 0; v < voices; v++) {
      const d = voices === 1 ? 0 : (v / (voices - 1)) * 2 - 1;
      const ratio = Math.pow(2, (d * cents + this.r(-2, 2)) / 1200);
      const f: Curve = fF ? (t: number) => fF(t) * ratio : (freq as number) * ratio;
      const o = this.osc(wave, dur, f, amp, { phase: this.rng.next() });
      for (let i = 0; i < out.length; i++) out[i] += o[i];
    }
    const g = 1 / Math.sqrt(voices);
    for (let i = 0; i < out.length; i++) out[i] *= g;
    return out;
  }

  noise(color: NoiseColor, dur: number, amp: Curve = 1): Float32Array {
    const n = this.n(dur);
    const out = new Float32Array(n);
    const sr = this.sr;
    const aF = typeof amp === 'function' ? amp : null;
    const a0 = aF ? 0 : (amp as number);
    // local xorshift32: much faster than going through Rng for every sample
    let x = (this.rng.next() * 0xffffffff) >>> 0 || 0x1234567;
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, br = 0;
    for (let i = 0; i < n; i++) {
      x ^= x << 13; x >>>= 0;
      x ^= x >>> 17;
      x ^= x << 5; x >>>= 0;
      const w = x / 2147483648 - 1;
      let v: number;
      if (color === 'white') v = w;
      else if (color === 'pink') {
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856;
        b4 = 0.55 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.016898;
        v = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.16;
        b6 = w * 0.115926;
      } else {
        br = (br + 0.02 * w) / 1.02;
        v = br * 3.5;
      }
      out[i] = v * (aF ? aF(i / sr) : a0);
    }
    return out;
  }

  /** Smooth random control curve in [-1, 1] (interpolated value noise at `rate` Hz). */
  wander(rate: number, seedOffset = 0): (t: number) => number {
    const r = this.rng.fork(0x5151 + seedOffset);
    const vals: number[] = [];
    const get = (i: number): number => {
      while (vals.length <= i) vals.push(r.next() * 2 - 1);
      return vals[i];
    };
    return (t) => {
      const x = Math.max(0, t) * rate;
      const i = Math.floor(x);
      const f = x - i;
      const u = f * f * (3 - 2 * f);
      return get(i) * (1 - u) + get(i + 1) * u;
    };
  }

  // ─────────────────────────────────────────────── filters (TPT state-variable, 12 dB/oct)
  private svf(buf: Float32Array, mode: 0 | 1 | 2 | 3, freq: Curve, q: number): Float32Array {
    const sr = this.sr;
    const fF = typeof freq === 'function' ? freq : null;
    const k = 1 / Math.max(0.05, q);
    const nyq = sr * 0.47;
    let g = 0, a1 = 0, a2 = 0, a3 = 0;
    const setF = (f: number): void => {
      g = Math.tan((Math.PI * Math.min(nyq, Math.max(8, f))) / sr);
      a1 = 1 / (1 + g * (g + k));
      a2 = g * a1;
      a3 = g * a2;
    };
    setF(fF ? fF(0) : (freq as number));
    let ic1 = 0, ic2 = 0;
    for (let i = 0; i < buf.length; i++) {
      if (fF && (i & 15) === 0) setF(fF(i / sr));
      const x = buf[i];
      const v3 = x - ic2;
      const v1 = a1 * ic1 + a2 * v3;
      const v2 = ic2 + a2 * ic1 + a3 * v3;
      ic1 = 2 * v1 - ic1;
      ic2 = 2 * v2 - ic2;
      buf[i] = mode === 0 ? v2 : mode === 1 ? x - k * v1 - v2 : mode === 2 ? v1 * k : x - k * v1;
    }
    return buf;
  }
  lp(buf: Float32Array, freq: Curve, q = 0.707, passes = 1): Float32Array {
    for (let p = 0; p < passes; p++) this.svf(buf, 0, freq, q);
    return buf;
  }
  hp(buf: Float32Array, freq: Curve, q = 0.707, passes = 1): Float32Array {
    for (let p = 0; p < passes; p++) this.svf(buf, 1, freq, q);
    return buf;
  }
  /** Band-pass, unity gain at the centre frequency. */
  bp(buf: Float32Array, freq: Curve, q = 1): Float32Array {
    return this.svf(buf, 2, freq, q);
  }
  notch(buf: Float32Array, freq: Curve, q = 1): Float32Array {
    return this.svf(buf, 3, freq, q);
  }
  /** Parallel resonant band-passes (formants / body resonances): [freq, q, gain]. */
  formants(buf: Float32Array, bands: readonly [Curve, number, number][], dry = 0): Float32Array {
    const out = new Float32Array(buf.length);
    for (const [f, q, g] of bands) {
      const b = this.svf(buf.slice(), 2, f, q);
      for (let i = 0; i < out.length; i++) out[i] += b[i] * g;
    }
    for (let i = 0; i < out.length; i++) buf[i] = out[i] + buf[i] * dry;
    return buf;
  }

  // ─────────────────────────────────────────────── shaping
  gain(buf: Float32Array, g: Curve): Float32Array {
    if (typeof g === 'function') {
      const sr = this.sr;
      for (let i = 0; i < buf.length; i++) buf[i] *= g(i / sr);
    } else for (let i = 0; i < buf.length; i++) buf[i] *= g;
    return buf;
  }
  /** tanh saturation, level-compensated. */
  sat(buf: Float32Array, drive: number): Float32Array {
    const norm = 1 / Math.tanh(drive);
    for (let i = 0; i < buf.length; i++) buf[i] = Math.tanh(buf[i] * drive) * norm;
    return buf;
  }
  /** Sine wavefolder (harsh, metallic overtones). */
  fold(buf: Float32Array, amount: number): Float32Array {
    for (let i = 0; i < buf.length; i++) buf[i] = Math.sin(buf[i] * amount * Math.PI * 0.5);
    return buf;
  }
  /** Bit-depth + sample-rate reduction. */
  crush(buf: Float32Array, bits: number, hold: number): Float32Array {
    const q = Math.pow(2, bits - 1);
    let held = 0;
    const h = Math.max(1, Math.round(hold));
    for (let i = 0; i < buf.length; i++) {
      if (i % h === 0) held = Math.round(buf[i] * q) / q;
      buf[i] = held;
    }
    return buf;
  }
  /** Amplitude modulation by a sine LFO: depth 0–1. */
  am(buf: Float32Array, freq: Curve, depth: number): Float32Array {
    const sr = this.sr;
    const fF = typeof freq === 'function' ? freq : null;
    let ph = this.rng.next();
    for (let i = 0; i < buf.length; i++) {
      const f = fF ? fF(i / sr) : (freq as number);
      buf[i] *= 1 - depth * (0.5 + 0.5 * Math.sin(TAU * ph));
      ph += f / sr;
    }
    return buf;
  }
  /** Ring modulation with a sine. */
  ring(buf: Float32Array, freq: Curve, mix = 1): Float32Array {
    const sr = this.sr;
    const fF = typeof freq === 'function' ? freq : null;
    let ph = 0;
    for (let i = 0; i < buf.length; i++) {
      const f = fF ? fF(i / sr) : (freq as number);
      buf[i] = buf[i] * (1 - mix) + buf[i] * Math.sin(TAU * ph) * mix;
      ph += f / sr;
    }
    return buf;
  }
  /** Random gate / stutter: holds a random 0..1 level for random 1/rate-ish intervals (electric arcs, glitches). */
  stutter(buf: Float32Array, rate: number, floor = 0): Float32Array {
    const sr = this.sr;
    let left = 0;
    let level = 1;
    let cur = 1;
    for (let i = 0; i < buf.length; i++) {
      if (left-- <= 0) {
        left = Math.round((sr / rate) * this.r(0.3, 1.7));
        level = this.rng.next() < 0.3 ? floor : this.r(floor, 1);
      }
      cur += (level - cur) * 0.2; // de-click
      buf[i] *= cur;
    }
    return buf;
  }
  reverse(buf: Float32Array): Float32Array {
    buf.reverse();
    return buf;
  }

  // ─────────────────────────────────────────────── time-based
  /** Feedback delay (in place; echoes beyond the buffer end are lost — leave room). */
  delay(buf: Float32Array, sec: number, fb: number, mix: number, dampHz = 6000): Float32Array {
    const d = Math.max(1, Math.round(sec * this.sr));
    const line = new Float32Array(d);
    const a = 1 - Math.exp((-TAU * dampHz) / this.sr);
    let lpz = 0;
    let w = 0;
    for (let i = 0; i < buf.length; i++) {
      const y = line[w];
      lpz += (y - lpz) * a;
      line[w] = buf[i] + lpz * fb;
      buf[i] += y * mix;
      if (++w >= d) w = 0;
    }
    return buf;
  }
  /** Resonant comb (Karplus-style): adds a pitched metallic ring at `freq`. */
  comb(buf: Float32Array, freq: number, fb: number, mix = 1, damp = 0.3): Float32Array {
    const d = Math.max(2, Math.round(this.sr / freq));
    const line = new Float32Array(d);
    let w = 0;
    let z = 0;
    for (let i = 0; i < buf.length; i++) {
      const y = line[w];
      z = y * (1 - damp) + z * damp;
      line[w] = buf[i] + z * fb;
      buf[i] += y * mix;
      if (++w >= d) w = 0;
    }
    return buf;
  }
  /** Schroeder/Moorer reverb for baked design tails (mono, in place). Leave room for the tail. */
  verb(buf: Float32Array, o: VerbOpts): Float32Array {
    const sr = this.sr;
    const size = o.size ?? 1;
    const damp = o.damp ?? 0.35;
    const mix = o.mix ?? 0.3;
    const pre = Math.round((o.pre ?? 0) * sr);
    const combMs = [29.7, 37.1, 41.1, 43.7, 47.9, 53.3].map((m) => m * size * this.j(1, 0.04));
    const n = buf.length;
    const wet = new Float32Array(n);
    for (const ms of combMs) {
      const d = Math.max(8, Math.round((ms / 1000) * sr));
      const g = Math.pow(10, (-3 * (d / sr)) / o.time);
      const line = new Float32Array(d);
      let w = 0;
      let z = 0;
      for (let i = 0; i < n; i++) {
        const x = i >= pre ? buf[i - pre] : 0;
        const y = line[w];
        z = y * (1 - damp) + z * damp;
        line[w] = x + z * g;
        wet[i] += y;
        if (++w >= d) w = 0;
      }
    }
    for (const ms of [5.0, 1.7, 0.63]) {
      const d = Math.max(4, Math.round((ms * size * sr) / 1000));
      const line = new Float32Array(d);
      let w = 0;
      for (let i = 0; i < n; i++) {
        const x = wet[i];
        const y = line[w];
        const v = x + y * 0.6;
        line[w] = v;
        wet[i] = y - v * 0.6;
        if (++w >= d) w = 0;
      }
    }
    const g = mix / combMs.length;
    for (let i = 0; i < n; i++) buf[i] += wet[i] * g * 2;
    return buf;
  }

  // ─────────────────────────────────────────────── assembly
  /** Sum layers ([buf, gain, offsetSec]) into a buffer of `dur` seconds (or the longest extent). */
  mix(dur: number | null, ...layers: Layer[]): Float32Array {
    let n = dur !== null ? this.n(dur) : 0;
    if (dur === null) for (const [b, , off = 0] of layers) n = Math.max(n, Math.round(off * this.sr) + b.length);
    const out = new Float32Array(n);
    for (const [b, g = 1, off = 0] of layers) this.add(out, b, off, g);
    return out;
  }
  /** Add `src` into `dst` at an offset. `wrap` folds overflow back to the start (seamless loops). */
  add(dst: Float32Array, src: Float32Array, offsetSec = 0, gain = 1, wrap = false): Float32Array {
    const o = Math.round(offsetSec * this.sr);
    const n = dst.length;
    if (wrap) {
      for (let i = 0; i < src.length && i < n; i++) dst[(((o + i) % n) + n) % n] += src[i] * gain;
    } else {
      const end = Math.min(src.length, n - o);
      for (let i = Math.max(0, -o); i < end; i++) dst[o + i] += src[i] * gain;
    }
    return dst;
  }
  /** Scatter `count` generated events over [t0, t1). `make(i, t)` returns [buf, gain]. */
  scatter(dst: Float32Array, count: number, t0: number, t1: number, make: (i: number, t: number) => [Float32Array, number], wrap = false): Float32Array {
    for (let i = 0; i < count; i++) {
      const t = this.r(t0, t1);
      const [b, g] = make(i, t);
      this.add(dst, b, t, g, wrap);
    }
    return dst;
  }
  fade(buf: Float32Array, inSec: number, outSec: number): Float32Array {
    const a = Math.min(buf.length, Math.round(inSec * this.sr));
    const r = Math.min(buf.length, Math.round(outSec * this.sr));
    for (let i = 0; i < a; i++) buf[i] *= i / a;
    for (let i = 0; i < r; i++) {
      const x = i / r;
      buf[buf.length - 1 - i] *= x * x * (3 - 2 * x);
    }
    return buf;
  }
  norm(buf: Float32Array, peak = 0.9): Float32Array {
    let m = 0;
    for (let i = 0; i < buf.length; i++) {
      const a = Math.abs(buf[i]);
      if (a > m) m = a;
    }
    if (m > 1e-9) {
      const g = peak / m;
      for (let i = 0; i < buf.length; i++) buf[i] *= g;
    }
    return buf;
  }
  /** Turn a buffer into a seamless loop: equal-power crossfade of the tail into the head. Returns a shorter buffer. */
  loopify(buf: Float32Array, xfadeSec: number): Float32Array {
    const xf = Math.min(Math.floor(buf.length / 2), Math.round(xfadeSec * this.sr));
    const n = buf.length - xf;
    const out = new Float32Array(n);
    out.set(buf.subarray(0, n));
    for (let i = 0; i < xf; i++) {
      const x = (i / xf) * Math.PI * 0.5;
      out[i] = buf[i] * Math.sin(x) + buf[n + i] * Math.cos(x);
    }
    return out;
  }
  /** Constant-power pan of a mono buffer (-1…1). */
  pan(buf: Float32Array, p: number): Stereo {
    const a = ((Math.max(-1, Math.min(1, p)) + 1) * Math.PI) / 4;
    const l = new Float32Array(buf.length);
    const r = new Float32Array(buf.length);
    const gl = Math.cos(a), gr = Math.sin(a);
    for (let i = 0; i < buf.length; i++) {
      l[i] = buf[i] * gl;
      r[i] = buf[i] * gr;
    }
    return [l, r];
  }
  /** Pseudo-stereo from mono: short decorrelating delays + complementary combs. */
  widen(buf: Float32Array, amount = 0.5, ms = 11): Stereo {
    const d = Math.max(1, Math.round((ms / 1000) * this.sr));
    const l = new Float32Array(buf.length);
    const r = new Float32Array(buf.length);
    for (let i = 0; i < buf.length; i++) {
      const del = i >= d ? buf[i - d] : 0;
      l[i] = buf[i] + del * amount;
      r[i] = buf[i] - del * amount;
    }
    return [l, r];
  }
}

/** Add a stereo source into a stereo destination (helper for stereo scatter). */
export function addStereo(s: Synth, dst: Stereo, src: Float32Array, offsetSec: number, gain: number, pan: number, wrap = false): void {
  const a = ((Math.max(-1, Math.min(1, pan)) + 1) * Math.PI) / 4;
  s.add(dst[0], src, offsetSec, gain * Math.cos(a) * 1.414, wrap);
  s.add(dst[1], src, offsetSec, gain * Math.sin(a) * 1.414, wrap);
}

export const isStereo = (r: Rendered): r is Stereo => Array.isArray(r);
