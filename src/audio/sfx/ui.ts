/** Interface, command and ability SFX. Clean, tonal (D / A centred), short. */
import { type Stereo, type Synth, ad, addStereo, ahr, dec, hann, lsweep, mtof, pts, xsweep } from '../dsp';
import { CHORUS_MOTIF } from './chorus';
import { type SfxDef, def } from './defs';
import { TAU, bell, choir, crackle, modal, snap, thump, whoosh } from './kit';

/** Brass-like tone: detuned saws with an opening low-pass "blat", a small pitch scoop and late vibrato. */
function brass(s: Synth, dur: number, f: number, bright = 2200, voices = 4): Float32Array {
  const rel = Math.min(0.5, dur * 0.3);
  const src = s.stack(
    'saw', dur,
    (t) => f * (1 - 0.03 * Math.exp(-t * 9)) * (1 + 0.004 * Math.sin(TAU * 5.2 * t) * Math.min(1, t / 1.2)),
    ahr(0.06, dur - 0.06 - rel, rel), voices, 11,
  );
  return s.lp(src, pts([0, 300], [0.3, bright], [dur * 0.7, bright * 0.65], [dur, 380]), 1.1);
}

function timpani(s: Synth, f: number): Float32Array {
  return s.mix(1.2, [thump(s, 1.2, f * 1.6, f, 18, 3.6), 1], [s.lp(s.noise('pink', 0.12, dec(40)), 900), 0.6], [modal(s, 1, [[f * 1.5, 5, 0.25], [f * 1.99, 6, 0.15]]), 1]);
}

export const UI_SFX: SfxDef[] = [
  def('ui_hover', 'ui', { vars: 3, level: -36, prio: 5, minGap: 0.03, send: 0 }, (s) => {
    const blip = s.osc('sine', 0.05, xsweep(s.j(1350, 0.03), 1050, 0.03), ad(0.002, 80), { fm: { ratio: 2, index: 0.35 } });
    return s.mix(0.06, [blip, 1], [thump(s, 0.04, 420, 260, 60, 80), 0.35], [snap(s, 4500, 900, 0.004), 0.12]);
  }),

  def('ui_click', 'ui', { vars: 3, level: -29, minGap: 0.03 }, (s) => {
    const tone = s.osc('sine', 0.07, xsweep(s.j(1500, 0.03), 1100, 0.04), dec(85));
    return s.mix(0.09, [snap(s, 4000, 900, 0.004), 0.6], [tone, 0.7], [thump(s, 0.05, 330, 180, 60, 70), 0.6]);
  }),

  def('ui_back', 'ui', { vars: 2, level: -30 }, (s) => {
    const a = s.osc('sine', 0.07, 880, ad(0.003, 55), { fm: { ratio: 2, index: 0.5 } });
    const b = s.osc('sine', 0.1, 587.3, ad(0.003, 40), { fm: { ratio: 2, index: 0.5 } });
    return s.mix(0.18, [a, 0.8], [b, 0.8, 0.065], [snap(s, 5000, 900, 0.004), 0.3]);
  }),

  def('ui_error', 'ui', { vars: 2, level: -29.5 }, (s) => {
    const out = s.buf(0.32);
    const f = s.j(196, 0.015);
    for (let k = 0; k < 2; k++) {
      const pulse = s.mix(0.1, [s.osc('square', 0.1, f, ahr(0.004, 0.07, 0.025)), 0.5], [s.osc('square', 0.1, f * 1.0595, ahr(0.004, 0.07, 0.025)), 0.5]);
      s.add(out, s.lp(pulse, 2800), k * 0.14);
    }
    return out;
  }),

  def('ui_confirm', 'ui', { vars: 2, level: -30 }, (s) => {
    const out: Stereo = [s.buf(0.6), s.buf(0.6)];
    addStereo(s, out, bell(s, 0.5, 880, 2, 1.1, 9), 0, 0.6, -0.25);
    addStereo(s, out, bell(s, 0.5, 1318.5, 2, 0.9, 8), 0.075, 0.6, 0.25);
    addStereo(s, out, snap(s, 5000, 900, 0.004), 0, 0.2, 0);
    return out;
  }),

  // Tower socketed onto its pad: thock, latch, short servo.
  def('build_place', 'ui', { vars: 3, level: -28, pitchVar: 0.5, verb: 'env', send: 0.12 }, (s) => {
    const thock = thump(s, 0.2, s.j(165, 0.08), 85, 30, 22);
    const latch = modal(s, 0.12, [[s.j(1250, 0.06), 50, 0.5], [s.j(2650, 0.06), 65, 0.3], [s.j(3900, 0.06), 80, 0.2]]);
    const servo = s.bp(s.osc('saw', 0.16, xsweep(200, 420, 0.14), ahr(0.01, 0.1, 0.05)), 900, 2);
    const dust = s.lp(s.noise('pink', 0.15, dec(28)), 1200);
    return s.mix(0.42, [thock, 0.5], [latch, 0.8, 0.012], [servo, 0.4, 0.09], [dust, 0.6], [snap(s, 3500), 0.5]);
  }),

  // Construction complete: power rises, armour locks, a bright two-note chime.
  def('build_done', 'ui', { vars: 2, level: -28, verb: 'env', send: 0.15 }, (s) => {
    const D = 1;
    const rise = s.lp(s.osc('saw', 0.5, xsweep(110, 440, 0.4), ahr(0.02, 0.32, 0.16)), xsweep(400, 3500, 0.4));
    const clank = s.mix(0.3, [modal(s, 0.3, [[700, 26, 0.5], [1480, 34, 0.35], [2900, 48, 0.2]]), 1], [thump(s, 0.2, 150, 70, 28, 20), 1.2]);
    const out = s.mix(D, [rise, 0.35], [clank, 0.6, 0.4], [bell(s, 0.55, 1318.5, 2, 1.2, 7), 0.4, 0.42], [bell(s, 0.5, 1760, 2, 1, 7), 0.35, 0.52]);
    return s.widen(out, 0.25, 9);
  }),

  // Mark upgrade: a bigger power swell and a rising three-note arpeggio with sparkle.
  def('upgrade_done', 'ui', { vars: 2, level: -28, verb: 'env', send: 0.18 }, (s) => {
    const D = 1.4;
    const out: Stereo = [s.buf(D), s.buf(D)];
    const swell = s.lp(s.stack('saw', 0.6, xsweep(110, 220, 0.5), ahr(0.05, 0.35, 0.2), 3, 14), xsweep(300, 5000, 0.5));
    const shimmer = whoosh(s, 0.7, xsweep(1500, 9000, 0.55), ahr(0.3, 0.1, 0.3), 3, 'white');
    const clank = s.mix(0.3, [modal(s, 0.3, [[620, 24, 0.5], [1380, 30, 0.35], [3100, 44, 0.2]]), 1], [thump(s, 0.25, 130, 60, 24, 16), 1.3]);
    for (const ch of out) {
      s.add(ch, swell, 0, 0.3);
      s.add(ch, shimmer, 0, 0.3);
      s.add(ch, clank, 0.5, 0.6);
    }
    [81, 85, 88, 93].forEach((m, i) => addStereo(s, out, bell(s, 0.8, mtof(m), 2, 1.2, 5.5), 0.52 + i * 0.075, 0.4, (i / 3) * 1.4 - 0.7));
    return out;
  }),

  // Sold: servo winds down, flux chimes back into the bank, casing drops.
  def('sell', 'ui', { vars: 2, level: -28, verb: 'env', send: 0.12 }, (s) => {
    const servo = s.bp(s.osc('saw', 0.3, xsweep(520, 150, 0.26), ahr(0.01, 0.2, 0.09)), 1000, 1.5);
    const c1 = bell(s, 0.35, 2093, 2.4, 1.1, 14);
    const c2 = bell(s, 0.4, 1568, 2.4, 1.1, 12);
    const clunk = thump(s, 0.2, 140, 70, 28, 20);
    return s.mix(0.65, [servo, 0.3], [c1, 0.4, 0.16], [c2, 0.4, 0.25], [clunk, 0.8, 0.02], [snap(s, 3500), 0.3]);
  }),

  // The Vigil's war horn: wave incoming.
  def('wave_horn', 'ui', { vars: 2, level: -16.5, dip: 0.55, prio: 10, max: 2, minGap: 0.5, verb: 'outdoor', send: 0.35 }, (s, v) => {
    const D = 3.6;
    const horn = (f: number, dur: number, bright: number): Float32Array => brass(s, dur, f, bright);
    const mono = s.buf(D);
    const blasts: [number, number][] = v === 0 ? [[0, 2.5]] : [[0, 0.55], [0.7, 2]];
    for (const [t, d] of blasts) {
      s.add(mono, horn(73.42, d, 2200), t, 1);
      s.add(mono, horn(110, d, 1900), t, 0.7);
      s.add(mono, horn(146.83, d, 1700), t + 0.01, 0.5);
      s.add(mono, timpani(s, 55), t, 0.8);
    }
    s.formants(mono, [[520, 2, 1], [1300, 3, 0.5]], 0.6);
    return s.widen(s.verb(s.sat(mono, 1.5), { time: 2.2, mix: 0.3, size: 2, damp: 0.5 }), 0.3, 19);
  }),

  // Wave survived: a bright D-major add9 flourish over a warm swell.
  def('wave_clear', 'ui', { vars: 2, level: -21.5, dip: 0.4, prio: 10, max: 2, minGap: 0.5, send: 0.2 }, (s) => {
    const D = 2.4;
    const out: Stereo = [s.buf(D), s.buf(D)];
    [74, 78, 81, 88, 86, 93].forEach((m, i) => addStereo(s, out, bell(s, 1.5, mtof(m), 2, 1.2, 3.4), 0.06 + i * 0.07, 0.36, Math.sin(i * 1.7) * 0.6));
    const pad = s.lp(s.mix(2, [s.stack('saw', 2, 146.83, ahr(0.15, 0.9, 0.95), 3, 10), 0.4], [s.stack('saw', 2, 220, ahr(0.2, 0.85, 0.95), 3, 10), 0.3], [s.stack('saw', 2, 369.99, ahr(0.25, 0.8, 0.95), 2, 8), 0.2]), pts([0, 400], [0.5, 2600], [2, 500]));
    const air = whoosh(s, 0.8, xsweep(1200, 8000, 0.6), ahr(0.4, 0.1, 0.3), 2.5, 'white');
    const st = s.widen(s.mix(D, [pad, 0.7], [air, 0.25], [timpani(s, 73.42), 0.6, 0.04]), 0.3, 13);
    s.add(out[0], st[0]);
    s.add(out[1], st[1]);
    return out;
  }),

  def('flux_tick', 'ui', { vars: 4, level: -32, prio: 4, max: 4, minGap: 0.02, pitchVar: 1.5, send: 0.03 }, (s) => {
    const f = s.j(1318.5, 0.04);
    return s.mix(0.14, [bell(s, 0.13, f, 2.4, 1.1, 42), 0.7], [bell(s, 0.09, f * 1.5, 2, 0.6, 55), 0.35, 0.012], [snap(s, 6000, 1200, 0.003), 0.1]);
  }),

  def('ability_ready', 'ui', { vars: 2, level: -23.5, dip: 0.35, send: 0.15 }, (s) => {
    const D = 0.8;
    const out: Stereo = [s.buf(D), s.buf(D)];
    const note = (f: number): Float32Array => s.mix(0.5, [bell(s, 0.5, f, 2, 1.4, 7), 0.6], [s.lp(s.osc('saw', 0.5, f / 2, ad(0.01, 9)), 2400), 0.25]);
    addStereo(s, out, note(659.26), 0, 0.6, -0.2);
    addStereo(s, out, note(880), 0.1, 0.6, 0.2);
    addStereo(s, out, bell(s, 0.4, 2637, 2, 0.8, 9), 0.1, 0.16, 0);
    addStereo(s, out, crackle(s, 0.4, 12, 5000, 11000, 900, 5), 0.1, 0.25, 0);
    addStereo(s, out, whoosh(s, 0.3, xsweep(800, 4000, 0.25), hann(0.3), 2, 'white'), 0, 0.15, 0);
    return out;
  }),

  // Orbital Lance acquiring: rising targeting whine, quickening lock beeps, gathering rumble.
  def('orbital_charge', 'ui', { vars: 2, level: -21, dip: 0.4, prio: 10, max: 2, minGap: 0.3, verb: 'outdoor', send: 0.2 }, (s) => {
    const D = 2.2;
    const whine = s.osc('sine', D, xsweep(s.j(210, 0.04), 3300, D), pts([0, 0], [0.2, 0.3], [D, 1]), { fm: { ratio: 2, index: lsweep(0.2, 2, D) } });
    const rumble = s.lp(s.noise('brown', D, (t) => (t / D) ** 2), 180);
    const air = whoosh(s, D, xsweep(400, 6000, D), (t) => (t / D) ** 1.5, 1.5);
    const beeps = s.buf(D);
    let t = 0.1, gap = 0.3;
    while (t < D - 0.06) {
      s.add(beeps, s.osc('sine', 0.045, 1760, hann(0.045)), t, 0.5);
      t += gap;
      gap = Math.max(0.055, gap * 0.82);
    }
    const mono = s.fade(s.mix(D, [whine, 0.4], [rumble, 1.2], [air, 0.4], [beeps, 0.6]), 0.01, 0.02);
    return s.widen(mono, 0.3, 14);
  }),

  // Orbital Lance: the sky cracks, a column of fire roars, the ground answers.
  def('orbital_strike', 'ui', { vars: 2, level: -14, dip: 0.7, prio: 10, max: 2, minGap: 0.3, verb: 'outdoor', send: 0.4 }, (s) => {
    const D = 4.6;
    const sky = s.sat(s.hp(s.noise('white', 0.25, dec(16)), xsweep(8000, 900, 0.12)), 4);
    const beamTone = s.osc('saw', 1, (t) => 82 * (1 + 0.02 * Math.sin(TAU * 31 * t)), ahr(0.01, 0.75, 0.24));
    const beamAir = s.am(s.bp(s.noise('white', 1, ahr(0.01, 0.75, 0.24)), 1100, 0.9), 61, 0.7);
    const beamHi = s.osc('sine', 1, 2637, ahr(0.01, 0.7, 0.29), { fm: { ratio: 2.005, index: 3 } });
    const boom = thump(s, 3.4, 58, 20, 3.4, 1.5);
    const blast = s.lp(s.noise('pink', 2.4, ad(0.005, 2)), xsweep(6000, 220, 1.2));
    const roll = s.am(s.lp(s.noise('brown', 3.6, ad(0.2, 1.1)), 110), 13, 0.4);
    const debris = crackle(s, 2.6, 110, 250, 5000, 220, 2, 1.6);
    const mono = s.sat(s.mix(D, [snap(s, 4000, 600), 1], [sky, 1.3], [beamTone, 0.4], [beamAir, 1.1], [beamHi, 0.15], [boom, 1, 0.05], [blast, 1.5, 0.03], [roll, 0.7, 0.1], [debris, 0.5, 0.25]), 2.6);
    return s.widen(s.verb(mono, { time: 2.6, mix: 0.25, size: 2, damp: 0.55 }), 0.3, 23);
  }),

  // Overclock: ratcheting spin-up into a bright power chord.
  def('overclock', 'ui', { vars: 2, level: -22, prio: 10, max: 2, minGap: 0.3, verb: 'env', send: 0.2 }, (s) => {
    const D = 1.3;
    const rate = xsweep(9, 60, 0.7);
    let ph = 0;
    const gate = (t: number): number => {
      ph += rate(t) / s.sr;
      return t > 0.72 ? 0 : (ph % 1) < 0.5 ? 1 : 0.15;
    };
    const spin = s.lp(s.osc('saw', 0.75, xsweep(150, 900, 0.7), gate), xsweep(800, 6000, 0.7));
    const chord = s.lp(s.mix(0.6, [s.stack('saw', 0.6, 220, ad(0.005, 5), 3, 12), 0.5], [s.stack('saw', 0.6, 329.63, ad(0.005, 5), 3, 12), 0.4], [s.stack('saw', 0.6, 440, ad(0.005, 5.5), 2, 9), 0.3]), xsweep(6000, 900, 0.5));
    const sparkle = crackle(s, 0.5, 20, 5000, 12000, 900, 5, 1.4);
    const hit = thump(s, 0.3, 160, 60, 22, 12);
    return s.widen(s.mix(D, [spin, 0.4], [chord, 0.6, 0.7], [sparkle, 0.3, 0.7], [hit, 0.8, 0.7], [snap(s, 4000), 0.4, 0.7]), 0.3, 11);
  }),

  // Recall Pulse: every loose core is pulled home — reversed chimes rushing inward to a soft landing.
  def('recall', 'ui', { vars: 2, level: -22, prio: 10, max: 2, minGap: 0.3, send: 0.3 }, (s) => {
    const D = 1.9;
    const out: Stereo = [s.buf(D), s.buf(D)];
    [69, 76, 81, 85].forEach((m, i) => {
      const rev = s.reverse(bell(s, 0.9, mtof(m), 2, 1.5, 4.5));
      addStereo(s, out, rev, 0.1 + i * 0.03, 0.35, i % 2 ? 0.7 : -0.7);
    });
    const suck = whoosh(s, 1, xsweep(5000, 500, 0.95), (t) => (t / 1) ** 2, 2, 'white');
    const land = s.mix(0.8, [thump(s, 0.4, 150, 55, 18, 9), 1], [bell(s, 0.8, 880, 2, 1.2, 5), 0.5], [bell(s, 0.8, 1108.7, 2, 1, 5.5), 0.35]);
    addStereo(s, out, suck, 0, 0.4, 0);
    addStereo(s, out, land, 1.02, 0.7, 0);
    return out;
  }),

  // Medal / result hit: ♭VI – ♭VII – I fanfare in D with timpani and a bell crown.
  def('victory_sting', 'ui', { vars: 1, level: -18, prio: 10, max: 1, minGap: 1, send: 0.25, verb: 'outdoor' }, (s) => {
    const D = 4.2;
    const mono = s.buf(D);
    const chords: [number, number, number[]][] = [
      [0, 0.34, [46, 53, 58, 62]],
      [0.34, 0.34, [48, 55, 60, 64]],
      [0.68, 2.4, [50, 57, 62, 66, 69]],
    ];
    for (const [t, d, notes] of chords) {
      notes.forEach((m, i) => s.add(mono, brass(s, d, mtof(m), 2600 - i * 150, 3), t, 0.4));
      s.add(mono, timpani(s, mtof(notes[0] - 12)), t, 0.7);
    }
    const swell = s.hp(s.noise('white', 0.7, (t) => (t / 0.7) ** 2), 5000);
    s.add(mono, swell, 0, 0.12);
    const crash = s.hp(s.noise('white', 2.2, dec(2.2)), 3800);
    s.add(mono, crash, 0.68, 0.16);
    const st = s.widen(s.verb(s.sat(mono, 1.3), { time: 2, mix: 0.25, size: 1.8 }), 0.3, 17);
    [74, 78, 81, 86, 90].forEach((m, i) => addStereo(s, st, bell(s, 1.6, mtof(m), 2, 1.1, 2.8), 0.7 + i * 0.08, 0.2, (i / 4) * 1.4 - 0.7));
    return st;
  }),

  // The Hearth goes dark: low brass falls i – ♭VI – ♭II while the Chorus sings its motif over the ruin.
  def('defeat_sting', 'ui', { vars: 1, level: -18, prio: 10, max: 1, minGap: 1, send: 0.3, verb: 'cathedral' }, (s) => {
    const D = 5.4;
    const mono = s.buf(D);
    const chords: [number, number, number[]][] = [
      [0, 1.1, [38, 45, 50, 53]],
      [1.05, 1.1, [34, 46, 50, 53]],
      [2.1, 2.4, [39, 46, 51, 55]],
    ];
    for (const [t, d, notes] of chords) notes.forEach((m, i) => s.add(mono, brass(s, d, mtof(m), 1300 - i * 120, 3), t, 0.45));
    s.add(mono, thump(s, 2.6, 62, 22, 5, 1.8), 0, 1.1);
    s.add(mono, thump(s, 2.6, 55, 20, 5, 1.6), 2.1, 1.1);
    CHORUS_MOTIF.slice(0, 4).forEach((semi, i) => {
      s.add(mono, choir(s, 0.95, mtof(62 + semi), ahr(0.15, 0.45, 0.35), 'u', 'a', 4, 18), 0.5 + i * 0.52, 0.32);
    });
    s.add(mono, choir(s, 2.2, mtof(63), ahr(0.3, 0.9, 1), 'a', 'o', 5, 22), 2.6, 0.32);
    return s.widen(s.verb(s.sat(mono, 1.4), { time: 3, mix: 0.35, size: 2, damp: 0.5 }), 0.35, 21);
  }),
];

/** Not part of the public SFX_IDS: comms squelch blips played around voice lines. */
export const INTERNAL_SFX: SfxDef[] = [
  def('comms_open', 'internal', { vars: 2, level: -30 }, (s) => {
    const sq = s.bp(s.noise('white', 0.07, ahr(0.002, 0.04, 0.028)), 2300, 1.2);
    const blip = s.osc('sine', 0.05, 1245, hann(0.05));
    return s.crush(s.mix(0.12, [sq, 0.6], [blip, 0.5, 0.05]), 7, 2);
  }),
  def('comms_close', 'internal', { vars: 2, level: -32 }, (s) => {
    const blip = s.osc('sine', 0.045, 932, hann(0.045));
    const sq = s.bp(s.noise('white', 0.09, ad(0.002, 40)), 2000, 1.2);
    return s.crush(s.mix(0.14, [blip, 0.5], [sq, 0.6, 0.04]), 7, 2);
  }),
];
