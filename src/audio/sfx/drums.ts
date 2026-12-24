/** The music engine's percussion kit, synthesized like every other sound and rendered by the bank. */
import { ad, ahr, dec, xsweep } from '../dsp';
import { type SfxDef, def } from './defs';
import { bell, modal, snap, thump } from './kit';

const D = { vars: 2, prio: 9, max: 8, minGap: 0, pitchVar: 0, gainVar: 0 } as const;

/** Inharmonic square cluster — the classic metallic cymbal source. */
const CYMBAL_RATIOS = [1, 1.342, 1.2312, 1.6532, 1.9523, 2.1523];

export const DRUM_SFX: SfxDef[] = [
  def('drum_kick', 'internal', { ...D, level: -15 }, (s) => {
    const body = thump(s, 0.42, s.j(165, 0.03), 46, 38, 9.5);
    const knock = s.lp(s.noise('pink', 0.02, dec(180)), 2800);
    return s.sat(s.mix(0.42, [body, 1], [knock, 2.6], [snap(s, 3000, 900, 0.004), 0.6]), 1.6);
  }),
  def('drum_kick_hard', 'internal', { ...D, level: -14 }, (s) => {
    const body = thump(s, 0.3, s.j(210, 0.03), 52, 55, 13);
    const knock = s.bp(s.noise('white', 0.03, dec(140)), 1900, 1);
    return s.sat(s.mix(0.32, [body, 1], [knock, 2.2], [snap(s, 4000, 900, 0.004), 0.7]), 3);
  }),
  def('drum_snare', 'internal', { ...D, vars: 3, level: -17 }, (s) => {
    const tone = s.mix(0.2, [thump(s, 0.16, 260, 185, 40, 24), 1], [s.osc('sine', 0.12, s.j(331, 0.02), dec(32)), 0.5]);
    const wires = s.hp(s.bp(s.noise('white', 0.26, dec(s.r(17, 21))), 2600, 0.6), 900);
    return s.sat(s.mix(0.28, [tone, 0.7], [wires, 1.4], [snap(s, 3500, 700, 0.005), 0.6]), 1.8);
  }),
  def('drum_clap', 'internal', { ...D, level: -19 }, (s) => {
    const out = s.buf(0.3);
    for (const t of [0, 0.011, 0.023]) s.add(out, s.bp(s.noise('white', 0.02, dec(220)), s.j(1500, 0.1), 1.3), t, 0.8);
    s.add(out, s.bp(s.noise('white', 0.25, dec(20)), 1400, 1.1), 0.03, 1);
    return out;
  }),
  def('drum_rim', 'internal', { ...D, level: -22 }, (s) => {
    return s.mix(0.08, [modal(s, 0.08, [[s.j(1720, 0.02), 70, 0.7], [s.j(2950, 0.02), 90, 0.4], [540, 80, 0.5]]), 1], [snap(s, 5000, 1100, 0.003), 0.4]);
  }),
  def('drum_hat', 'internal', { ...D, vars: 3, level: -27 }, (s) => {
    const out = s.buf(0.07);
    const f0 = s.j(4100, 0.03);
    for (const r of CYMBAL_RATIOS) s.add(out, s.osc('square', 0.07, f0 * r, dec(s.r(55, 75))), 0, 0.2);
    return s.hp(s.mix(0.07, [out, 1], [s.noise('white', 0.05, dec(90)), 0.5]), 7000);
  }),
  def('drum_hat_open', 'internal', { ...D, level: -26 }, (s) => {
    const out = s.buf(0.4);
    const f0 = s.j(4100, 0.03);
    for (const r of CYMBAL_RATIOS) s.add(out, s.osc('square', 0.4, f0 * r, dec(9)), 0, 0.2);
    return s.hp(s.mix(0.4, [out, 1], [s.noise('white', 0.4, dec(11)), 0.5]), 6500);
  }),
  def('drum_shaker', 'internal', { ...D, vars: 3, level: -30 }, (s) => {
    return s.bp(s.noise('white', 0.09, ahr(0.02, 0.01, 0.06)), s.j(6200, 0.08), 1.5);
  }),
  def('drum_tom_lo', 'internal', { ...D, level: -17 }, (s) => {
    return s.mix(0.5, [thump(s, 0.5, 150, s.j(82, 0.02), 24, 8), 1], [s.lp(s.noise('pink', 0.05, dec(70)), 1800), 2.2]);
  }),
  def('drum_tom_mid', 'internal', { ...D, level: -18 }, (s) => {
    return s.mix(0.4, [thump(s, 0.4, 215, s.j(124, 0.02), 26, 10), 1], [s.lp(s.noise('pink', 0.05, dec(70)), 2400), 2.2]);
  }),
  def('drum_tom_hi', 'internal', { ...D, level: -19 }, (s) => {
    return s.mix(0.32, [thump(s, 0.32, 300, s.j(176, 0.02), 28, 12), 1], [s.lp(s.noise('pink', 0.04, dec(80)), 3000), 2.2]);
  }),
  // Big skin drum with a stick slap and its own hall.
  def('drum_taiko', 'internal', { ...D, level: -14 }, (s) => {
    const body = thump(s, 1.1, 125, s.j(58, 0.03), 16, 4.4);
    const skin = modal(s, 0.6, [[s.j(142, 0.02), 9, 0.4], [s.j(231, 0.02), 12, 0.25]]);
    const slap = s.bp(s.noise('white', 0.05, dec(90)), 1300, 0.9);
    return s.verb(s.sat(s.mix(1.5, [body, 1], [skin, 0.8], [slap, 2], [snap(s, 2500, 600), 0.7]), 1.7), { time: 1.1, mix: 0.2, size: 1.5 });
  }),
  // Struck iron (Caldera Forge).
  def('drum_anvil', 'internal', { ...D, level: -21 }, (s) => {
    const p = s.j(1, 0.01);
    return s.mix(0.7, [modal(s, 0.7, [[1108 * p, 8, 0.5], [1873 * p, 10, 0.45], [2954 * p, 13, 0.35], [4421 * p, 18, 0.25], [640 * p, 14, 0.3]]), 1], [snap(s, 4000, 800), 0.5]);
  }),
  // Hollow wood (Verdant Reach).
  def('drum_wood', 'internal', { ...D, vars: 3, level: -21 }, (s) => {
    const f = s.j(870, 0.03);
    return s.mix(0.12, [s.osc('sine', 0.12, xsweep(f * 1.15, f, 0.01), dec(48)), 1], [s.osc('sine', 0.08, f * 2.42, dec(80)), 0.3], [snap(s, 2500, 900, 0.004), 0.35]);
  }),
  // Frame drum low "dum" and rim "tek" (Dune Sea).
  def('drum_dum', 'internal', { ...D, level: -16 }, (s) => {
    return s.mix(0.5, [thump(s, 0.5, 138, s.j(74, 0.02), 30, 9), 1], [s.bp(s.noise('white', 0.04, dec(110)), 700, 1.2), 2]);
  }),
  def('drum_tek', 'internal', { ...D, vars: 3, level: -21 }, (s) => {
    return s.mix(0.14, [modal(s, 0.14, [[s.j(980, 0.03), 38, 0.6], [s.j(2140, 0.03), 52, 0.5], [s.j(3900, 0.03), 70, 0.25]]), 1], [s.bp(s.noise('white', 0.03, dec(160)), 3200, 1.2), 0.7]);
  }),
  // Glassy tick (Glacier Line).
  def('drum_ice', 'internal', { ...D, vars: 3, level: -26 }, (s) => {
    return s.mix(0.2, [bell(s, 0.2, s.j(5200, 0.05), 2.76, 1.6, 30), 1], [snap(s, 7000, 1200, 0.003), 0.3]);
  }),
  def('drum_crash', 'internal', { ...D, level: -20 }, (s) => {
    const out = s.buf(2.2);
    const f0 = s.j(3300, 0.03);
    for (const r of CYMBAL_RATIOS) s.add(out, s.osc('square', 2.2, f0 * r, dec(2.2)), 0, 0.14);
    return s.hp(s.mix(2.2, [out, 1], [s.noise('white', 2.2, ad(0.002, 2.6)), 0.7]), 3800);
  }),
  // Transition impact: sub drop + air.
  def('drum_impact', 'internal', { ...D, vars: 1, level: -14 }, (s) => {
    const boom = thump(s, 2.4, 95, 27, 7, 2);
    const air = s.lp(s.noise('pink', 1.6, ad(0.004, 3.2)), xsweep(5000, 250, 0.9));
    return s.verb(s.sat(s.mix(3, [boom, 1], [air, 0.9], [snap(s, 2500, 500), 0.5]), 1.8), { time: 1.8, mix: 0.25, size: 1.8 });
  }),
  // Two-second noise riser that peaks exactly at its end (played so that it lands on a bar line).
  def('drum_riser', 'internal', { ...D, vars: 1, level: -22 }, (s) => {
    const L = 2;
    const air = s.bp(s.noise('white', L, (t) => (t / L) ** 2.2), xsweep(500, 9000, L), 2.2);
    const tone = s.osc('saw', L, xsweep(110, 880, L), (t) => 0.12 * (t / L) ** 2);
    return s.fade(s.mix(L, [air, 1], [s.lp(tone, xsweep(400, 6000, L)), 1]), 0.01, 0.008);
  }),
];
