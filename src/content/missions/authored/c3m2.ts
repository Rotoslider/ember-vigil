/**
 * c3m2 "The Singing Sand": serpentine, 40x26, drawn by hand (started from generateMap serpentine/large seed 5).
 * - One long road: down off the north ridge, through a sunken 8x6 open basin, round the eastern bend and back to the lee.
 * - The west gate joins at the foot of the ridge, just before the basin, so everything on foot crosses the basin.
 * - Basin: open floor two steps below the ridge; build a maze or leave it empty and burst Broods there.
 * - Back plateaus (level 2) in the south hold the Mortar ground, 6 to 10 cells from the road, outside its minimum range.
 * - Two ways out, both 18 cells from the Hearth. Air lanes from the east and the south-west cross over the cage.
 * Waves: one Brood alone (2), storm swarms (5 to 8), one Manta alone (6), at most five Broods in a group on Warden.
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
    '.....#=....#...ooooooooB............##..',
    '...#BB=BB###BB.oooooooo.B............#..',
    '.E==============ooooooo.BB#.##BB.#......',
    '..##B#.BB..#BB#ooooooo=============#....',
    '...............oooooooo#BB#..###BB=#....',
    '..............#oooooooo...#BB#...B=.....',
    '..##..........B.....#.#....B#.....=B....',
    '...#...##....B#B##.##.BB..##BB##BB=#....',
    '........##...#=====================.....',
    '..............=B.##BB#.#...BB.##.....#..',
    '...##.......BB=B.....................#..',
    '.............B=.........................',
    '......##BB###B=B.B###.BB###.BB.#.#......',
    '.....X=============HH=============X.....',
    '.......#####BB#..BBHHBB#...#.#.##.......',
    '...................##...................',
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
    '1111111111111000000000011111111100000000',
    '1111111111111000000000011111111100000000',
    '1111111111111000000000011111111100000000',
    '0000000011111000000000001111111000000000',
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
    { id: 'air1', points: [{ x: 39, z: 7 }, { x: 32, z: 7 }, { x: 27, z: 12 }, { x: 24, z: 17 }, { x: 19.5, z: 20.5 }, { x: 8, z: 25 }] },
    { id: 'air2', points: [{ x: 0, z: 24 }, { x: 5, z: 17 }, { x: 11, z: 12 }, { x: 16, z: 14 }, { x: 19.5, z: 20.5 }, { x: 31, z: 25 }] },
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
  },
  {
    index: 3, source: 'script',
    intent: 'Plate on the long road, a few wisps to test the sky.',
    groups: [
      { kind: 'husk', count: 3, interval: 4.5, delay: 0, entrance: 'A' },
      { kind: 'skitter', count: 17, interval: 0.55, delay: 8, entrance: 'B' },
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
      { kind: 'skitter', count: 30, interval: 0.3, delay: 0, entrance: 'B' },
      { kind: 'skitter', count: 23, interval: 0.35, delay: 10, entrance: 'A' },
      { kind: 'thrall', count: 14, interval: 1, delay: 5, entrance: 'A' },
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
      { kind: 'thrall', count: 14, interval: 0.9, delay: 12, entrance: 'A' },
      { kind: 'husk', count: 5, interval: 2.3, delay: 15, entrance: 'B' },
      { kind: 'skitter', count: 24, interval: 0.35, delay: 21, entrance: 'B' },
    ],
    stratagems: [],
  },
  {
    index: 7, source: 'script',
    intent: 'Swarm in the storm: Broods to break, runners to profit.',
    groups: [
      { kind: 'brood', count: 3, interval: 4.2, delay: 0, entrance: 'A' },
      { kind: 'skitter', count: 36, interval: 0.25, delay: 6, entrance: 'B' },
      { kind: 'dart', count: 12, interval: 0.55, delay: 16, entrance: 'B' },
      { kind: 'shade', count: 6, interval: 1.1, delay: 24, entrance: 'B' },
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
      { kind: 'husk', count: 7, interval: 1.8, delay: 0, entrance: 'A' },
      { kind: 'warder', count: 2, interval: 3, delay: 2, entrance: 'A' },
      { kind: 'thrall', count: 18, interval: 0.65, delay: 5, entrance: 'B' },
      { kind: 'mender', count: 2, interval: 3, delay: 8, entrance: 'A' },
      { kind: 'wisp', count: 12, interval: 0.5, delay: 22, entrance: 'air2' },
    ],
    stratagems: [
      { kind: 'spore_fog', time: 40, cell: { x: 30, z: 13 } },
    ],
  },
  {
    index: 9, source: 'script',
    intent: 'Broods under a Warder. Do not let it reach the basin whole.',
    groups: [
      { kind: 'brood', count: 4, interval: 3, delay: 0, entrance: 'B' },
      { kind: 'warder', count: 2, interval: 3.6, delay: 2, entrance: 'B' },
      { kind: 'husk', count: 7, interval: 1.8, delay: 3, entrance: 'A' },
      { kind: 'thrall', count: 16, interval: 0.65, delay: 6, entrance: 'A' },
      { kind: 'shade', count: 9, interval: 0.85, delay: 21, entrance: 'B' },
      { kind: 'wisp', count: 9, interval: 0.5, delay: 19, entrance: 'air1' },
    ],
    stratagems: [
      { kind: 'shield_escort', time: 14, entrance: 'B' },
    ],
  },
  {
    index: 10, source: 'script',
    intent: 'Sunset. A thin line and a little wing.',
    groups: [
      { kind: 'wisp', count: 18, interval: 0.4, delay: 0, entrance: 'air1' },
      { kind: 'manta', count: 2, interval: 3.6, delay: 8, entrance: 'air2' },
      { kind: 'thrall', count: 21, interval: 0.7, delay: 3, entrance: 'B' },
      { kind: 'dart', count: 13, interval: 0.55, delay: 13, entrance: 'A' },
    ],
    stratagems: [],
  },
  {
    index: 11, source: 'script',
    intent: 'Gliders on both lanes, plate beneath them.',
    groups: [
      { kind: 'manta', count: 4, interval: 2.2, delay: 3, entrance: 'air1' },
      { kind: 'manta', count: 4, interval: 2.2, delay: 12, entrance: 'air2' },
      { kind: 'husk', count: 9, interval: 1.45, delay: 0, entrance: 'B' },
      { kind: 'mender', count: 2, interval: 2.75, delay: 5, entrance: 'B' },
      { kind: 'skitter', count: 38, interval: 0.25, delay: 11, entrance: 'A' },
      { kind: 'warder', count: 1, interval: 0.55, delay: 3, entrance: 'B' },
    ],
    stratagems: [
      { kind: 'emp_storm', time: 26, cell: { x: 18, z: 10 } },
    ],
  },
  {
    index: 12, source: 'script',
    intent: 'Broods below, gliders above, and something quiet behind.',
    groups: [
      { kind: 'brood', count: 5, interval: 2.75, delay: 0, entrance: 'B' },
      { kind: 'manta', count: 4, interval: 2.2, delay: 6, entrance: 'air2' },
      { kind: 'manta', count: 4, interval: 2.2, delay: 16, entrance: 'air1' },
      { kind: 'husk', count: 7, interval: 1.45, delay: 3, entrance: 'A' },
      { kind: 'warder', count: 2, interval: 3.3, delay: 2, entrance: 'A' },
      { kind: 'shade', count: 12, interval: 0.7, delay: 25, entrance: 'B' },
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
      { kind: 'husk', count: 9, interval: 1.2, delay: 0, entrance: 'A' },
      { kind: 'husk', count: 2, interval: 3, delay: 6, entrance: 'B', elite: true },
      { kind: 'brood', count: 5, interval: 3, delay: 2, entrance: 'B' },
      { kind: 'warder', count: 3, interval: 2.5, delay: 3, entrance: 'A' },
      { kind: 'mender', count: 3, interval: 2.5, delay: 5, entrance: 'A' },
      { kind: 'thrall', count: 22, interval: 0.5, delay: 8, entrance: 'B' },
      { kind: 'manta', count: 4, interval: 2, delay: 11, entrance: 'air1' },
      { kind: 'manta', count: 4, interval: 2, delay: 17, entrance: 'air2' },
      { kind: 'wisp', count: 15, interval: 0.3, delay: 26, entrance: 'air2' },
      { kind: 'dart', count: 13, interval: 0.35, delay: 27, entrance: 'B' },
    ],
    stratagems: [
      { kind: 'shield_escort', time: 16, entrance: 'B' },
      { kind: 'enrage', time: 60 },
      { kind: 'relay_runners', time: 45, entrance: 'B' },
    ],
  },
];
