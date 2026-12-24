/** Impact + explosion SFX recipes. */
import { type Synth, ad, dec, lsweep, xsweep } from '../dsp';
import { type SfxDef, def } from './defs';
import { bell, crackle, modal, snap, thump } from './kit';

/** Parametric explosion. size 0 = small pop … 1 = huge. */
function explosion(s: Synth, size: number): Float32Array {
  const D = 0.9 + size * 2.6;
  const p = s.j(1, 0.08);
  const crack = s.sat(s.hp(s.noise('white', 0.08 + size * 0.1, dec(60 - size * 30)), 1500), 4);
  const body = thump(s, 0.5 + size * 1.1, (130 - size * 60) * p, 42 - size * 18, 14 - size * 6, 8 - size * 5.2);
  const blast = s.lp(s.noise('pink', D * 0.7, ad(0.004, 7 - size * 4.2)), xsweep(7000 - size * 2000, 260, 0.25 + size * 0.7), 0.9);
  const rumble = s.am(s.lp(s.noise('brown', D, ad(0.03 + size * 0.05, 4.2 - size * 2.9)), 170 - size * 50), 14 + s.r(0, 8), 0.45);
  const mid = s.bp(s.noise('pink', D * 0.6, ad(0.005, 6.5 - size * 3.5)), s.j(520, 0.15), 0.6);
  const layers: [Float32Array, number, number][] = [[snap(s, 3000, 700), 0.9, 0], [crack, 1.3, 0], [body, 0.8, 0], [blast, 1.7, 0], [mid, 2.2, 0], [rumble, 0.6 + size * 0.4, 0]];
  if (size > 0.3) {
    layers.push([crackle(s, D * 0.8, Math.round(20 + size * 70), 300, 5000, 240, 2, 1.7), 0.55, 0.1]); // debris rain
    layers.push([thump(s, 0.9, 70 * p, 24, 8, 4.5), 0.8 * size, 0.035 + size * 0.03]); // second pressure wave
  }
  if (size > 0.7) {
    layers.push([s.lp(s.noise('brown', D, ad(0.4, 1.6)), 90), 1.1, 0.2]); // long ground roll
    layers.push([modal(s, 1.2, [[190 * p, 5, 0.4], [333 * p, 7, 0.3], [611 * p, 9, 0.2]]), 0.2, 0.02]); // structural groan
  }
  const out = s.sat(s.mix(D, ...layers), 2.2 + size);
  return size > 0.3 ? s.verb(out, { time: 0.7 + size * 1.6, mix: 0.14 + size * 0.1, damp: 0.55, size: 1 + size }) : out;
}

export const IMPACT_SFX: SfxDef[] = [
  // Slug on chitin: tick, small thud, cracked-shell resonance; some variations ricochet.
  def('hit_kinetic', 'impact', { vars: 7, level: -27, prio: 1, max: 6, minGap: 0.03, pitchVar: 1.5, gainVar: 2, send: 0.08, range: 60 }, (s, v) => {
    const D = 0.2;
    const tick = s.bp(s.noise('white', 0.05, dec(110)), s.j(3100, 0.3), 1.4);
    const thud = thump(s, 0.09, s.j(240, 0.15), 110, 60, 45);
    const shell = s.bp(s.noise('white', 0.12, dec(38)), s.j(900, 0.25), 9);
    const body = s.lp(s.noise('pink', 0.12, dec(34)), 1500);
    const layers: [Float32Array, number, number][] = [[snap(s, 4000, 900, 0.005), 0.4, 0], [tick, 1.5, 0], [thud, 0.34, 0], [shell, 2.8, 0.003], [body, 1.5, 0.002]];
    if (v % 3 === 2) layers.push([s.osc('sine', 0.16, xsweep(s.j(3600, 0.2), s.j(1700, 0.2), 0.12), ad(0.004, 28), { fm: { ratio: 2.7, index: 0.6 } }), 0.28, 0.01]);
    return s.mix(D, ...layers);
  }),

  // Beam / plasma on flesh: searing sizzle with a short FM zap.
  def('hit_energy', 'impact', { vars: 6, level: -28, prio: 1, max: 5, minGap: 0.04, pitchVar: 1.5, gainVar: 2, send: 0.1, range: 60 }, (s) => {
    const D = 0.28;
    const sizzle = s.lp(s.am(s.hp(s.noise('white', D, ad(0.003, 20)), 2400), s.j(92, 0.2), 0.75), 7000);
    const zap = s.osc('sine', 0.14, xsweep(s.j(1300, 0.2), 380, 0.1), dec(30), { fm: { ratio: 1.5, index: 3 } });
    const bloom = thump(s, 0.12, 320, 150, 40, 30);
    return s.mix(D, [sizzle, 0.8], [zap, 0.5], [bloom, 0.4]);
  }),

  // Force-field deflection: glassy FM chime over a soft "bwoom".
  def('hit_shield', 'impact', { vars: 5, level: -27, prio: 2, max: 5, minGap: 0.04, pitchVar: 2, send: 0.2, range: 70 }, (s) => {
    const D = 0.45;
    const f = s.j(1250, 0.18);
    const chime = bell(s, D, f, 3.53, 2.4, 13);
    const chime2 = bell(s, D, f * 1.335, 2.71, 1.4, 17);
    const bwoom = s.osc('sine', 0.3, xsweep(330, 170, 0.2), ad(0.01, 14));
    const sparkle = s.bp(s.noise('white', 0.12, dec(40)), s.j(6500, 0.15), 3);
    return s.mix(D, [chime, 0.55], [chime2, 0.3, 0.006], [bwoom, 0.5], [sparkle, 0.35]);
  }),

  // Shield dome collapsing: power-down sweep and a cascade of glass.
  def('shield_break', 'impact', { vars: 3, level: -20, prio: 6, max: 3, minGap: 0.1, send: 0.3, range: 110 }, (s) => {
    const D = 1.1;
    const down = s.osc('sine', 0.6, xsweep(s.j(1900, 0.1), 160, 0.45), ad(0.005, 5), { fm: { ratio: 1.5, index: lsweep(4, 0.5, 0.45) } });
    const burst = s.hp(s.noise('white', 0.2, dec(22)), 2500);
    const shards = s.buf(D);
    s.scatter(shards, 34, 0.01, 0.6, (_i, t) => [bell(s, 0.3, s.r(2800, 9000), 2.3 + s.r(0, 2), 1.5, 26), (1 - t) * s.r(0.3, 1)]);
    const thud = thump(s, 0.3, 140, 50, 20, 12);
    return s.mix(D, [down, 0.5], [burst, 0.5], [shards, 0.22], [thud, 0.7], [snap(s, 5000), 0.6]);
  }),

  def('explosion_small', 'impact', { vars: 5, level: -20, prio: 3, max: 5, minGap: 0.05, pitchVar: 1.2, range: 100 }, (s) => explosion(s, s.r(0, 0.12))),
  def('explosion_medium', 'impact', { vars: 4, level: -16, prio: 5, max: 4, minGap: 0.07, pitchVar: 1, send: 0.22, range: 140 }, (s) => explosion(s, s.r(0.42, 0.55))),
  def('explosion_large', 'impact', { vars: 3, level: -13, prio: 8, max: 3, minGap: 0.12, pitchVar: 0.6, send: 0.3, range: 220 }, (s) => explosion(s, s.r(0.9, 1))),
];
