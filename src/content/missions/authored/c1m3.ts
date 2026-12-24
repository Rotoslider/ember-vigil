/**
 * c1m3 Weather Coming: hand-drawn twin lanes, 32 x 22, two gates, one exit.
 *
 * The idea: armour needs a different gun. Two lanes pass either side of a two-level plateau. A Lance on its crown reaches both: that
 * is the best ground on the map. The lanes climb to a 5 x 6 open terrace, merge, and leave as one straight trunk that drops to the
 * Hearth under the eastern cliff. The exit road folds back under the trunk, so pads there cover both the way in and the way out.
 * In every early Husk wave the Skitters and Thralls come first: they help pay for the answer to the Husk.
 *
 * All difficulties play the same script; the differences come from hull, counts and purse alone. The single Husk of wave 2 still
 * walks out with a core when the player has only Sentries, about every other game on Warden. That is the lesson.
 *
 * Bot, 16 seeds (wins, cores kept):
 *   recruit novice 16/16 99% | warden competent 16/16 92% | veteran competent 15/16 54%
 *   nightmare competent 2/16 6% | nightmare expert 13/16 43%
 * Cores are on target in every row; Veteran and the Nightmare expert win about one game in sixteen too often, which is noise.
 *
 * Every group sets `elite` on purpose: without the field the sim rolls whole groups elite once elites unlock (ELITE.firstWave).
 */
import type { MapDef, WavePlan } from '../../../core/types';

export const map: MapDef = {
  id: 'c1m3',
  name: 'Weather Coming',
  biome: 'verdant',
  width: 32,
  height: 22,
  cells: [
    '................................',
    '...........#..##..#.............',
    '..###.....##BB##BB##............',
    '.E===B#...#B##B#B##.............',
    '..##=B....#B======##............',
    '....=#B##B#B=##B#=B#........##..',
    '...#=B###B##=B#.#=B#...##...###.',
    '...B=========B#.#=B##BB##BB####.',
    '...##BB#BB#BBB#oo=oo#BB##B#####.',
    '....###BB#BB##.ooooo##.B##B####.',
    '....##BBBBBB#.Boooo=========HH#.',
    '....##BBBBBB#.#ooooo#B##BB#BHH#.',
    '....###BB#BB##=ooooo##BB##.#=##.',
    '...##B######B#=ooooo#.##BB##=#..',
    '..#B===========B##...##B=====#..',
    '..##=B##B##B#BB#......#B=BB##...',
    '....=#..#..##..........#=BB#....',
    '.E===B#...............##=B#.....',
    '..###B#................#======X.',
    '.......................##B##B##.',
    '.........................#..#...',
    '................................',
  ],
  levels: [
    '00000000000000000000000000000000',
    '00000000000001111111000000000000',
    '00000000000001111111000000000000',
    '00000000000001111111000000000000',
    '00000000000001111111000000000000',
    '00000000000000011111000000003333',
    '00000000000000011111000000003333',
    '00000000000000011111000000003333',
    '00001111111111011111111110003333',
    '00001122222211011111111110003333',
    '00001122222211011111111110000033',
    '00001122222211011111111110000033',
    '00001122222211111111111110000033',
    '00001111111111111111111110000033',
    '00000000000000000000000000000033',
    '00000000000000000000000000000000',
    '00000000000000000000000000000000',
    '00000000000000000000000000000000',
    '00000000000000000000000000000000',
    '00000000000000000000000000000000',
    '00000000000000000000000000000000',
    '00000000000000000000000000000000',
  ],
  entrances: [
    { id: 'A', x: 1, z: 3, dir: { x: -1, z: 0 } },
    { id: 'B', x: 1, z: 17, dir: { x: -1, z: 0 } },
  ],
  exits: [{ id: 'X', x: 30, z: 18, dir: { x: 1, z: 0 } }],
  hearth: { x: 28, z: 10 },
  coreCount: 10,
  env: {
    sky: 'overcast',
    timeOfDay: 15.5,
    sunAzimuthDeg: 230,
    fogDensity: 0.008,
    fogColor: '#9fae9d',
    exposure: 0.95,
    weather: 'rain',
    weatherIntensity: 0.15,
    windDir: { x: -1, z: 0.2 },
    windStrength: 0.4,
  },
  seed: 1103,
  meta: {
    author: 'campaign',
    description: 'Two lanes run either side of a crowned plateau, merge on an open terrace and leave as one straight trunk under the eastern cliff.',
    lore: 'The plateau was a quarry spoil heap until someone noticed that it could see both roads. The cliff behind the Hearth is older than the colony.',
    tags: ['twin_lanes', 'medium', 'citadel'],
  },
};

export const waves: WavePlan[] = [
  { // 0. South lane first.
    index: 0,
    groups: [
      { kind: 'skitter', count: 15, interval: 0.8, delay: 0, entrance: 'B', elite: false },
    ],
    stratagems: [],
    source: 'script',
    intent: 'Skitters on the south lane',
  },
  { // 1. North lane: the longer road, with Thralls behind the Skitters.
    index: 1,
    groups: [
      { kind: 'skitter', count: 9, interval: 0.8, delay: 0, entrance: 'A', elite: false },
      { kind: 'thrall', count: 6, interval: 2, delay: 12, entrance: 'A', elite: false },
    ],
    stratagems: [],
    source: 'script',
    intent: 'Skitters, then Thralls on the north lane',
  },
  { // 2. Skitters and Thralls south, for flux. Then one Husk, alone on the long lane.
    index: 2,
    groups: [
      { kind: 'skitter', count: 28, interval: 0.55, delay: 0, entrance: 'B', elite: false },
      { kind: 'thrall', count: 8, interval: 1.2, delay: 14, entrance: 'B', elite: false },
      { kind: 'husk', count: 1, interval: 20, delay: 34, entrance: 'A', elite: false },
    ],
    stratagems: [],
    source: 'script',
    intent: 'Skitters and Thralls south, then a single Husk north',
  },
  { // 3. Thralls on one side, Darts on the other: both lanes need something.
    index: 3,
    groups: [
      { kind: 'thrall', count: 16, interval: 1.2, delay: 0, entrance: 'A', elite: false },
      { kind: 'dart', count: 4, interval: 1, delay: 16, entrance: 'B', elite: false },
    ],
    stratagems: [],
    source: 'script',
    intent: 'Thralls north, Darts south',
  },
  { // 4. The storm arrives. Three Husks, 12 s apart, behind Thralls and a Skitter pack.
    index: 4,
    groups: [
      { kind: 'thrall', count: 9, interval: 1.3, delay: 0, entrance: 'A', elite: false },
      { kind: 'skitter', count: 22, interval: 0.5, delay: 6, entrance: 'B', elite: false },
      { kind: 'husk', count: 3, interval: 12, delay: 20, entrance: 'A', elite: false },
    ],
    stratagems: [],
    source: 'script',
    intent: 'Storm surge: Husks among Thralls',
  },
  { // 5. Breather.
    index: 5,
    groups: [
      { kind: 'skitter', count: 26, interval: 0.4, delay: 0, entrance: 'A', elite: false },
      { kind: 'skitter', count: 24, interval: 0.4, delay: 16, entrance: 'B', elite: false },
    ],
    stratagems: [],
    source: 'script',
    intent: 'Skitters in the rain',
  },
  { // 6. Thralls in both lanes, Darts behind the first to arrive.
    index: 6,
    groups: [
      { kind: 'thrall', count: 16, interval: 1, delay: 0, entrance: 'A', elite: false },
      { kind: 'thrall', count: 12, interval: 1, delay: 8, entrance: 'B', elite: false },
      { kind: 'dart', count: 6, interval: 0.6, delay: 28, entrance: 'B', elite: false },
    ],
    stratagems: [],
    source: 'script',
    intent: 'Thralls in both lanes, Darts behind',
  },
  { // 7. Split: armour north, swarm south.
    index: 7,
    groups: [
      { kind: 'husk', count: 3, interval: 10, delay: 0, entrance: 'A', elite: false },
      { kind: 'skitter', count: 46, interval: 0.35, delay: 4, entrance: 'B', elite: false },
      { kind: 'thrall', count: 8, interval: 1, delay: 24, entrance: 'B', elite: false },
    ],
    stratagems: [],
    source: 'script',
    intent: 'Armour north, swarm south',
  },
  { // 8. The same split, mirrored.
    index: 8,
    groups: [
      { kind: 'husk', count: 4, interval: 8, delay: 0, entrance: 'B', elite: false },
      { kind: 'skitter', count: 50, interval: 0.3, delay: 2, entrance: 'A', elite: false },
      { kind: 'thrall', count: 14, interval: 0.8, delay: 20, entrance: 'A', elite: false },
    ],
    stratagems: [],
    source: 'script',
    intent: 'Armour south, swarm north',
  },
  { // 9. The storm breaks. First elite: one Husk at the head of the line.
    index: 9,
    groups: [
      { kind: 'husk', count: 1, interval: 18, delay: 0, entrance: 'B', elite: true },
      { kind: 'thrall', count: 28, interval: 0.7, delay: 10, entrance: 'A', elite: false },
      { kind: 'thrall', count: 20, interval: 0.7, delay: 14, entrance: 'B', elite: false },
      { kind: 'dart', count: 7, interval: 0.5, delay: 34, entrance: 'B', elite: false },
    ],
    stratagems: [],
    source: 'script',
    intent: 'An elite Husk leads the line',
  },
  { // 10. Last breath before the wall.
    index: 10,
    groups: [
      { kind: 'skitter', count: 46, interval: 0.28, delay: 0, entrance: 'B', elite: false },
      { kind: 'skitter', count: 46, interval: 0.28, delay: 8, entrance: 'A', elite: false },
      { kind: 'dart', count: 12, interval: 0.5, delay: 24, entrance: 'A', elite: false },
    ],
    stratagems: [],
    source: 'script',
    intent: 'Darts and Skitters test both lanes',
  },
  { // 11. Finale: Husk wall with Darts directly behind, first south, then north.
    index: 11,
    groups: [
      { kind: 'husk', count: 5, interval: 2.4, delay: 0, entrance: 'B', elite: false },
      { kind: 'dart', count: 8, interval: 0.5, delay: 22, entrance: 'B', elite: false },
      { kind: 'thrall', count: 24, interval: 0.8, delay: 8, entrance: 'A', elite: false },
      { kind: 'husk', count: 6, interval: 2.2, delay: 32, entrance: 'A', elite: false },
      { kind: 'dart', count: 8, interval: 0.5, delay: 55, entrance: 'A', elite: false },
      { kind: 'skitter', count: 36, interval: 0.25, delay: 44, entrance: 'B', elite: false },
    ],
    stratagems: [],
    source: 'script',
    intent: 'A wall of Husks with Darts tucked in behind',
  },
];
