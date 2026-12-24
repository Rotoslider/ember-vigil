/**
 * c4m2, Dead Air (Hearth Eleven)
 *
 * Hand-drawn 40x28 'twin_lanes' map. Two-cell lanes nine cells apart; the pads at the edges of the middle strip are in reach
 * of a Hexer pulse, the ones in its centre are not, and the outer ramparts serve one lane only. Gate C joins the south lane
 * late. Both lanes empty into a 10x6 open yard before the Hearth slab; exits north and south.
 *
 * The idea: Hexers switch towers off, so reach and spread beat one strong room. The finale is nothing but that.
 *
 * What each difficulty adds (gated groups in the waves below):
 *   Recruit    the waves as written
 *   Warden     two Burrowers more in wave 8 and an elite one in wave 10
 *   Veteran    six thralls more in wave 1 (flux); the rest of its bite is the director's
 *   Nightmare  more thralls in waves 0, 1 and 5 (flux), Burrowers only from wave 10, fewer Husks in wave 12
 * Waves 11, 12 and 14 lock their stratagems: a storm or a hex next to several Hexers cannot be read.
 *
 * Bot results (npx tsx tools/balance/run.ts --mission c4m2 --pairs --seeds 16; adaptive director, LLM off, no tech):
 *   wins, cores kept, cores per seed
 *   recruit   novice     16/16   7.6/9   84%  9 6 9 9 9 9 7 5 9 5 8 7 3 9 9 9
 *   warden    competent  16/16   7.6/8   95%  8 8 8 7 8 8 8 7 8 8 7 7 8 8 8 6
 *   veteran   competent  14/16   5.1/8   64%  8 6 6 0 7 8 0 4 8 6 7 4 1 8 5 3
 *   nightmare competent   4/16   0.4/7    6%  0 1 2 0 0 0 0 0 3 0 1 0 0 0 0 0
 *   nightmare expert     11/16   1.8/7   26%  2 0 3 1 0 3 1 0 3 5 2 3 0 3 3 0
 */
import type { MapDef, WavePlan } from '../../../core/types';

export const map: MapDef = {
  id: 'c4m2',
  name: 'Dead Air',
  biome: 'caldera',
  width: 40,
  height: 28,
  coreCount: 8,
  env: { sky: 'ashfall', timeOfDay: 12, sunAzimuthDeg: 180, fogColor: '#57504c', exposure: 0.85, weather: 'ash', weatherIntensity: 0.9, windDir: { x: 0, z: 1 }, windStrength: 0.15 },
  meta: {
    author: 'campaign',
    description: 'Twin slag lanes with a tempting strip between them; both empty into one open yard before the Hearth.',
    lore: 'Hearth Eleven keeps the slag works. The ash swallows radio here, and the crews learned to talk with lamps.',
    tags: ['twin_lanes', 'large', 'authored'],
  },
  entrances: [
    { id: 'A', x: 3, z: 1, dir: { x: 0, z: -1 } },
    { id: 'B', x: 3, z: 26, dir: { x: 0, z: 1 } },
    { id: 'C', x: 21, z: 26, dir: { x: 0, z: 1 } },
  ],
  exits: [
    { id: 'X', x: 32, z: 1, dir: { x: 0, z: -1 } },
    { id: 'Y', x: 32, z: 26, dir: { x: 0, z: 1 } },
  ],
  hearth: { x: 36, z: 13 },
  airLanes: [
    { id: 'air1', points: [{ x: 0, z: 13.5 }, { x: 24, z: 13.5 }, { x: 36.5, z: 13.5 }, { x: 39, z: 13.5 }] },
  ],
  seed: 4202,
  cells: [
    '........................................', // 0
    '...E#...........................X.......', // 1
    '.##==#..........................=.......', // 2
    '.##==#.........................#=##.....', // 3
    '.##==#.........................#=#B####.', // 4
    '.##==#.........................B======#.', // 5
    '.#B==B.####..#####.####........##BB##=#.', // 6
    '.##==##B#BB##B#BB##B#B##...........B#=B.', // 7
    '.#B=====================...........#B=#.', // 8
    '.##=====================B#........###=#.', // 9
    '......#BB##BB#B##B#BB#==#B#B##B#B###B=#.', // 10
    '......################==ooooooooooBB#=B.', // 11
    '......#B##BB####BB##B#==oooooooooo#===#.', // 12
    '......#BB####BB.###BB###oooo#ooooo==HHB.', // 13
    '......#B##BB####BB##B###oooo#ooooo==HHB.', // 14
    '......################==oooooooooo#===#.', // 15
    '......#B#BB##B#BB##BB#==ooooooooooBB#=B.', // 16
    '.##=====================#B#B##B#B###B=#.', // 17
    '.#B=====================B#........###=#.', // 18
    '.##==###B#B#==B#BB##B#B#...........#B=#.', // 19
    '.#B==B######==##########...........B#=B.', // 20
    '.##==#.....B==BBB#BBB##B#......##BB##=#.', // 21
    '.##==#.....#==###########......B======#.', // 22
    '.##==#.....B==========#B#......#=#B####.', // 23
    '.##==#.....###B##BB##=###......#=##.....', // 24
    '.##==#..............#=#.........=.......', // 25
    '...E#................E..........X.......', // 26
    '........................................', // 27
  ],
  levels: [
    '2222221111111111111111111111111111111111',
    '2222221111111111111111111111111111111111',
    '2222221111111111111111111111111111111111',
    '2222221111111111111111111111111111111111',
    '2222221111111111111111111111111111111111',
    '1111111111111111111111111111111111111111',
    '1111110000000000000000000000001111111111',
    '0000000000000000000000000000001111111111',
    '0000000000000000000000000000001111111111',
    '0000000000000000000000000000000000011111',
    '0000000000000000000000000000000000011111',
    '0000000111111111111110000000000000011111',
    '0000000111111111111110000000000000011111',
    '0000000111111111111110000000000000011111',
    '0000000111111111111110000000000000011111',
    '0000000111111111111110000000000000011111',
    '0000000000000000000000000000000000011111',
    '0000000000000000000000000000000000011111',
    '0000000000000000000000000000000000011111',
    '0000000000000000000000000000001111111111',
    '0000000000000000000000000000001111111111',
    '1111111111111111111111111111111111111111',
    '1111111111111111111111111111111111111111',
    '2222221111111111111111111111111111111111',
    '2222221111111111111111111111111111111111',
    '2222221111111111111111111111111111111111',
    '2222221111111111111111111111111111111111',
    '2222221111111111111111111111111111111111',
  ],
};

export const waves: WavePlan[] = [
  // 0. Shows both lanes. The extra thralls of waves 0, 1 and 5 on the harder difficulties are flux: they reach nobody.
  {
    index: 0, source: 'script', intent: 'One quiet pair of footsteps on each lane',
    groups: [
      { kind: 'thrall', count: 3, interval: 2.4, delay: 0, entrance: 'A' },
      { kind: 'thrall', count: 3, interval: 2.4, delay: 6, entrance: 'B' },
      { kind: 'thrall', count: 5, interval: 1.8, delay: 16, entrance: 'A', minDifficulty: 'nightmare' },
    ],
    stratagems: [],
  },
  // 1. Last easy wave.
  {
    index: 1, source: 'script', intent: 'A light push on both lanes',
    groups: [
      { kind: 'skitter', count: 11, interval: 0.8, delay: 0, entrance: 'A' },
      { kind: 'thrall', count: 6, interval: 1.6, delay: 4, entrance: 'B' },
      { kind: 'thrall', count: 6, interval: 1.4, delay: 16, entrance: 'A', minDifficulty: 'veteran' },
    ],
    stratagems: [],
  },
  // 2. Teaches the Hexer: it drifts in alone and pulses before anything can use the silence.
  {
    index: 2, source: 'script', intent: 'One Hexer, far ahead of its friends',
    groups: [
      { kind: 'hexer', count: 1, interval: 1, delay: 0, entrance: 'A' },
      { kind: 'thrall', count: 9, interval: 1.5, delay: 18, entrance: 'A' },
    ],
    stratagems: [],
  },
  // 3. Different problems per lane; three announced Wisps at the end.
  {
    index: 3, source: 'script', intent: 'Plates in the north, runners in the south',
    groups: [
      { kind: 'husk', count: 3, interval: 4, delay: 0, entrance: 'A' },
      { kind: 'dart', count: 6, interval: 1.6, delay: 8, entrance: 'B' },
      { kind: 'wisp', count: 3, interval: 1.5, delay: 24, entrance: 'air1' },
    ],
    stratagems: [],
  },
  // 4. SURGE. One Hexer per lane, walls behind them.
  {
    index: 4, source: 'script', intent: 'Surge: a hush on each lane',
    groups: [
      { kind: 'hexer', count: 1, interval: 1, delay: 0, entrance: 'A' },
      { kind: 'hexer', count: 1, interval: 1, delay: 2, entrance: 'B' },
      { kind: 'husk', count: 4, interval: 2.8, delay: 3, entrance: 'A' },
      { kind: 'thrall', count: 11, interval: 1.2, delay: 5, entrance: 'B' },
    ],
    stratagems: [],
  },
  // 5. Breather that opens gate C, which joins the southern lane late.
  {
    index: 5, source: 'script', intent: 'The third gate',
    groups: [
      { kind: 'thrall', count: 9, interval: 1.6, delay: 0, entrance: 'C' },
      { kind: 'skitter', count: 20, interval: 0.7, delay: 10, entrance: 'C' },
      { kind: 'thrall', count: 8, interval: 1.6, delay: 14, entrance: 'B', minDifficulty: 'nightmare' },
      { kind: 'wisp', count: 7, interval: 1, delay: 26, entrance: 'air1' },
    ],
    stratagems: [],
  },
  // 6. Area damage on one lane, shield stripping on the other.
  {
    index: 6, source: 'script', intent: 'Broods north, domes south',
    groups: [
      { kind: 'brood', count: 4, interval: 4, delay: 0, entrance: 'A' },
      { kind: 'warder', count: 3, interval: 4, delay: 2, entrance: 'B' },
      { kind: 'thrall', count: 13, interval: 1.1, delay: 4, entrance: 'B' },
    ],
    stratagems: [],
  },
  // 7. Hexers with Shades: the towers stop and something unseen goes by.
  {
    index: 7, source: 'script', intent: 'What walks in the silence',
    groups: [
      { kind: 'hexer', count: 2, interval: 6, delay: 0, entrance: 'B' },
      { kind: 'shade', count: 14, interval: 1.4, delay: 5, entrance: 'B' },
      { kind: 'hexer', count: 1, interval: 1, delay: 10, entrance: 'A' },
      { kind: 'husk', count: 4, interval: 2.6, delay: 12, entrance: 'A' },
    ],
    stratagems: [],
  },
  // 8. Mantas and Burrowers: neither uses the lanes the player has been watching. Warden gets a second pair in the south;
  // on Nightmare the Burrowers wait until wave 10, because the director multiplies whatever has been introduced.
  {
    index: 8, source: 'script', intent: 'Overhead and underfoot',
    groups: [
      { kind: 'dart', count: 12, interval: 1.1, delay: 0, entrance: 'A' },
      { kind: 'manta', count: 4, interval: 4, delay: 6, entrance: 'air1' },
      { kind: 'burrower', count: 2, interval: 4, delay: 12, entrance: 'C', maxDifficulty: 'veteran' },
      { kind: 'burrower', count: 2, interval: 2, delay: 16, entrance: 'B', minDifficulty: 'warden', maxDifficulty: 'warden' },
      { kind: 'wisp', count: 10, interval: 0.8, delay: 26, entrance: 'air1' },
    ],
    stratagems: [],
  },
  // 9. SURGE. The first Crusher, with Hexers clearing its way.
  {
    index: 9, source: 'script', intent: 'Surge: the heavy form behind the hush',
    groups: [
      { kind: 'hexer', count: 1, interval: 4, delay: 0, entrance: 'A' },
      { kind: 'crusher', count: 1, interval: 1, delay: 6, entrance: 'A' },
      { kind: 'mender', count: 2, interval: 4, delay: 9, entrance: 'A' },
      { kind: 'husk', count: 9, interval: 2.2, delay: 4, entrance: 'B' },
      { kind: 'hexer', count: 1, interval: 1, delay: 8, entrance: 'B' },
      { kind: 'skitter', count: 30, interval: 0.5, delay: 24, entrance: 'C' },
    ],
    stratagems: [],
  },
  // 10. Breather with teeth: no Hexers, three gates. One elite Burrower more on Warden, one Burrower less on Nightmare.
  {
    index: 10, source: 'script', intent: 'Loose ends through the yard',
    groups: [
      { kind: 'brood', count: 4, interval: 5, delay: 0, entrance: 'C' },
      { kind: 'shade', count: 11, interval: 1.6, delay: 6, entrance: 'A' },
      { kind: 'burrower', count: 2, interval: 5, delay: 16, entrance: 'B', maxDifficulty: 'veteran' },
      { kind: 'burrower', count: 1, interval: 1, delay: 18, entrance: 'C', elite: true, minDifficulty: 'warden', maxDifficulty: 'warden' },
      { kind: 'burrower', count: 1, interval: 1, delay: 16, entrance: 'B', minDifficulty: 'nightmare' },
    ],
    stratagems: [],
  },
  // 11. Nearly silent while the Cantor speaks: a single elite Crusher and a few thralls well behind it. Locked: no storm, no hex.
  {
    index: 11, source: 'script', intent: 'One set of footsteps',
    groups: [
      { kind: 'crusher', count: 1, interval: 1, delay: 4, entrance: 'A', elite: true },
      { kind: 'thrall', count: 8, interval: 3, delay: 30, entrance: 'B' },
    ],
    stratagems: [], lockStratagems: true,
  },
  // 12. The whole line at once: shields, plates and air. Locked: a storm on top of the Hexers would only be noise.
  {
    index: 12, source: 'script', intent: 'Domes, plates and wings',
    groups: [
      { kind: 'warder', count: 5, interval: 4, delay: 0, entrance: 'A' },
      { kind: 'husk', count: 9, interval: 2.4, delay: 2, entrance: 'A', maxDifficulty: 'veteran' },
      { kind: 'husk', count: 5, interval: 2.4, delay: 2, entrance: 'A', minDifficulty: 'nightmare' },
      { kind: 'hexer', count: 2, interval: 5, delay: 6, entrance: 'B' },
      { kind: 'manta', count: 4, interval: 4, delay: 14, entrance: 'air1' },
      { kind: 'wisp', count: 16, interval: 0.7, delay: 34, entrance: 'air1' },
    ],
    stratagems: [], lockStratagems: true,
  },
  // 13. Short violence: speed from all three gates.
  {
    index: 13, source: 'script', intent: 'Everything that runs',
    groups: [
      { kind: 'skitter', count: 40, interval: 0.4, delay: 0, entrance: 'C' },
      { kind: 'shade', count: 16, interval: 1.1, delay: 4, entrance: 'A' },
      { kind: 'dart', count: 20, interval: 0.8, delay: 10, entrance: 'B' },
      { kind: 'brood', count: 4, interval: 3.5, delay: 14, entrance: 'C' },
      { kind: 'burrower', count: 3, interval: 4, delay: 20, entrance: 'A' },
    ],
    stratagems: [],
  },
  // 14. FINALE. A Hexer pair on each lane, Crushers eight seconds behind, Mantas overhead. Locked, because the silence is the
  // idea: with an EMP storm and a tower hex on top the player cannot tell what switched the towers off.
  {
    index: 14, source: 'script', intent: 'Dead air',
    groups: [
      { kind: 'hexer', count: 2, interval: 2, delay: 0, entrance: 'A' },
      { kind: 'hexer', count: 2, interval: 2, delay: 0, entrance: 'B' },
      { kind: 'crusher', count: 1, interval: 1, delay: 8, entrance: 'A' },
      { kind: 'crusher', count: 1, interval: 1, delay: 8, entrance: 'B' },
      { kind: 'mender', count: 2, interval: 3, delay: 11, entrance: 'B' },
      { kind: 'manta', count: 5, interval: 3.5, delay: 16, entrance: 'air1' },
      { kind: 'husk', count: 8, interval: 2.4, delay: 26, entrance: 'C' },
      { kind: 'thrall', count: 20, interval: 0.9, delay: 42, entrance: 'B' },
    ],
    stratagems: [], lockStratagems: true,
  },
];
