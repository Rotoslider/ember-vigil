/**
 * c1m1 First Light: hand-drawn serpentine, 24 x 16, one gate, one exit.
 *
 * The road doubles back twice. The second hairpin wraps a four-pad island: the obvious home for the first Scorch, with
 * Sentry pads between the straights that see both of them. The Hearth stands on a low terrace, and the exit road runs on
 * for 11 cells past pads, so that a carrier can be seen fleeing and shot. The waves are quiet up to wave 5, then come the
 * flood and the column, both at the full budget.
 *
 * Bot, 12 seeds (wins, cores kept):
 *   recruit novice 12/12 11.0/11 | warden competent 12/12 10.0/10 | veteran competent 12/12 10.0/10
 *   nightmare competent 12/12 8.8/9 | nightmare expert 12/12 9.0/9
 * Easier than the ladder from Warden up. The brief wants a tutorial that four sensible towers hold, and two ground kinds
 * inside the wave budget do not hurt a bot with a dozen towers. (In a draft with richer early waves, a finale at 155% of the
 * budget was still flawless.)
 *
 * Every group sets `elite` on purpose: without the field the sim rolls whole groups elite once elites unlock (ELITE.firstWave).
 */
import type { MapDef, WavePlan } from '../../../core/types';

export const map: MapDef = {
  id: 'c1m1',
  name: 'First Light',
  biome: 'verdant',
  width: 24,
  height: 16,
  cells: [
    '........................',
    '....#BB#..#BB#..#BB#....',
    '.E=================B#...',
    '..##BB#.##BB##.BB#=B#...',
    '....##..#..##..##B=#....',
    '...#BB##BB##BB##BB=#....',
    '..B#===============#....',
    '..#B=BB##BB##.#BB##.....',
    '..#B=BB##B#.............',
    '...#=======#............',
    '....##BB##=B#..###..##..',
    '........#B=B###BB##BB#..',
    '........##HH==========X.',
    '........#BHH#BB##BB##B..',
    '.........#B###..##..##..',
    '........................',
  ],
  levels: [
    '000000000000000000000000',
    '000000000000000000000000',
    '000000000000000000000000',
    '000000000000000000000000',
    '000000000000000000000000',
    '000000000000000000000000',
    '000000000000000000000000',
    '000000000000000000000000',
    '000000000000000000000000',
    '000000000000000000000000',
    '000000001111111000000000',
    '000000001111111000000000',
    '000000001111111000000000',
    '000000001111111000000000',
    '000000001111111000000000',
    '000000000000000000000000',
  ],
  entrances: [
    { id: 'A', x: 1, z: 2, dir: { x: -1, z: 0 } },
  ],
  exits: [{ id: 'X', x: 22, z: 12, dir: { x: 1, z: 0 } }],
  hearth: { x: 10, z: 12 },
  coreCount: 10,
  env: {
    sky: 'clear',
    timeOfDay: 7.2,
    sunAzimuthDeg: 100,
    fogDensity: 0.006,
    fogColor: '#c9d8c4',
    exposure: 1.05,
    weather: 'spores',
    weatherIntensity: 0.2,
    windDir: { x: 1, z: 0.3 },
    windStrength: 0.2,
  },
  seed: 1101,
  meta: {
    author: 'campaign',
    description: 'One road, two hairpins. The second wraps a four-pad island; the Hearth sits on a low terrace with a long run to the exit.',
    lore: 'Survey crews laid this road in one afternoon and argued about the second bend for a week. It has paid for the argument.',
    tags: ['serpentine', 'small', 'terrace'],
  },
};

export const waves: WavePlan[] = [
  { // 0. Five Skitters in single file. Where does the road go?
    index: 0,
    groups: [
      { kind: 'skitter', count: 5, interval: 1.6, delay: 0, entrance: 'A', elite: false },
    ],
    stratagems: [],
    source: 'script',
    intent: 'Five Skitters in single file',
  },
  { // 1. The same thing, more of it.
    index: 1,
    groups: [
      { kind: 'skitter', count: 8, interval: 1.1, delay: 0, entrance: 'A', elite: false },
    ],
    stratagems: [],
    source: 'script',
    intent: 'Skitter patrol',
  },
  { // 2. Thralls debut alone, far enough apart to be watched one at a time.
    index: 2,
    groups: [
      { kind: 'thrall', count: 6, interval: 2.4, delay: 0, entrance: 'A', elite: false },
    ],
    stratagems: [],
    source: 'script',
    intent: 'Thralls, alone',
  },
  { // 3. Both kinds, one after the other: the tail starts only once the Thralls are on the straight.
    index: 3,
    groups: [
      { kind: 'thrall', count: 6, interval: 1.8, delay: 0, entrance: 'A', elite: false },
      { kind: 'skitter', count: 10, interval: 0.7, delay: 16, entrance: 'A', elite: false },
    ],
    stratagems: [],
    source: 'script',
    intent: 'Thralls, then a Skitter tail',
  },
  { // 4. First overlap: Skitters catch the Thralls up at the first hairpin.
    index: 4,
    groups: [
      { kind: 'thrall', count: 10, interval: 1.3, delay: 0, entrance: 'A', elite: false },
      { kind: 'skitter', count: 16, interval: 0.5, delay: 14, entrance: 'A', elite: false },
    ],
    stratagems: [],
    source: 'script',
    intent: 'Skitters overtake a Thrall line at the first bend',
  },
  { // 5. Breather: two tight Thrall knots, made for a Scorch.
    index: 5,
    groups: [
      { kind: 'thrall', count: 8, interval: 0.5, delay: 0, entrance: 'A', elite: false },
      { kind: 'thrall', count: 10, interval: 0.5, delay: 20, entrance: 'A', elite: false },
    ],
    stratagems: [],
    source: 'script',
    intent: 'A tight Thrall knot',
  },
  { // 6. The flood. Sentries alone run out of barrels, a Scorch at the island does not.
    index: 6,
    groups: [
      { kind: 'skitter', count: 40, interval: 0.25, delay: 0, entrance: 'A', elite: false },
      { kind: 'skitter', count: 36, interval: 0.25, delay: 18, entrance: 'A', elite: false },
      { kind: 'skitter', count: 36, interval: 0.25, delay: 18.12, entrance: 'A', elite: false },
    ],
    stratagems: [],
    source: 'script',
    intent: 'Skitter flood',
  },
  { // 7. Finale: Thralls two abreast. The Skitters start late and run through the column at the Hearth.
    index: 7,
    groups: [
      { kind: 'thrall', count: 26, interval: 0.5, delay: 0, entrance: 'A', elite: false },
      { kind: 'thrall', count: 26, interval: 0.5, delay: 0.25, entrance: 'A', elite: false },
      { kind: 'skitter', count: 27, interval: 0.25, delay: 22, entrance: 'A', elite: false },
    ],
    stratagems: [],
    source: 'script',
    intent: 'A Thrall column with Skitters running through it',
  },
];
