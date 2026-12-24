/** The Chorus: chitin, crystal and many voices. Creature SFX recipes. */
import { ad, ahr, dec, lsweep, mtof, pts, xsweep } from '../dsp';
import { type SfxDef, def } from './defs';
import { TAU, bell, chitter, choir, crackle, lastL, loopLfo, mkLoop, qf, screech, snap, stereoOf, thump, whoosh } from './kit';

/**
 * The Chorus leitmotif, in semitones from the tonic: tonic – ♭2 – tonic – ♭7 below – ♭3 – ♭2.
 * Shared by the chant bed, the boss death, the defeat sting and the music engine's Chorus layer.
 */
export const CHORUS_MOTIF: readonly number[] = [0, 1, 0, -2, 3, 1];

export const CHORUS_SFX: SfxDef[] = [
  // Something arrives: reversed crystal swell that lands in a wet chirr.
  def('spawn', 'chorus', { vars: 4, level: -26, max: 4, minGap: 0.08, send: 0.3, pitchVar: 1.5 }, (s) => {
    const D = 0.95;
    const swell = s.reverse(bell(s, 0.55, s.j(620, 0.15), 2.76, 3, 6));
    const air = whoosh(s, 0.55, xsweep(300, 2400, 0.55), (t) => (t / 0.55) ** 2, 2);
    const chirr = chitter(s, s.pick([4, 5, 6]), 0.028, s.j(2600, 0.15), 7);
    const throb = thump(s, 0.35, 110, 48, 14, 10);
    const squelch = s.lp(s.noise('pink', 0.2, dec(18)), 700);
    return s.mix(D, [swell, 0.4], [air, 0.6], [chirr, 0.8, 0.55], [throb, 0.45, 0.54], [squelch, 0.5, 0.55]);
  }),

  def('death_small', 'chorus', { vars: 7, level: -27, prio: 2, max: 5, minGap: 0.045, pitchVar: 2, gainVar: 2, range: 60 }, (s) => {
    const squeal = screech(s, 0.22, xsweep(s.j(2500, 0.2), s.j(900, 0.2), 0.18), ad(0.005, 16), {
      rough: s.r(60, 110), formants: [[1800, 5, 1], [3200, 7, 0.7], [5200, 8, 0.3]],
    });
    const crunch = crackle(s, 0.2, 14, 1200, 6000, 500, 3, 1.5);
    const splat = s.lp(s.noise('pink', 0.15, dec(26)), 800);
    const tink = bell(s, 0.25, s.r(3000, 6000), 2.9, 1.5, 22);
    return s.mix(0.36, [squeal, 0.45], [crunch, 0.7], [splat, 0.7], [tink, 0.15, 0.03]);
  }),

  def('death_medium', 'chorus', { vars: 6, level: -24, prio: 3, max: 5, minGap: 0.05, pitchVar: 1.5, gainVar: 1.5 }, (s) => {
    const cry = screech(s, 0.42, xsweep(s.j(1150, 0.18), s.j(340, 0.15), 0.34), ad(0.008, 9), {
      rough: s.r(44, 70), formants: [[1100, 5, 1], [2300, 6, 0.6], [3600, 8, 0.3]], noise: 0.15,
    });
    const crunch = crackle(s, 0.4, 24, 600, 4500, 380, 3, 1.6);
    const splat = s.lp(s.noise('pink', 0.25, dec(16)), 650);
    const thud = thump(s, 0.25, 150, 60, 26, 16);
    const tink = s.buf(0.5);
    s.scatter(tink, 4, 0.02, 0.2, () => [bell(s, 0.28, s.r(2400, 5200), 2.9, 1.5, 18), s.r(0.4, 1)]);
    return s.mix(0.62, [cry, 0.85], [crunch, 0.8], [splat, 0.5], [thud, 0.3], [tink, 0.16]);
  }),

  def('death_large', 'chorus', { vars: 4, level: -20, prio: 5, max: 4, minGap: 0.08, pitchVar: 1, send: 0.26, range: 110 }, (s) => {
    const bellow = screech(s, 0.85, xsweep(s.j(430, 0.12), s.j(105, 0.12), 0.7), ad(0.02, 4.2), {
      rough: s.r(28, 40), roughDepth: 0.8, formants: [[520, 4, 1], [1100, 5, 0.7], [2400, 7, 0.3]], noise: 0.2, fmIndex: 3.2,
    });
    const crunch = crackle(s, 0.8, 46, 350, 4000, 300, 2.5, 1.5);
    const thud = thump(s, 0.6, 96, 36, 12, 6.5);
    const splat = s.lp(s.noise('pink', 0.4, dec(10)), 520);
    const shards = s.buf(1);
    s.scatter(shards, 11, 0.05, 0.6, () => [bell(s, 0.35, s.r(1800, 5200), 2.76, 1.8, 14), s.r(0.3, 1)]);
    return s.sat(s.mix(1.25, [bellow, 0.95], [crunch, 0.7, 0.03], [thud, 0.5], [splat, 0.5], [shards, 0.16]), 1.5);
  }),

  // A Cantor falls: a long collapsing roar, the motif sagging out of tune, crystal organ shattering.
  def('death_boss', 'chorus', { vars: 2, level: -15, dip: 0.7, prio: 10, max: 2, minGap: 0.5, pitchVar: 0, send: 0.4, verb: 'cathedral', range: 260 }, (s) => {
    const D = 5;
    const f = pts([0, 120], [0.3, 150], [1.6, 70], [3.4, 34]);
    const amp = pts([0, 0], [0.08, 1], [1.5, 0.8], [3.4, 0]);
    const roar = screech(s, 3.5, f, amp, {
      rough: 37, roughDepth: 0.8, noise: 0.3, fmIndex: 3.5,
      formants: [[lsweep(700, 300, 3.4), 4, 1], [lsweep(1500, 700, 3.4), 5, 0.6], [2600, 7, 0.3]],
    });
    const voices = s.buf(D);
    CHORUS_MOTIF.slice(0, 5).forEach((semi, i) => {
      const f0 = mtof(45 + semi);
      const sag = (t: number): number => f0 * Math.pow(2, (-t * (0.5 + i * 0.35)) / 12);
      s.add(voices, choir(s, 1.7, sag, ahr(0.3, 0.5, 0.9), 'a', 'u', 4, 24), 0.35 + i * 0.5, 0.5);
    });
    const shards = s.buf(D);
    s.scatter(shards, 64, 0.3, 3.7, (_i, t) => [bell(s, 0.5, s.r(1500, 7000), 2.76 + s.r(0, 1.5), 2, 11), s.r(0.3, 1) * (1 - t / 5)]);
    const boom = thump(s, 2.4, 62, 22, 5, 2);
    const crunch = crackle(s, 3.2, 90, 300, 5000, 220, 2, 1.3);
    const out = s.sat(s.mix(D, [roar, 0.9], [voices, 0.5], [shards, 0.12], [boom, 1.2, 0.9], [crunch, 0.4, 0.2], [snap(s, 2500), 0.5, 0.9]), 1.8);
    return s.verb(out, { time: 2.6, mix: 0.3, size: 1.8, damp: 0.5 });
  }),

  // Six small legs in tripod gait — a seamless 1.2 s cycle.
  def('skitter_steps', 'chorus', { loop: true, vars: 2, level: -33, prio: 1, max: 6, range: 45, timeScaled: true, send: 0.05 }, (s) => {
    const L = 1.2;
    const out = s.buf(L);
    for (let i = 0; i < 24; i++) {
      const t = (i / 24) * L + s.r(-0.008, 0.008);
      const tick = s.bp(s.noise('white', 0.012, dec(420)), s.j(i % 2 ? 3800 : 2700, 0.2), 5);
      s.add(out, tick, t, s.r(0.5, 1), true);
      if (i % 3 === 0) s.add(out, thump(s, 0.03, 420, 220, 90, 110), t, 0.35, true);
    }
    return out;
  }),

  def('heavy_step', 'chorus', { vars: 5, level: -24, prio: 2, max: 5, minGap: 0.06, pitchVar: 1.5, gainVar: 2, range: 90 }, (s) => {
    const p = s.j(1, 0.1);
    const thud = thump(s, 0.4, 82 * p, 36, 16, 11);
    const crunch = s.lp(s.noise('pink', 0.25, dec(20)), 1500);
    const grit = crackle(s, 0.3, 12, 500, 3000, 300, 2, 1.5);
    const creak = s.bp(s.osc('saw', 0.12, xsweep(70, 45, 0.1), ad(0.02, 20)), s.j(1300, 0.2), 9);
    return s.sat(s.mix(0.55, [thud, 0.55], [crunch, 2.6], [grit, 1.3, 0.02], [creak, 0.6, 0.05]), 1.6);
  }),

  // Crystal wings: a fast flutter of air with a glassy edge.
  def('wing_loop', 'chorus', { loop: true, vars: 2, level: -31, prio: 1, max: 5, range: 55, timeScaled: true, send: 0.08 }, (s) => {
    const L = 1, xf = 0.2, D = L + xf;
    const beat = qf(s.j(38, 0.06), L);
    const flapEnv = (t: number): number => (0.5 + 0.5 * Math.sin(TAU * beat * t)) ** 3;
    const flap = s.bp(s.noise('pink', D, flapEnv), s.j(1100, 0.1), 0.8);
    const hiss = s.hp(s.noise('white', D, (t) => flapEnv(t + 0.006) * 0.4), 4500);
    const buzz = lastL(s, s.lp(s.osc('saw', L * 2, beat * 2, 0.3), 620), L);
    const shimmer = s.osc('sine', L, qf(s.j(2400, 0.05), L), (t) => 0.06 * flapEnv(t));
    return mkLoop(s, L, xf, s.mix(D, [flap, 1.2], [hiss, 0.5]), s.mix(L, [buzz, 0.6], [shimmer, 1]));
  }),

  // Mender's restoring pulse: a soft organic rise that blooms into a chime.
  def('heal_pulse', 'chorus', { vars: 3, level: -28, prio: 2, max: 3, minGap: 0.15, send: 0.3 }, (s) => {
    const D = 1.05;
    const f = s.j(392, 0.03);
    const rise = s.osc('sine', D, xsweep(f, f * 2, 0.5), ad(0.12, 4), { fm: { ratio: 2, index: 0.8 } });
    const chime = bell(s, 0.8, f * 3, 2, 1, 5, 0.06);
    const chime2 = bell(s, 0.7, f * 4.5, 2, 0.8, 6, 0.06);
    const wet = whoosh(s, D, xsweep(1200, 4200, 0.7), ad(0.15, 5), 3, 'white');
    const low = s.osc('sine', D, f / 2, ad(0.1, 6));
    return s.mix(D, [rise, 0.4], [chime, 0.3, 0.18], [chime2, 0.18, 0.3], [wet, 0.5], [low, 0.4]);
  }),

  // Hexer's jamming pulse: a collapsing digital shriek and dead-air static.
  def('jam_pulse', 'chorus', { vars: 3, level: -21, prio: 6, max: 3, minGap: 0.15, send: 0.2, range: 120 }, (s) => {
    const D = 1.05;
    const sweep = s.crush(s.osc('square', D, xsweep(s.j(2200, 0.1), 70, 0.6), ad(0.004, 4.5)), 4, 6);
    const glitch = s.stutter(s.crush(s.noise('white', 0.8, dec(5)), 3, 14), 45, 0);
    const ringz = s.ring(s.noise('pink', 0.5, dec(8)), xsweep(900, 120, 0.5));
    const sub = thump(s, 0.6, 110, 32, 8, 6);
    return s.lp(s.mix(D, [sweep, 0.4], [glitch, 0.35, 0.05], [ringz, 0.6], [sub, 0.9]), 9000);
  }),

  // Shade slipping out of sight.
  def('cloak', 'chorus', { vars: 3, level: -30, prio: 2, max: 3, minGap: 0.1, send: 0.35 }, (s) => {
    const D = 0.75;
    const shimmer = s.notch(whoosh(s, D, xsweep(700, 6500, D), ahr(0.1, 0.2, 0.45), 2.5, 'white'), xsweep(1500, 5000, D), 4);
    const rev = s.reverse(bell(s, 0.5, s.j(1760, 0.1), 2.76, 2, 7));
    const tone = s.ring(s.osc('sine', D, xsweep(900, 300, 0.6), ad(0.02, 6)), 37, 0.8);
    return s.mix(D, [shimmer, 0.8], [rev, 0.25], [tone, 0.25]);
  }),

  // Burrower grinding under the deck.
  def('burrow_loop', 'chorus', { loop: true, level: -27, prio: 3, max: 3, range: 80, timeScaled: true, send: 0.1 }, (s) => {
    const L = 2.4, xf = 0.5, D = L + xf;
    const rumble = s.am(s.lp(s.noise('brown', D, 1), 170), qf(11, L), 0.6);
    const grind = s.am(s.bp(s.noise('pink', D, 1), 320, 2), qf(27, L), 0.7);
    const gravel = crackle(s, D, 70, 300, 2500, 260, 2);
    const w = loopLfo(s, L, 4);
    const drill = lastL(s, s.lp(s.osc('saw', L * 2, qf(44, L), (t) => 0.4 + 0.15 * w(t)), 240), L);
    return mkLoop(s, L, xf, s.mix(D, [rumble, 1.1], [grind, 1.4], [gravel, 0.8]), drill);
  }),

  def('burrow_emerge', 'chorus', { vars: 3, level: -18, prio: 6, max: 3, minGap: 0.2, send: 0.25, range: 130 }, (s) => {
    const D = 1.5;
    const pre = s.lp(s.noise('brown', 0.35, (t) => (t / 0.35) ** 2), 200);
    const blast = s.lp(s.noise('pink', 0.6, dec(7)), xsweep(5000, 400, 0.4));
    const sub = thump(s, 0.7, 95, 30, 10, 5.5);
    const debris = crackle(s, 1, 50, 300, 4500, 240, 2, 1.6);
    const shriek = screech(s, 0.4, xsweep(s.j(900, 0.15), 420, 0.35), ad(0.02, 8), { rough: 52 });
    return s.sat(s.mix(D, [pre, 0.6], [blast, 1.5, 0.33], [sub, 0.7, 0.33], [debris, 0.7, 0.36], [shriek, 0.6, 0.42], [snap(s, 2500), 0.6, 0.33]), 1.8);
  }),

  // Boss roar: chest-shaking growl, a shrill overtone voice and the many-voiced choir beneath.
  def('boss_roar', 'chorus', { vars: 3, level: -15, dip: 0.6, prio: 9, max: 2, minGap: 0.5, pitchVar: 0.5, send: 0.4, verb: 'cathedral', range: 260 }, (s) => {
    const D = 3.4;
    const p = s.j(1, 0.08);
    const f = (t: number): number => p * pts([0, 70], [0.25, 105], [1.2, 92], [2.4, 48])(t);
    const amp = pts([0, 0], [0.12, 1], [1.6, 0.85], [2.5, 0]);
    const low = screech(s, 2.6, f, amp, {
      rough: s.r(30, 42), roughDepth: 0.85, noise: 0.25, fmIndex: 3.5,
      formants: [[pts([0, 450], [0.6, 820], [2.4, 380]), 4, 1], [pts([0, 1000], [0.6, 1350], [2.4, 800]), 5, 0.7], [2500, 7, 0.35]],
    });
    const high = screech(s, 2.2, (t) => f(t) * 5.02, amp, { rough: 61, formants: [[1900, 5, 1], [3100, 6, 0.6]], fmIndex: 4 });
    const many = choir(s, 2.6, (t) => f(t) * 2 * (1 + 0.01 * Math.sin(TAU * 5 * t)), amp, 'a', 'o', 6, 30);
    const sub = s.osc('sine', 2.6, (t) => f(t) * 0.5, amp);
    const out = s.sat(s.mix(D, [low, 1], [high, 0.45, 0.05], [many, 0.75], [sub, 0.3]), 2);
    return s.verb(out, { time: 2.2, mix: 0.25, size: 1.6, damp: 0.45 });
  }),

  // The Chorus singing: the leitmotif as a slow many-voiced chant over a drone. Seamless 9.6 s stereo bed.
  def('chorus_chant', 'chorus', { loop: true, level: -25, prio: 8, max: 2, verb: 'cathedral', send: 0.3, range: 300 }, (s) => {
    const L = 9.6, step = 1.6;
    const n = s.n(L);
    return stereoOf((ch) => {
      const dry = s.buf(L);
      CHORUS_MOTIF.forEach((semi, i) => {
        const f0 = mtof(45 + semi);
        const vib = (t: number): number => f0 * (1 + 0.004 * Math.sin(TAU * (4.6 + ch * 0.4) * t + i));
        s.add(dry, choir(s, 2.3, vib, ahr(0.55, 1, 0.75), i % 2 ? 'o' : 'u', 'a', 5, 20), i * step, 0.6, true);
        s.add(dry, choir(s, 2.3, (t) => vib(t) * 2.005, ahr(0.7, 0.8, 0.8), 'a', 'e', 3, 14), i * step + 0.05, 0.3, true);
        s.add(dry, choir(s, 2.3, (t) => vib(t) * 0.749, ahr(0.6, 0.9, 0.8), 'u', 'o', 3, 18), i * step + 0.02, 0.3, true); // organum a fourth below
      });
      const lfo = loopLfo(s, L, 3);
      s.add(dry, s.osc('sine', L, qf(55, L), (t) => 0.13 + 0.04 * lfo(t)));
      s.add(dry, s.osc('sine', L, qf(82.4, L), (t) => 0.07 - 0.03 * lfo(t)));
      const twice = new Float32Array(n * 2);
      twice.set(dry.subarray(0, n));
      twice.set(dry.subarray(0, n), n);
      s.verb(twice, { time: 3.2, mix: 0.45, damp: 0.5, size: 1.8, pre: 0.03 });
      return twice.slice(n);
    });
  }),
];
