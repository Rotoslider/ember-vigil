/** Tower SFX recipes. Each is layered: transient + body + tail, with per-variation randomisation. */
import { ad, ahr, dec, lsweep, pts, xsweep } from '../dsp';
import { type SfxDef, def } from './defs';
import { TAU, bell, crackle, lastL, loopLfo, mkLoop, modal, qf, snap, thump, whoosh } from './kit';

export const TOWER_SFX: SfxDef[] = [
  // Twin autocannon: sharp crack, punchy low body, mechanical ring of the recoil sleeve.
  def('sentry_fire', 'tower', { vars: 6, level: -20.5, prio: 3, max: 6, minGap: 0.035, pitchVar: 0.8, range: 80 }, (s) => {
    const p = s.j(1, 0.07);
    const body = thump(s, 0.16, 215 * p, 70 * p, 55, 26);
    const crack = s.sat(s.bp(s.noise('white', 0.12, dec(48)), s.j(1900, 0.15), 0.7), 3);
    const mech = modal(s, 0.14, [[s.j(1370, 0.05), 42, 0.5], [s.j(2230, 0.05), 55, 0.35], [s.j(3410, 0.05), 70, 0.2]]);
    const tail = s.lp(s.noise('pink', 0.26, ad(0.01, 16)), 1100);
    const shell = s.bp(s.noise('white', 0.02, dec(220)), s.j(5200, 0.1), 5); // casing tick
    return s.sat(s.mix(0.28, [body, 0.55], [s.lp(crack, 7000), 1], [snap(s, 3000), 0.6], [mech, 0.34, 0.004], [tail, 0.75, 0.01], [shell, 0.16, s.r(0.07, 0.11)]), 1.6);
  }),

  // Plasma flame cone: roaring band-passed noise, nozzle resonance, fluttering hiss, crackle.
  def('scorch_loop', 'tower', { loop: true, vars: 2, level: -25, max: 5, timeScaled: true, range: 70, send: 0.1 }, (s) => {
    const L = 3.2, xf = 0.5, D = L + xf;
    const w1 = loopLfo(s, L), w2 = loopLfo(s, L, 9);
    const roar = s.bp(s.noise('brown', D, 1), (t) => 520 + 240 * w1(t), 0.8);
    const body = s.lp(s.noise('pink', D, (t) => 0.8 + 0.2 * w2(t)), 1800);
    const hiss = s.am(s.hp(s.noise('white', D, (t) => 0.5 + 0.3 * w2(t * 2)), 3200), 13, 0.35);
    const jet = s.bp(s.noise('white', D, 1), s.j(1250, 0.08), 2.4);
    const crk = crackle(s, D, 46, 1500, 6000, 500, 2);
    const rumble = s.osc('sine', L, qf(58, L), (t) => 0.6 + 0.35 * w1(t * 2));
    const noisy = s.mix(D, [roar, 1.6], [body, 0.5], [hiss, 0.22], [jet, 0.3], [crk, 0.25]);
    return s.sat(mkLoop(s, L, xf, noisy, s.gain(rumble, 0.3)), 1.4);
  }),

  // Focused beam ignition: zip up into the sustained tone.
  def('lance_start', 'tower', { vars: 3, level: -22, max: 4 }, (s) => {
    const D = 0.7;
    const zip = s.osc('sine', D, xsweep(s.j(170, 0.1), 932, 0.17), ad(0.008, 4.5), { fm: { ratio: 2.005, index: lsweep(6, 1.6, 0.25) } });
    const sizzle = s.hp(s.noise('white', D, ad(0.03, 6)), 5200);
    const sub = thump(s, 0.3, 120, 58, 20, 9);
    const lens = bell(s, 0.5, s.j(3136, 0.02), 1.5, 1.2, 7); // lens stack "ting"
    return s.mix(D, [zip, 0.6], [sizzle, 0.3], [sub, 0.6], [snap(s, 4000), 0.5], [lens, 0.18, 0.02]);
  }),

  // Sustained beam: FM core, high lens whine, sizzling air.
  def('lance_loop', 'tower', { loop: true, vars: 2, level: -27, max: 5, range: 70, send: 0.1 }, (s) => {
    const L = 2, xf = 0.4, D = L + xf;
    const w = loopLfo(s, L, 7);
    const f = qf(s.j(233, 0.02), L);
    const core = s.osc('sine', L, f, 0.7, { fm: { ratio: 2, index: (t) => 2.2 + 0.5 * w(t) } });
    const whine = s.osc('sine', L, qf(3136, L), (t) => 0.1 + 0.03 * w(t * 2), { fm: { ratio: 0.5, index: 0.8 } });
    const saws = s.osc('saw', L, f * 2, 0.22);
    const sub = s.osc('sine', L, f / 4, 0.35);
    const sizzle = s.am(s.hp(s.noise('white', D, 0.35), 5200), 116.5, 0.8);
    const air = s.bp(s.noise('pink', D, 0.5), 1400, 1.2);
    const tonal = s.mix(L, [core, 0.5], [whine, 1], [saws, 0.3], [sub, 0.5]);
    return mkLoop(s, L, xf, s.mix(D, [sizzle, 0.35], [air, 0.3]), tonal);
  }),

  // Slow-field emitter: beating low drone with a glassy, breathing shimmer.
  def('stasis_loop', 'tower', { loop: true, level: -30, max: 4, range: 60, send: 0.25 }, (s) => {
    const L = 4, xf = 0.8, D = L + xf;
    const tonal = s.buf(L);
    const slow = loopLfo(s, L, 2);
    for (const [f, g] of [[98, 0.3], [98.25, 0.25], [146.8, 0.25], [196.5, 0.22], [293.7, 0.1]] as const) {
      s.add(tonal, s.osc('sine', L, qf(f, L), (t) => g * (0.75 + 0.25 * slow(t))));
    }
    for (const f of [1568, 2349, 3136, 4186]) {
      const l = loopLfo(s, L, 4);
      s.add(tonal, s.osc('sine', L, qf(s.j(f, 0.004), L), (t) => 0.12 * Math.max(0, l(t)) ** 2 * 4));
    }
    const pulse = s.osc('sine', L, qf(49, L), (t) => 0.2 * (0.5 - 0.5 * Math.cos((TAU * 2 * t) / L)));
    s.add(tonal, pulse);
    const l2 = loopLfo(s, L, 3);
    const glass = s.bp(s.noise('white', D, (t) => 0.5 + 0.5 * l2(t)), 2600, 14);
    const air = s.lp(s.noise('pink', D, 0.2), 500);
    return mkLoop(s, L, xf, s.mix(D, [glass, 1.3], [air, 0.5]), tonal);
  }),

  // Capacitor banks winding up: rising whine, thickening buzz, quickening crackle.
  def('rail_charge', 'tower', { vars: 2, level: -24, max: 3, pitchVar: 0.3 }, (s) => {
    const D = 1.25;
    const whine = s.osc('sine', D, xsweep(s.j(260, 0.05), 2900, D), pts([0, 0], [0.1, 0.3], [D, 1]), { fm: { ratio: 2, index: lsweep(0.3, 1.8, D) } });
    const buzz = s.lp(s.osc('square', D, xsweep(55, 220, D), lsweep(0.2, 0.7, D)), xsweep(500, 4200, D));
    const crk = s.gain(crackle(s, D, 36, 2500, 9000, 700, 4, 0.45), lsweep(0.3, 1, D));
    const hum = s.osc('sine', D, 60, lsweep(0.5, 0.2, D));
    return s.fade(s.mix(D, [whine, 0.5], [buzz, 0.4], [crk, 0.5], [hum, 0.3]), 0.01, 0.015);
  }),

  // Rail slug: supersonic crack, electric zip, heavy thump, ringing rails and a long rumble.
  def('rail_fire', 'tower', { vars: 4, level: -13.5, prio: 6, max: 3, minGap: 0.08, range: 140, send: 0.3 }, (s) => {
    const D = 1.5;
    const p = s.j(1, 0.06);
    const crack = s.lp(s.sat(s.hp(s.noise('white', 0.25, dec(30)), 600), 4), 7500);
    const zip = s.osc('saw', 0.12, xsweep(6500 * p, 280, 0.09), dec(22));
    const body = thump(s, 0.7, 150 * p, 38, 14, 7);
    const ringing = modal(s, 1.3, [[523 * p, 5, 0.5], [1318 * p, 7, 0.4], [2090 * p, 9, 0.3], [3410 * p, 12, 0.2]]);
    const rumble = s.lp(s.noise('brown', 1.3, ad(0.02, 4)), 220);
    const arcs = s.stutter(s.hp(s.noise('white', 0.35, dec(9)), 3000), 180);
    const out = s.mix(D, [snap(s, 5000, 800), 1], [crack, 1.5], [zip, 0.7], [body, 0.6], [ringing, 0.3, 0.01], [rumble, 0.5], [arcs, 0.5, 0.03]);
    return s.verb(s.sat(out, 2.2), { time: 0.9, mix: 0.18, damp: 0.5 });
  }),

  // Pile driver: clank of the hammer, deep ground thump, rolling rumble, settling debris.
  def('quake_slam', 'tower', { vars: 4, level: -14.5, prio: 6, max: 3, minGap: 0.1, range: 130, send: 0.22 }, (s) => {
    const D = 1.6;
    const p = s.j(1, 0.08);
    const clank = modal(s, 0.5, [[310 * p, 16, 0.6], [520 * p, 18, 0.5], [890 * p, 22, 0.4], [1430 * p, 28, 0.3], [2380 * p, 36, 0.15]]);
    const sub = thump(s, 1.2, 78 * p, 29, 9, 3.6);
    const hit = s.lp(s.noise('pink', 0.2, dec(26)), 2600);
    const rumble = s.am(s.lp(s.noise('brown', 1.5, ad(0.03, 3)), 130), 17, 0.5);
    const debris = crackle(s, 1.3, 34, 400, 3500, 260, 2, 1.8);
    const hiss = s.hp(s.noise('white', 0.3, ad(0.04, 14)), 4000); // piston exhaust
    return s.sat(s.mix(D, [clank, 2], [sub, 0.62], [hit, 2.6], [rumble, 0.42], [debris, 1.6, 0.12], [hiss, 0.35, 0.05], [snap(s, 2000), 0.8]), 2);
  }),

  // Wide-bore tube: hollow "thoomp", air blast, breech clank.
  def('mortar_fire', 'tower', { vars: 4, level: -14.5, prio: 6, max: 3, range: 130, send: 0.24 }, (s) => {
    const D = 1;
    const p = s.j(1, 0.07);
    const thoomp = thump(s, 0.7, 130 * p, 46, 18, 7);
    const bark = s.sat(s.bp(s.noise('pink', 0.35, dec(15)), 620 * p, 1.1), 2);
    const tube = s.bp(s.noise('white', 0.4, dec(13)), 225 * p, 7);
    const blast = s.lp(s.noise('pink', 0.4, dec(18)), xsweep(3200, 500, 0.3));
    const clank = modal(s, 0.3, [[640 * p, 30, 0.4], [1120 * p, 38, 0.3], [2760 * p, 50, 0.15]]);
    return s.sat(s.mix(D, [thoomp, 0.6], [tube, 1.1], [bark, 1.1], [blast, 2.8], [clank, 0.7, 0.03], [snap(s, 2500), 0.5]), 1.8);
  }),

  // Incoming shell: falling doppler whistle that cuts off at impact.
  def('mortar_whistle', 'tower', { vars: 3, level: -27, max: 3, pitchVar: 1.2, send: 0.25 }, (s, v) => {
    const D = 1.1 + v * 0.2;
    const f0 = s.j(2100, 0.08);
    const f = (t: number): number => (f0 - 1250 * (t / D) ** 1.6) * (1 + 0.006 * Math.sin(TAU * 19 * t));
    const amp = pts([0, 0], [D * 0.3, 0.35], [D * 0.92, 1], [D, 0]);
    const tone = s.osc('sine', D, f, amp, { fm: { ratio: 1, index: 0.35 } });
    const air = whoosh(s, D, (t) => f(t) * 1.02, amp, 9, 'white');
    return s.mix(D, [tone, 0.5], [air, 1.2]);
  }),

  // Missile cell: ignition bang, rising roar that tears away, hiss.
  def('javelin_launch', 'tower', { vars: 4, level: -20, prio: 5, max: 4, range: 110 }, (s) => {
    const D = 1.3;
    const ignite = s.sat(s.hp(s.noise('white', 0.12, dec(26)), 900), 3);
    const roar = whoosh(s, D, xsweep(s.j(420, 0.1), 1900, 0.7), ad(0.04, 3.2), 0.9);
    const thrust = s.am(s.lp(s.osc('saw', D, xsweep(70, 130, 0.5), ad(0.03, 3.6)), 500), 31, 0.5);
    const hiss = s.hp(s.noise('white', D, ad(0.08, 4.5)), xsweep(2500, 6500, 0.8));
    const pop = thump(s, 0.2, 180, 70, 30, 18);
    return s.sat(s.mix(D, [ignite, 0.7], [roar, 1.3], [thrust, 0.6], [hiss, 0.3], [pop, 0.7]), 1.5);
  }),

  // Tesla coil storing charge: mains-like buzz with restless ticks.
  def('arc_charge_loop', 'tower', { loop: true, level: -31, max: 4, range: 55, send: 0.08 }, (s) => {
    const L = 2, xf = 0.3, D = L + xf;
    const w = loopLfo(s, L, 6);
    const f = qf(100, L);
    const buzz = s.osc('square', L * 2, f, (t) => 0.3 + 0.08 * w(t), { pw: 0.3 });
    const harm = s.osc('saw', L * 2, f * 3, 0.12);
    const hum = s.osc('sine', L * 2, f / 2, 0.15);
    const tonal = lastL(s, s.lp(s.mix(L * 2, [buzz, 1], [harm, 1], [hum, 1]), 2600), L);
    const ticks = crackle(s, D, 26, 3000, 9000, 900, 5);
    const fizz = s.am(s.hp(s.noise('white', D, 0.12), 6000), 100, 0.9);
    return mkLoop(s, L, xf, s.mix(D, [ticks, 0.9], [fizz, 0.8]), tonal);
  }),

  // Chain lightning: ragged, stuttering arc with a hard crack and a buzzing tail.
  def('arc_zap', 'tower', { vars: 6, level: -20, prio: 4, max: 5, minGap: 0.05, pitchVar: 1, range: 100 }, (s) => {
    const D = s.r(0.36, 0.5);
    const arc = s.stutter(s.hp(s.noise('white', D, ad(0.002, 7)), s.j(900, 0.2)), s.r(140, 320), 0.05);
    const buzz = s.stutter(s.fold(s.osc('saw', D, (t) => s.j(115, 0.02) * (1 + 0.3 * Math.sin(TAU * 43 * t)), dec(8)), 2.5), 90, 0.2);
    const crackHi = s.sat(s.bp(s.noise('white', 0.06, dec(90)), s.j(4200, 0.2), 1.2), 4);
    const sub = thump(s, 0.15, 160, 60, 40, 22);
    const fizz = crackle(s, D, 22, 4000, 11000, 1200, 4, 0.8);
    return s.sat(s.mix(D, [arc, 1.1], [buzz, 0.5], [crackHi, 1.1], [sub, 0.6], [fizz, 0.4], [snap(s, 6000, 900), 0.7]), 1.8);
  }),

  // Comms mast: soft sonar ping with a golden fifth and echoes.
  def('beacon_ping', 'tower', { vars: 2, level: -28, prio: 2, max: 3, minGap: 0.2, send: 0.35 }, (s) => {
    const D = 1.2;
    const f = s.j(1318.5, 0.01);
    const a = bell(s, D, (t) => f * (1 + 0.012 * Math.exp(-t * 40)), 2, 1.2, 5.5);
    const b = bell(s, D, f * 1.5, 3, 0.6, 7);
    const blip = thump(s, 0.05, 520, 300, 80, 70);
    return s.delay(s.mix(D, [a, 0.6], [b, 0.25, 0.012], [blip, 0.2]), 0.19, 0.38, 0.4, 3500);
  }),

  // Iris hatch clunk + quad fans spinning up and pulling away.
  def('drone_launch', 'tower', { vars: 3, level: -23, max: 3 }, (s) => {
    const D = 1;
    const f = xsweep(s.j(85, 0.06), 270, 0.6);
    const fans = s.buf(D);
    for (const r of [1, 1.027, 1.061, 1.093]) s.add(fans, s.osc('saw', D, (t) => f(t) * r, ahr(0.15, 0.4, 0.45), { phase: s.rng.next() }), 0, 0.5);
    s.am(s.lp(fans, xsweep(600, 2400, 0.6)), xsweep(11, 34, 0.6), 0.45);
    const wash = whoosh(s, D, xsweep(700, 3200, 0.7), ahr(0.2, 0.3, 0.5), 1.2);
    const clunk = s.mix(0.2, [thump(s, 0.15, 190, 85, 30, 24), 1], [modal(s, 0.15, [[820, 40, 0.4], [1930, 55, 0.25]]), 0.5]);
    return s.mix(D, [fans, 0.6], [wash, 0.5], [clunk, 0.7]);
  }),

  // Warden drone in flight: four slightly detuned rotors beating against each other.
  def('drone_loop', 'tower', { loop: true, level: -31, max: 6, range: 50, timeScaled: true, send: 0.06 }, (s) => {
    const L = 2, xf = 0.3, D = L + xf;
    const rotors = s.buf(L * 2);
    const w = loopLfo(s, L, 4);
    for (const f of [182, 187.5, 191, 196.5]) s.add(rotors, s.osc('saw', L * 2, qf(s.j(f, 0.004), L), (t) => 0.22 + 0.05 * w(t), { phase: s.rng.next() }));
    s.am(s.lp(rotors, 1500), qf(23, L), 0.35);
    const wash = s.hp(s.noise('pink', D, 0.25), 2800);
    return mkLoop(s, L, xf, wash, lastL(s, rotors, L));
  }),
];
