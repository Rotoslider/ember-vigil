/**
 * c4m3, Please (Hearth Twelve)
 *
 * Hand-drawn 40x30 'gauntlet_loop' map: a crater rim. A four-cell causeway forks round a raised mesa of pads and rejoins at
 * the Hearth's bridge. Each arm has a two-cell valve (two towers close it) and a mazing shelf. The west arm is six cells
 * shorter on purpose: a small maze there must not flip the whole Chorus to the undefended east arm.
 *
 * The idea: the player chooses which arm the Cantor walks, in and out. It slows down by a fifth for every core it carries.
 *
 * What each difficulty adds (gated groups in the waves below):
 *   Recruit    one Crusher where the others get two, Mantas from one side only in waves 9, 12 and 14, one Burrower
 *              fewer in waves 10 and 14, one plain Warder with the Cantor
 *   Warden     the waves as written: a Crusher pair in waves 8 and 14, both skies, elite Warders in the finale
 *   Veteran    six thralls more in wave 1 (flux); the rest of its bite is the director's
 *   Nightmare  a second Crusher in wave 11, a second Burrower and two elite Mantas in wave 14
 * Waves 15 and 16 lock their stratagems.
 *
 * Bot results (npx tsx tools/balance/run.ts --mission c4m3 --pairs --seeds 16; adaptive director, LLM off, no tech):
 *   wins, cores kept, cores per seed
 *   recruit   novice     16/16  7.4/11   67%  7 8 7 8 8 6 8 8 8 8 6 7 8 8 8 5
 *   warden    competent  16/16  8.4/10   84%  7 10 10 7 10 9 10 10 10 10 5 7 7 10 7 6
 *   veteran   competent  15/16  4.8/10   48%  3 3 4 1 7 7 6 6 7 7 0 5 6 5 4 5
 *   nightmare competent   0/16   0.0/9    0%  0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0
 *   nightmare expert     12/16   3.1/9   34%  4 6 0 1 6 6 0 0 2 3 4 6 3 2 6 0
 *
 * The Cantor reaches the Hearth in every game. On Warden it dies on the way out in 10 of 16 (its cores come home); on the other
 * rows it leaves with three, so 73% on Recruit and 70% on Veteran are the ceiling for these bots.
 */
import type { MapDef, WavePlan } from '../../../core/types';

export const map: MapDef = {
  id: 'c4m3',
  name: 'Please',
  biome: 'caldera',
  width: 40,
  height: 30,
  coreCount: 10,
  env: { sky: 'dusk', timeOfDay: 19.4, sunAzimuthDeg: 280, fogColor: '#8a4430', exposure: 1, weather: 'embers', weatherIntensity: 0.5, windDir: { x: -1, z: 0 }, windStrength: 0.25 },
  meta: {
    author: 'campaign',
    description: 'A crater rim: one causeway, two arms round a mesa of guns, and one bridge to the Hearth. The valves decide which arm the Cantor walks.',
    lore: 'Hearth Twelve burns on the south rim of the crater. It is the last fire on the ground, and somebody is asking for it politely.',
    tags: ['gauntlet_loop', 'large', 'authored'],
  },
  entrances: [
    { id: 'A', x: 19, z: 1, dir: { x: 0, z: -1 } },
    { id: 'B', x: 1, z: 4, dir: { x: -1, z: 0 } },
  ],
  exits: [
    { id: 'X', x: 7, z: 28, dir: { x: 0, z: 1 } },
    { id: 'Y', x: 32, z: 28, dir: { x: 0, z: 1 } },
  ],
  hearth: { x: 19, z: 24 },
  airLanes: [
    { id: 'air1', points: [{ x: 1, z: 12 }, { x: 13, z: 14 }, { x: 19.5, z: 24.5 }, { x: 20, z: 29 }] },
    { id: 'air2', points: [{ x: 38, z: 12 }, { x: 26, z: 14 }, { x: 19.5, z: 24.5 }, { x: 19, z: 29 }] },
  ],
  seed: 4303,
  cells: [
    '........................................', // 0
    '.................##E###.................', // 1
    '...............#B#====#B#...............', // 2
    '..##B#BB#BB#BB##B#====#B#...............', // 3
    '.E====================B#................', // 4
    '..#B##B#B###B##B#B====B#B##B##..........', // 5
    '.........#B==================B#.........', // 6
    '..........#==================#..........', // 7
    '..........B==..............==B..........', // 8
    '....#B#BB#Boo.#B#B#BB#B#B#.ooB#BB#B#....', // 9
    '....#oooooooo.B###B##B###B.oooooooo#....', // 10
    '....Boooooooo.B#B######B#B.ooooooooB....', // 11
    '....#oooooooo.##B#B##B#B##.oooooooo#....', // 12
    '....#ooo##ooo.B####BB####B.ooo##ooo#....', // 13
    '....Boooooooo.B#B#B##B#B#B.ooooooooB....', // 14
    '....#oooooooo.##B######B##.oooooooo#....', // 15
    '....#oooooooo.B###B##B###B.oooooooo#....', // 16
    '....#B#B==B#B.#B#B#BB#B#B#.B#B#BB==#....', // 17
    '......B#==#.....................#==B....', // 18
    '.......#===========================#....', // 19
    '.......B===========================#....', // 20
    '.......##B#BB#BB##====##BB#BB#BB#B##....', // 21
    '..............#BBB====BBB#..............', // 22
    '..............BB#B====B#BB..............', // 23
    '..............B#BB=HH=BB#B..............', // 24
    '..........#BB#BBB#=HH=#BBB#BB#..........', // 25
    '.......==========================.......', // 26
    '.......=..#BB#.B##B##B##B.#BB#..=.......', // 27
    '.......X........................X.......', // 28
    '........................................', // 29
  ],
  levels: [
    '1111112222222222222222222222222222222222',
    '1111112222222222222222222222222222222222',
    '1111112222222222222222222222222222222222',
    '1111112222222222222222222222222222222222',
    '1111112222222222222222222222222222222222',
    '1111112222222222222222222222222222222222',
    '1111112222222222222222222222222222222222',
    '1111112222222222222222222222222222222222',
    '1111111111111111111111111111111111111111',
    '1111111111111333333333333331111111111111',
    '1111111111111333333333333331111111111111',
    '1111111111111333333333333331111111111111',
    '1111111111111333333333333331111111111111',
    '1111111111111333333333333331111111111111',
    '1111111111111333333333333331111111111111',
    '1111111111111333333333333331111111111111',
    '1111111111111333333333333331111111111111',
    '1111111111111333333333333331111111111111',
    '1111111111111111111111111111111111111111',
    '1111111111111111111111111111111111111111',
    '1111111111111111111111111111111111111111',
    '1111111111111111111111111111111111111111',
    '1111111111112222222222222222111111111111',
    '1111111111112222222222222222111111111111',
    '1111111111112222222222222222111111111111',
    '1111111111112222222222222222111111111111',
    '1111111111112222222222222222111111111111',
    '1111111111112222222222222222111111111111',
    '1111111111112222222222222222111111111111',
    '1111111111112222222222222222111111111111',
  ],
};

export const waves: WavePlan[] = [
  // 0. The causeway and the fork.
  {
    index: 0, source: 'script', intent: 'A few on the causeway',
    groups: [
      { kind: 'thrall', count: 6, interval: 1.8, delay: 0, entrance: 'A' },
    ],
    stratagems: [],
  },
  // 1. Second gate climbs to the same fork. A few more thralls on Veteran, as flux.
  {
    index: 1, source: 'script', intent: 'The west gate opens',
    groups: [
      { kind: 'skitter', count: 11, interval: 1, delay: 0, entrance: 'A' },
      { kind: 'thrall', count: 4, interval: 2, delay: 8, entrance: 'B' },
      { kind: 'thrall', count: 6, interval: 1.6, delay: 18, entrance: 'A', minDifficulty: 'veteran', maxDifficulty: 'veteran' },
    ],
    stratagems: [],
  },
  // 2. Two speeds on one road.
  {
    index: 2, source: 'script', intent: 'Runners and plates',
    groups: [
      { kind: 'dart', count: 4, interval: 2.2, delay: 0, entrance: 'A' },
      { kind: 'husk', count: 2, interval: 5, delay: 6, entrance: 'B' },
    ],
    stratagems: [],
  },
  // 3. Three Wisps on each air lane show where the sky comes from.
  {
    index: 3, source: 'script', intent: 'Two small flights',
    groups: [
      { kind: 'shade', count: 2, interval: 4, delay: 0, entrance: 'A' },
      { kind: 'thrall', count: 9, interval: 1.8, delay: 4, entrance: 'B' },
      { kind: 'wisp', count: 3, interval: 1.4, delay: 18, entrance: 'air1' },
      { kind: 'wisp', count: 3, interval: 1.4, delay: 24, entrance: 'air2' },
    ],
    stratagems: [],
  },
  // 4. SURGE. Plates on the causeway, one Burrower under them.
  {
    index: 4, source: 'script', intent: 'Surge on the fork',
    groups: [
      { kind: 'husk', count: 4, interval: 3, delay: 0, entrance: 'A' },
      { kind: 'thrall', count: 9, interval: 1.6, delay: 5, entrance: 'B' },
      { kind: 'burrower', count: 1, interval: 1, delay: 24, entrance: 'A' },
    ],
    stratagems: [],
  },
  // 5. Breather: one Hexer among small things.
  {
    index: 5, source: 'script', intent: 'A hush and a scatter',
    groups: [
      { kind: 'hexer', count: 1, interval: 1, delay: 0, entrance: 'A' },
      { kind: 'skitter', count: 26, interval: 0.6, delay: 4, entrance: 'A' },
      { kind: 'wisp', count: 6, interval: 1, delay: 22, entrance: 'air2' },
    ],
    stratagems: [],
  },
  // 6. Shades down the causeway, Broods from the west.
  {
    index: 6, source: 'script', intent: 'Out of the ash',
    groups: [
      { kind: 'shade', count: 12, interval: 1.4, delay: 0, entrance: 'A' },
      { kind: 'brood', count: 4, interval: 4, delay: 6, entrance: 'B' },
    ],
    stratagems: [],
  },
  // 7. Domes, plates and Menders, then runners when the guns are busy.
  {
    index: 7, source: 'script', intent: 'The mended line',
    groups: [
      { kind: 'husk', count: 6, interval: 2.4, delay: 0, entrance: 'A' },
      { kind: 'warder', count: 4, interval: 4, delay: 2, entrance: 'A' },
      { kind: 'mender', count: 3, interval: 5, delay: 5, entrance: 'A' },
      { kind: 'dart', count: 9, interval: 1.1, delay: 24, entrance: 'B' },
    ],
    stratagems: [],
  },
  // 8. Hexers and Menders around a pair of Crushers (a single one on Recruit).
  {
    index: 8, source: 'script', intent: 'Heavy forms, hushed and mended',
    groups: [
      { kind: 'hexer', count: 2, interval: 3, delay: 0, entrance: 'A' },
      { kind: 'crusher', count: 2, interval: 9, delay: 5, entrance: 'A', minDifficulty: 'warden' },
      { kind: 'crusher', count: 1, interval: 1, delay: 5, entrance: 'A', maxDifficulty: 'recruit' },
      { kind: 'mender', count: 2, interval: 4, delay: 8, entrance: 'A' },
      { kind: 'thrall', count: 10, interval: 1.2, delay: 20, entrance: 'B' },
    ],
    stratagems: [],
  },
  // 9. SURGE. Mantas and Wisps on both air lanes over a plated push. Recruit: Mantas from the west only.
  {
    index: 9, source: 'script', intent: 'Surge: both skies',
    groups: [
      { kind: 'husk', count: 7, interval: 2.4, delay: 0, entrance: 'B' },
      { kind: 'hexer', count: 1, interval: 4, delay: 2, entrance: 'B' },
      { kind: 'manta', count: 2, interval: 5, delay: 8, entrance: 'air1' },
      { kind: 'manta', count: 2, interval: 5, delay: 16, entrance: 'air2', minDifficulty: 'warden' },
      { kind: 'wisp', count: 9, interval: 0.8, delay: 28, entrance: 'air1' },
      { kind: 'wisp', count: 9, interval: 0.8, delay: 34, entrance: 'air2' },
    ],
    stratagems: [],
  },
  // 10. Breather above ground, trouble below it.
  {
    index: 10, source: 'script', intent: 'Under the crater',
    groups: [
      { kind: 'thrall', count: 20, interval: 1.4, delay: 0, entrance: 'A' },
      { kind: 'burrower', count: 3, interval: 6, delay: 10, entrance: 'B', minDifficulty: 'warden' },
      { kind: 'burrower', count: 2, interval: 8, delay: 10, entrance: 'B', maxDifficulty: 'recruit' },
      { kind: 'shade', count: 8, interval: 1.6, delay: 24, entrance: 'A' },
    ],
    stratagems: [],
  },
  // 11. A Crusher under domes (two on Nightmare); Broods and Darts follow.
  {
    index: 11, source: 'script', intent: 'Weight on one arm, speed on the other',
    groups: [
      { kind: 'crusher', count: 2, interval: 8, delay: 0, entrance: 'A', minDifficulty: 'nightmare' },
      { kind: 'crusher', count: 1, interval: 1, delay: 0, entrance: 'A', maxDifficulty: 'veteran' },
      { kind: 'warder', count: 3, interval: 4, delay: 3, entrance: 'A' },
      { kind: 'brood', count: 5, interval: 3.4, delay: 12, entrance: 'B' },
      { kind: 'dart', count: 14, interval: 0.9, delay: 28, entrance: 'A' },
    ],
    stratagems: [],
  },
  // 12. Four Hexers and what they hide. Recruit: Mantas from the west only.
  {
    index: 12, source: 'script', intent: 'The hush over the fork',
    groups: [
      { kind: 'hexer', count: 2, interval: 5, delay: 0, entrance: 'A' },
      { kind: 'hexer', count: 2, interval: 5, delay: 3, entrance: 'B' },
      { kind: 'shade', count: 11, interval: 1.5, delay: 6, entrance: 'A' },
      { kind: 'husk', count: 7, interval: 2.4, delay: 10, entrance: 'B' },
      { kind: 'manta', count: 2, interval: 4, delay: 26, entrance: 'air1' },
      { kind: 'manta', count: 2, interval: 4, delay: 28, entrance: 'air2', minDifficulty: 'warden' },
    ],
    stratagems: [],
  },
  // 13. Quiet: the Chorus is choosing a word.
  {
    index: 13, source: 'script', intent: 'A pause',
    groups: [
      { kind: 'thrall', count: 14, interval: 2.6, delay: 0, entrance: 'A' },
      { kind: 'mender', count: 2, interval: 8, delay: 10, entrance: 'A' },
    ],
    stratagems: [],
  },
  // 14. SURGE. Two Crushers, Hexers in front, Burrowers beneath, Mantas above, and on Nightmare two elite Mantas last.
  // Recruit: one Crusher, no Burrower, Mantas from the west only.
  {
    index: 14, source: 'script', intent: 'Surge: all the weight there is',
    groups: [
      { kind: 'hexer', count: 2, interval: 4, delay: 0, entrance: 'A' },
      { kind: 'crusher', count: 2, interval: 9, delay: 6, entrance: 'A', minDifficulty: 'warden' },
      { kind: 'crusher', count: 1, interval: 1, delay: 6, entrance: 'A', maxDifficulty: 'recruit' },
      { kind: 'mender', count: 2, interval: 5, delay: 9, entrance: 'A' },
      { kind: 'thrall', count: 14, interval: 1.2, delay: 12, entrance: 'B' },
      { kind: 'burrower', count: 2, interval: 4, delay: 24, entrance: 'B', minDifficulty: 'nightmare' },
      { kind: 'burrower', count: 1, interval: 1, delay: 24, entrance: 'B', minDifficulty: 'warden', maxDifficulty: 'veteran' },
      { kind: 'manta', count: 2, interval: 4, delay: 26, entrance: 'air1' },
      { kind: 'manta', count: 2, interval: 4, delay: 32, entrance: 'air2', minDifficulty: 'warden' },
      { kind: 'manta', count: 2, interval: 4, delay: 36, entrance: 'air1', elite: true, minDifficulty: 'nightmare' },
    ],
    stratagems: [],
  },
  // 15. One last push with every voice in it. Locked: eleven groups are enough to read.
  {
    index: 15, source: 'script', intent: 'The whole choir',
    groups: [
      { kind: 'skitter', count: 20, interval: 0.6, delay: 0, entrance: 'B' },
      { kind: 'husk', count: 5, interval: 2.4, delay: 0, entrance: 'A' },
      { kind: 'warder', count: 3, interval: 4, delay: 3, entrance: 'A' },
      { kind: 'hexer', count: 2, interval: 5, delay: 8, entrance: 'B' },
      { kind: 'brood', count: 3, interval: 3, delay: 12, entrance: 'A' },
      { kind: 'shade', count: 8, interval: 1.4, delay: 18, entrance: 'B' },
      { kind: 'crusher', count: 1, interval: 1, delay: 24, entrance: 'A' },
      { kind: 'dart', count: 8, interval: 1.1, delay: 34, entrance: 'B' },
      { kind: 'burrower', count: 1, interval: 3, delay: 38, entrance: 'A' },
      { kind: 'wisp', count: 10, interval: 0.8, delay: 44, entrance: 'air1' },
      { kind: 'manta', count: 1, interval: 1, delay: 50, entrance: 'air2' },
    ],
    stratagems: [], lockStratagems: true,
  },
  // 16. FINALE. Ten empty seconds, then the Cantor on the causeway with elite Warders. Its own thralls are the escort. Locked:
  // one guest, one word, and nothing out of the ground while the player watches it walk. Recruit: a single plain Warder.
  {
    index: 16, source: 'script', intent: 'Please.', taunt: 'Please.',
    groups: [
      { kind: 'cantor', count: 1, interval: 8, delay: 10, entrance: 'A' },
      { kind: 'warder', count: 2, interval: 4, delay: 13, entrance: 'A', elite: true, minDifficulty: 'warden' },
      { kind: 'warder', count: 1, interval: 4, delay: 13, entrance: 'A', elite: false, maxDifficulty: 'recruit' },
    ],
    stratagems: [{ kind: 'shield_escort', time: 16, entrance: 'A' }], lockStratagems: true,
  },
];
