/**
 * The score, as data: scales, chord progressions, themes, arpeggio / bass / drum patterns,
 * per-biome palettes, per-state arrangements and the victory / defeat stingers.
 */
import type { MusicState } from '../../core/engine';

export type Mood = 'calm' | 'battle' | 'dire';
export type ChordQ = 'm' | 'M' | 'm7' | 'M7' | 'm9' | 'add9' | 'sus2' | 'sus4' | 'dim' | '5' | '7';
/** [root in semitones above the tonic, quality] — one chord per bar. */
export type Chord = readonly [root: number, q: ChordQ];

export const CHORD_TONES: Record<ChordQ, readonly number[]> = {
  m: [0, 3, 7], M: [0, 4, 7], m7: [0, 3, 7, 10], M7: [0, 4, 7, 11], m9: [0, 3, 7, 10, 14], add9: [0, 4, 7, 14],
  sus2: [0, 2, 7], sus4: [0, 5, 7], dim: [0, 3, 6], '5': [0, 7, 12], '7': [0, 4, 7, 10],
};

export const SCALES = {
  dorian: [0, 2, 3, 5, 7, 9, 10],
  aeolian: [0, 2, 3, 5, 7, 8, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  phrygDom: [0, 1, 4, 5, 7, 8, 10],
  harmMinor: [0, 2, 3, 5, 7, 8, 11],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  major: [0, 2, 4, 5, 7, 9, 11],
} as const;

export type PadStyle = 'warm' | 'glass' | 'drone' | 'dark' | 'lush';
export type PluckStyle = 'marimba' | 'bell' | 'oud' | 'square' | 'saw';
export type LeadStyle = 'flute' | 'glass' | 'reed' | 'brass' | 'saw';

/** Drum roles → kit pieces (bank ids without the `drum_` prefix). */
export interface Kit { kick: string; snare: string; hat: string; open: string; perc: string; tom: [string, string, string]; big: string }

export interface BiomePalette {
  /** MIDI note of the tonic in octave 2 (bass register). */
  tonic: number;
  scale: Record<Mood, readonly number[]>;
  prog: Record<Mood, readonly Chord[]>;
  /** BPM offset applied to every state's tempo range. */
  tempo: number;
  /** 0–0.3: how late the off-beat 16ths land. */
  swing: number;
  pad: PadStyle;
  pluck: PluckStyle;
  lead: LeadStyle;
  kit: Kit;
  /** Arpeggio shapes: indices into the chord ladder (−1 = rest), 16 steps. */
  arps: readonly (readonly number[])[];
  /** Delay send for plucks/leads 0–1. */
  echo: number;
}

const ARP_RISE = [0, 2, 4, 2, 1, 2, 4, 2, 0, 2, 4, 2, 1, 2, 5, 4];
const ARP_WAVE = [0, 1, 2, 3, 4, 5, 4, 3, 2, 1, 2, 3, 4, 3, 2, 1];
const ARP_SYNC = [0, -1, 2, 4, -1, 2, 4, -1, 0, -1, 2, 5, -1, 4, 2, -1];
const ARP_BROKEN = [0, -1, -1, 2, -1, -1, 4, -1, 3, -1, -1, 2, -1, 4, -1, -1];
const ARP_ROLL = [0, 2, 3, 0, 2, 3, 0, 2, 4, 2, 3, 4, 2, 3, 5, 3];
const ARP_OCT = [0, 3, 0, 3, 1, 4, 1, 4, 2, 5, 2, 5, 1, 4, 2, 3];

/** Five biomes, five keys and colours — the same themes heard through different modes and instruments. */
export const BIOMES_MUSIC: Record<string, BiomePalette> = {
  // Verdant Reach — D Dorian: warm pads, marimba plucks, flute lead, wood percussion.
  verdant: {
    tonic: 38, tempo: 0, swing: 0.1, pad: 'warm', pluck: 'marimba', lead: 'flute', echo: 0.3,
    scale: { calm: SCALES.dorian, battle: SCALES.dorian, dire: SCALES.phrygian },
    prog: {
      calm: [[0, 'm9'], [3, 'M7'], [5, 'M'], [10, 'add9']],
      battle: [[0, 'm'], [0, 'm'], [10, 'M'], [5, 'M'], [0, 'm'], [0, 'm'], [3, 'M'], [10, 'M']],
      dire: [[0, 'm'], [1, 'M'], [0, 'm'], [8, 'M'], [0, 'm'], [1, 'M'], [10, 'm'], [7, 'dim']],
    },
    kit: { kick: 'kick', snare: 'snare', hat: 'shaker', open: 'hat_open', perc: 'wood', tom: ['tom_lo', 'tom_mid', 'tom_hi'], big: 'taiko' },
    arps: [ARP_RISE, ARP_BROKEN, ARP_ROLL],
  },
  // Glacier Line — F♯ Aeolian: glassy pads and bells, sparse and wide.
  glacier: {
    tonic: 42, tempo: -6, swing: 0, pad: 'glass', pluck: 'bell', lead: 'glass', echo: 0.5,
    scale: { calm: SCALES.aeolian, battle: SCALES.aeolian, dire: SCALES.harmMinor },
    prog: {
      calm: [[0, 'm9'], [8, 'M7'], [3, 'add9'], [10, 'sus2']],
      battle: [[0, 'm'], [8, 'M'], [3, 'M'], [10, 'M'], [0, 'm'], [8, 'M'], [5, 'm'], [7, 'm']],
      dire: [[0, 'm'], [8, 'M'], [1, 'M'], [7, 'M'], [0, 'm'], [6, 'dim'], [8, 'M'], [7, '7']],
    },
    kit: { kick: 'kick', snare: 'clap', hat: 'ice', open: 'hat_open', perc: 'rim', tom: ['tom_lo', 'tom_mid', 'tom_hi'], big: 'taiko' },
    arps: [ARP_BROKEN, ARP_WAVE, ARP_SYNC],
  },
  // Dune Sea — E Phrygian dominant: drone fifths, plucked strings, a reed lead, frame drums.
  dunes: {
    tonic: 40, tempo: 2, swing: 0.06, pad: 'drone', pluck: 'oud', lead: 'reed', echo: 0.25,
    scale: { calm: SCALES.phrygDom, battle: SCALES.phrygDom, dire: SCALES.phrygian },
    prog: {
      calm: [[0, 'M'], [1, 'M'], [0, 'sus4'], [10, 'm']],
      battle: [[0, '5'], [0, '5'], [1, 'M'], [0, 'M'], [0, '5'], [10, 'm'], [1, 'M'], [0, 'M']],
      dire: [[0, 'm'], [1, 'M'], [10, 'm'], [1, 'M'], [0, 'm'], [5, 'm'], [1, 'M'], [0, '5']],
    },
    kit: { kick: 'dum', snare: 'tek', hat: 'shaker', open: 'hat_open', perc: 'tek', tom: ['dum', 'tom_mid', 'tek'], big: 'taiko' },
    arps: [ARP_ROLL, ARP_SYNC, ARP_RISE],
  },
  // Caldera Forge — C harmonic minor: dark pads, driven square plucks, brass lead, iron and taiko.
  caldera: {
    tonic: 36, tempo: 4, swing: 0, pad: 'dark', pluck: 'square', lead: 'brass', echo: 0.2,
    scale: { calm: SCALES.aeolian, battle: SCALES.harmMinor, dire: SCALES.phrygian },
    prog: {
      calm: [[0, 'm9'], [8, 'M7'], [5, 'm'], [7, 'm']],
      battle: [[0, 'm'], [0, 'm'], [8, 'M'], [7, 'M'], [0, 'm'], [3, 'M'], [8, 'M'], [7, '7']],
      dire: [[0, 'm'], [6, 'M'], [0, 'm'], [1, 'M'], [0, 'm'], [6, 'M'], [8, 'M'], [7, '7']],
    },
    kit: { kick: 'kick_hard', snare: 'snare', hat: 'hat', open: 'hat_open', perc: 'anvil', tom: ['tom_lo', 'tom_mid', 'tom_hi'], big: 'taiko' },
    arps: [ARP_OCT, ARP_SYNC, ARP_ROLL],
  },
  // Orbital Hearth — A Aeolian: lush supersaw pads, analog arps, saw lead, electronic kit.
  orbital: {
    tonic: 33, tempo: 2, swing: 0, pad: 'lush', pluck: 'saw', lead: 'saw', echo: 0.45,
    scale: { calm: SCALES.aeolian, battle: SCALES.aeolian, dire: SCALES.phrygian },
    prog: {
      calm: [[0, 'm9'], [5, 'm7'], [8, 'M7'], [7, 'sus4']],
      battle: [[0, 'm'], [8, 'M'], [3, 'M'], [10, 'M'], [0, 'm'], [8, 'M'], [5, 'm'], [7, 'M']],
      dire: [[0, 'm'], [1, 'M'], [8, 'M'], [7, 'M'], [0, 'm'], [1, 'M'], [5, 'm'], [7, '7']],
    },
    kit: { kick: 'kick_hard', snare: 'clap', hat: 'hat', open: 'hat_open', perc: 'rim', tom: ['tom_lo', 'tom_mid', 'tom_hi'], big: 'impact' },
    arps: [ARP_WAVE, ARP_OCT, ARP_SYNC],
  },
};

/** A melody note: [start step (16ths from phrase start), length in steps, scale degree (0 = tonic, may be negative)]. */
export type ThemeNote = readonly [step: number, len: number, degree: number];

/**
 * The Vigil theme (4 bars): a rising fifth that settles home — 5̂ 6̂ 3̂ | 1̂ 2̂ 5̂↓ | 3̂ 4̂ 2̂ | 1̂.
 * Long notes are snapped to the nearest chord tone at play time so it sits on every progression.
 */
export const THEME_A: readonly ThemeNote[] = [
  [0, 6, 4], [6, 2, 5], [8, 8, 2],
  [16, 6, 0], [22, 2, 1], [24, 8, -3],
  [32, 6, 2], [38, 2, 3], [40, 8, 1],
  [48, 14, 0],
];
/** Answer phrase: climbs to the octave and falls back by step. */
export const THEME_B: readonly ThemeNote[] = [
  [0, 4, 4], [4, 4, 5], [8, 6, 7], [14, 2, 6],
  [16, 8, 4], [24, 4, 2], [28, 4, 3],
  [32, 6, 5], [38, 2, 4], [40, 4, 2], [44, 4, 1],
  [48, 12, 0],
];
/** Combat riff (2 bars, tighter rhythm) built from the theme's head. */
export const THEME_RIFF: readonly ThemeNote[] = [
  [0, 3, 4], [3, 3, 5], [6, 2, 4], [8, 4, 2], [12, 2, 1], [14, 2, 2],
  [16, 3, 0], [19, 3, 1], [22, 2, 2], [24, 6, 4],
];

/** Bass patterns, 16 steps: r root, f fifth, o octave, R accented root, _ tie, . rest. */
export const BASS: Record<string, string> = {
  whole: 'r_______________',
  pulse: 'r_______r___r___',
  walk: 'r_______..r_f___',
  eighths: 'r.r.r.r.r.r.f.r.',
  drive: 'r.rr.rr.r.rr.rro',
  gallop: 'rrorrrorrrorrfro',
  heavy: 'R__.r.R__.r.rf..',
};

/** Drum grooves: X accent, x hit, o soft, - ghost, . rest. Rows are kit roles. */
export interface Groove { kick?: string; snare?: string; hat?: string; open?: string; perc?: string; big?: string; tom?: string }
export const GROOVES: Record<string, readonly Groove[]> = {
  none: [{}, {}, {}],
  pulse: [
    { kick: 'o...............' },
    { kick: 'x.......o.......', hat: '..o...o...o...o.' },
    { kick: 'x.......x.......', hat: 'o.o.o.o.o.o.o.o.', perc: '......o.......o.' },
  ],
  build: [
    { kick: 'x.........o.....', hat: 'o...o...o...o.o.' },
    { kick: 'X.....x...X.....', perc: '....x.......x..o', hat: 'x.o.x.o.x.o.x.oo' },
    { kick: 'X.....x...X..x..', perc: '....x..o....x.oo', hat: 'x.oxx.o.x.oxx.oo', snare: '............-...' },
  ],
  combat: [
    { kick: 'X...x...X...x...', snare: '....X.......X...', hat: 'x.x.x.x.x.x.x.x.' },
    { kick: 'X..x..x.X..x..x.', snare: '....X..-....X.-.', hat: 'x-x-x-x-x-x-x-xo', open: '..............x.' },
    { kick: 'X.x.x.x.X.x.x.xx', snare: '....X..x.x..X..x', hat: 'xxxxxxxxxxxxxxxx', open: '..x...x...x...x.', big: 'X.....x.....x...', perc: '...x......x.....' },
  ],
  crisis: [
    { kick: 'X.xX..x.X.xX..x.', snare: '....X.......X...', hat: 'x-x-x-x-x-x-x-x-', tom: 'x..x..x.x..x..x.' },
    { kick: 'X.xX..x.X.xX..xx', snare: '....X.......X..x', hat: 'xxxxxxxxxxxxxxxx', tom: 'x.xx.xx.x.xx.xxx', big: 'X.......x.......' },
    { kick: 'X.xX.xx.X.xX.xxx', snare: '....X..x....X.xx', hat: 'xxxxxxxxxxxxxxxx', open: '..x...x...x...x.', tom: 'x.xx.xx.x.xx.xxx', big: 'X..x..x.X..x..x.', perc: '....x.......x...' },
  ],
  boss: [
    { kick: 'X.....x..x......', snare: '........X.......', hat: 'x...x...x...x...', big: 'X.........x.....' },
    { kick: 'X.....x..x....x.', snare: '........X.......', hat: 'x.x.x.x.x.x.x.x.', big: 'X..x..x...X.x...', perc: '....x.......x...' },
    { kick: 'X..x..x..x..x.x.', snare: '........X.....-x', hat: 'x.x.x.x.x.x.x.x.', open: '....x.......x...', big: 'X..x..x...X.x.xx', perc: '....x.......x...', tom: '..........x..x.x' },
  ],
};

export interface StateScore {
  mood: Mood;
  /** BPM at intensity 0 and 1. */
  tempo: readonly [number, number];
  /** Intensity at which each layer enters (≥ 2 = never). */
  enter: { pad: number; bass: number; arp: number; ost: number; lead: number; brass: number; drums: number };
  /** Bass pattern per intensity tier. */
  bass: readonly [string, string, string];
  groove: string;
  /** Arpeggio speed: every N-th 16th step. */
  arpDiv: 1 | 2;
  /** Baseline level of the Chorus motif layer before `threat` is added. */
  chorus: number;
  /** Overall level trim for the state. */
  level: number;
}

const NEVER = 2;
export const STATES: Record<MusicState, StateScore> = {
  silent: { mood: 'calm', tempo: [80, 80], enter: { pad: NEVER, bass: NEVER, arp: NEVER, ost: NEVER, lead: NEVER, brass: NEVER, drums: NEVER }, bass: ['whole', 'whole', 'whole'], groove: 'none', arpDiv: 2, chorus: 0, level: 0 },
  menu: { mood: 'calm', tempo: [72, 80], enter: { pad: 0, bass: 0, arp: 0.2, ost: NEVER, lead: 0.35, brass: NEVER, drums: NEVER }, bass: ['whole', 'whole', 'walk'], groove: 'none', arpDiv: 2, chorus: 0, level: 0.9 },
  briefing: { mood: 'calm', tempo: [84, 90], enter: { pad: 0, bass: 0, arp: 0.45, ost: NEVER, lead: NEVER, brass: NEVER, drums: 0.25 }, bass: ['pulse', 'pulse', 'pulse'], groove: 'pulse', arpDiv: 2, chorus: 0.12, level: 0.8 },
  build: { mood: 'calm', tempo: [92, 104], enter: { pad: 0, bass: 0.1, arp: 0.2, ost: 0.75, lead: 0.85, brass: NEVER, drums: 0.3 }, bass: ['walk', 'walk', 'eighths'], groove: 'build', arpDiv: 2, chorus: 0, level: 0.72 },
  combat: { mood: 'battle', tempo: [112, 132], enter: { pad: 0, bass: 0, arp: 0.25, ost: 0.35, lead: 0.6, brass: 0.8, drums: 0 }, bass: ['eighths', 'drive', 'gallop'], groove: 'combat', arpDiv: 1, chorus: 0, level: 1 },
  crisis: { mood: 'dire', tempo: [134, 146], enter: { pad: 0, bass: 0, arp: 0.2, ost: 0, lead: 0.5, brass: 0.3, drums: 0 }, bass: ['drive', 'gallop', 'gallop'], groove: 'crisis', arpDiv: 1, chorus: 0.6, level: 1 },
  boss: { mood: 'dire', tempo: [96, 108], enter: { pad: 0, bass: 0, arp: 0.5, ost: 0.3, lead: 0.7, brass: 0, drums: 0 }, bass: ['heavy', 'heavy', 'heavy'], groove: 'boss', arpDiv: 1, chorus: 0.9, level: 1 },
  victory: { mood: 'calm', tempo: [100, 100], enter: { pad: 0, bass: 0, arp: 0, ost: NEVER, lead: NEVER, brass: NEVER, drums: NEVER }, bass: ['whole', 'whole', 'whole'], groove: 'none', arpDiv: 2, chorus: 0, level: 0.9 },
  defeat: { mood: 'dire', tempo: [60, 60], enter: { pad: 0, bass: 0, arp: NEVER, ost: NEVER, lead: NEVER, brass: NEVER, drums: NEVER }, bass: ['whole', 'whole', 'whole'], groove: 'none', arpDiv: 2, chorus: 0.7, level: 0.8 },
};

/** How "big" a state is — transitions upward get a riser + impact, downward a soft landing. */
export const STATE_ENERGY: Record<MusicState, number> = { silent: 0, menu: 1, briefing: 1, build: 2, combat: 4, crisis: 5, boss: 5, victory: 3, defeat: 3 };

export type StingerEvent =
  | { at: number; len: number; inst: 'brass' | 'lead' | 'choir' | 'pad'; notes: readonly number[]; vel?: number }
  | { at: number; inst: 'bell'; notes: readonly number[]; vel?: number; every?: number }
  | { at: number; inst: 'drum'; drum: 'big' | 'crash' | 'impact' | 'kick' | 'snare'; vel?: number };

/** Stingers in 16th steps; notes are semitones above the tonic's bass octave (+12 per octave). */
export const STINGERS: Record<'victory' | 'defeat', { bars: number; events: readonly StingerEvent[] }> = {
  // ♭VI – ♭VII – I (major): the line climbs ♭3 → 4 → 5 → 8 over timpani, with a bell crown.
  victory: {
    bars: 2,
    events: [
      { at: 0, len: 3, inst: 'brass', notes: [8, 15, 20, 24] },
      { at: 3, len: 3, inst: 'brass', notes: [10, 17, 22, 26] },
      { at: 6, len: 24, inst: 'brass', notes: [12, 19, 24, 28] },
      { at: 6, len: 26, inst: 'pad', notes: [12, 19, 24, 28, 31, 38] },
      { at: 0, len: 3, inst: 'lead', notes: [39] },
      { at: 3, len: 3, inst: 'lead', notes: [41] },
      { at: 6, len: 6, inst: 'lead', notes: [43] },
      { at: 12, len: 16, inst: 'lead', notes: [48] },
      { at: 0, inst: 'drum', drum: 'big' }, { at: 3, inst: 'drum', drum: 'big' }, { at: 6, inst: 'drum', drum: 'big', vel: 1 },
      { at: 6, inst: 'drum', drum: 'crash' }, { at: 6, inst: 'drum', drum: 'impact', vel: 0.7 },
      { at: 8, inst: 'bell', notes: [48, 52, 55, 60, 64, 67, 72], every: 1, vel: 0.5 },
      { at: 22, inst: 'drum', drum: 'big', vel: 0.5 },
    ],
  },
  // i – ♭VI – ♭II, unresolved, while the Chorus sings its motif over the fall.
  defeat: {
    bars: 2,
    events: [
      { at: 0, len: 8, inst: 'brass', notes: [0, 7, 12, 15] },
      { at: 8, len: 8, inst: 'brass', notes: [-4, 8, 12, 15] },
      { at: 16, len: 16, inst: 'brass', notes: [1, 8, 13, 17] },
      { at: 2, len: 4, inst: 'choir', notes: [36] }, { at: 6, len: 4, inst: 'choir', notes: [37] },
      { at: 10, len: 4, inst: 'choir', notes: [36] }, { at: 14, len: 4, inst: 'choir', notes: [34] },
      { at: 18, len: 8, inst: 'choir', notes: [37, 25] }, { at: 26, len: 6, inst: 'choir', notes: [36, 24] },
      { at: 0, inst: 'drum', drum: 'impact' }, { at: 0, inst: 'drum', drum: 'big' },
      { at: 8, inst: 'drum', drum: 'big', vel: 0.7 }, { at: 16, inst: 'drum', drum: 'impact', vel: 0.9 }, { at: 16, inst: 'drum', drum: 'big' },
      { at: 16, inst: 'bell', notes: [25, 37], vel: 0.4 },
    ],
  },
};
