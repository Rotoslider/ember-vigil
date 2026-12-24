/**
 * c1m2 The Long Grass: hand-drawn open field, 26 x 18, two gates, one exit.
 *
 * A 9 x 8 meadow of open floor, one level up, with one mouth in its south-west corner. Unmazed, the north gate is only 27
 * cells from the Hearth, so the first wall of towers visibly lengthens the walk. The two standing blocks are anchors for that
 * wall. The mouth drops down a ramp into a short gauntlet; the exit road leaves the Hearth northwards, by another way.
 *
 * Bot, 12 seeds (wins, cores kept):
 *   recruit novice 12/12 11.0/11 | warden competent 12/12 10.0/10 | veteran competent 10/12 8.3/10
 *   nightmare competent 2/12 1.4/9 | nightmare expert 11/12 4.5/9
 * Nightmare is close to its target (the expert wins a little too often); Warden and Veteran are gentler than the ladder.
 * The finale is the wave that breaks a defence, and it is at the full wave budget.
 *
 * Every group sets `elite` on purpose: without the field the sim rolls whole groups elite once elites unlock (ELITE.firstWave).
 */
import type { MapDef, WavePlan } from '../../../core/types';

export const map: MapDef = {
  id: 'c1m2',
  name: 'The Long Grass',
  biome: 'verdant',
  width: 26,
  height: 18,
  cells: [
    '..........................',
    '...............#E#........',
    '..............#B=##.......',
    '.........##B##BB=B#.......',
    '........##BB#B##=#B##.....',
    '..##....#ooooooo=o#B##....',
    '.X==#..#BooooooooooBB##...',
    '.##=B..#Booooooo#=====#...',
    '..#=B...#ooo#ooooo##B=B...',
    '..B=#...#ooooooooo#.#=#...',
    '..#=B#.#Boo#oooooo#.B=#...',
    '..#=#B.#BoooooooooB.#=B...',
    '...=#...#o=oooooooB##=##..',
    '..B=#BB##B=B#####.##B=#B#.',
    '..HHB##BB#=B#.......#===E.',
    '..HH=======#........#####.',
    '..#B##BB#BB#..............',
    '..........................',
  ],
  levels: [
    '00000000000000000000000000',
    '00000000000000000000000000',
    '00000000000000000000000000',
    '00000000000000000000000000',
    '00000000111111111111111111',
    '00000000111111111111111111',
    '00000000111111111111111111',
    '00000000111111111111111111',
    '00000000111111111111111111',
    '00000000111111111111111111',
    '00000000111111111111111111',
    '00000000111111111111111111',
    '00000000111111111111111111',
    '00000000111111111111111111',
    '00000000111111111111111111',
    '00000000000000000011111111',
    '00000000000000000011111111',
    '00000000000000000000000000',
  ],
  entrances: [
    { id: 'A', x: 16, z: 1, dir: { x: 0, z: -1 } },
    { id: 'B', x: 24, z: 14, dir: { x: 1, z: 0 } },
  ],
  exits: [{ id: 'X', x: 1, z: 6, dir: { x: -1, z: 0 } }],
  hearth: { x: 2, z: 14 },
  coreCount: 10,
  env: {
    sky: 'overcast',
    timeOfDay: 13.5,
    sunAzimuthDeg: 160,
    fogDensity: 0.007,
    fogColor: '#b7c6ad',
    exposure: 1,
    weather: 'spores',
    weatherIntensity: 0.4,
    windDir: { x: 0.8, z: -0.6 },
    windStrength: 0.45,
  },
  seed: 1102,
  meta: {
    author: 'campaign',
    description: 'Two gates feed a raised meadow of open floor. One mouth leads out, down a ramp and through a short gauntlet to the Hearth.',
    lore: 'The meadow deck was poured for a landing field that never got its permit. The grass came up through the seams within a year.',
    tags: ['open_field', 'small', 'mesa'],
  },
};

export const waves: WavePlan[] = [
  { // 0. North gate only, both known kinds.
    index: 0,
    groups: [
      { kind: 'skitter', count: 10, interval: 0.9, delay: 0, entrance: 'A', elite: false },
    ],
    stratagems: [],
    source: 'script',
    intent: 'North gate only: Skitters first',
  },
  { // 1. Thralls test the first wall in the meadow.
    index: 1,
    groups: [
      { kind: 'thrall', count: 8, interval: 1.5, delay: 0, entrance: 'A', elite: false },
      { kind: 'skitter', count: 5, interval: 0.7, delay: 14, entrance: 'A', elite: false },
    ],
    stratagems: [],
    source: 'script',
    intent: 'Thralls down the north road',
  },
  { // 2. East gate joins, alone at first, so its road can be read.
    index: 2,
    groups: [
      { kind: 'thrall', count: 8, interval: 1.6, delay: 0, entrance: 'B', elite: false },
      { kind: 'skitter', count: 12, interval: 0.7, delay: 18, entrance: 'A', elite: false },
    ],
    stratagems: [],
    source: 'script',
    intent: 'The east gate opens',
  },
  { // 3. Darts debut: a trio, well behind Thralls on the same road.
    index: 3,
    groups: [
      { kind: 'thrall', count: 14, interval: 1.2, delay: 0, entrance: 'A', elite: false },
      { kind: 'dart', count: 3, interval: 1.2, delay: 26, entrance: 'A', elite: false },
    ],
    stratagems: [],
    source: 'script',
    intent: 'Three Darts behind a Thrall line',
  },
  { // 4. Surge on both gates at once.
    index: 4,
    groups: [
      { kind: 'thrall', count: 12, interval: 1.1, delay: 0, entrance: 'A', elite: false },
      { kind: 'thrall', count: 9, interval: 1.1, delay: 4, entrance: 'B', elite: false },
      { kind: 'skitter', count: 22, interval: 0.4, delay: 16, entrance: 'B', elite: false },
    ],
    stratagems: [],
    source: 'script',
    intent: 'Surge on both gates',
  },
  { // 5. Breather: Skitters only, for the towers that were built in a hurry.
    index: 5,
    groups: [
      { kind: 'skitter', count: 30, interval: 0.35, delay: 0, entrance: 'B', elite: false },
      { kind: 'skitter', count: 34, interval: 0.3, delay: 18, entrance: 'A', elite: false },
    ],
    stratagems: [],
    source: 'script',
    intent: 'Skitters pick through the grass',
  },
  { // 6. From here on Darts follow the group most likely to have dropped a core.
    index: 6,
    groups: [
      { kind: 'thrall', count: 34, interval: 0.55, delay: 0, entrance: 'A', elite: false },
      { kind: 'dart', count: 8, interval: 0.5, delay: 26, entrance: 'A', elite: false },
    ],
    stratagems: [],
    source: 'script',
    intent: 'Thralls from the north, Darts on their heels',
  },
  { // 7. The same lesson through the other gate while Skitters keep the north busy.
    index: 7,
    groups: [
      { kind: 'skitter', count: 36, interval: 0.25, delay: 0, entrance: 'A', elite: false },
      { kind: 'thrall', count: 30, interval: 0.5, delay: 6, entrance: 'B', elite: false },
      { kind: 'dart', count: 8, interval: 0.5, delay: 28, entrance: 'B', elite: false },
    ],
    stratagems: [],
    source: 'script',
    intent: 'Skitter noise north, the real push east',
  },
  { // 8. One long Thrall wall split over both gates. The delay makes the halves meet in the meadow.
    index: 8,
    groups: [
      { kind: 'thrall', count: 28, interval: 0.8, delay: 0, entrance: 'B', elite: false },
      { kind: 'thrall', count: 28, interval: 0.7, delay: 16, entrance: 'A', elite: false },
      { kind: 'dart', count: 7, interval: 0.5, delay: 42, entrance: 'A', elite: false },
    ],
    stratagems: [],
    source: 'script',
    intent: 'A Thrall wall through both gates',
  },
  { // 9. Finale: the gates take turns every few seconds and the Skitters catch up at the mouth. Then five Darts.
    index: 9,
    groups: [
      { kind: 'thrall', count: 18, interval: 0.5, delay: 0, entrance: 'B', elite: false },
      { kind: 'thrall', count: 18, interval: 0.5, delay: 10, entrance: 'A', elite: false },
      { kind: 'thrall', count: 14, interval: 0.5, delay: 14, entrance: 'B', elite: false },
      { kind: 'thrall', count: 14, interval: 0.5, delay: 24, entrance: 'A', elite: false },
      { kind: 'skitter', count: 24, interval: 0.25, delay: 24, entrance: 'B', elite: false },
      { kind: 'skitter', count: 23, interval: 0.25, delay: 31, entrance: 'A', elite: false },
      { kind: 'dart', count: 5, interval: 0.5, delay: 42, entrance: 'A', elite: false },
    ],
    stratagems: [],
    source: 'script',
    intent: 'The gates take turns, and the Darts wait',
  },
];
