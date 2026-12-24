/**
 * c3m2 "The Singing Sand": serpentine, 40x26, drawn by hand (started from generateMap serpentine/large seed 5).
 * - One long road: along the north ridge, down through a sunken 8x6 open basin, round a bend and back west to the lee.
 * - The west gate joins at the foot of the ridge, just before the basin, so everything on foot crosses the basin.
 * - Basin: open floor two steps below the ridge; build a maze or leave it empty and burst Broods there.
 * - Three raised back plateaus (two south, one east) are the Mortar ground: high, and set back from the road.
 * - Two ways out, both 14 cells from the Hearth. Air lanes from the east and the west swing round the south, off the basin,
 *   and cross over the cage. (Lanes over the basin made the mission far too easy.)
 * Idea: the ground is won in the basin, so the danger is in the sky, and it comes to the cage. One Brood alone (2), storm swarms
 * (5 to 8), one Manta alone (6), which comes back with company (7), Mantas on both lanes (11 to 13). (0-based wave numbers.)
 * The two debuts, waves 2 and 6, lock their stratagems: nothing is added to them.
 *
 * Difficulties: the sky, nothing else.
 * - Recruit: no flyers in wave 7, about half the Mantas and Wisps in waves 8 to 11, and no elite rolls on most of those flights.
 * - Warden: 3 Mantas and 10 Wisps in wave 7, elite Wisp flights on the east lane in waves 11 (24) and 13 (36).
 * - Veteran: the same with smaller elite flights (9 and 22), because the director spends 45% of a wave there, mostly on flyers.
 * - Nightmare: 2 Mantas in wave 7 and no scripted elite flights; it is on target without them.
 *
 * Balance bot, no tech, adaptive director, LLM off. Seeds 33 to 64: no setting was chosen on them. The last column adds seeds 1 to 32,
 * which the waves were tuned on.
 *   npx tsx tools/balance/run.ts --mission c3m2 --pairs --seeds 32 --seed0 33
 *   recruit   novice     wins 31/32  cores 7.8/10 (78%)  lost a core in 22/32  | all 64: 63/64, 77%
 *   warden    competent  wins 32/32  cores 8.8/9 (97%)  lost a core in  5/32  | all 64: 63/64, 93%
 *   veteran   competent  wins 31/32  cores 6.2/9 (69%)  lost a core in 22/32  | all 64: 61/64, 70%
 *   nightmare competent  wins  6/32  cores 0.6/8 ( 7%)  lost a core in 32/32  | all 64: 13/64, 8%
 *   nightmare expert     wins 23/32  cores 2.4/8 (30%)  lost a core in 31/32  | all 64: 48/64, 41%
 */
import type { MapDef, WavePlan } from '../../../core/types';

export const map: MapDef = {
  id: 'c3m2', name: 'Hearth Eight', biome: 'dunes', width: 40, height: 26, coreCount: 9, seed: 3002,
  cells: [
    '........................................',
    '...............................E........',
    '..##...##.##.B#.#.##.#.#.#....#=#...##..',
    '..#..#====================#...B=B....#..',
    '.....B=BB#.#BB##.##BB##BB=BB.BB=B.......',
    '.....B=B...........##...#=======#.......',
    '......=...##..B.#.##.##...B####.........',
    '.....#=....#...ooooooooB................',
    '...#BB=BB###BB.oooooooo............##...',
    '.E==============ooooooo.BB#B........#...',
    '...#B#.BB#.#BB#ooooooo=====#..#.........',
    '...............oooooooo.##=...BB#.......',
    '..............#oooooooo#B#=B..#B#..##...',
    '..##..........B#.##..##.##=#............',
    '...#...##....B#B#.....B..B=BB...........',
    '........##...#=============.............',
    '.............#=B.##BB#.#BB#..........#..',
    '...##.......BB=......................#..',
    '..............=.........................',
    '......##BB###B=B#B...#BB##.#BB..........',
    '.....X=============HH=============X.....',
    '......##....BB###BBHHBB##.###.###.......',
    '....................#...................',
    '.........#BB#...........#BBB#......##...',
    '..........#B#....##......#BB#.......#...',
    '........................................',
  ],
  levels: [
    '2222222222222222222222221111100000000000',
    '2222222222222222222222221111100000000000',
    '2222222222222222222222221111100000000000',
    '2222222222222222222222221111100000000000',
    '2222222222222222222222221111100000000000',
    '2222222222222222222222221111100000000000',
    '2222222222222222222222221111100000000000',
    '1111111111111000000000011111111100000000',
    '1111111111111000000000011111111100000000',
    '1111111111111000000000011111111100000000',
    '1111111111111000000000011111122220000000',
    '1111111111111000000000011111122220000000',
    '1111111111111000000000011111122220000000',
    '0000000011111000000000001111022220000000',
    '0000000011111000000000000000000000000000',
    '0000000011111000000000000000000000000000',
    '0000000011111000000000000000000000000000',
    '0000000000000001111111111111100000000000',
    '0000000000000001111111111111100000000000',
    '0000000000000001111111111111100000000000',
    '0000000000000001111111111111100000000000',
    '0000000000000001111111111111100000000000',
    '0000000000000001111111111111100000000000',
    '0000000022222220000000022222222000000000',
    '0000000022222220000000022222222000000000',
    '0000000022222220000000022222222000000000',
  ],
  entrances: [
    { id: 'A', x: 31, z: 1, dir: { x: 0, z: -1 } },
    { id: 'B', x: 1, z: 9, dir: { x: -1, z: 0 } },
  ],
  exits: [
    { id: 'W', x: 5, z: 20, dir: { x: -1, z: 0 } },
    { id: 'E', x: 34, z: 20, dir: { x: 1, z: 0 } },
  ],
  hearth: { x: 19, z: 20 },
  airLanes: [
    { id: 'air1', points: [{ x: 39, z: 9 }, { x: 35, z: 15 }, { x: 29, z: 21 }, { x: 24, z: 22.5 }, { x: 19.5, z: 20.5 }, { x: 16, z: 25 }] },
    { id: 'air2', points: [{ x: 0, z: 13 }, { x: 3, z: 18 }, { x: 8, z: 22.5 }, { x: 14, z: 23 }, { x: 19.5, z: 20.5 }, { x: 26, z: 17 }, { x: 39, z: 17 }] },
  ],
  env: { sky: 'clear', timeOfDay: 11.5, sunAzimuthDeg: 170, fogDensity: 0.005, fogColor: '#ead2a2', exposure: 1.15, weather: 'dust', weatherIntensity: 0.3, windDir: { x: 0.9, z: 0.4 }, windStrength: 0.5 },
  meta: {
    author: 'campaign',
    description: 'One long road, two gates, and a sunken basin where everything on foot has to pass.',
    lore: 'The dunes hum at the pitch of the lattice. The survey crew wrote it down as a fault, then as weather, then stopped writing it down.',
    tags: ['serpentine', 'large', 'mazing'],
  },
};

export const waves: WavePlan[] = [
  {
    index: 0, source: 'script',
    intent: 'A single file along the whole north ridge.',
    groups: [
      { kind: 'thrall', count: 6, interval: 2.4, delay: 0, entrance: 'A' },
    ],
    stratagems: [],
  },
  {
    index: 1, source: 'script',
    intent: 'The second gate wakes: skitters cut in a third of the way along.',
    groups: [
      { kind: 'skitter', count: 12, interval: 0.8, delay: 0, entrance: 'B' },
      { kind: 'thrall', count: 4, interval: 2.4, delay: 6, entrance: 'A' },
    ],
    stratagems: [],
  },
  {
    index: 2, source: 'script',
    intent: 'One Brood, by itself, so that you can choose where it falls.',
    groups: [
      { kind: 'brood', count: 1, interval: 1, delay: 0, entrance: 'B' },
      { kind: 'thrall', count: 8, interval: 2, delay: 16, entrance: 'A' },
    ],
    stratagems: [],
    lockStratagems: true,
  },
  {
    index: 3, source: 'script',
    intent: 'Plate on the long road, a few wisps to test the sky.',
    groups: [
      { kind: 'husk', count: 3, interval: 4.5, delay: 0, entrance: 'A' },
      { kind: 'skitter', count: 16, interval: 0.55, delay: 8, entrance: 'B' },
      { kind: 'wisp', count: 4, interval: 1.1, delay: 23, entrance: 'air1' },
    ],
    stratagems: [],
  },
  {
    index: 4, source: 'script',
    intent: 'First push: runners from the west, weight from the east.',
    groups: [
      { kind: 'thrall', count: 10, interval: 1.45, delay: 0, entrance: 'A' },
      { kind: 'husk', count: 3, interval: 3.6, delay: 6, entrance: 'A' },
      { kind: 'dart', count: 8, interval: 0.9, delay: 10, entrance: 'B' },
      { kind: 'brood', count: 1, interval: 0.9, delay: 19, entrance: 'B' },
    ],
    stratagems: [],
  },
  {
    index: 5, source: 'script',
    intent: 'The storm brings the small ones.',
    groups: [
      { kind: 'skitter', count: 26, interval: 0.35, delay: 0, entrance: 'B' },
      { kind: 'skitter', count: 20, interval: 0.4, delay: 11, entrance: 'A' },
      { kind: 'thrall', count: 12, interval: 1.1, delay: 5, entrance: 'A' },
    ],
    stratagems: [
      { kind: 'spore_fog', time: 20, cell: { x: 18, z: 13 } },
    ],
  },
  {
    index: 6, source: 'script',
    intent: 'A wide shadow in the dust, alone in the sky.',
    groups: [
      { kind: 'manta', count: 1, interval: 0.9, delay: 5, entrance: 'air1' },
      { kind: 'thrall', count: 12, interval: 1.1, delay: 13, entrance: 'A' },
      { kind: 'husk', count: 4, interval: 2.8, delay: 16, entrance: 'B' },
      { kind: 'skitter', count: 20, interval: 0.4, delay: 23, entrance: 'B' },
    ],
    stratagems: [],
    lockStratagems: true,
  },
  {
    index: 7, source: 'script',
    intent: 'Swarm in the storm: Broods to break, runners to profit.',
    groups: [
      { kind: 'brood', count: 3, interval: 5.6, delay: 0, entrance: 'A' },
      { kind: 'skitter', count: 30, interval: 0.3, delay: 7, entrance: 'B' },
      { kind: 'dart', count: 12, interval: 0.55, delay: 18, entrance: 'B' },
      { kind: 'shade', count: 6, interval: 1.3, delay: 27, entrance: 'B' },
      { kind: 'manta', count: 3, interval: 1, delay: 24, entrance: 'air1', minDifficulty: 'warden', maxDifficulty: 'veteran' },
      { kind: 'manta', count: 2, interval: 1, delay: 24, entrance: 'air1', minDifficulty: 'nightmare' },
      { kind: 'wisp', count: 10, interval: 0.25, delay: 28, entrance: 'air1', minDifficulty: 'warden', maxDifficulty: 'veteran' },
    ],
    stratagems: [
      { kind: 'decoy_feint', time: 10, entrance: 'A' },
      { kind: 'blitz', time: 22, entrance: 'B' },
    ],
  },
  {
    index: 8, source: 'script',
    intent: 'Warded plate, walking slowly through the last of the storm.',
    groups: [
      { kind: 'husk', count: 6, interval: 2.25, delay: 0, entrance: 'A' },
      { kind: 'warder', count: 2, interval: 3.75, delay: 3, entrance: 'A' },
      { kind: 'dart', count: 14, interval: 0.45, delay: 5, entrance: 'B' },
      { kind: 'mender', count: 2, interval: 3.75, delay: 9, entrance: 'A' },
      { kind: 'manta', count: 1, interval: 2.25, delay: 18, entrance: 'air1', elite: false, maxDifficulty: 'recruit' },
      { kind: 'manta', count: 2, interval: 2.25, delay: 18, entrance: 'air1', minDifficulty: 'warden' },
      { kind: 'wisp', count: 8, interval: 0.5, delay: 25, entrance: 'air2', elite: false, maxDifficulty: 'recruit' },
      { kind: 'wisp', count: 14, interval: 0.25, delay: 25, entrance: 'air2', minDifficulty: 'warden' },
    ],
    stratagems: [
      { kind: 'spore_fog', time: 40, cell: { x: 30, z: 13 } },
    ],
  },
  {
    index: 9, source: 'script',
    intent: 'Broods under a Warder. Do not let it reach the basin whole.',
    groups: [
      { kind: 'brood', count: 4, interval: 3.75, delay: 0, entrance: 'B' },
      { kind: 'warder', count: 2, interval: 4.5, delay: 2, entrance: 'B' },
      { kind: 'husk', count: 6, interval: 2.25, delay: 4, entrance: 'A' },
      { kind: 'thrall', count: 14, interval: 0.85, delay: 7, entrance: 'A' },
      { kind: 'shade', count: 8, interval: 1.05, delay: 23, entrance: 'B' },
      { kind: 'manta', count: 2, interval: 1.5, delay: 18, entrance: 'air1', maxDifficulty: 'recruit' },
      { kind: 'manta', count: 3, interval: 1.5, delay: 18, entrance: 'air1', minDifficulty: 'warden' },
    ],
    stratagems: [
      { kind: 'shield_escort', time: 14, entrance: 'B' },
    ],
  },
  {
    index: 10, source: 'script',
    intent: 'Sunset. A thin line and a little wing.',
    groups: [
      { kind: 'wisp', count: 12, interval: 0.4, delay: 0, entrance: 'air1', elite: false, maxDifficulty: 'recruit' },
      { kind: 'wisp', count: 22, interval: 0.3, delay: 0, entrance: 'air1', elite: false, minDifficulty: 'warden' },
      { kind: 'manta', count: 2, interval: 1.8, delay: 9, entrance: 'air2', elite: false, maxDifficulty: 'recruit' },
      { kind: 'manta', count: 5, interval: 1.2, delay: 9, entrance: 'air2', minDifficulty: 'warden' },
      { kind: 'thrall', count: 8, interval: 0.95, delay: 4, entrance: 'B' },
      { kind: 'dart', count: 10, interval: 0.7, delay: 14, entrance: 'A' },
    ],
    stratagems: [],
  },
  {
    index: 11, source: 'script',
    intent: 'Gliders on both lanes, plate beneath them.',
    groups: [
      { kind: 'manta', count: 3, interval: 0.9, delay: 3, entrance: 'air1', maxDifficulty: 'recruit' },
      { kind: 'manta', count: 6, interval: 0.9, delay: 3, entrance: 'air1', minDifficulty: 'warden' },
      { kind: 'manta', count: 3, interval: 0.9, delay: 14, entrance: 'air2', maxDifficulty: 'recruit' },
      { kind: 'manta', count: 5, interval: 0.9, delay: 14, entrance: 'air2', minDifficulty: 'warden' },
      { kind: 'husk', count: 3, interval: 2.1, delay: 0, entrance: 'B', elite: true },
      { kind: 'mender', count: 2, interval: 3.5, delay: 5, entrance: 'B' },
      { kind: 'skitter', count: 16, interval: 0.25, delay: 12, entrance: 'A' },
      { kind: 'warder', count: 1, interval: 0.7, delay: 3, entrance: 'B' },
      { kind: 'wisp', count: 24, interval: 0.15, delay: 24, entrance: 'air1', elite: true, minDifficulty: 'warden', maxDifficulty: 'warden' },
      { kind: 'wisp', count: 8, interval: 0.2, delay: 24, entrance: 'air1', elite: true, minDifficulty: 'veteran', maxDifficulty: 'veteran' },
    ],
    stratagems: [
      { kind: 'emp_storm', time: 26, cell: { x: 18, z: 10 } },
    ],
  },
  {
    index: 12, source: 'script',
    intent: 'Broods below, gliders above, and something quiet behind.',
    groups: [
      { kind: 'brood', count: 5, interval: 3.5, delay: 0, entrance: 'B' },
      { kind: 'manta', count: 5, interval: 0.9, delay: 7, entrance: 'air2' },
      { kind: 'manta', count: 5, interval: 0.9, delay: 19, entrance: 'air1' },
      { kind: 'husk', count: 3, interval: 2.1, delay: 3, entrance: 'A', elite: true },
      { kind: 'warder', count: 2, interval: 4.2, delay: 2, entrance: 'A' },
      { kind: 'shade', count: 8, interval: 0.9, delay: 27, entrance: 'B' },
      { kind: 'wisp', count: 20, interval: 0.25, delay: 31, entrance: 'air2' },
    ],
    stratagems: [
      { kind: 'spore_fog', time: 22, cell: { x: 18, z: 13 } },
      { kind: 'blitz', time: 34, entrance: 'B' },
    ],
  },
  {
    index: 13, source: 'script',
    intent: 'Everything on foot, everything on the wing.',
    taunt: 'All of the choir, Warden. Listen how well they keep time.',
    groups: [
      { kind: 'husk', count: 4, interval: 1.55, delay: 0, entrance: 'A' },
      { kind: 'husk', count: 3, interval: 2.6, delay: 7, entrance: 'B', elite: true },
      { kind: 'brood', count: 5, interval: 3.9, delay: 2, entrance: 'B' },
      { kind: 'warder', count: 3, interval: 3.25, delay: 3, entrance: 'A' },
      { kind: 'mender', count: 3, interval: 3.25, delay: 5, entrance: 'A' },
      { kind: 'thrall', count: 10, interval: 0.5, delay: 8, entrance: 'B' },
      { kind: 'manta', count: 7, interval: 0.9, delay: 12, entrance: 'air1' },
      { kind: 'manta', count: 6, interval: 0.9, delay: 23, entrance: 'air2' },
      { kind: 'wisp', count: 22, interval: 0.25, delay: 15, entrance: 'air2' },
      { kind: 'wisp', count: 24, interval: 0.3, delay: 35, entrance: 'air1', elite: false, maxDifficulty: 'recruit' },
      { kind: 'wisp', count: 36, interval: 0.15, delay: 36, entrance: 'air1', elite: true, minDifficulty: 'warden', maxDifficulty: 'warden' },
      { kind: 'wisp', count: 20, interval: 0.15, delay: 36, entrance: 'air1', elite: true, minDifficulty: 'veteran', maxDifficulty: 'veteran' },
      { kind: 'wisp', count: 28, interval: 0.25, delay: 35, entrance: 'air1', minDifficulty: 'nightmare' },
      { kind: 'shade', count: 5, interval: 1, delay: 33, entrance: 'B', elite: true },
      { kind: 'dart', count: 12, interval: 0.45, delay: 30, entrance: 'B' },
    ],
    stratagems: [
      { kind: 'shield_escort', time: 16, entrance: 'B' },
      { kind: 'enrage', time: 60 },
      { kind: 'relay_runners', time: 45, entrance: 'B' },
    ],
  },
];
