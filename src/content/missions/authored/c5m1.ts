/**
 * c5m1, The Last Verse. A wheel in orbit, drawn by hand (no generator seed).
 *
 * Three docking arms (A north, B south-east, C south-west) feed the outer deck (level 2). Two ways down to the inner
 * turn (level 1): the North Stair, three cells wide at (29-31, 5), and the south-west stair at (9, 24). The inner turn is
 * three crescents of open floor split by raised spokes; it ends at the spoke that drops to the hub (level 0).
 *   - Close the North Stair (three towers on row 6) and arms A and B must walk the whole wheel, like C.
 *   - Close the rear court (row 23 or 24, four towers) and thieves must climb back up to the northern gate.
 * Steps to the Hearth: A 52, B 66, C 85. Rear dock 14 steps from the Hearth, northern gate 52.
 * Air: air1 north, air3 south-west, air2 the long lap (the Seraph's). On its way out air2 crosses the hub court and the North
 * Stair and leaves over the north-west rim: about two minutes for a Seraph with two cores, long enough to shoot it down.
 *
 * The idea: the whole song once, from the first voice to the last. Three movements with a rest after each (waves 6, 11, 16), a
 * Seraph in the middle, the Cantor at the end. It should be won, and it should cost something.
 *
 * What each difficulty adds (besides hull, speed and counts):
 *   Recruit, Warden     the two bosses only; a sound defence shoots the Seraph down on its way out.
 *   Veteran, Nightmare  a second Seraph ahead of the Cantor in the last wave.
 * The Seraph's own wave is locked: no Air Raid or Relay Runners beside it.
 *
 * Bot results: the game's planner, LLM off, no tech        wins    cores kept   seeds
 *   recruit    novice                                      16/16   91%          16
 *   warden     competent                                   16/16   93%          16   (4 games lost 3 or 4 cores)
 *   veteran    competent                                   29/32   52%          32
 *   nightmare  competent                                    2/16    3%          16
 *   nightmare  expert                                      19/32   18%          32
 * With the live LLM writing the waves (3 seeds each): warden 3/3 100%, veteran 3/3 50%.
 * Where the cores go on Veteran: the Cantor walks out with three (it was never stopped in 32 games); the rest falls to Burrowers (waves 15 and 17)
 * and to a Seraph that got away (the first in 7 games of 32, the second in 6).
 */
import type { MapDef, WavePlan } from '../../../core/types';

export const map: MapDef = {
  id: 'c5m1',
  name: 'The Last Verse',
  biome: 'orbital',
  width: 44,
  height: 32,
  cells: [
    '............................................',
    '....................#G#.....................',
    '....................B=B.....................',
    '..........#B###B###B#=#B###B###B##..........',
    '.........#========================#.........',
    '........#==BBBBBBBBBBBBBBBBBB===B==#........',
    '.......#==BBoooo==oooooBBooooooooB==#.......',
    '......#==BBoooooBBoooooBBooooooooBB==#......',
    '.....#==BBooooooBBooooo==oooooooooBB==#.....',
    '....#==BBoooooooBBBBBBBBBBBBoooooooBB==#....',
    '....#=BBoooooooBB....B#....BBoooooooBB=#....',
    '....#=BBooooooBB.....#B.....BBooooooBB=B....',
    '....B=BBoooooBB......B#......BBoooooBB=#....',
    '....#=BBoooooB.....#B##B#.....BoooooBB=#....',
    '....#=BBBBB==B.....#====#.....BBBB==BB=#....',
    '....#=BBB#B==BB#B##B=HH=B##B#BBB#B==BB=B....',
    '....B=BBoooooB.....#=HH=#B##..BoooooBB=#....',
    '....#=BBoooooB.....#=======...BoooooBB=#....',
    '....#=BBoooooB.....##=#B#.=B..BoooooBB=#....',
    '.#B##=BBoooooBB.....B=#..B=#.BBoooooBB=#B##.',
    '.E====BBooooooBB....#=B..B=BBBooooBoBB====E.',
    '.#B##=BBoooooooBB...B=#..#=#BoooooooBBBBB##.',
    '....#==BBoooooB.....#=B..B=ooooooooBBB##....',
    '.....#==BBoooooB..#BooooB#ooooooooBBB#B.....',
    '......#====oooB...#BooooB#oooooooBBB#B#.....',
    '........#B#........##=##.#BB#BB#BB#B#.......',
    '.........#B##.......#=B.........##B#........',
    '...........####BB#B#B=##B#BB#####...........',
    '..............##B####=B###B##...............',
    '....................B=#.....................',
    '....................#X#.....................',
    '............................................',
  ],
  levels: [
    '22222222222222222222222222222222222222222222',
    '22222222222222222222222222222222222222222222',
    '22222222222222222222222222222222222222222222',
    '22222222222222222222222222222222222222222222',
    '22222222222222222222222222222222222222222222',
    '22222222222222222222222222222111222222222222',
    '22222222222211111111111221111111122222222222',
    '22222222222111112211111221111111122222222222',
    '22222222221111112211111111111111112222222222',
    '22222222211111111111111111111111111222222222',
    '22222222111111111000011000011111111122222222',
    '22222222111111110000011000001111111122222222',
    '22222222111111100000011000000111111122222222',
    '22222222111111000000000000000011111122222222',
    '22222222222111000000000000000012221122222222',
    '22222222222111111110000001111112221122222222',
    '22222222111111000000000000000011111122222222',
    '22222222111111000000000000000011111122222222',
    '22222222111111000000000000000011111122222222',
    '22222222111111000000000000000011111122222222',
    '22222222111111000000000000000011112122222222',
    '22222222111111100000000000000111111122222222',
    '22222222211111110000000001111111111222222222',
    '22222222221111110000000001111111112222222222',
    '22222222211111110000000001111111122222222222',
    '22222222222211110000000001111111112222222222',
    '22222222222222220000000002222222222222222222',
    '22222222222222222211000112222222222222222222',
    '22222222222222222211000112222222222222222222',
    '22222222222222220000000002222222222222222222',
    '22222222222222220000000002222222222222222222',
    '22222222222222220000000002222222222222222222',
  ],
  entrances: [
    { id: 'A', x: 21, z: 1, dir: { x: 0, z: -1 } },
    { id: 'B', x: 42, z: 20, dir: { x: 1, z: 0 } },
    { id: 'C', x: 1, z: 20, dir: { x: -1, z: 0 } },
  ],
  exits: [
    { id: 'X', x: 21, z: 30, dir: { x: 0, z: 1 } },
    { id: 'Y', x: 21, z: 1, dir: { x: 0, z: -1 } },
  ],
  hearth: { x: 21, z: 15 },
  coreCount: 12,
  airLanes: [
    { id: 'air1', points: [{ x: 21, z: 0 }, { x: 26, z: 5 }, { x: 29, z: 10 }, { x: 21.5, z: 15.5 }, { x: 21, z: 31 }] },
    { id: 'air2', points: [{ x: 43, z: 20 }, { x: 38, z: 12 }, { x: 31, z: 5 }, { x: 20, z: 5 }, { x: 11, z: 7 }, { x: 7, z: 14 }, { x: 10, z: 20 }, { x: 21.5, z: 15.5 }, { x: 29, z: 21 }, { x: 34, z: 17 }, { x: 33, z: 9 }, { x: 24, z: 5 }, { x: 14, z: 7 }, { x: 9, z: 0 }] },
    { id: 'air3', points: [{ x: 0, z: 20 }, { x: 8, z: 23 }, { x: 16, z: 21 }, { x: 21.5, z: 15.5 }, { x: 21, z: 0 }] },
  ],
  env: { sky: 'space', timeOfDay: 0, sunAzimuthDeg: 60, fogDensity: 0.002, fogColor: '#0b1020', exposure: 1.05, weather: 'none', weatherIntensity: 0, windDir: { x: 0, z: 1 }, windStrength: 0 },
  seed: 13,
  meta: {
    author: 'campaign',
    description: 'A wheel in orbit. Three docking arms, two turns of deck, one Hearth at the hub.',
    lore: 'Hearth Thirteen was built first and lit last. Thirteen lamps stand around the hub, one for each Hearth on the chain.',
    tags: ['spiral', 'large', 'basin'],
  },
};

export const waves: WavePlan[] = [
  {
    index: 0, source: 'script', intent: 'A yellow star: ten Thralls in single file from the north',
    groups: [
      { kind: 'thrall', count: 10, interval: 1.6, delay: 2, entrance: 'A' },
      { kind: 'skitter', count: 12, interval: 0.7, delay: 20, entrance: 'A' },
    ],
    stratagems: [],
  },
  {
    index: 1, source: 'script', intent: 'Dust: small voices from the north, then a slow file from the south-east arm',
    groups: [
      { kind: 'skitter', count: 20, interval: 0.6, delay: 2, entrance: 'A' },
      { kind: 'thrall', count: 9, interval: 1.5, delay: 8, entrance: 'B' },
    ],
    stratagems: [],
  },
  {
    index: 2, source: 'script', intent: 'The third arm opens: Thralls walk the whole wheel from the south-west',
    groups: [
      { kind: 'thrall', count: 14, interval: 1.4, delay: 2, entrance: 'C' },
      { kind: 'skitter', count: 18, interval: 0.6, delay: 16, entrance: 'A' },
    ],
    stratagems: [],
  },
  {
    index: 3, source: 'script', intent: 'The first world, still molten: three Husks, alone on the North Stair',
    taunt: 'The first planet was only heat, for a very long time.',
    groups: [
      { kind: 'husk', count: 3, interval: 5, delay: 2, entrance: 'A' },
      { kind: 'thrall', count: 12, interval: 1.3, delay: 12, entrance: 'B' },
    ],
    stratagems: [],
  },
  {
    index: 4, source: 'script', intent: 'First light: an orderly procession down all three arms at once',
    groups: [
      { kind: 'thrall', count: 9, interval: 1.5, delay: 2, entrance: 'A' },
      { kind: 'thrall', count: 9, interval: 1.5, delay: 2, entrance: 'B' },
      { kind: 'thrall', count: 9, interval: 1.5, delay: 2, entrance: 'C' },
      { kind: 'husk', count: 4, interval: 3.5, delay: 14, entrance: 'A' },
    ],
    stratagems: [],
  },
  {
    index: 5, source: 'script', intent: 'Rest. The quiet years: a few small voices',
    taunt: 'Nothing happened for a while. It was the best part.',
    groups: [
      { kind: 'skitter', count: 14, interval: 1, delay: 2, entrance: 'A' },
      { kind: 'thrall', count: 4, interval: 2.5, delay: 8, entrance: 'B' },
    ],
    stratagems: [],
  },
  {
    index: 6, source: 'script', intent: 'The first cities: Warders lead a column of Husks, Darts run ahead on the long arm',
    groups: [
      { kind: 'warder', count: 2, interval: 6, delay: 2, entrance: 'B' },
      { kind: 'husk', count: 7, interval: 2.2, delay: 4, entrance: 'B' },
      { kind: 'thrall', count: 18, interval: 1.1, delay: 2, entrance: 'A' },
      { kind: 'dart', count: 10, interval: 0.8, delay: 16, entrance: 'C' },
    ],
    stratagems: [],
  },
  {
    index: 7, source: 'script', intent: 'The change begins: the first Wisps, few and in the open, over the northern arm',
    taunt: 'Then we learned to leave the ground.',
    groups: [
      { kind: 'wisp', count: 8, interval: 1.2, delay: 4, entrance: 'air1' },
      { kind: 'thrall', count: 18, interval: 1, delay: 2, entrance: 'A' },
      { kind: 'shade', count: 7, interval: 1.8, delay: 14, entrance: 'B' },
      { kind: 'wisp', count: 6, interval: 1.2, delay: 24, entrance: 'air3' },
    ],
    stratagems: [],
  },
  {
    index: 8, source: 'script', intent: 'Shades hidden in a crowd, two arms, Menders behind',
    groups: [
      { kind: 'thrall', count: 20, interval: 0.9, delay: 2, entrance: 'A' },
      { kind: 'shade', count: 14, interval: 1.2, delay: 8, entrance: 'A' },
      { kind: 'warder', count: 3, interval: 4, delay: 4, entrance: 'B' },
      { kind: 'husk', count: 5, interval: 2.4, delay: 6, entrance: 'B' },
      { kind: 'mender', count: 2, interval: 5, delay: 12, entrance: 'B' },
      { kind: 'wisp', count: 8, interval: 1, delay: 20, entrance: 'air2' },
    ],
    stratagems: [],
  },
  {
    index: 9, source: 'script', intent: 'The crowded years: Broods from the south-east, Husks through the north, Wisps above',
    groups: [
      { kind: 'brood', count: 5, interval: 4, delay: 2, entrance: 'B' },
      { kind: 'husk', count: 10, interval: 2, delay: 4, entrance: 'A' },
      { kind: 'mender', count: 3, interval: 4, delay: 8, entrance: 'A' },
      { kind: 'wisp', count: 12, interval: 0.9, delay: 18, entrance: 'air3' },
      { kind: 'dart', count: 10, interval: 0.6, delay: 30, entrance: 'C' },
    ],
    stratagems: [],
  },
  {
    index: 10, source: 'script', intent: 'Rest. An evening: Skitters on the stair, a handful of Wisps',
    taunt: 'This was the last summer. We did not know. One never does.',
    groups: [
      { kind: 'skitter', count: 30, interval: 0.6, delay: 2, entrance: 'A' },
      { kind: 'wisp', count: 10, interval: 1.2, delay: 10, entrance: 'air1' },
    ],
    stratagems: [],
  },
  {
    index: 11, source: 'script', intent: 'The sky dims: Hexers jam the stair while Husks climb down it, the first Mantas on the long lane',
    groups: [
      { kind: 'hexer', count: 3, interval: 5, delay: 6, entrance: 'A' },
      { kind: 'husk', count: 12, interval: 1.7, delay: 2, entrance: 'A' },
      { kind: 'shade', count: 14, interval: 1, delay: 10, entrance: 'B' },
      { kind: 'manta', count: 4, interval: 4, delay: 10, entrance: 'air2' },
      { kind: 'warder', count: 2, interval: 6, delay: 4, entrance: 'A' },
    ],
    stratagems: [],
  },
  {
    index: 12, source: 'script', intent: 'The sky goes white: the Seraph rides the longest lane, the crowd runs beneath it',
    groups: [
      { kind: 'thrall', count: 24, interval: 0.8, delay: 2, entrance: 'A' },
      { kind: 'shade', count: 10, interval: 1.2, delay: 10, entrance: 'B' },
      { kind: 'husk', count: 6, interval: 2.2, delay: 4, entrance: 'C' },
      { kind: 'seraph', count: 1, interval: 8, delay: 14, entrance: 'air2' },
      { kind: 'wisp', count: 10, interval: 1, delay: 34, entrance: 'air1' },
    ],
    stratagems: [],
    lockStratagems: true,
  },
  {
    index: 13, source: 'script', intent: 'The end begins: Crushers, one to each arm, with Menders at their heels',
    groups: [
      { kind: 'crusher', count: 1, interval: 6, delay: 2, entrance: 'A' },
      { kind: 'crusher', count: 1, interval: 6, delay: 6, entrance: 'B' },
      { kind: 'crusher', count: 1, interval: 6, delay: 2, entrance: 'C' },
      { kind: 'mender', count: 4, interval: 3, delay: 8, entrance: 'A' },
      { kind: 'thrall', count: 8, interval: 1.2, delay: 6, entrance: 'A', elite: true },
      { kind: 'brood', count: 6, interval: 2.8, delay: 10, entrance: 'B' },
      { kind: 'dart', count: 12, interval: 0.5, delay: 34, entrance: 'A' },
    ],
    stratagems: [],
  },
  {
    index: 14, source: 'script', intent: 'The ground opens: Burrowers from two arms, elite Husks and a pair of Crushers behind them',
    groups: [
      { kind: 'burrower', count: 5, interval: 2.4, delay: 4, entrance: 'A' },
      { kind: 'burrower', count: 3, interval: 2.4, delay: 10, entrance: 'B' },
      { kind: 'husk', count: 6, interval: 2.4, delay: 8, entrance: 'A', elite: true },
      { kind: 'crusher', count: 2, interval: 8, delay: 12, entrance: 'B' },
      { kind: 'warder', count: 4, interval: 4, delay: 8, entrance: 'A' },
      { kind: 'wisp', count: 20, interval: 0.5, delay: 28, entrance: 'air3' },
    ],
    stratagems: [
      { kind: 'shield_escort', time: 12, entrance: 'A' },
    ],
  },
  {
    index: 15, source: 'script', intent: 'Rest. Nobody has heard this bit: small voices, far apart',
    taunt: 'It is only us now. We can go slowly, if you like.',
    groups: [
      { kind: 'skitter', count: 36, interval: 0.7, delay: 2, entrance: 'A' },
      { kind: 'shade', count: 8, interval: 2, delay: 12, entrance: 'B' },
    ],
    stratagems: [],
  },
  {
    index: 16, source: 'script', intent: 'The long dark: Crushers and Hexers on the stair, a flight of Mantas across the whole wheel',
    groups: [
      { kind: 'crusher', count: 4, interval: 7, delay: 2, entrance: 'A' },
      { kind: 'hexer', count: 4, interval: 4, delay: 8, entrance: 'A' },
      { kind: 'manta', count: 6, interval: 3.2, delay: 10, entrance: 'air2' },
      { kind: 'burrower', count: 4, interval: 3.5, delay: 18, entrance: 'B' },
      { kind: 'shade', count: 14, interval: 0.9, delay: 24, entrance: 'C' },
    ],
    stratagems: [],
  },
  {
    index: 17, source: 'script', intent: 'The last cities: everything elite, slow and together',
    taunt: 'The last of us held on for a very long time.',
    groups: [
      { kind: 'husk', count: 10, interval: 2, delay: 2, entrance: 'A', elite: true },
      { kind: 'shade', count: 12, interval: 1.2, delay: 10, entrance: 'B', elite: true },
      { kind: 'mender', count: 5, interval: 3, delay: 8, entrance: 'A' },
      { kind: 'brood', count: 8, interval: 2.4, delay: 6, entrance: 'B' },
      { kind: 'warder', count: 5, interval: 3.5, delay: 4, entrance: 'A' },
      { kind: 'manta', count: 4, interval: 3, delay: 24, entrance: 'air1' },
    ],
    stratagems: [],
  },
  {
    index: 18, source: 'script', intent: 'The frightened faction: a disorderly run of Darts and Skitters from every door',
    groups: [
      { kind: 'dart', count: 26, interval: 0.4, delay: 2, entrance: 'A' },
      { kind: 'skitter', count: 50, interval: 0.3, delay: 4, entrance: 'B' },
      { kind: 'dart', count: 20, interval: 0.45, delay: 12, entrance: 'B' },
      { kind: 'skitter', count: 50, interval: 0.3, delay: 6, entrance: 'C' },
      { kind: 'dart', count: 14, interval: 0.6, delay: 18, entrance: 'A', elite: true },
      { kind: 'wisp', count: 26, interval: 0.4, delay: 20, entrance: 'air1' },
      { kind: 'skitter', count: 40, interval: 0.3, delay: 30, entrance: 'A' },
    ],
    stratagems: [
      { kind: 'blitz', time: 10, entrance: 'A' },
      { kind: 'blitz', time: 24, entrance: 'B' },
      { kind: 'relay_runners', time: 30 },
    ],
  },
  {
    index: 19, source: 'script', intent: 'Every verse at once, and the Cantor walking the whole wheel behind them',
    groups: [
      { kind: 'thrall', count: 20, interval: 0.8, delay: 2, entrance: 'A' },
      { kind: 'husk', count: 8, interval: 2.2, delay: 6, entrance: 'B' },
      { kind: 'warder', count: 4, interval: 4, delay: 6, entrance: 'B' },
      { kind: 'wisp', count: 16, interval: 0.6, delay: 12, entrance: 'air3' },
      { kind: 'shade', count: 12, interval: 1.1, delay: 16, entrance: 'A' },
      { kind: 'seraph', count: 1, interval: 8, delay: 8, entrance: 'air2', minDifficulty: 'veteran' },
      { kind: 'cantor', count: 1, interval: 12, delay: 25, entrance: 'C' },
      { kind: 'crusher', count: 2, interval: 9, delay: 52, entrance: 'B' },
      { kind: 'mender', count: 3, interval: 4, delay: 50, entrance: 'B' },
      { kind: 'burrower', count: 4, interval: 3.5, delay: 36, entrance: 'A' },
      { kind: 'manta', count: 4, interval: 3, delay: 40, entrance: 'air1' },
      { kind: 'skitter', count: 30, interval: 0.4, delay: 50, entrance: 'A' },
      { kind: 'dart', count: 12, interval: 0.6, delay: 58, entrance: 'B' },
    ],
    stratagems: [
      { kind: 'shield_escort', time: 30, entrance: 'C' },
      { kind: 'emp_storm', time: 62, cell: { x: 10, z: 12 } },
    ],
  },
];
