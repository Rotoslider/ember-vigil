/** EMBER VIGIL — static game data: public surface of src/data. See README.md. */
export { TOWERS, towerParam, towerTotalCost, towerCanTarget } from './towers';
export type { TowerLevel } from './towers';
export { ENEMIES, enemyResist } from './enemies';
export { DIFFICULTY, DIFFICULTY_SCORE_MULT, difficultyOf } from './difficulty';
export { authoredWave, groupExists } from './authored';
export type { AuthoredWaveOptions } from './authored';
export { STRATAGEMS } from './stratagems';
export type { StratagemDef } from './stratagems';
export { ABILITIES } from './abilities';
export type { AbilityDef } from './abilities';
export {
  EFFECT_KEYS, EFFECT_FAMILIES, NO_EFFECTS, fx, parseEffectKey, isEffectKey, effectIdentity, resolveEffects,
} from './effects';
export type {
  EffectCombine, EffectScope, EffectKeyDef, ScalarEffectKey, EffectFamily, EffectKey, Effects, ParsedEffectKey,
  ResolvedEffects,
} from './effects';
export { MUTATORS, MUTATORS_BY_ID, mutatorScoreMult, mutatorEffects } from './mutators';
export { challengeCode, dailyChallenge, dailyId, dailyStreak, dayKey, readChallengeCode } from './challenge';
export { TECH, TECH_BY_ID, TECH_BRANCHES, canBuyTech, techEffects } from './tech';
export { COMBAT_RULES, CORE_RULES, ARMOR_TYPES, SHIELD_MULT, resolveHit } from './combat';
export type { HitTarget, HitMods, HitResult } from './combat';
export {
  BASE_START_FLUX, INTEREST, WAVE_BONUS, WAVE_CURVE, STRATAGEM_CURVE, ELITE, SCORE, MEDAL_THRESHOLDS, INSIGHT, PAPER,
  isEndless, startFlux, interestRate, interestGain, waveClearBonus, earlyCallBonus, killBounty,
  waveRhythm, baseWaveBudget, waveBudget, waveHpScale, tierForWave, availableEnemies, stratagemBudget,
  eliteChance, unitThreat, computeScore, medalFor, missionInsightBase, insightReward, skirmishInsightBase, paperModel,
} from './economy';
export type { ScoreInput, InsightInput, PaperRow } from './economy';
export {
  towerDps, towerPeakDps, towerNominalTargets, towerEffectiveDps, towerDpsPerFlux, towerEffectiveDpsPerFlux,
  timeToKill, enemyPaperThreat, effectiveTowerCost, effectiveTowerDamageMult, sellValue,
} from './derived';
export type { TtkOptions } from './derived';
