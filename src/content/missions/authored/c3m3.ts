/**
 * c3m3 "Nine": ring, 38x28, drawn by hand (started from generateMap ring/large seed 3), symmetrical on purpose.
 * - Two gates feed a ring road; one spoke climbs two levels from the south to the Hearth in the middle.
 * - The west and east arcs are open floor, three wide. Close one and its gate has to walk all the way round the north.
 * - Pads are scarce beside the spoke (broken blocks) and generous on the ring; the northern ones are for the sky and for
 *   the long way round.
 * - The Seraph comes in from the north and follows the ring west, south and east over the towers before it turns in to the
 *   cage. The second lane comes from the north-east.
 * Waves (0-based): Crusher alone (5), Crusher with Menders (9), two Crushers (12), Mantas in numbers (13), a light wave (14), the Seraph (15).
 * Finale, one idea: the Seraph hushes the towers round the cage, and a flight of Wisps comes straight down the north lane about when
 * it gets there (delay 102; the Seraph needs some 90 s for the ring). The debut of the Crusher, the light wave and the finale lock
 * their stratagems: no Tower Hex on top of a boss that already jams.
 *
 * Difficulties:
 * - Recruit: the finale's Wisps come early (34 s), long before the Seraph.
 * - Veteran: one Husk fewer in wave 3, where the first plate used to cost a core before there was money for an answer.
 * - Nightmare: the Crusher of the finale is elite.
 *
 * Balance bot, no tech, adaptive director, LLM off. Seeds 33 to 64: no setting was chosen on them. The last column adds seeds 1 to 32,
 * the first 16 of which the waves were tuned on.
 *   npx tsx tools/balance/run.ts --mission c3m3 --pairs --seeds 32 --seed0 33
 *   recruit   novice     wins 32/32  cores 7.9/9 (88%)  lost a core in 10/32  | all 64: 64/64, 84%
 *   warden    competent  wins 32/32  cores 7.6/8 (95%)  lost a core in  6/32  | all 64: 64/64, 95%
 *   veteran   competent  wins 30/32  cores 4.9/8 (62%)  lost a core in 29/32  | all 64: 60/64, 60%
 *   nightmare competent  wins  5/32  cores 0.3/7 ( 4%)  lost a core in 32/32  | all 64: 11/64, 5%
 *   nightmare expert     wins 21/32  cores 1.6/7 (23%)  lost a core in 32/32  | all 64: 41/64, 21%
 */
import type { MapDef, WavePlan } from '../../../core/types';

export const map: MapDef = {
  id: 'c3m3', name: 'Hearth Nine', biome: 'dunes', width: 38, height: 28, coreCount: 8, seed: 3003,
  cells: [
    '......................................',
    '......................................',
    '..........B##BB..BBB##BB#.#...........',
    '..##......B================B......##..',
    '..#.....BB#=B..BB.###BB#.B=BB......#..',
    '.......B====B............B====........',
    '.......B=B#...............#.B=B.......',
    '...#BB..=B..................B=B#.BB#..',
    '.E=======...................#=======E.',
    '...BBB=##...##..........##...##=BB.#..',
    '.....B=B....#............#....B=B.....',
    '.....#=B.........#B##.........B=......',
    '......=#........#BHHB#........#=#.....',
    '......=#........##HH##.........=#.....',
    '.....oooB........#=#.........Booo#....',
    '....BoooB........#=#.........BoooB....',
    '....Booo#...#...#B=##....#...#oooB....',
    '....#ooo#...##...#=##...##....ooo#....',
    '....Booo.........#=#.........#oooB....',
    '....#ooo.B......##=B#........#ooo#....',
    '.....#===B......#B=##.......B===#.....',
    '......BB=B..BB#.##=##...BB##B=B.......',
    '.......B======================B.......',
    '..##.....BB#.BB#.###=#BB##.BB#.....#..',
    '..#................#=B............##..',
    '...................#=#................',
    '....................X.................',
    '......................................',
  ],
  levels: [
    '11111111000000000000000000000011111111',
    '11111111000000000000000000000011111111',
    '11111111000000000000000000000011111111',
    '11111111000000000000000000000011111111',
    '11111111000000000000000000000011111111',
    '11111111000000000000000000000011111111',
    '11111000000000000000000000000000011111',
    '11111000000000000000000000000000011111',
    '11111000001111111111111111110000011111',
    '11111000001111111111111111110000011111',
    '11111000001111122222222111110000011111',
    '11111000001111122222222111110000011111',
    '11111000001111122222222111110000011111',
    '00000000001111122222222111110000000000',
    '00000000001111122222222111110000000000',
    '00000000001111122222222111110000000000',
    '00000000001111122222222111110000000000',
    '00000000001111111111111111110000000000',
    '00000000000000011111111000000000000000',
    '00000000000000011111111000000000000000',
    '00000000000000000000000000000000000000',
    '00000000000000000000000000000000000000',
    '00000000000000000000000000000000000000',
    '00000000000000000000000000000000000000',
    '00000000000000000000000000000000000000',
    '00000000000000000000000000000000000000',
    '00000000000000000000000000000000000000',
    '00000000000000000000000000000000000000',
  ],
  entrances: [
    { id: 'A', x: 1, z: 8, dir: { x: -1, z: 0 } },
    { id: 'B', x: 36, z: 8, dir: { x: 1, z: 0 } },
  ],
  exits: [
    { id: 'X', x: 20, z: 26, dir: { x: 0, z: 1 } },
  ],
  hearth: { x: 18, z: 12 },
  airLanes: [
    { id: 'air1', points: [{ x: 24, z: 0 }, { x: 15, z: 3 }, { x: 8, z: 7 }, { x: 5.5, z: 13 }, { x: 7, z: 19 }, { x: 12, z: 22.5 }, { x: 18.5, z: 23.5 }, { x: 25, z: 22.5 }, { x: 30, z: 19 }, { x: 31, z: 14 }, { x: 27, z: 10.5 }, { x: 18.5, z: 12.5 }, { x: 13, z: 16.5 }, { x: 8, z: 21 }, { x: 4, z: 27 }] },
    { id: 'air2', points: [{ x: 37, z: 1 }, { x: 27, z: 1.5 }, { x: 20, z: 4 }, { x: 18.5, z: 12.5 }, { x: 13, z: 27 }] },
  ],
  env: { sky: 'dusk', timeOfDay: 18.9, sunAzimuthDeg: 275, fogDensity: 0.008, fogColor: '#a2694f', exposure: 0.95, weather: 'dust', weatherIntensity: 0.2, windDir: { x: -0.4, z: 0.9 }, windStrength: 0.2 },
  meta: {
    author: 'campaign',
    description: 'A ring road, a single spoke, and something asleep on the wind above them.',
    lore: 'Hearth Nine fell in the eleventh hour of its siege. The floor has been swept every day since, and not by us.',
    tags: ['ring', 'large', 'boss'],
  },
};

export const waves: WavePlan[] = [
  {
    index: 0, source: 'script',
    intent: 'A few of them, walking in as if they lived here.',
    groups: [
      { kind: 'thrall', count: 6, interval: 2.4, delay: 0, entrance: 'A' },
    ],
    stratagems: [],
  },
  {
    index: 1, source: 'script',
    intent: 'The east gate answers the west.',
    groups: [
      { kind: 'thrall', count: 6, interval: 2.2, delay: 0, entrance: 'A' },
      { kind: 'skitter', count: 12, interval: 0.8, delay: 6, entrance: 'B' },
    ],
    stratagems: [],
  },
  {
    index: 2, source: 'script',
    intent: 'A file on each half of the ring, and shades after the second.',
    groups: [
      { kind: 'thrall', count: 7, interval: 2, delay: 0, entrance: 'B' },
      { kind: 'thrall', count: 4, interval: 2, delay: 4, entrance: 'A' },
      { kind: 'shade', count: 3, interval: 3, delay: 18, entrance: 'B' },
    ],
    stratagems: [],
  },
  {
    index: 3, source: 'script',
    intent: 'Plate from the east; the first wings down the north lane.',
    groups: [
      { kind: 'husk', count: 3, interval: 5, delay: 0, entrance: 'B', maxDifficulty: 'warden' },
      { kind: 'husk', count: 2, interval: 7, delay: 0, entrance: 'B', minDifficulty: 'veteran', maxDifficulty: 'veteran' },
      { kind: 'husk', count: 3, interval: 5, delay: 0, entrance: 'B', minDifficulty: 'nightmare' },
      { kind: 'skitter', count: 14, interval: 0.6, delay: 6, entrance: 'A' },
      { kind: 'wisp', count: 4, interval: 1.2, delay: 20, entrance: 'air2' },
    ],
    stratagems: [],
  },
  {
    index: 4, source: 'script',
    intent: 'First surge: both halves of the ring at a run.',
    groups: [
      { kind: 'thrall', count: 9, interval: 1.5, delay: 0, entrance: 'A' },
      { kind: 'thrall', count: 9, interval: 1.5, delay: 3, entrance: 'B' },
      { kind: 'dart', count: 8, interval: 1, delay: 14, entrance: 'A' },
      { kind: 'husk', count: 2, interval: 4, delay: 12, entrance: 'B' },
    ],
    stratagems: [],
  },
  {
    index: 5, source: 'script',
    intent: 'One Crusher. Nothing else, for as long as it takes to look at it.',
    groups: [
      { kind: 'crusher', count: 1, interval: 2.5, delay: 0, entrance: 'A' },
      { kind: 'thrall', count: 10, interval: 1.45, delay: 17, entrance: 'B' },
    ],
    stratagems: [],
    lockStratagems: true,
  },
  {
    index: 6, source: 'script',
    intent: 'Small things, quickly, while you mend.',
    groups: [
      { kind: 'skitter', count: 26, interval: 0.4, delay: 0, entrance: 'B' },
      { kind: 'brood', count: 2, interval: 6.8, delay: 4, entrance: 'A' },
      { kind: 'wisp', count: 8, interval: 0.75, delay: 17, entrance: 'air2' },
      { kind: 'thrall', count: 10, interval: 1.2, delay: 7, entrance: 'A' },
    ],
    stratagems: [],
  },
  {
    index: 7, source: 'script',
    intent: 'Night falls and the quiet ones walk under domes.',
    groups: [
      { kind: 'warder', count: 2, interval: 4.8, delay: 0, entrance: 'A' },
      { kind: 'husk', count: 5, interval: 2.4, delay: 2, entrance: 'A' },
      { kind: 'shade', count: 7, interval: 1.3, delay: 7, entrance: 'A' },
      { kind: 'thrall', count: 14, interval: 0.95, delay: 4, entrance: 'B' },
      { kind: 'shade', count: 5, interval: 1.3, delay: 23, entrance: 'B' },
    ],
    stratagems: [
      { kind: 'relay_runners', time: 35, entrance: 'B' },
    ],
  },
  {
    index: 8, source: 'script',
    intent: 'The first gliders, following the ring.',
    groups: [
      { kind: 'manta', count: 3, interval: 3, delay: 2, entrance: 'air1' },
      { kind: 'brood', count: 3, interval: 4.5, delay: 0, entrance: 'B' },
      { kind: 'thrall', count: 14, interval: 0.9, delay: 4, entrance: 'A' },
      { kind: 'mender', count: 2, interval: 3, delay: 7, entrance: 'A' },
      { kind: 'husk', count: 4, interval: 2.25, delay: 5, entrance: 'A' },
      { kind: 'dart', count: 8, interval: 0.7, delay: 21, entrance: 'B' },
    ],
    stratagems: [],
  },
  {
    index: 9, source: 'script',
    intent: 'A Crusher that is being looked after.',
    groups: [
      { kind: 'crusher', count: 1, interval: 2.5, delay: 0, entrance: 'B' },
      { kind: 'mender', count: 3, interval: 2.25, delay: 2, entrance: 'B' },
      { kind: 'husk', count: 5, interval: 2.25, delay: 4, entrance: 'A' },
      { kind: 'thrall', count: 16, interval: 0.75, delay: 7, entrance: 'A' },
      { kind: 'shade', count: 7, interval: 1.15, delay: 25, entrance: 'B' },
      { kind: 'wisp', count: 14, interval: 0.3, delay: 21, entrance: 'air2' },
    ],
    stratagems: [
      { kind: 'shield_escort', time: 12, entrance: 'B' },
    ],
  },
  {
    index: 10, source: 'script',
    intent: 'A long low tide, with room to breathe behind it.',
    groups: [
      { kind: 'thrall', count: 20, interval: 0.85, delay: 0, entrance: 'A' },
      { kind: 'skitter', count: 30, interval: 0.3, delay: 9, entrance: 'B' },
      { kind: 'dart', count: 12, interval: 0.6, delay: 19, entrance: 'A' },
      { kind: 'manta', count: 3, interval: 2.25, delay: 14, entrance: 'air2' },
    ],
    stratagems: [],
  },
  {
    index: 11, source: 'script',
    intent: 'Broods on one side, plate on the other, wards on both.',
    groups: [
      { kind: 'brood', count: 5, interval: 3.25, delay: 0, entrance: 'A' },
      { kind: 'warder', count: 2, interval: 3.9, delay: 2, entrance: 'A' },
      { kind: 'husk', count: 7, interval: 1.7, delay: 0, entrance: 'B' },
      { kind: 'warder', count: 2, interval: 3.9, delay: 2, entrance: 'B' },
      { kind: 'mender', count: 2, interval: 3.25, delay: 5, entrance: 'B' },
      { kind: 'shade', count: 8, interval: 0.9, delay: 25, entrance: 'A' },
      { kind: 'manta', count: 5, interval: 1.3, delay: 18, entrance: 'air1' },
    ],
    stratagems: [
      { kind: 'emp_storm', time: 30, cell: { x: 18, z: 21 } },
    ],
  },
  {
    index: 12, source: 'script',
    intent: 'Two Crushers, one to each half of the ring.',
    groups: [
      { kind: 'crusher', count: 1, interval: 2.5, delay: 0, entrance: 'A' },
      { kind: 'crusher', count: 1, interval: 2.5, delay: 5, entrance: 'B' },
      { kind: 'mender', count: 2, interval: 2.6, delay: 3, entrance: 'A' },
      { kind: 'husk', count: 3, interval: 2.6, delay: 7, entrance: 'B', elite: true },
      { kind: 'dart', count: 16, interval: 0.35, delay: 18, entrance: 'A' },
      { kind: 'manta', count: 4, interval: 1.3, delay: 17, entrance: 'air2' },
      { kind: 'shade', count: 8, interval: 0.9, delay: 28, entrance: 'B' },
    ],
    stratagems: [],
  },
  {
    index: 13, source: 'script',
    intent: 'A sky full of gliders. Consider it a courtesy.',
    taunt: 'Look up, Warden. We thought that you should have some notice.',
    groups: [
      { kind: 'manta', count: 8, interval: 1.05, delay: 0, entrance: 'air2' },
      { kind: 'manta', count: 8, interval: 1.05, delay: 7, entrance: 'air1' },
      { kind: 'wisp', count: 30, interval: 0.25, delay: 17, entrance: 'air2' },
      { kind: 'thrall', count: 16, interval: 0.7, delay: 5, entrance: 'A' },
      { kind: 'husk', count: 5, interval: 2.1, delay: 3, entrance: 'B' },
    ],
    stratagems: [],
  },
  {
    index: 14, source: 'script',
    intent: 'Hardly anyone. The whole station is listening.',
    groups: [
      { kind: 'thrall', count: 24, interval: 1.2, delay: 0, entrance: 'A' },
      { kind: 'husk', count: 5, interval: 4, delay: 6, entrance: 'B' },
      { kind: 'skitter', count: 20, interval: 0.6, delay: 20, entrance: 'B' },
    ],
    stratagems: [],
    lockStratagems: true,
  },
  {
    index: 15, source: 'script',
    intent: 'Feet first, to pull your eyes down. Then the Seraph wakes.',
    taunt: 'It was only waiting for somebody to come back. Do not get up.',
    groups: [
      { kind: 'husk', count: 4, interval: 2.1, delay: 0, entrance: 'A', elite: true },
      { kind: 'thrall', count: 12, interval: 0.55, delay: 2, entrance: 'B' },
      { kind: 'warder', count: 2, interval: 4.2, delay: 3, entrance: 'A' },
      { kind: 'mender', count: 2, interval: 3.5, delay: 4, entrance: 'B' },
      { kind: 'crusher', count: 1, interval: 2.5, delay: 9, entrance: 'B', maxDifficulty: 'veteran' },
      { kind: 'crusher', count: 1, interval: 2.5, delay: 9, entrance: 'B', elite: true, minDifficulty: 'nightmare' },
      { kind: 'seraph', count: 1, interval: 8, delay: 17, entrance: 'air1' },
      { kind: 'wisp', count: 6, interval: 0.7, delay: 20, entrance: 'air1' },
      { kind: 'wisp', count: 24, interval: 0.25, delay: 34, entrance: 'air2', maxDifficulty: 'recruit' },
      { kind: 'wisp', count: 24, interval: 0.25, delay: 102, entrance: 'air2', minDifficulty: 'warden' },
      { kind: 'manta', count: 4, interval: 1.05, delay: 41, entrance: 'air2' },
    ],
    stratagems: [],
    lockStratagems: true,
  },
];
