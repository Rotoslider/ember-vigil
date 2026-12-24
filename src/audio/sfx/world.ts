/** World / biome ambience recipes (stereo beds + weather one-shots). */
import { type Stereo, ad, addStereo, ahr, dec, hann, lsweep, pts, xsweep } from '../dsp';
import { type SfxDef, def } from './defs';
import { TAU, lastL, loopLfo, mkLoop, modal, qf, snap, stereoOf, thump } from './kit';

export const WORLD_SFX: SfxDef[] = [
  // Open-air wind: slow gusting band of noise with thin whistling over edges.
  def('wind_loop', 'world', { loop: true, level: -31 }, (s) => {
    const L = 8, xf = 1.5, D = L + xf;
    return stereoOf(() => {
      const lf = loopLfo(s, L, 3), lg = loopLfo(s, L, 4);
      const base = s.bp(s.noise('pink', D, (t) => 0.6 + 0.4 * lf(t)), (t) => 520 + 300 * lf(t + 0.7), 0.9);
      const low = s.lp(s.noise('brown', D, 0.8), 180);
      const whistle = s.bp(s.noise('white', D, (t) => Math.max(0, lg(t)) ** 2), (t) => 1500 + 500 * lg(t + 1.3), 16);
      return mkLoop(s, L, xf, s.mix(D, [base, 1], [low, 0.6], [whistle, 0.5]));
    });
  }),

  // Steady rain on metal decking with individual drops and drips.
  def('rain_loop', 'world', { loop: true, level: -30 }, (s) => {
    const L = 6, xf = 1, D = L + xf;
    const out = stereoOf(() => {
      const hiss = s.lp(s.hp(s.noise('white', D, 0.35), 1800), 6500);
      const mid = s.bp(s.noise('pink', D, 0.5), 900, 0.7);
      return mkLoop(s, L, xf, s.mix(D, [hiss, 0.8], [mid, 1.1]));
    });
    for (let i = 0; i < 280; i++) {
      const f = s.r(1500, 5200);
      const drop = s.osc('sine', 0.02, xsweep(f, f * 0.6, 0.015), dec(260));
      addStereo(s, out, drop, s.r(0, L), s.r(0.03, 0.14), s.r(-1, 1), true);
    }
    for (let i = 0; i < 26; i++) {
      const drip = s.bp(s.noise('white', 0.05, dec(90)), s.r(500, 1300), 8);
      addStereo(s, out, drip, s.r(0, L), s.r(0.1, 0.3), s.r(-0.8, 0.8), true);
    }
    return out;
  }),

  // Thunder: even variations open with a close crack, odd ones are distant rolls.
  def('storm_thunder', 'world', { vars: 4, level: -17, prio: 7, max: 2, minGap: 0.5, pitchVar: 1.5 }, (s, v) => {
    const D = 6.5;
    const close = v % 2 === 0;
    return stereoOf(() => {
      const out = s.buf(D);
      if (close) {
        const crack = s.stutter(s.sat(s.hp(s.noise('white', 0.4, dec(13)), 900), 3), 70, 0.15);
        s.add(out, crack, 0, 0.8);
        s.add(out, thump(s, 0.8, 90, 30, 10, 5), 0.02, 0.9);
      }
      s.scatter(out, close ? 9 : 11, close ? 0.06 : 0.2, 3.4, (_i, t) => [
        s.lp(s.noise('brown', 1.8, ad(s.r(0.02, 0.25), s.r(2, 4))), s.r(90, 260)),
        s.r(0.4, 1) * (1 - t / 5.5),
      ]);
      s.add(out, s.lp(s.noise('pink', 2.6, ad(0.06, 2.2)), xsweep(close ? 2600 : 1100, 300, 1.6)), 0.08, 0.95);
      return s.verb(s.sat(out, 1.6), { time: 2.8, mix: 0.3, size: 2, damp: 0.6 });
    });
  }),

  // Caldera: deep convection rumble, fat bubbles that pop, venting steam.
  def('lava_loop', 'world', { loop: true, level: -29 }, (s) => {
    const L = 6, xf = 1, D = L + xf;
    const out = stereoOf(() => {
      const lf = loopLfo(s, L, 3);
      const rumble = s.lp(s.noise('brown', D, (t) => 0.8 + 0.2 * lf(t)), 160);
      const churn = s.bp(s.noise('pink', D, (t) => 0.4 + 0.25 * lf(t + 2)), 380, 1.2);
      return mkLoop(s, L, xf, s.mix(D, [rumble, 0.9], [churn, 1.8]));
    });
    for (let i = 0; i < 48; i++) {
      const f = s.r(65, 150);
      const d = s.r(0.07, 0.13);
      const bloop = s.osc('sine', d + 0.03, xsweep(f, f * s.r(1.8, 2.6), d), ad(0.012, 26));
      const t = s.r(0, L), p = s.r(-0.8, 0.8), g = s.r(0.25, 0.7);
      addStereo(s, out, bloop, t, g, p, true);
      addStereo(s, out, s.bp(s.noise('white', 0.012, dec(380)), s.r(700, 1800), 3), t + d, g * 0.9, p, true);
    }
    for (let i = 0; i < 3; i++) {
      const d = s.r(0.7, 1.3);
      addStereo(s, out, s.hp(s.noise('white', d, hann(d)), 4200), s.r(0, L), 0.1, s.r(-0.7, 0.7), true);
    }
    return out;
  }),

  // Glacier under stress: stick-slip creak that lets go with a crack and a ringing plate.
  def('ice_creak', 'world', { vars: 4, level: -23, max: 2, minGap: 0.3, pitchVar: 2, verb: 'outdoor', send: 0.4, bus: 'world' }, (s) => {
    const D = 2.4;
    const rate = pts([0, s.r(18, 30)], [0.5, s.r(50, 80)], [1.05, s.r(25, 40)]);
    const src = s.hp(s.osc('saw', 1.1, rate, ahr(0.05, 0.8, 0.25)), 300);
    const creak = s.formants(src, [[s.j(740, 0.1), 18, 1], [s.j(1900, 0.1), 22, 0.7], [s.j(3100, 0.1), 25, 0.5]], 0);
    const crack = s.bp(s.noise('white', 0.12, dec(40)), s.j(2800, 0.15), 2);
    const thud = thump(s, 0.5, 120, 40, 14, 8);
    const plate = modal(s, 1.2, [[s.j(410, 0.1), 4, 0.4], [s.j(977, 0.1), 6, 0.3], [s.j(1730, 0.1), 9, 0.2], [s.j(2890, 0.1), 13, 0.12]]);
    const out = s.mix(D, [creak, 1], [snap(s, 3500, 600), 0.9, 1.08], [crack, 1.2, 1.08], [thud, 0.4, 1.08], [plate, 0.6, 1.09]);
    return s.verb(out, { time: 1.4, mix: 0.2, size: 1.6, damp: 0.3 });
  }),

  // Verdant Reach at rest: leaves, insect trills, chirps, alien bird calls, low croaks.
  def('jungle_ambience', 'world', { loop: true, level: -31 }, (s) => {
    const L = 12, xf = 1.5, D = L + xf;
    const out: Stereo = stereoOf(() => {
      const lf = loopLfo(s, L, 3);
      return s.gain(mkLoop(s, L, xf, s.lp(s.hp(s.noise('pink', D, (t) => 0.5 + 0.2 * lf(t)), 300), 2400)), 0.35);
    });
    // two insect trills, left and right
    for (const [f, rate, pan] of [[4300, 31, -0.5], [5150, 24, 0.55]] as const) {
      const lf = loopLfo(s, L, 2);
      const trill = s.osc('sine', L, qf(f, L), (t) => 0.035 * (0.5 + 0.5 * Math.sin(TAU * qf(rate, L) * t)) ** 2 * (0.5 + 0.5 * lf(t)));
      addStereo(s, out, trill, 0, 1, pan);
    }
    // cricket chirps: 3 quick pulses
    for (let i = 0; i < 18; i++) {
      const f = s.r(3200, 3900);
      const chirp = s.buf(0.16);
      for (let k = 0; k < 3; k++) s.add(chirp, s.osc('sine', 0.02, f, hann(0.02)), k * 0.048);
      addStereo(s, out, chirp, s.r(0, L), s.r(0.03, 0.08), s.r(-1, 1), true);
    }
    // alien bird phrases: 2–4 gliding FM notes with an echo
    for (let i = 0; i < 9; i++) {
      const notes = 2 + Math.floor(s.r(0, 3));
      const call = s.buf(notes * 0.16 + 0.5);
      const base = s.r(1200, 2700);
      for (let k = 0; k < notes; k++) {
        const f0 = base * s.pick([1, 1.19, 1.335, 1.5, 0.84]);
        const note = s.osc('sine', 0.13, xsweep(f0, f0 * s.r(0.7, 1.4), 0.11), hann(0.13), { fm: { ratio: 2, index: s.r(0.2, 1.2) } });
        s.add(call, note, k * 0.16);
      }
      s.delay(call, 0.21, 0.3, 0.3, 2500);
      addStereo(s, out, call, s.r(0, L), s.r(0.03, 0.09), s.r(-0.9, 0.9), true);
    }
    // low croaks
    for (let i = 0; i < 5; i++) {
      const croak = s.buf(0.3);
      const f = s.r(180, 260);
      for (let k = 0; k < 8; k++) s.add(croak, s.bp(s.noise('white', 0.02, dec(180)), f, 7), k * 0.026);
      addStereo(s, out, croak, s.r(0, L), s.r(0.1, 0.2), s.r(-0.7, 0.7), true);
    }
    return out;
  }),

  // Orbital Hearth: sub-bass hull drone, life-support air, distant structural groans, faint telemetry.
  def('space_drone', 'world', { loop: true, level: -30 }, (s) => {
    const L = 10, xf = 1.5, D = L + xf;
    const out: Stereo = stereoOf((ch) => {
      const tonal = s.buf(L);
      for (const [f, g] of [[41.2, 0.6], [55 + ch * 0.1, 0.45], [82.5 - ch * 0.1, 0.25]] as const) {
        const lf = loopLfo(s, L, 2);
        s.add(tonal, s.osc('sine', L, qf(f, L), (t) => g * (0.75 + 0.25 * lf(t))));
      }
      const lp = loopLfo(s, L, 2);
      const pad = lastL(s, s.lp(s.osc('saw', L * 2, qf(110 + ch * 0.2, L), (t) => 0.25 * (0.6 + 0.4 * lp(t))), 520), L);
      s.add(tonal, pad);
      const air = s.hp(s.noise('white', D, 0.1), 5000);
      const hull = s.lp(s.noise('brown', D, 0.5), 100);
      return mkLoop(s, L, xf, s.mix(D, [air, 1], [hull, 1]), tonal);
    });
    for (let i = 0; i < 3; i++) {
      const d = s.r(1.8, 2.8);
      const f0 = s.r(140, 260);
      const groan = s.bp(s.noise('pink', d, hann(d)), lsweep(f0, f0 * s.r(0.6, 0.85), d), 28);
      addStereo(s, out, groan, s.r(0, L), 3, s.r(-0.8, 0.8), true);
    }
    for (let i = 0; i < 5; i++) {
      const blip = s.osc('sine', 0.05, s.pick([2400, 3200, 2850]), hann(0.05));
      addStereo(s, out, blip, s.r(0, L), 0.012, s.r(-1, 1), true);
    }
    return out;
  }),
];
