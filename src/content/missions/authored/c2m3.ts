/**
 * c2m3 An Audience (Hearth Six). Hand-drawn in the spiral archetype, no generator seed.
 *
 * Idea: an amphitheatre. The processional road (three cells wide) winds inward round a sunken court; the inner terrace
 * overlooks the arm outside it and the court. Two crescents of open floor for mazing. The east gate joins halfway. The
 * exit is a counter-spiral that runs back under the south bank, so the duel with the Cantor goes on after it has its cores.
 *
 * Waves: a lean, stately opening, hard spikes (9, 12, 14) and thin waves between them, because bounty feeds the defence:
 * fatter waves, and even added elites, made the mission easier. 13 is the apology before the boss. 15: twelve Thralls, ten
 * seconds of nothing, the Cantor alone, its escort through the east gate from 34 s after it appears (about when its first
 * shield breaks).
 *
 * By difficulty: the fighting groups of 12 and 14 come in two sizes. On Recruit and Warden they are lean, which keeps the
 * waves readable and leaves the player only just enough guns for the Cantor: on Warden it is caught on the exit road, slowed
 * by its three cores, in about 7 games of 10. On Veteran and Nightmare the choir is full, those two waves can take cores
 * themselves, and the Cantor usually leaves with three more.
 *
 * Bot results (tools/balance --pairs --seeds 32 --bosses, no tech, mission director, LLM off):
 *  difficulty × bot         wins    cores kept   waves        Cantor killed after taking cores
 *  recruit × novice          32/32    9.2/11  84%   16.0/16   13 of 32
 *  warden × competent        32/32    9.2/10  92%   16.0/16   23 of 32
 *  veteran × competent       28/32    6.4/10  64%   15.8/16   10 of 30
 *  nightmare × competent      4/32     0.5/9   5%   13.3/16    0 of 6
 *  nightmare × expert        23/32     3.4/9  37%   15.5/16    0 of 28
 */
import type { MapDef, WavePlan } from '../../../core/types';

export const map: MapDef = {
  id: 'c2m3',
  name: 'An Audience',
  biome: 'glacier',
  width: 36,
  height: 28,
  cells: [
    '....................................',
    '.................=E=................',
    '.................===................',
    '.................===................',
    '.................===................',
    '................#===B...............',
    '................B===BBB#BB#.........',
    '...............BB==========#........',
    '...............B#==========B........',
    '......###BB#BB###==========B........',
    '......==========#######====#..##BB..',
    '.....#==========#B.B..#====#.#====E.',
    '.....B==#######=#B#B#BBooooBB#=#....',
    '.....B==#....BB======##oooo#.#=B....',
    '.....#==#B#####======BBooooBB#=B....',
    '.....#==##=======HH==##oooo#.#=#....',
    '.....B==#B=======HH==BBooooBB#=#....',
    '.....B==##===##======##oooo#.#=#....',
    '.....#==#B===B#======BBooooBB#=B....',
    '.....#==##===#B#B#B#B.#====#.#=B....',
    '.....B==#B===###B#B#B##====#B#=#....',
    '.....B==##====ooooooo======###=#....',
    '.....#==BB====ooooooo==========#....',
    '.....#==##====ooooooo======####.....',
    '.....#==##BB#BB#BB#BB#BB#BB.........',
    '.....#============#.................',
    '.......==========X..................',
    '....................................',
  ],
  levels: [
    '222222222222222222222222222222222222',
    '222222222222222222222222222222222222',
    '222222222222222222222222222222222222',
    '222222222212222222222222222222222222',
    '222222222212222222222222222222222222',
    '222222222211222222222222222222222222',
    '222222222211122222222222222222222222',
    '222222222211122211111111111222222222',
    '222222222211112211111111111222222222',
    '222222222211111111111111111222222222',
    '222221111111111111111111111222222222',
    '222222111111111111111111111222222222',
    '222222112211111111111111111222222222',
    '222222112211111000000111111222222222',
    '222222112211111000000111111222222222',
    '222222112211111000000111111222222222',
    '222222112211111000000111111222222222',
    '222222112211111000000111111222222222',
    '222222112211111000000111111222222222',
    '222222112211111111111111111222222222',
    '222222112211111111111111111222222222',
    '222222112211111111111111111222222222',
    '222222112211111111111111111222222222',
    '222222112211111111111111111222222222',
    '222222112222222222222222222222222222',
    '222222111111111111122222222222222222',
    '222222111111111111112222222222222222',
    '222222111111111111111222222222222222',
  ],
  entrances: [
    { id: 'A', x: 18, z: 1, dir: { x: 0, z: -1 } },
    { id: 'B', x: 34, z: 11, dir: { x: 1, z: 0 } },
  ],
  exits: [
    { id: 'X', x: 17, z: 26, dir: { x: 0, z: 1 } },
  ],
  hearth: { x: 17, z: 15 },
  coreCount: 10,
  airLanes: [
    { id: 'air1', points: [{ x: 1, z: 26 }, { x: 8, z: 21 }, { x: 17.5, z: 15.5 }, { x: 27, z: 8 }, { x: 34, z: 3 }] },
  ],
  env: { sky: 'aurora', timeOfDay: 21.5, sunAzimuthDeg: 300, fogDensity: 0.006, fogColor: '#2c4660', exposure: 1.05, weather: 'snow', weatherIntensity: 0.1, windDir: { x: 0, z: 1 }, windStrength: 0.1 },
  seed: 20603,
  meta: {
    author: 'campaign',
    description: 'An amphitheatre cut into the ice. The processional road winds inward around a sunken Hearth; the inner terrace overlooks two arms at once.',
    lore: 'Hearth Six was built as a theatre, back when the Line had enough people to fill one. The acoustics are said to be perfect.',
    tags: ['spiral', 'large', 'glacier'],
  },
};

export const waves: WavePlan[] = [
  {
    index: 0, source: 'script',
    intent: 'A small procession, in step',
    groups: [
      { kind: 'thrall', count: 7, interval: 1.8, delay: 0, entrance: 'A' },
    ],
    stratagems: [],
  },
  {
    index: 1, source: 'script',
    intent: 'Skitters at the side door',
    groups: [
      { kind: 'skitter', count: 12, interval: 0.6, delay: 0, entrance: 'B' },
      { kind: 'thrall', count: 5, interval: 1.8, delay: 4, entrance: 'A' },
    ],
    stratagems: [],
  },
  {
    index: 2, source: 'script',
    intent: 'Two Husks set the pace; Wisps cross over the stage',
    groups: [
      { kind: 'husk', count: 2, interval: 4, delay: 0, entrance: 'A' },
      { kind: 'thrall', count: 4, interval: 1.6, delay: 6, entrance: 'A' },
      { kind: 'wisp', count: 5, interval: 1.4, delay: 12, entrance: 'air1' },
    ],
    stratagems: [],
  },
  {
    index: 3, source: 'script',
    intent: 'A Warder in the procession, runners from the east',
    groups: [
      { kind: 'warder', count: 1, interval: 1, delay: 0, entrance: 'A' },
      { kind: 'thrall', count: 7, interval: 1.2, delay: 1, entrance: 'A' },
      { kind: 'dart', count: 7, interval: 0.9, delay: 14, entrance: 'B' },
    ],
    stratagems: [],
  },
  {
    index: 4, source: 'script',
    intent: 'The nurses: one Mender behind two Husks, one behind Thralls',
    groups: [
      { kind: 'husk', count: 2, interval: 3, delay: 0, entrance: 'A' },
      { kind: 'mender', count: 1, interval: 1, delay: 5, entrance: 'A' },
      { kind: 'thrall', count: 8, interval: 1.1, delay: 10, entrance: 'B' },
      { kind: 'mender', count: 1, interval: 1, delay: 17, entrance: 'B' },
    ],
    stratagems: [],
  },
  {
    index: 5, source: 'script',
    intent: 'A lighter verse, half of it in the air',
    groups: [
      { kind: 'wisp', count: 12, interval: 0.9, delay: 0, entrance: 'air1' },
      { kind: 'skitter', count: 16, interval: 0.45, delay: 6, entrance: 'A' },
      { kind: 'husk', count: 2, interval: 3, delay: 10, entrance: 'B' },
    ],
    stratagems: [],
  },
  {
    index: 6, source: 'script',
    intent: 'A dome and a nurse in the same column',
    groups: [
      { kind: 'warder', count: 2, interval: 4, delay: 0, entrance: 'A' },
      { kind: 'thrall', count: 12, interval: 0.9, delay: 1, entrance: 'A' },
      { kind: 'mender', count: 1, interval: 1, delay: 9, entrance: 'A' },
      { kind: 'husk', count: 3, interval: 2.6, delay: 12, entrance: 'B' },
    ],
    stratagems: [],
  },
  {
    index: 7, source: 'script',
    intent: 'Fast at the east gate, heavy on the road',
    groups: [
      { kind: 'dart', count: 14, interval: 0.5, delay: 4, entrance: 'B' },
      { kind: 'husk', count: 6, interval: 1.6, delay: 0, entrance: 'A' },
      { kind: 'wisp', count: 8, interval: 0.8, delay: 20, entrance: 'air1' },
    ],
    stratagems: [],
  },
  {
    index: 8, source: 'script',
    intent: 'Night. Skitters under the snow, armour mended behind them',
    groups: [
      { kind: 'skitter', count: 24, interval: 0.3, delay: 0, entrance: 'B' },
      { kind: 'husk', count: 7, interval: 1.6, delay: 4, entrance: 'A' },
      { kind: 'mender', count: 2, interval: 5, delay: 10, entrance: 'A' },
      { kind: 'skitter', count: 14, interval: 0.3, delay: 22, entrance: 'A' },
    ],
    stratagems: [],
  },
  {
    index: 9, source: 'script',
    intent: 'Surge: the full choir on the processional road',
    groups: [
      { kind: 'warder', count: 3, interval: 4, delay: 0, entrance: 'A' },
      { kind: 'husk', count: 9, interval: 0.8, delay: 1, entrance: 'A' },
      { kind: 'mender', count: 3, interval: 3, delay: 6, entrance: 'A' },
      { kind: 'thrall', count: 18, interval: 0.45, delay: 4, entrance: 'B' },
      { kind: 'warder', count: 2, interval: 6, delay: 5, entrance: 'B' },
      { kind: 'husk', count: 2, interval: 1, delay: 8, entrance: 'B' },
      { kind: 'dart', count: 9, interval: 0.3, delay: 26, entrance: 'B' },
    ],
    stratagems: [{ kind: 'spore_fog', time: 14, cell: { x: 24, z: 14 } }],
  },
  {
    index: 10, source: 'script',
    intent: 'The gallery empties: wings and runners',
    groups: [
      { kind: 'wisp', count: 8, interval: 0.6, delay: 0, entrance: 'air1' },
      { kind: 'dart', count: 7, interval: 0.5, delay: 8, entrance: 'B' },
      { kind: 'wisp', count: 10, interval: 0.5, delay: 20, entrance: 'air1' },
      { kind: 'dart', count: 8, interval: 0.45, delay: 26, entrance: 'A' },
      { kind: 'husk', count: 2, interval: 2.4, delay: 4, entrance: 'A' },
    ],
    stratagems: [{ kind: 'blitz', time: 24, entrance: 'A' }],
  },
  {
    index: 11, source: 'script',
    intent: 'Stately. Two files of Thralls, evenly spaced, under glass',
    groups: [
      { kind: 'thrall', count: 13, interval: 0.9, delay: 0, entrance: 'A' },
      { kind: 'warder', count: 3, interval: 7, delay: 2, entrance: 'A' },
      { kind: 'thrall', count: 10, interval: 0.9, delay: 6, entrance: 'B' },
      { kind: 'mender', count: 2, interval: 6, delay: 8, entrance: 'A' },
      { kind: 'mender', count: 2, interval: 6, delay: 14, entrance: 'B' },
      { kind: 'husk', count: 3, interval: 2.4, delay: 20, entrance: 'B' },
    ],
    stratagems: [],
  },
  {
    index: 12, source: 'script',
    intent: 'Armour from both sides with a crowd round its feet',
    groups: [
      { kind: 'husk', count: 11, interval: 0.6, delay: 0, entrance: 'A', maxDifficulty: 'warden' },
      { kind: 'husk', count: 25, interval: 0.6, delay: 0, entrance: 'A', minDifficulty: 'veteran' },
      { kind: 'husk', count: 11, interval: 0.6, delay: 3, entrance: 'B', maxDifficulty: 'warden' },
      { kind: 'husk', count: 25, interval: 0.6, delay: 3, entrance: 'B', minDifficulty: 'veteran' },
      { kind: 'warder', count: 4, interval: 4, delay: 1, entrance: 'A' },
      { kind: 'warder', count: 3, interval: 5, delay: 4, entrance: 'B' },
      { kind: 'mender', count: 3, interval: 5, delay: 5, entrance: 'A' },
      { kind: 'mender', count: 3, interval: 5, delay: 8, entrance: 'B' },
      { kind: 'dart', count: 10, interval: 0.25, delay: 44, entrance: 'A', maxDifficulty: 'warden' },
      { kind: 'dart', count: 18, interval: 0.25, delay: 44, entrance: 'A', minDifficulty: 'veteran' },
      { kind: 'skitter', count: 22, interval: 0.2, delay: 34, entrance: 'B', maxDifficulty: 'warden' },
      { kind: 'skitter', count: 40, interval: 0.2, delay: 34, entrance: 'B', minDifficulty: 'veteran' },
    ],
    stratagems: [],
  },
  {
    index: 13, source: 'script',
    intent: 'Almost an apology',
    taunt: 'A short one. We are tuning.',
    groups: [
      { kind: 'thrall', count: 8, interval: 1.6, delay: 0, entrance: 'A' },
      { kind: 'skitter', count: 8, interval: 0.7, delay: 8, entrance: 'B' },
    ],
    stratagems: [],
  },
  {
    index: 14, source: 'script',
    intent: 'Surge: the overture, every section of it',
    groups: [
      { kind: 'warder', count: 4, interval: 4, delay: 0, entrance: 'A' },
      { kind: 'husk', count: 12, interval: 0.6, delay: 1, entrance: 'A', maxDifficulty: 'warden' },
      { kind: 'husk', count: 28, interval: 0.6, delay: 1, entrance: 'A', minDifficulty: 'veteran' },
      { kind: 'mender', count: 4, interval: 5, delay: 6, entrance: 'A' },
      { kind: 'thrall', count: 19, interval: 0.4, delay: 2, entrance: 'B', maxDifficulty: 'warden' },
      { kind: 'thrall', count: 34, interval: 0.4, delay: 2, entrance: 'B', minDifficulty: 'veteran' },
      { kind: 'warder', count: 4, interval: 4, delay: 3, entrance: 'B' },
      { kind: 'husk', count: 12, interval: 0.65, delay: 7, entrance: 'B', maxDifficulty: 'warden' },
      { kind: 'husk', count: 27, interval: 0.65, delay: 7, entrance: 'B', minDifficulty: 'veteran' },
      { kind: 'wisp', count: 18, interval: 0.35, delay: 20, entrance: 'air1', maxDifficulty: 'warden' },
      { kind: 'wisp', count: 32, interval: 0.35, delay: 20, entrance: 'air1', minDifficulty: 'veteran' },
      { kind: 'dart', count: 14, interval: 0.25, delay: 44, entrance: 'A', maxDifficulty: 'warden' },
      { kind: 'dart', count: 24, interval: 0.25, delay: 44, entrance: 'A', minDifficulty: 'veteran' },
    ],
    stratagems: [{ kind: 'decoy_feint', time: 1, entrance: 'B' }],
  },
  {
    index: 15, source: 'script',
    intent: 'Twelve Thralls in two files, ten seconds of nothing, and then the guest of honour',
    groups: [
      { kind: 'thrall', count: 6, interval: 1.6, delay: 0, entrance: 'A' },
      { kind: 'thrall', count: 6, interval: 1.6, delay: 0.5, entrance: 'A' },
      { kind: 'cantor', count: 1, interval: 1, delay: 20, entrance: 'A' },
      { kind: 'warder', count: 3, interval: 5, delay: 54, entrance: 'B' },
      { kind: 'husk', count: 15, interval: 1.1, delay: 55, entrance: 'B' },
      { kind: 'mender', count: 3, interval: 5, delay: 59, entrance: 'B' },
      { kind: 'thrall', count: 20, interval: 0.6, delay: 62, entrance: 'B' },
      { kind: 'dart', count: 18, interval: 0.3, delay: 92, entrance: 'B' },
      { kind: 'wisp', count: 18, interval: 0.4, delay: 92, entrance: 'air1' },
    ],
    stratagems: [],
  },
];
