/** Situation keys for bark pools. Kind-specific situations are 'enemySeen.<kind>' and 'towerBuilt.<kind>'. */
import type { EnemyKind, Speaker, TowerKind } from '../../core/types';

/** The value says when to fire it. Written for whoever wires the runner. */
export const SITUATIONS = {
  missionStart: 'Mission loaded, before the first countdown ends (skirmish/expansion; campaign has briefings).',
  waveIncoming: 'A normal wave starts.',
  airIncoming: 'A wave with flyers starts.',
  finalWave: 'The last wave starts.',
  earlyCall: 'The player called the wave early.',
  waveClear: 'Wave cleared.',
  waveClearFlawless: 'Wave cleared and no core left the Hearth during it.',
  waveClearCostly: 'Wave cleared, but at least one core was lost during it.',
  killStreak: 'Many kills in a few seconds.',
  firstCoreTaken: 'The first core of the mission leaves the cage.',
  coreTaken: 'A later core leaves the cage.',
  coreDropped: 'A carrier died and its core is loose.',
  coreReturned: 'A loose core got home.',
  coreLost: 'A core reached an exit (more than one left).',
  lastCore: 'Exactly one core remains.',
  bossSpawn: 'A boss enters.',
  bossPhase: 'A boss refills its shield and summons help.',
  bossKilled: 'A boss dies.',
  towerUpgraded: 'Upgrade to Mk II finished.',
  towerMaxed: 'Upgrade to Mk III finished.',
  towerSold: 'A tower was sold.',
  towerJammed: 'Towers were jammed.',
  placementRefused: 'Placement would seal the route or is otherwise illegal.',
  notEnoughFlux: 'The player tried to buy something they cannot afford.',
  idleFlux: 'A large bank has been sitting unspent.',
  orbitalLance: 'Orbital Lance used.',
  overclock: 'Overclock used.',
  recallPulse: 'Recall Pulse used.',
  stratagem: 'The Chorus uses a stratagem.',
  weatherTurns: 'A weather front arrives.',
  nightfall: 'It gets dark.',
  quietMoment: 'Nothing has happened for a while.',
  victory: 'Mission won.',
  victoryFlawless: 'Mission won with every core kept.',
  defeat: 'All cores lost.',
  rewind: 'The player rewound to a checkpoint.',
  playerQuestionOffline: 'The player asked something and the AI is offline.',
  orderDone: 'A typed or spoken order was carried out.',
  orderRefused: 'An order was understood but cannot be done.',
} as const;

export type BaseSituation = keyof typeof SITUATIONS;
export type BarkSituation = BaseSituation | `enemySeen.${EnemyKind}` | `towerBuilt.${TowerKind}`;
export type BarkSpeaker = Exclude<Speaker, 'system'>;
/** One speaker's pools. A missing key means the speaker has nothing to say there. */
export type BarkPools = Partial<Record<BaseSituation, readonly string[]>>;
