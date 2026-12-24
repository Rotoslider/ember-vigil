/**
 * c4m1, What the Forge Makes (Hearth Ten)
 *
 * Hand-drawn 34x24 'islands' map. Two foundry islands feed one long road: over the crucible floor (mazing field),
 * up the long bridge and onto the forge terrace. Burrowers skip all of it, so the ring of floor and pads round the Hearth
 * is where Quakes compete with everything else. The only exit is a long bare bridge.
 *
 * The idea: the road is long and generous, which is the lie, because Burrowers go under it. A Quake by the cage answers them.
 *
 * What each difficulty adds (gated groups in the waves below):
 *   Recruit    the waves as written, with a plain Crusher in wave 11
 *   Warden     a third Burrower in wave 4, an elite Crusher in wave 11, a late elite Burrower in the finale
 *   Veteran    the elite Crusher and the elite Burrower; the rest of its bite is the director's
 *   Nightmare  fewer written Burrowers in waves 4 and 9, because the director re-spends 57% of a wave and likes them, and more
 *              thralls in waves 0 and 1: their bounty pays for the towers the first surge needs
 *
 * Bot results (npx tsx tools/balance/run.ts --mission c4m1 --pairs --seeds 16; adaptive director, LLM off, no tech):
 *   wins, cores kept, cores per seed
 *   recruit   novice     16/16   8.8/9   98%  9 9 9 9 9 9 9 6 9 9 9 8 9 9 9 9
 *   warden    competent  16/16   7.6/8   95%  8 8 8 8 8 8 8 8 7 8 8 8 8 8 3 8
 *   veteran   competent  14/16   5.2/8   65%  7 7 5 5 8 7 6 0 0 2 8 6 8 8 4 2
 *   nightmare competent   3/16   0.6/7    9%  0 0 0 0 5 3 0 0 0 0 2 0 0 0 0 0
 *   nightmare expert     10/16   2.3/7   33%  0 2 4 0 2 0 5 1 0 3 3 2 7 7 0 0
 */
import type { MapDef, WavePlan } from '../../../core/types';

export const map: MapDef = {
  id: 'c4m1',
  name: 'What the Forge Makes',
  biome: 'caldera',
  width: 34,
  height: 24,
  coreCount: 8,
  env: { sky: 'ashfall', timeOfDay: 17, sunAzimuthDeg: 240, fogColor: '#6b4030', exposure: 0.95, weather: 'embers', weatherIntensity: 0.4, windDir: { x: 0.6, z: -0.8 }, windStrength: 0.35 },
  meta: {
    author: 'campaign',
    description: 'Two foundry islands feed one long road over the crucible floor and up to the forge terrace.',
    lore: 'Hearth Ten, where the cages are lowered. The road is long and easy to hold, and nothing under it has read the plans.',
    tags: ['islands', 'medium', 'authored'],
  },
  entrances: [
    { id: 'A', x: 1, z: 3, dir: { x: -1, z: 0 } },
    { id: 'B', x: 1, z: 20, dir: { x: -1, z: 0 } },
  ],
  exits: [
    { id: 'X', x: 32, z: 20, dir: { x: 1, z: 0 } },
  ],
  hearth: { x: 27, z: 10 },
  airLanes: [
    { id: 'air1', points: [{ x: 0, z: 12 }, { x: 14, z: 12 }, { x: 27.5, z: 10.5 }, { x: 33, z: 8 }] },
  ],
  seed: 4101,
  cells: [
    '..................................', // 0
    '..############.......###########..', // 1
    '..#BB#BBB#BB##......###BB#BB#BB#..', // 2
    '.E===========#......##========##..', // 3
    '..#BBB##BBBB=B......#B=#BB#B#=B#..', // 4
    '..##B####B##=#......#B=B...#B=B#..', // 5
    '...........#=#.......#=#...##=##..', // 6
    '............=.........=.#B#B#=##..', // 7
    '.........#B#=BB#B#B#..=#Boooo=oB#.', // 8
    '.........#oo=ooooooB..=##o====o##.', // 9
    '........#Booooooooo##.=#Bo=HH=o##.', // 10
    '........##oooo#ooo=====#Bo=HH=o##.', // 11
    '........##oooo#oooo##..##o====o##.', // 12
    '........#BoooooooooB#..#Boo=ooo##.', // 13
    '.........#oo=oooooo#....#B#=B#B#..', // 14
    '.........#B#=#B##B##.......=......', // 15
    '............=..............=......', // 16
    '........=====..............=......', // 17
    '..#####B=B.................=......', // 18
    '..#BB#BB=B................#=#.....', // 19
    '.E=======#...............B#=====X.', // 20
    '..#BBB#BB#...............#B#B.....', // 21
    '..########........................', // 22
    '..................................', // 23
  ],
  levels: [
    '1111111111111111111111111111111111',
    '1111111111111111111111111111111111',
    '1111111111111111111111111111111111',
    '1111111111111111111111111111111111',
    '1111111111111111111111111111111111',
    '1111111111111111111111111111111111',
    '0000000000000001111111122222222222',
    '0000000000000000000000022222222222',
    '0000000000000000000000022222222222',
    '0000000000000000000000022222222222',
    '0000000000000000000000022222222222',
    '0000000000000000000000022222222222',
    '0000000000000000000000022222222222',
    '0000000000000000000000022222222222',
    '0000000000000000000000022222222222',
    '0000000000000000000000022222222222',
    '0000000000000000000000011111111111',
    '1111111111000000000000011111111111',
    '1111111111000000000000011111111111',
    '1111111111000000000000011111111111',
    '1111111111000000000000011111111111',
    '1111111111000000000000011111111111',
    '1111111111000000000000011111111111',
    '1111111111000000000000011111111111',
  ],
};

export const waves: WavePlan[] = [
  // 0. Both gates open: the player sees the roads join on the crucible floor. Nightmare: more thralls here and in wave 1, as flux.
  {
    index: 0, source: 'script', intent: 'Two gates, a few footsteps on each',
    groups: [
      { kind: 'skitter', count: 5, interval: 1, delay: 0, entrance: 'A' },
      { kind: 'thrall', count: 4, interval: 1.8, delay: 6, entrance: 'B' },
      { kind: 'thrall', count: 5, interval: 1.8, delay: 14, entrance: 'A', minDifficulty: 'nightmare' },
    ],
    stratagems: [],
  },
  // 1. Last easy wave.
  {
    index: 1, source: 'script', intent: 'A steady column on the west road',
    groups: [
      { kind: 'thrall', count: 6, interval: 1.6, delay: 0, entrance: 'A' },
      { kind: 'skitter', count: 9, interval: 0.8, delay: 10, entrance: 'B' },
      { kind: 'thrall', count: 8, interval: 1.4, delay: 16, entrance: 'B', minDifficulty: 'nightmare' },
    ],
    stratagems: [],
  },
  // 2. Teaches the Burrower: alone at the end of a small wave, so the furrow is watched. Without a Quake it costs one core.
  {
    index: 2, source: 'script', intent: 'One Burrower, alone under the road',
    groups: [
      { kind: 'thrall', count: 7, interval: 1.6, delay: 0, entrance: 'A' },
      { kind: 'burrower', count: 1, interval: 1, delay: 14, entrance: 'B' },
    ],
    stratagems: [],
  },
  // 3. Husks on the road, and only four Wisps, late, over the field.
  {
    index: 3, source: 'script', intent: 'First plates, and a few wings',
    groups: [
      { kind: 'husk', count: 3, interval: 4, delay: 0, entrance: 'A' },
      { kind: 'skitter', count: 10, interval: 0.8, delay: 8, entrance: 'B' },
      { kind: 'wisp', count: 4, interval: 1.2, delay: 22, entrance: 'air1' },
    ],
    stratagems: [],
  },
  // 4. SURGE. The Burrowers leave late and surface as the road fight peaks. Warden gets a third one from the other gate. On
  // Nightmare none is written: the director adds one or two of its own, and two more on top of them decided the game here.
  {
    index: 4, source: 'script', intent: 'Surge on both roads, and something beneath it',
    groups: [
      { kind: 'husk', count: 4, interval: 3, delay: 0, entrance: 'A' },
      { kind: 'thrall', count: 11, interval: 1.3, delay: 3, entrance: 'B' },
      { kind: 'burrower', count: 2, interval: 4, delay: 18, entrance: 'A', maxDifficulty: 'veteran' },
      { kind: 'burrower', count: 1, interval: 1, delay: 20, entrance: 'B', minDifficulty: 'warden', maxDifficulty: 'warden' },
    ],
    stratagems: [],
  },
  // 5. Breather: light and fast, tests how the field handles speed.
  {
    index: 5, source: 'script', intent: 'Runners',
    groups: [
      { kind: 'dart', count: 8, interval: 1.4, delay: 0, entrance: 'A' },
      { kind: 'skitter', count: 24, interval: 0.6, delay: 6, entrance: 'B' },
      { kind: 'wisp', count: 5, interval: 1, delay: 24, entrance: 'air1' },
    ],
    stratagems: [],
  },
  // 6. The heavy ash arrives: cloaked Shades from one gate, Broods from the other.
  {
    index: 6, source: 'script', intent: 'Shapes in the ash',
    groups: [
      { kind: 'shade', count: 10, interval: 1.6, delay: 0, entrance: 'A' },
      { kind: 'brood', count: 5, interval: 4, delay: 8, entrance: 'B' },
    ],
    stratagems: [],
  },
  // 7. A supported march: focus fire or it does not stop.
  {
    index: 7, source: 'script', intent: 'A mended column under domes',
    groups: [
      { kind: 'husk', count: 6, interval: 2.6, delay: 0, entrance: 'A' },
      { kind: 'warder', count: 3, interval: 5, delay: 3, entrance: 'A' },
      { kind: 'thrall', count: 14, interval: 1.1, delay: 8, entrance: 'B' },
      { kind: 'mender', count: 2, interval: 6, delay: 12, entrance: 'B' },
    ],
    stratagems: [],
  },
  // 8. First Mantas: two, behind a flight of Wisps, while Husks hold the road.
  {
    index: 8, source: 'script', intent: 'The sky over the crucible',
    groups: [
      { kind: 'husk', count: 6, interval: 2.6, delay: 0, entrance: 'B' },
      { kind: 'wisp', count: 14, interval: 0.8, delay: 12, entrance: 'air1' },
      { kind: 'shade', count: 8, interval: 1.6, delay: 16, entrance: 'A' },
      { kind: 'manta', count: 2, interval: 5, delay: 28, entrance: 'air1' },
    ],
    stratagems: [],
  },
  // 9. SURGE. Burrowers from each gate under a shielded Husk wall. Nightmare writes two, the director adds the rest.
  {
    index: 9, source: 'script', intent: 'Surge: a wall above, hammers below',
    groups: [
      { kind: 'husk', count: 9, interval: 2.2, delay: 0, entrance: 'A' },
      { kind: 'warder', count: 4, interval: 4, delay: 3, entrance: 'A' },
      { kind: 'thrall', count: 16, interval: 1, delay: 4, entrance: 'B' },
      { kind: 'burrower', count: 3, interval: 3, delay: 22, entrance: 'A', maxDifficulty: 'veteran' },
      { kind: 'burrower', count: 2, interval: 3, delay: 30, entrance: 'B', maxDifficulty: 'veteran' },
      { kind: 'burrower', count: 2, interval: 3, delay: 22, entrance: 'A', minDifficulty: 'nightmare' },
    ],
    stratagems: [],
  },
  // 10. Deliberately slow after the surge; the Cantor has just answered a question.
  {
    index: 10, source: 'script', intent: 'A slow procession',
    groups: [
      { kind: 'brood', count: 6, interval: 6, delay: 0, entrance: 'A' },
      { kind: 'thrall', count: 16, interval: 2.4, delay: 6, entrance: 'B' },
      { kind: 'mender', count: 3, interval: 9, delay: 10, entrance: 'B' },
      { kind: 'manta', count: 3, interval: 6, delay: 34, entrance: 'air1' },
    ],
    stratagems: [],
  },
  // 11. The Crusher alone on the west road, runners from the other gate while the guns are busy. Elite on Warden and Veteran;
  // on Nightmare its plain hull is already enough (an elite one took two cores in every game).
  {
    index: 11, source: 'script', intent: 'One heavy guest and its runners',
    groups: [
      { kind: 'crusher', count: 1, interval: 6, delay: 0, entrance: 'A', elite: false, maxDifficulty: 'recruit' },
      { kind: 'crusher', count: 1, interval: 6, delay: 0, entrance: 'A', elite: true, minDifficulty: 'warden', maxDifficulty: 'veteran' },
      { kind: 'crusher', count: 1, interval: 6, delay: 0, entrance: 'A', elite: false, minDifficulty: 'nightmare' },
      { kind: 'mender', count: 2, interval: 4, delay: 4, entrance: 'A' },
      { kind: 'shade', count: 16, interval: 1.3, delay: 14, entrance: 'B' },
      { kind: 'dart', count: 18, interval: 1, delay: 24, entrance: 'B' },
      { kind: 'skitter', count: 30, interval: 0.5, delay: 30, entrance: 'A' },
    ],
    stratagems: [],
  },
  // 12. Above and below at once; the road itself is a decoy.
  {
    index: 12, source: 'script', intent: 'Wings over the furrows',
    groups: [
      { kind: 'husk', count: 8, interval: 2.4, delay: 0, entrance: 'B' },
      { kind: 'manta', count: 5, interval: 4, delay: 8, entrance: 'air1' },
      { kind: 'burrower', count: 4, interval: 4, delay: 16, entrance: 'A' },
      { kind: 'wisp', count: 18, interval: 0.7, delay: 30, entrance: 'air1' },
    ],
    stratagems: [],
  },
  // 13. FINALE. Crushers on the road, three Burrowers beneath them (a late elite one on Warden and Veteran), and the Wisps last.
  {
    index: 13, source: 'script', intent: 'Above and below',
    groups: [
      { kind: 'thrall', count: 18, interval: 1, delay: 0, entrance: 'B' },
      { kind: 'crusher', count: 2, interval: 9, delay: 4, entrance: 'A' },
      { kind: 'warder', count: 4, interval: 4, delay: 6, entrance: 'A' },
      { kind: 'mender', count: 3, interval: 5, delay: 8, entrance: 'A' },
      { kind: 'burrower', count: 3, interval: 2.5, delay: 24, entrance: 'A' },
      { kind: 'burrower', count: 1, interval: 1, delay: 36, entrance: 'B', elite: true, minDifficulty: 'warden', maxDifficulty: 'veteran' },
      { kind: 'husk', count: 7, interval: 2.4, delay: 26, entrance: 'B' },
      { kind: 'manta', count: 2, interval: 4, delay: 40, entrance: 'air1' },
      { kind: 'wisp', count: 22, interval: 0.6, delay: 46, entrance: 'air1' },
    ],
    stratagems: [],
  },
];
