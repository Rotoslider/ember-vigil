/**
 * c2m1 Thin Ice (Hearth Four). Hand-drawn in the islands archetype, no generator seed.
 *
 * Idea: two long bare bridges, one shared deck. The north road (A) and the west road (B) meet at the deck's north-west
 * corner, cross the 6 × 6 open floor diagonally and squeeze through a south-east throat to the Hearth, so everything on
 * foot shares one kill zone. The south exit doubles back under the deck's edge: towers there hit thieves twice.
 * The air lane comes from the south-east, behind all that, over the detached flak islet (five pads) and then the deck.
 *
 * Waves: 2 four lone Wisps, 4 surge, 5 skitter flood, 7 all air, 8 breather, 9 surge, 11 both gates with Wisps on time.
 * Few scripted Husks on purpose: the adaptive director adds its own, and they decide Veteran and Nightmare here.
 * Cheap fodder in 3, 5 and 6 pays for the defence; cutting it makes Nightmare harder, not easier.
 *
 * By difficulty: the same mission up to the finale. There elite Husks follow the first column over the north bridge and
 * reach the throat with the Wisps: five on Warden, four on Veteran and one on Nightmare, where the hulls are tougher and the
 * director adds more Husks of its own, none on Recruit.
 *
 * Bot results (tools/balance --pairs --seeds 32, no tech, mission director, LLM off):
 *  difficulty × bot         wins    cores kept   waves
 *  recruit × novice          32/32   10.0/10 100%   12.0/12
 *  warden × competent        32/32     8.5/9  94%   12.0/12   (a core or more lost in 7 of 32)
 *  veteran × competent       30/32     4.9/9  55%   11.9/12
 *  nightmare × competent      0/32     0.0/8   0%   10.2/12
 *  nightmare × expert        21/32     3.0/8  38%   11.6/12
 */
import type { MapDef, WavePlan } from '../../../core/types';

export const map: MapDef = {
  id: 'c2m1',
  name: 'Thin Ice',
  biome: 'glacier',
  width: 34,
  height: 22,
  cells: [
    '..................................',
    '.........................#E#......',
    '..........##B........#BBB#=#B.....',
    '........B#=================#B.....',
    '........B#=BB........#BBB##.......',
    '.........B=#......................',
    '..........=.................#BB#..',
    '..........=.#BBBB#BB.......#====#.',
    '..........===oooooBBB.B....B=BB=#.',
    '..........=BooooooBB##B#...B=BB=#.',
    '..........=BooooooB#HH=======##=#.',
    '...###....=BooooooBBHH##...##B#=#.',
    '..#========#ooooooBB==B........X..',
    '.B#=BB.....#ooooo=====B...........',
    '.B#=#BB##...BBBBB#BB#=.....B......',
    '..#======#...BBBB#BBB=#...BBB.....',
    '.B.##BB#=B...#========B....B......',
    '.##BBBB#=B....=#BB#BB.............',
    '.E=======#..B#=#B.................',
    '.##BBB###...B#=#B.................',
    '.............#X#..................',
    '..................................',
  ],
  levels: [
    '2222222222222222222222222222222222',
    '2222222222222222222222222222222222',
    '2222222222222222222222222222222220',
    '2222222222222222222222222222222200',
    '0222222222222222222222222222220000',
    '0022222222222222222222222222000000',
    '0000222222221111111112222200000000',
    '0000002211111111111111111000000000',
    '0000000111111111111111111000000000',
    '0000000011111111111111111000000000',
    '0000000011111111111111111000000000',
    '0000000001111111111111111000000000',
    '0000000000111111111111111000000000',
    '0000000000111111111111111111100000',
    '0000000000111111111111111111110000',
    '0000000000011111111111111111111000',
    '0000000000001111111111111111111100',
    '0000000000000100000001111111111110',
    '0000000000000000000000111111111111',
    '0000000000000000000000011111111111',
    '0000000000000000000000011111111111',
    '0000000000000000000000001111111111',
  ],
  entrances: [
    { id: 'A', x: 26, z: 1, dir: { x: 0, z: -1 } },
    { id: 'B', x: 1, z: 18, dir: { x: -1, z: 0 } },
  ],
  exits: [
    { id: 'X', x: 31, z: 12, dir: { x: 0, z: 1 } },
    { id: 'Y', x: 14, z: 20, dir: { x: 0, z: 1 } },
  ],
  hearth: { x: 20, z: 10 },
  coreCount: 9,
  airLanes: [
    { id: 'air1', points: [{ x: 32, z: 20 }, { x: 27, z: 15.5 }, { x: 20.5, z: 10.5 }, { x: 14, z: 6 }, { x: 6, z: 0 }] },
  ],
  env: { sky: 'clear', timeOfDay: 10, sunAzimuthDeg: 140, fogDensity: 0.005, fogColor: '#cfe0ee', exposure: 1.05, weather: 'snow', weatherIntensity: 0.15, windDir: { x: 0.3, z: 1 }, windStrength: 0.3 },
  seed: 20401,
  meta: {
    author: 'campaign',
    description: 'Fortified ice shelves joined by long bare bridges. Both roads meet on the open deck in front of Hearth Four; the air lane comes in behind it, over the flak islet.',
    lore: 'Hearth Four stands on a shelf that calved from the glacier forty years ago and has not finished falling. The bridges are too narrow to build on, and too straight to hide on.',
    tags: ['islands', 'medium', 'glacier'],
  },
};

export const waves: WavePlan[] = [
  {
    index: 0, source: 'script',
    intent: 'A polite knock at the north bridge',
    groups: [
      { kind: 'thrall', count: 7, interval: 1.8, delay: 0, entrance: 'A' },
    ],
    stratagems: [],
  },
  {
    index: 1, source: 'script',
    intent: 'Both bridges at once, one quick and one slow',
    groups: [
      { kind: 'skitter', count: 9, interval: 0.8, delay: 0, entrance: 'A' },
      { kind: 'thrall', count: 6, interval: 1.8, delay: 4, entrance: 'B' },
    ],
    stratagems: [],
  },
  {
    index: 2, source: 'script',
    intent: 'First wings: four Wisps, alone, then the ground follows',
    groups: [
      { kind: 'wisp', count: 4, interval: 2, delay: 0, entrance: 'air1' },
      { kind: 'thrall', count: 8, interval: 1.6, delay: 16, entrance: 'A' },
      { kind: 'dart', count: 3, interval: 1.5, delay: 24, entrance: 'B' },
    ],
    stratagems: [],
  },
  {
    index: 3, source: 'script',
    intent: 'A skitter screen on the west bridge, a slow column on the north one',
    groups: [
      { kind: 'skitter', count: 22, interval: 0.5, delay: 0, entrance: 'B' },
      { kind: 'thrall', count: 9, interval: 1.6, delay: 6, entrance: 'A' },
      { kind: 'skitter', count: 10, interval: 0.5, delay: 18, entrance: 'B' },
    ],
    stratagems: [],
  },
  {
    index: 4, source: 'script',
    intent: 'Surge: a column from the north, runners from the west',
    groups: [
      { kind: 'thrall', count: 15, interval: 1.2, delay: 0, entrance: 'A' },
      { kind: 'dart', count: 7, interval: 1.1, delay: 12, entrance: 'B' },
      { kind: 'wisp', count: 4, interval: 1.5, delay: 26, entrance: 'air1' },
    ],
    stratagems: [],
  },
  {
    index: 5, source: 'script',
    intent: 'Snow closes in and the floor starts moving',
    groups: [
      { kind: 'skitter', count: 28, interval: 0.35, delay: 0, entrance: 'A' },
      { kind: 'skitter', count: 28, interval: 0.35, delay: 8, entrance: 'B' },
      { kind: 'skitter', count: 20, interval: 0.35, delay: 22, entrance: 'A' },
    ],
    stratagems: [],
  },
  {
    index: 6, source: 'script',
    intent: 'Armour over the long north bridge while the west pretends',
    groups: [
      { kind: 'husk', count: 2, interval: 6, delay: 0, entrance: 'A' },
      { kind: 'thrall', count: 14, interval: 1.2, delay: 6, entrance: 'B' },
      { kind: 'wisp', count: 6, interval: 1.2, delay: 22, entrance: 'air1' },
      { kind: 'skitter', count: 26, interval: 0.35, delay: 24, entrance: 'A' },
    ],
    stratagems: [{ kind: 'decoy_feint', time: 2, entrance: 'B' }],
  },
  {
    index: 7, source: 'script',
    intent: 'All wings, and two Husks for the sake of appearances',
    taunt: 'You were watching the bridges. How sensible. We came in over the kitchen.',
    groups: [
      { kind: 'wisp', count: 10, interval: 0.7, delay: 0, entrance: 'air1' },
      { kind: 'husk', count: 2, interval: 5, delay: 4, entrance: 'A' },
      { kind: 'wisp', count: 10, interval: 0.7, delay: 16, entrance: 'air1' },
      { kind: 'wisp', count: 12, interval: 0.6, delay: 34, entrance: 'air1' },
    ],
    stratagems: [],
  },
  {
    index: 8, source: 'script',
    intent: 'A breather: runners, then walkers, never together',
    groups: [
      { kind: 'dart', count: 10, interval: 0.9, delay: 0, entrance: 'A' },
      { kind: 'dart', count: 8, interval: 0.9, delay: 9, entrance: 'B' },
      { kind: 'thrall', count: 16, interval: 1.1, delay: 20, entrance: 'A' },
      { kind: 'skitter', count: 14, interval: 0.4, delay: 30, entrance: 'B' },
    ],
    stratagems: [],
  },
  {
    index: 9, source: 'script',
    intent: 'Surge: the west bridge takes the weight, the sky takes the blame',
    groups: [
      { kind: 'husk', count: 4, interval: 3.5, delay: 0, entrance: 'B' },
      { kind: 'thrall', count: 28, interval: 0.8, delay: 4, entrance: 'A' },
      { kind: 'wisp', count: 10, interval: 0.9, delay: 20, entrance: 'air1' },
      { kind: 'skitter', count: 34, interval: 0.3, delay: 26, entrance: 'A' },
    ],
    stratagems: [],
  },
  {
    index: 10, source: 'script',
    intent: 'Dusk. A thin quick line, testing for gaps',
    groups: [
      { kind: 'skitter', count: 28, interval: 0.35, delay: 0, entrance: 'A' },
      { kind: 'dart', count: 20, interval: 0.6, delay: 6, entrance: 'B' },
      { kind: 'husk', count: 2, interval: 4, delay: 10, entrance: 'B' },
      { kind: 'husk', count: 2, interval: 4, delay: 14, entrance: 'A' },
      { kind: 'thrall', count: 18, interval: 0.7, delay: 16, entrance: 'B' },
    ],
    stratagems: [{ kind: 'blitz', time: 14, entrance: 'B' }],
  },
  {
    index: 11, source: 'script',
    intent: 'Everything that walks on both bridges, everything that flies as they reach the Hearth',
    taunt: 'Shall we do the whole house at once? It saves on goodbyes.',
    groups: [
      { kind: 'thrall', count: 20, interval: 0.9, delay: 0, entrance: 'A' },
      { kind: 'thrall', count: 20, interval: 0.9, delay: 2, entrance: 'B' },
      { kind: 'husk', count: 4, interval: 4, delay: 8, entrance: 'A' },
      { kind: 'husk', count: 4, interval: 4, delay: 10, entrance: 'B' },
      { kind: 'wisp', count: 20, interval: 0.6, delay: 42, entrance: 'air1' },
      { kind: 'dart', count: 12, interval: 0.7, delay: 34, entrance: 'A' },
      { kind: 'skitter', count: 24, interval: 0.3, delay: 30, entrance: 'B' },
      { kind: 'husk', count: 5, interval: 3, delay: 24, entrance: 'A', elite: true, minDifficulty: 'warden', maxDifficulty: 'warden' },
      { kind: 'husk', count: 4, interval: 4, delay: 24, entrance: 'A', elite: true, minDifficulty: 'veteran', maxDifficulty: 'veteran' },
      { kind: 'husk', count: 1, interval: 1, delay: 24, entrance: 'A', elite: true, minDifficulty: 'nightmare' },
    ],
    stratagems: [],
  },
];
