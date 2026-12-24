/** Procedurally generated stereo reverb impulse responses (no samples). Pure JS. */
import { Synth, type Stereo, dec } from './dsp';

export type IrKind = 'room' | 'outdoor' | 'cathedral';

function normalizeEnergy(ir: Stereo, target = 1): Stereo {
  let e = 0;
  for (const c of ir) for (let i = 0; i < c.length; i++) e += c[i] * c[i];
  const g = e > 0 ? Math.sqrt((target * 2) / e) : 1;
  for (const c of ir) for (let i = 0; i < c.length; i++) c[i] *= g;
  return ir;
}

/**
 * room      — small metal compartment: dense bright early reflections, ringing plate modes, RT60 ≈ 0.45 s.
 * outdoor   — big open terrain: sparse, progressively darker slap echoes over a thin diffuse tail, ≈ 1.8 s.
 * cathedral — the Cantor's space: pre-delay, slow build, long dark tail (≈ 5 s low-mid, highs die early).
 */
export function makeImpulse(kind: IrKind, sampleRate: number, seed = 7): Stereo {
  const s = new Synth(seed + kind.length * 131, sampleRate);
  const ch = (fn: (c: 0 | 1) => Float32Array): Stereo => [fn(0), fn(1)];
  if (kind === 'room') {
    const D = 0.6;
    return normalizeEnergy(ch(() => {
      const tail = s.hp(s.noise('white', D, (t) => (t < 0.012 ? t / 0.012 : 1) * Math.exp(-t * 15.3)), 180);
      for (const f of [s.j(380, 0.1), s.j(610, 0.1), s.j(987, 0.1)]) s.comb(tail, f, 0.55, 0.22, 0.25);
      s.lp(tail, 9500);
      const out = s.mix(D, [tail, 0.5]);
      for (let i = 0; i < 16; i++) {
        const t = s.r(0.002, 0.045);
        const tap = s.lp(s.noise('white', 0.0012, 1), s.r(5000, 12000));
        s.add(out, tap, t, (i % 2 ? -1 : 1) * s.r(0.3, 0.9) * Math.exp(-t * 20));
      }
      return s.fade(out, 0, 0.05);
    }));
  }
  if (kind === 'outdoor') {
    const D = 2.2;
    return normalizeEnergy(ch(() => {
      const tail = s.lp(s.noise('white', D, (t) => Math.min(1, t / 0.05) * Math.exp(-t * 3.8)), (t) => 5000 * Math.exp(-t * 1.4) + 500);
      const out = s.mix(D, [tail, 0.16]);
      for (const base of [0.09, 0.16, 0.27, 0.42, 0.61, 0.88]) {
        const t = base * s.j(1, 0.12);
        const echo = s.lp(s.noise('white', 0.012, dec(300)), 6000 * Math.exp(-t * 2.2) + 700);
        s.add(out, echo, t, s.r(0.5, 1) * Math.exp(-t * 2.6));
      }
      return s.fade(s.hp(out, 120), 0, 0.3);
    }));
  }
  const D = 6;
  return normalizeEnergy(ch(() => {
    const build = (t: number): number => Math.min(1, t / 0.09);
    const lo = s.lp(s.noise('white', D, (t) => build(t) * Math.exp(-t * 1.25)), 420);
    const mid = s.hp(s.lp(s.noise('white', D, (t) => build(t) * Math.exp(-t * 1.65)), 2600), 420);
    const hi = s.hp(s.noise('white', D, (t) => build(t) * Math.exp(-t * 3.8)), 2600);
    const out = s.mix(D + 0.04, [lo, 0.9, 0.035], [mid, 1, 0.035], [hi, 0.6, 0.035]);
    for (let i = 0; i < 9; i++) {
      const t = s.r(0.04, 0.19);
      s.add(out, s.lp(s.noise('white', 0.004, dec(600)), s.r(2500, 7000)), t, (i % 2 ? -1 : 1) * s.r(0.4, 1) * 0.7);
    }
    return s.fade(s.hp(out, 70), 0, 0.8);
  }));
}
