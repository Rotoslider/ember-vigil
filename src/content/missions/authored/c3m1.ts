/**
 * c3m1 "Footprints": crossroads, 34x26, drawn by hand (started from generateMap crossroads/medium seeds 11 and 12).
 * - Plaza: 7x7 open floor that all three roads cross; a maze here works on every road at once. Its mouths are fixed.
 * - Dark stretch: the southern road runs along row 22, out of reach of any Beacon that also covers the plaza.
 * - North shelf and Hearth dais are one L-shaped plateau; the north road comes down from it and climbs back up.
 * - The way out runs behind the Hearth to the north-east, 14 cells, with few pads.
 * Waves: Shades slip in unannounced in wave index 2, are absent from the surge (4), then trail every visible group.
 */
import type { MapDef, WavePlan } from '../../../core/types';

export const map: MapDef = {
  id: 'c3m1', name: 'Hearth Seven', biome: 'dunes', width: 34, height: 26, coreCount: 8, seed: 3001,
  cells: [
    '..................................',
    '.....E............................',
    '..###=#.....##....................',
    '...#.=BB................##....#...',
    '....#=####B##.#BB#.###...#...#==X.',
    '....#=================#......#=...',
    '..#.##..#BBB#..#..BBB=B......#=#..',
    '.E===.............B===B...#...=...',
    '..##=............BB=B.....##.#=B..',
    '...#=B..........###=#........B=#..',
    '....=B.##.....##ooo=o.........=...',
    '...B=#.#....B.ooooooo.#B##B#..=#..',
    '...#=#...B.BB#oo##ooo====HH====#..',
    '....=#...B=====o##ooo====HH.B##...',
    '.#..=#...#=B.#ooooooo#B##.B.......',
    '.###=B....=B..#oooooo..........##.',
    '....=BB..B=#..##ooo=o..........#..',
    '...#=BB.BB=#...B#.#=..............',
    '....=======#.#BB#BB=B....#.#.B....',
    '....##.####.#=======B.#========#..',
    '............B=B...#...B=B#.#BB=#..',
    '.......##....=B#.....BB=B....#=#..',
    '.##.....#....===========#.#..#=...',
    '..............#######.....##..=...',
    '..................##..........E...',
    '..................................',
  ],
  levels: [
    '2222221111122222222111111111111111',
    '2222221111122222222111111111111111',
    '2222221111122222222111111111111111',
    '2222221111111111111111111111111111',
    '1111111111111111111111111111111111',
    '1111111111111111111111111111111111',
    '1111111111111111111111111111111111',
    '0000000000000000000000011111111111',
    '0000000000000000000000011111111111',
    '0000000000000000000000011111111111',
    '0000000000000000000000011111111111',
    '0000000000000000000000011111111111',
    '0000000000000000000000011111111111',
    '0000000000000000000000011111111111',
    '0000000000000000000000011111111111',
    '0000000000000000000000011111111111',
    '0000000000000000000000011111111111',
    '0000000000000000000000011111111111',
    '0000000000000000000000000000000000',
    '0000000000000000000000000000000000',
    '0000000000000000000000000000000000',
    '0000000000000000000000000000000000',
    '0000000000000000000000000000000000',
    '0000000000000000000000000000000000',
    '0000000000000000000000000000000000',
    '0000000000000000000000000000000000',
  ],
  entrances: [
    { id: 'A', x: 5, z: 1, dir: { x: 0, z: -1 } },
    { id: 'B', x: 1, z: 7, dir: { x: -1, z: 0 } },
    { id: 'C', x: 30, z: 24, dir: { x: 0, z: 1 } },
  ],
  exits: [
    { id: 'X', x: 32, z: 4, dir: { x: 1, z: 0 } },
  ],
  hearth: { x: 25, z: 12 },
  airLanes: [
    { id: 'air1', points: [{ x: 0, z: 22 }, { x: 6, z: 14 }, { x: 15, z: 9 }, { x: 21, z: 9.5 }, { x: 25.5, z: 12.5 }, { x: 33, z: 18 }] },
  ],
  env: { sky: 'clear', timeOfDay: 16.8, sunAzimuthDeg: 250, fogDensity: 0.004, fogColor: '#e2c79a', exposure: 1.1, weather: 'dust', weatherIntensity: 0.15, windDir: { x: 1, z: 0 }, windStrength: 0.35 },
  meta: {
    author: 'campaign',
    description: 'Three roads, one plaza, and a stretch of the southern road that no light reaches.',
    lore: 'Three survey roads meet on the old parade floor. The southern one was never lit: the crew that was to do it was sent to Nine.',
    tags: ['crossroads', 'medium', 'mazing'],
  },
};

export const waves: WavePlan[] = [
  {
    index: 0, source: 'script',
    intent: 'One slow file up the west road.',
    groups: [
      { kind: 'thrall', count: 6, interval: 2.4, delay: 0, entrance: 'B' },
    ],
    stratagems: [],
  },
  {
    index: 1, source: 'script',
    intent: 'Two gates open: thralls from the north, skitters up the long south road.',
    groups: [
      { kind: 'thrall', count: 5, interval: 2.2, delay: 0, entrance: 'A' },
      { kind: 'skitter', count: 8, interval: 1, delay: 8, entrance: 'C' },
    ],
    stratagems: [],
  },
  {
    index: 2, source: 'script',
    intent: 'Thralls on the south road, and two footprints behind them.',
    groups: [
      { kind: 'thrall', count: 6, interval: 2.2, delay: 0, entrance: 'C' },
      { kind: 'shade', count: 2, interval: 4, delay: 18, entrance: 'C' },
      { kind: 'thrall', count: 4, interval: 2.2, delay: 12, entrance: 'B' },
    ],
    stratagems: [],
  },
  {
    index: 3, source: 'script',
    intent: 'Plate on the west road while a few wisps try the sky.',
    groups: [
      { kind: 'husk', count: 2, interval: 6, delay: 0, entrance: 'B' },
      { kind: 'skitter', count: 12, interval: 0.8, delay: 6, entrance: 'A' },
      { kind: 'wisp', count: 3, interval: 1.4, delay: 20, entrance: 'air1' },
    ],
    stratagems: [],
  },
  {
    index: 4, source: 'script',
    intent: 'Every road at once, everything in plain sight.',
    groups: [
      { kind: 'thrall', count: 8, interval: 1.6, delay: 0, entrance: 'A' },
      { kind: 'thrall', count: 8, interval: 1.6, delay: 4, entrance: 'B' },
      { kind: 'skitter', count: 18, interval: 0.6, delay: 12, entrance: 'C' },
      { kind: 'husk', count: 2, interval: 5, delay: 20, entrance: 'C' },
    ],
    stratagems: [],
  },
  {
    index: 5, source: 'script',
    intent: 'A quick, light probe.',
    groups: [
      { kind: 'dart', count: 9, interval: 0.9, delay: 0, entrance: 'A' },
      { kind: 'thrall', count: 9, interval: 1.45, delay: 4, entrance: 'C' },
      { kind: 'wisp', count: 7, interval: 0.8, delay: 16, entrance: 'air1' },
    ],
    stratagems: [],
  },
  {
    index: 6, source: 'script',
    intent: 'Hold their eyes on the west road, then walk the dark one.',
    groups: [
      { kind: 'thrall', count: 12, interval: 1, delay: 0, entrance: 'B' },
      { kind: 'husk', count: 3, interval: 2.8, delay: 3, entrance: 'B' },
      { kind: 'skitter', count: 16, interval: 0.4, delay: 7, entrance: 'A' },
      { kind: 'shade', count: 7, interval: 1.4, delay: 25, entrance: 'C' },
    ],
    stratagems: [],
  },
  {
    index: 7, source: 'script',
    intent: 'Mended plate from the north; the quiet ones follow in its tracks.',
    groups: [
      { kind: 'husk', count: 5, interval: 2.3, delay: 0, entrance: 'A' },
      { kind: 'mender', count: 2, interval: 2.6, delay: 3, entrance: 'A' },
      { kind: 'thrall', count: 12, interval: 0.9, delay: 3, entrance: 'B' },
      { kind: 'dart', count: 7, interval: 0.65, delay: 12, entrance: 'C' },
      { kind: 'shade', count: 6, interval: 1.3, delay: 26, entrance: 'A' },
    ],
    stratagems: [
      { kind: 'relay_runners', time: 30, entrance: 'B' },
    ],
  },
  {
    index: 8, source: 'script',
    intent: 'Shades on the south road under a noisy sky.',
    groups: [
      { kind: 'wisp', count: 12, interval: 0.5, delay: 0, entrance: 'air1' },
      { kind: 'skitter', count: 24, interval: 0.35, delay: 3, entrance: 'B' },
      { kind: 'thrall', count: 14, interval: 0.85, delay: 5, entrance: 'C' },
      { kind: 'husk', count: 4, interval: 2.6, delay: 7, entrance: 'B' },
      { kind: 'shade', count: 10, interval: 1.05, delay: 28, entrance: 'C' },
    ],
    stratagems: [
      { kind: 'spore_fog', time: 40, cell: { x: 18, z: 13 } },
    ],
  },
  {
    index: 9, source: 'script',
    intent: 'Night. Three roads, and somebody on each of them you did not count.',
    groups: [
      { kind: 'husk', count: 7, interval: 1.8, delay: 0, entrance: 'B' },
      { kind: 'thrall', count: 14, interval: 0.7, delay: 2, entrance: 'A' },
      { kind: 'warder', count: 1, interval: 0.6, delay: 6, entrance: 'B' },
      { kind: 'dart', count: 9, interval: 0.55, delay: 13, entrance: 'C' },
      { kind: 'shade', count: 7, interval: 0.95, delay: 24, entrance: 'B' },
      { kind: 'shade', count: 7, interval: 0.95, delay: 26, entrance: 'A' },
      { kind: 'shade', count: 7, interval: 0.95, delay: 22, entrance: 'C' },
    ],
    stratagems: [
      { kind: 'relay_runners', time: 45, entrance: 'A' },
      { kind: 'blitz', time: 38, entrance: 'B' },
    ],
  },
  {
    index: 10, source: 'script',
    intent: 'A thin night patrol, feeling for gaps in the light.',
    groups: [
      { kind: 'shade', count: 14, interval: 1.3, delay: 0, entrance: 'C' },
      { kind: 'thrall', count: 19, interval: 0.8, delay: 3, entrance: 'A' },
      { kind: 'dart', count: 14, interval: 0.6, delay: 12, entrance: 'B' },
      { kind: 'wisp', count: 14, interval: 0.5, delay: 20, entrance: 'air1' },
      { kind: 'mender', count: 3, interval: 2.6, delay: 7, entrance: 'A' },
    ],
    stratagems: [
      { kind: 'emp_storm', time: 44, cell: { x: 18, z: 13 } },
    ],
  },
  {
    index: 11, source: 'script',
    intent: 'Warders at the front, and Shades walking inside their domes.',
    groups: [
      { kind: 'warder', count: 4, interval: 2.5, delay: 0, entrance: 'B' },
      { kind: 'husk', count: 6, interval: 1.5, delay: 2, entrance: 'B' },
      { kind: 'shade', count: 10, interval: 0.75, delay: 5, entrance: 'B' },
      { kind: 'thrall', count: 17, interval: 0.55, delay: 3, entrance: 'A' },
      { kind: 'warder', count: 2, interval: 2.5, delay: 6, entrance: 'C' },
      { kind: 'shade', count: 10, interval: 0.75, delay: 9, entrance: 'C' },
      { kind: 'skitter', count: 24, interval: 0.25, delay: 15, entrance: 'A' },
    ],
    stratagems: [
      { kind: 'spore_fog', time: 36, cell: { x: 18, z: 13 } },
      { kind: 'shield_escort', time: 12, entrance: 'B' },
    ],
  },
  {
    index: 12, source: 'script',
    intent: 'Twenty on the road. Believe the footprints.',
    taunt: 'We have walked round you so many times. Tonight we come in.',
    groups: [
      { kind: 'husk', count: 10, interval: 1.25, delay: 0, entrance: 'A' },
      { kind: 'mender', count: 2, interval: 2.5, delay: 4, entrance: 'A' },
      { kind: 'warder', count: 2, interval: 3, delay: 3, entrance: 'C' },
      { kind: 'thrall', count: 25, interval: 0.5, delay: 2, entrance: 'C' },
      { kind: 'husk', count: 2, interval: 2.5, delay: 11, entrance: 'B', elite: true },
      { kind: 'dart', count: 15, interval: 0.35, delay: 14, entrance: 'B' },
      { kind: 'wisp', count: 15, interval: 0.35, delay: 18, entrance: 'air1' },
      { kind: 'shade', count: 10, interval: 0.7, delay: 26, entrance: 'A' },
      { kind: 'shade', count: 10, interval: 0.7, delay: 27, entrance: 'B' },
      { kind: 'shade', count: 6, interval: 1, delay: 30, entrance: 'C', elite: true },
    ],
    stratagems: [
      { kind: 'spore_fog', time: 40, cell: { x: 18, z: 13 } },
      { kind: 'emp_storm', time: 50, cell: { x: 20, z: 13 } },
    ],
  },
];
