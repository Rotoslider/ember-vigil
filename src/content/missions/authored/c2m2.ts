/**
 * c2m2 Under Glass (Hearth Five). Hand-drawn in the gauntlet_loop archetype, no generator seed.
 *
 * Idea: the road splits round a raised strongpoint, cut off by gaps in the deck. Its centre pad is three cells from both
 * branches (an Arc touches both). South is the short default; the o cells on each branch are valves: one tower closes that
 * branch and sends everything down the other, never both. Then one step down to the Hearth, in view of the strongpoint.
 *
 * Waves: 3 one Warder with six Thralls, 5 two domes, 6 to 8 dense knots in the whiteout, 9 aurora breather, 10 shielded
 * Husks, 11 speed from every side, 12 Warders at the head of both columns and Darts at the tail.
 *
 * By difficulty: on Warden and Veteran four elite Husks walk out of the whiteout in wave 6, late, between the last two
 * Skitter knots, when few towers can stop them yet: that is where most cores go. In the finale eight more stand under the
 * west dome. Nightmare loses its cores in waves 4 to 6 without help, so its elites come later: three in wave 10, six in
 * the finale. Recruit gets none.
 *
 * Bot results (tools/balance --pairs --seeds 32, no tech, mission director, LLM off):
 *  difficulty × bot         wins    cores kept   waves
 *  recruit × novice          32/32    8.7/10  87%   13.0/13
 *  warden × competent        32/32     8.5/9  94%   13.0/13   (a core or more lost in 10 of 32)
 *  veteran × competent       28/32     5.3/9  59%   12.9/13
 *  nightmare × competent     10/32     1.0/8  13%   11.3/13
 *  nightmare × expert        22/32     2.8/8  35%   12.6/13
 */
import type { MapDef, WavePlan } from '../../../core/types';

export const map: MapDef = {
  id: 'c2m2',
  name: 'Under Glass',
  biome: 'glacier',
  width: 32,
  height: 24,
  cells: [
    '................................',
    '...#E#..........................',
    '...#=BB.........................',
    '..B#=####.......................',
    '...#=====#......................',
    '....#BBB=B.#BB#...#BB#..........',
    '.......B=B#=oo=BBB====#.........',
    '.......B=BB=..=====..=B.........',
    '.......#=#B=..B#B#B..=B.BBB..B..',
    '.......#=##=.........=#######B..',
    '.......#====..B.B.B..======HH#..',
    '.......#=##=.........=#####HH#..',
    '.......B=BB=..B#B#B..=B.BBB#=#..',
    '......##=BB===oo======B....B=B..',
    '.....#===B.#BB##BBB#B#.....B=B..',
    '.....B=B#..................#=B..',
    '.....B=B...................#=#..',
    '.....#=B.................BB#=#..',
    '.##BBB=#..............#======#..',
    '.E=====#.............B#=#BB##...',
    '.###BB#..............B#=B.......',
    '......................#=B.......',
    '......................#X#.......',
    '................................',
  ],
  levels: [
    '22222222222221111111111111110000',
    '22222222222211111111111111110000',
    '22222222222211111111111111100000',
    '22222222222111111111111111100000',
    '22222222222111111111111111000000',
    '22222222222111111111111110000000',
    '22222221111111111111111110000000',
    '22222211111111111111111110000000',
    '22222111111112222222111110000000',
    '22211111111112222222111110000000',
    '21111111111112222222111110000000',
    '11111111111112222222111110000000',
    '11111111111112222222111110000000',
    '11111111111111111111111110000000',
    '11111111111111111111111110000000',
    '11111111111111111111111100000000',
    '11111111111111111111110000000000',
    '11111111111111111110000000000000',
    '11111111111111111100000000000000',
    '11111111111111111000000000000000',
    '11111111111111110000000000000000',
    '11111111111111100000000000000000',
    '11111111111111000000000000000000',
    '11111111111111000000000000000000',
  ],
  entrances: [
    { id: 'A', x: 4, z: 1, dir: { x: 0, z: -1 } },
    { id: 'B', x: 1, z: 19, dir: { x: -1, z: 0 } },
  ],
  exits: [
    { id: 'X', x: 23, z: 22, dir: { x: 0, z: 1 } },
  ],
  hearth: { x: 27, z: 10 },
  coreCount: 9,
  airLanes: [
    { id: 'air1', points: [{ x: 19, z: 1 }, { x: 23, z: 6 }, { x: 27.5, z: 10.5 }, { x: 30, z: 16 }, { x: 31, z: 22 }] },
  ],
  env: { sky: 'overcast', timeOfDay: 14, sunAzimuthDeg: 200, fogDensity: 0.012, fogColor: '#bccbd6', exposure: 0.95, weather: 'snow', weatherIntensity: 0.55, windDir: { x: -0.7, z: 0.7 }, windStrength: 0.6 },
  seed: 20502,
  meta: {
    author: 'campaign',
    description: 'The road splits around a raised strongpoint and rejoins above the Hearth. Floor cells on each branch can close that side, never both.',
    lore: 'The strongpoint was a drilling head once. A kilometre of clear ice hangs below it, and the crew of Hearth Five say the lamps down there are only reflections.',
    tags: ['gauntlet_loop', 'medium', 'glacier'],
  },
};

export const waves: WavePlan[] = [
  {
    index: 0, source: 'script',
    intent: 'Footsteps from the west gate',
    groups: [
      { kind: 'thrall', count: 8, interval: 1.7, delay: 0, entrance: 'B' },
    ],
    stratagems: [],
  },
  {
    index: 1, source: 'script',
    intent: 'Skitters ahead, Thralls behind, one gate each',
    groups: [
      { kind: 'skitter', count: 10, interval: 0.7, delay: 0, entrance: 'A' },
      { kind: 'thrall', count: 7, interval: 1.6, delay: 5, entrance: 'B' },
    ],
    stratagems: [],
  },
  {
    index: 2, source: 'script',
    intent: 'Wings over the drilling head and a short column',
    groups: [
      { kind: 'wisp', count: 5, interval: 1.6, delay: 0, entrance: 'air1' },
      { kind: 'thrall', count: 8, interval: 1.5, delay: 8, entrance: 'A' },
      { kind: 'dart', count: 4, interval: 1.2, delay: 18, entrance: 'B' },
    ],
    stratagems: [],
  },
  {
    index: 3, source: 'script',
    intent: 'One Warder walks six Thralls down the middle',
    groups: [
      { kind: 'warder', count: 1, interval: 1, delay: 0, entrance: 'A' },
      { kind: 'thrall', count: 6, interval: 1, delay: 1, entrance: 'A' },
      { kind: 'skitter', count: 14, interval: 0.5, delay: 20, entrance: 'B' },
    ],
    stratagems: [],
  },
  {
    index: 4, source: 'script',
    intent: 'Surge: plate from the north, runners from the west',
    groups: [
      { kind: 'husk', count: 2, interval: 4, delay: 0, entrance: 'A' },
      { kind: 'dart', count: 12, interval: 0.8, delay: 8, entrance: 'B' },
      { kind: 'thrall', count: 14, interval: 1.1, delay: 10, entrance: 'A' },
    ],
    stratagems: [],
  },
  {
    index: 5, source: 'script',
    intent: 'Two domes, one from each gate',
    groups: [
      { kind: 'warder', count: 1, interval: 1, delay: 0, entrance: 'A' },
      { kind: 'thrall', count: 8, interval: 0.9, delay: 1, entrance: 'A' },
      { kind: 'warder', count: 1, interval: 1, delay: 3, entrance: 'B' },
      { kind: 'thrall', count: 8, interval: 0.9, delay: 4, entrance: 'B' },
      { kind: 'wisp', count: 7, interval: 1, delay: 22, entrance: 'air1' },
    ],
    stratagems: [],
  },
  {
    index: 6, source: 'script',
    intent: 'Whiteout. Small tight knots with hardly a gap',
    groups: [
      { kind: 'skitter', count: 16, interval: 0.25, delay: 0, entrance: 'A' },
      { kind: 'dart', count: 8, interval: 0.4, delay: 7, entrance: 'B' },
      { kind: 'skitter', count: 16, interval: 0.25, delay: 13, entrance: 'B' },
      { kind: 'husk', count: 6, interval: 1.6, delay: 16, entrance: 'A' },
      { kind: 'skitter', count: 16, interval: 0.25, delay: 25, entrance: 'A' },
      { kind: 'husk', count: 4, interval: 1.2, delay: 20, entrance: 'B', elite: true, minDifficulty: 'warden', maxDifficulty: 'veteran' },
    ],
    stratagems: [],
  },
  {
    index: 7, source: 'script',
    intent: 'Whiteout. Domes you hear before you see',
    groups: [
      { kind: 'warder', count: 2, interval: 2, delay: 0, entrance: 'B' },
      { kind: 'thrall', count: 14, interval: 0.4, delay: 1, entrance: 'B' },
      { kind: 'wisp', count: 14, interval: 0.35, delay: 12, entrance: 'air1' },
      { kind: 'warder', count: 1, interval: 1, delay: 16, entrance: 'A' },
      { kind: 'thrall', count: 12, interval: 0.4, delay: 17, entrance: 'A' },
    ],
    stratagems: [],
  },
  {
    index: 8, source: 'script',
    intent: 'Whiteout. Heavy steps, then a rush in the snow',
    groups: [
      { kind: 'husk', count: 7, interval: 1.1, delay: 0, entrance: 'B' },
      { kind: 'husk', count: 7, interval: 1.1, delay: 9, entrance: 'A' },
      { kind: 'dart', count: 12, interval: 0.3, delay: 32, entrance: 'A' },
      { kind: 'dart', count: 12, interval: 0.3, delay: 36, entrance: 'B' },
    ],
    stratagems: [],
  },
  {
    index: 9, source: 'script',
    intent: 'Aurora. A breather, mostly overhead',
    taunt: 'Look up, Warden. We are, and we do not often get the chance.',
    groups: [
      { kind: 'wisp', count: 14, interval: 0.9, delay: 0, entrance: 'air1' },
      { kind: 'thrall', count: 18, interval: 1.1, delay: 6, entrance: 'A' },
      { kind: 'wisp', count: 14, interval: 0.7, delay: 22, entrance: 'air1' },
      { kind: 'skitter', count: 28, interval: 0.4, delay: 18, entrance: 'B' },
    ],
    stratagems: [],
  },
  {
    index: 10, source: 'script',
    intent: 'Husks under glass: the first armoured column with a dome',
    groups: [
      { kind: 'warder', count: 2, interval: 6, delay: 0, entrance: 'A' },
      { kind: 'husk', count: 10, interval: 1.6, delay: 2, entrance: 'A' },
      { kind: 'warder', count: 2, interval: 6, delay: 8, entrance: 'B' },
      { kind: 'husk', count: 8, interval: 1.6, delay: 10, entrance: 'B' },
      { kind: 'thrall', count: 20, interval: 0.7, delay: 16, entrance: 'B' },
      { kind: 'husk', count: 3, interval: 3, delay: 12, entrance: 'A', elite: true, minDifficulty: 'nightmare' },
    ],
    stratagems: [{ kind: 'shield_escort', time: 6, entrance: 'B' }],
  },
  {
    index: 11, source: 'script',
    intent: 'Speed against the strongpoint from every side',
    groups: [
      { kind: 'dart', count: 20, interval: 0.25, delay: 0, entrance: 'A' },
      { kind: 'wisp', count: 32, interval: 0.28, delay: 10, entrance: 'air1' },
      { kind: 'thrall', count: 28, interval: 0.5, delay: 0, entrance: 'B' },
      { kind: 'warder', count: 3, interval: 4, delay: 1, entrance: 'B' },
      { kind: 'dart', count: 20, interval: 0.25, delay: 26, entrance: 'B' },
      { kind: 'husk', count: 6, interval: 1, delay: 4, entrance: 'A' },
    ],
    stratagems: [{ kind: 'blitz', time: 24, entrance: 'B' }],
  },
  {
    index: 12, source: 'script',
    intent: 'A Warder leads each column, armour inside, Darts at the tail',
    taunt: 'We have brought umbrellas for everyone. Yours is the only roof that leaks.',
    groups: [
      { kind: 'warder', count: 4, interval: 4, delay: 0, entrance: 'A' },
      { kind: 'husk', count: 12, interval: 0.9, delay: 1, entrance: 'A' },
      { kind: 'thrall', count: 17, interval: 0.7, delay: 4, entrance: 'A' },
      { kind: 'warder', count: 4, interval: 4, delay: 1, entrance: 'B' },
      { kind: 'husk', count: 12, interval: 0.9, delay: 2, entrance: 'B' },
      { kind: 'thrall', count: 14, interval: 0.7, delay: 5, entrance: 'B' },
      { kind: 'wisp', count: 24, interval: 0.35, delay: 30, entrance: 'air1' },
      { kind: 'dart', count: 16, interval: 0.25, delay: 42, entrance: 'A' },
      { kind: 'dart', count: 16, interval: 0.25, delay: 46, entrance: 'B' },
      { kind: 'husk', count: 8, interval: 1, delay: 10, entrance: 'B', elite: true, minDifficulty: 'warden', maxDifficulty: 'veteran' },
      { kind: 'husk', count: 6, interval: 1.5, delay: 12, entrance: 'B', elite: true, minDifficulty: 'nightmare' },
    ],
    stratagems: [],
  },
];
