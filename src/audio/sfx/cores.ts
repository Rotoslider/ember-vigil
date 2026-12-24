/** Ember core SFX: warm, tonal (A major family) — the one consonant voice on the battlefield. */
import { type Stereo, ad, ahr, addStereo, dec, mtof, xsweep } from '../dsp';
import { type SfxDef, def } from './defs';
import { bell, chitter, loopLfo, mkLoop, modal, qf, snap, thump, whoosh } from './kit';

export const CORE_SFX: SfxDef[] = [
  // A caged sun idling: beating fifths, a slow shimmer, a breath of plasma.
  def('core_hum', 'core', { loop: true, level: -30, prio: 5, max: 6, range: 60, send: 0.2 }, (s) => {
    const L = 4, xf = 0.8, D = L + xf;
    const slow = loopLfo(s, L, 2);
    const tonal = s.buf(L);
    for (const [f, g] of [[110, 0.3], [110.25, 0.25], [165, 0.25], [220, 0.28], [330, 0.16], [440, 0.07]] as const) {
      s.add(tonal, s.osc('sine', L, qf(f, L), (t) => g * (0.8 + 0.2 * slow(t + f))));
    }
    const sh = loopLfo(s, L, 5);
    s.add(tonal, s.osc('sine', L, qf(1320, L), (t) => 0.08 * (1 + sh(t)), { fm: { ratio: 2, index: 0.6 } }));
    s.add(tonal, s.osc('sine', L, qf(1980, L), (t) => 0.04 * (1 - sh(t))));
    const breath = s.bp(s.noise('pink', D, (t) => 0.5 + 0.3 * slow(t)), 600, 1.5);
    return mkLoop(s, L, xf, s.gain(breath, 0.4), tonal);
  }),

  // Snatched: a clamp bites, the core's tone is yanked up into a tritone alarm.
  def('core_grab', 'core', { vars: 3, level: -15.5, dip: 0.5, prio: 9, max: 3, minGap: 0.1, pitchVar: 0, send: 0.3 }, (s) => {
    const D = 0.85;
    const clamp = modal(s, 0.2, [[1900, 45, 0.5], [2900, 60, 0.3], [4300, 70, 0.2]]);
    const whoop = s.osc('sine', 0.45, xsweep(220, 311.1, 0.2), ad(0.01, 7), { fm: { ratio: 2, index: 1.2 } });
    const alarm = bell(s, 0.7, 622.25, 3.01, 2.5, 6);
    const alarm2 = bell(s, 0.7, 440, 2, 1.2, 7);
    const chit = chitter(s, 4, 0.03, s.j(3000, 0.1));
    const thud = thump(s, 0.2, 180, 70, 30, 18);
    return s.mix(D, [clamp, 0.4], [snap(s, 4000), 0.5], [whoop, 0.55], [alarm, 0.4, 0.1], [alarm2, 0.25, 0.1], [chit, 0.3, 0.05], [thud, 0.6]);
  }),

  // Carrier dies: the core falls free and rings, hanging.
  def('core_drop', 'core', { vars: 3, level: -20, prio: 8, max: 3, minGap: 0.1, pitchVar: 0, send: 0.35 }, (s) => {
    const D = 1;
    const fall = s.osc('sine', 0.5, xsweep(311.1, 220, 0.25), ad(0.01, 6), { fm: { ratio: 2, index: 0.9 } });
    const ding = bell(s, 0.9, 880, 2, 1.4, 5);
    const ding2 = bell(s, 0.8, 1320, 3, 0.7, 6.5);
    const shimmer = s.bp(s.noise('white', 0.5, ad(0.05, 8)), s.j(5200, 0.1), 4);
    return s.mix(D, [fall, 0.5], [ding, 0.45, 0.06], [ding2, 0.2, 0.09], [shimmer, 0.2]);
  }),

  // Home again: a rising A-major arpeggio settling into a warm swell.
  def('core_return', 'core', { vars: 2, level: -19, dip: 0.35, prio: 9, max: 3, minGap: 0.15, pitchVar: 0, send: 0.35 }, (s) => {
    const D = 1.9;
    const out: Stereo = [s.buf(D), s.buf(D)];
    [69, 73, 76, 81, 85].forEach((m, i) => {
      addStereo(s, out, bell(s, 1.4, mtof(m), 2, 1.3, 3.6), i * 0.085, 0.4 - i * 0.03, (i / 4) * 1.2 - 0.6);
    });
    const pad = s.mix(D, [s.osc('sine', D, 220, ad(0.3, 2.4)), 0.4], [s.osc('sine', D, 330, ad(0.35, 2.6)), 0.25], [s.osc('sine', D, 554.4, ad(0.4, 3)), 0.12]);
    const air = whoosh(s, 0.9, xsweep(900, 5000, 0.6), ad(0.25, 5), 2.5, 'white');
    for (const ch of out) {
      s.add(ch, pad);
      s.add(ch, air, 0, 0.25);
    }
    addStereo(s, out, thump(s, 0.3, 160, 80, 20, 12), 0.02, 0.4, 0);
    return out;
  }),

  // A core leaves the map for good: the tone falls out of the world.
  def('core_lost', 'core', { vars: 2, level: -13, dip: 0.75, prio: 10, max: 2, minGap: 0.3, pitchVar: 0, send: 0.4, verb: 'cathedral' }, (s) => {
    const D = 3.2;
    const fallF = xsweep(220, 52, 1.3);
    const fall = s.lp(s.mix(1.8, [s.osc('saw', 1.8, fallF, ahr(0.02, 0.9, 0.85)), 0.5], [s.osc('sine', 1.8, fallF, ahr(0.02, 1, 0.75)), 0.8]), xsweep(2600, 300, 1.4));
    const boom = thump(s, 2.4, 70, 24, 6, 2.2);
    const pre = s.reverse(bell(s, 0.3, 440, 2, 2, 9));
    const cluster = s.mix(1.8, [bell(s, 1.8, 220, 2.76, 3, 2.6), 0.5], [bell(s, 1.8, 233.1, 3.01, 2.5, 2.9), 0.4], [bell(s, 1.8, 311.1, 2.4, 2, 3.2), 0.35]);
    // the same fall two octaves up: small speakers lose everything below 150 Hz
    const wail = s.lp(s.osc('saw', 1.6, xsweep(880, 415, 1.1), ahr(0.01, 0.5, 1), { phase: 0.5 }), xsweep(4200, 700, 1.2));
    const air = s.lp(s.noise('pink', 1.5, ad(0.01, 3)), xsweep(6000, 300, 1));
    const mono = s.verb(s.mix(D, [pre, 0.3], [fall, 1, 0.28], [boom, 0.32, 0.3], [cluster, 1.5, 0.3], [wail, 0.55, 0.3], [air, 0.9, 0.3], [snap(s, 2000), 0.7, 0.3]), { time: 2.2, mix: 0.3, size: 1.7 });
    return s.widen(mono, 0.35, 17);
  }),

  // Hearth klaxon: two rising horn whoops, then a breath. Seamless 1.6 s cycle.
  def('alarm_core', 'core', { loop: true, level: -17.5, prio: 9, max: 1, range: 400, send: 0.3 }, (s) => {
    const L = 1.6;
    const out = s.buf(L);
    for (let k = 0; k < 2; k++) {
      const f = xsweep(410, 640, 0.42);
      const src = s.mix(0.56, [s.osc('saw', 0.56, f, ahr(0.02, 0.43, 0.1)), 0.7], [s.osc('square', 0.56, (t) => f(t) * 0.5, ahr(0.02, 0.43, 0.1)), 0.35]);
      const horn = s.lp(s.formants(src, [[950, 4, 1], [1900, 4, 0.9], [2900, 5, 0.35]], 0.12), 4200);
      s.add(out, horn, 0.02 + k * 0.62);
    }
    s.fade(out, 0.002, 0.01);
    return s.delay(out, 0.31, 0.25, 0.12, 2500);
  }),
];
