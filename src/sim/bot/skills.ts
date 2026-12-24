/** What separates a novice from an expert. Nobody cheats: every level reads the same public state and preview. */
export const BOT_SKILLS = ['novice', 'competent', 'expert'] as const;
export type BotSkill = (typeof BOT_SKILLS)[number];

export interface SkillProfile {
  /** Seconds between build/upgrade actions (hand speed). */
  actInterval: number;
  /** Seconds a plan is kept before it is thought through again. */
  replanInterval: number;
  /** Seconds between noticing trouble and using an ability; chance to miss the moment altogether. */
  abilityDelay: number;
  abilityMiss: number;
  /** Log-normal-ish error on every valuation (0 = perfect judgement). */
  noise: number;
  /** 0–1: how well it knows the tower × enemy counter matrix (0 = "all guns are guns"). */
  matchups: number;
  /** Reads the next wave's preview; otherwise it only knows what it has already seen. */
  readsPreview: boolean;
  /** 0–1: weight given to kinds that are expected a few waves out. */
  foresight: number;
  /** Values Stasis / Beacon / Drone Bay at this fraction of what they are worth. */
  synergy: number;
  /** 0–1: urgency of answering a threat nothing on the field can hurt yet, over adding to what already works. */
  plugsGaps: number;
  /** Preference for upgrades relative to new towers. */
  upgradeTaste: number;
  /** Patience: seconds it will happily wait for a better purchase. */
  patience: number;
  /** Flux it likes to keep in the bank. */
  reserve: number;
  /** Upgrades towers in the middle of a fight. */
  carelessUpgrades: boolean;
  mazes: boolean;
  callsEarly: boolean;
  setsTargeting: boolean;
  sells: boolean;
}

export const SKILLS: Record<BotSkill, SkillProfile> = {
  novice: {
    actInterval: 3, replanInterval: 14, abilityDelay: 3.5, abilityMiss: 0.5, noise: 0.55, matchups: 0.35, readsPreview: false,
    foresight: 0, synergy: 0.45, plugsGaps: 0.55, upgradeTaste: 0.65, patience: 16, reserve: 60, carelessUpgrades: true,
    mazes: false, callsEarly: false, setsTargeting: false, sells: false,
  },
  competent: {
    actInterval: 1.2, replanInterval: 8, abilityDelay: 1.4, abilityMiss: 0.12, noise: 0.18, matchups: 0.92, readsPreview: true,
    foresight: 0.25, synergy: 0.85, plugsGaps: 0.55, upgradeTaste: 1, patience: 60, reserve: 0, carelessUpgrades: false,
    mazes: false, callsEarly: false, setsTargeting: false, sells: false,
  },
  expert: {
    actInterval: 0.5, replanInterval: 5, abilityDelay: 0.4, abilityMiss: 0, noise: 0.03, matchups: 1, readsPreview: true,
    foresight: 0.35, synergy: 1, plugsGaps: 0.55, upgradeTaste: 1, patience: 60, reserve: 0, carelessUpgrades: false,
    mazes: true, callsEarly: true, setsTargeting: true, sells: true,
  },
};
