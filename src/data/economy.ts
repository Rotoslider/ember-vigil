/**
 * EMBER VIGIL — economy, wave budgets, scoring, medals, Insight. Pure functions over the tables.
 *
 * Units
 *   flux    the in-mission resource.
 *   threat  director budget points; 1 threat ≈ 22 effective hull points ≈ 1 flux of bounty.
 *
 * "20-wave scale": tiers (EnemyDef.tier, StratagemDef.minWave) are authored for a 20-wave mission.
 * Budgets and hull scaling use the ABSOLUTE wave index (player wealth depends on waves actually
 * played); unlock tiers use tierForWave(), which compresses the roster into shorter missions.
 */
import { ENEMY_KINDS } from '../core/types';
import type { DifficultyDef, DifficultyId, EnemyKind, Medal } from '../core/types';
import { DIFFICULTY_SCORE_MULT, difficultyOf } from './difficulty';
import { ENEMIES } from './enemies';

type Diff = DifficultyId | DifficultyDef;

/** True for endless play (waveCount 0, Infinity, or absurdly large). */
export function isEndless(waveCount: number): boolean {
  return !Number.isFinite(waveCount) || waveCount <= 0 || waveCount >= 1000;
}

// ───────────────────────────────────────────────────────────── flux

/** Recommended MissionDef.startFlux for a standard mission (3–4 Mk I towers). */
export const BASE_START_FLUX = 450;

/** Starting bank: mission value × difficulty multiplier + the `startFluxAdd` effect. */
export function startFlux(missionStartFlux: number, difficulty: Diff, startFluxAdd = 0): number {
  return Math.max(0, Math.round(missionStartFlux * difficultyOf(difficulty).startFlux + startFluxAdd));
}

export const INTEREST = {
  /** Seconds between interest ticks (mission time; ticks during waves and countdowns, not while paused). */
  tick: 10,
  /** Only the first this-much banked flux earns interest (stops runaway hoarding). */
  bankCap: 2500,
  /** Fraction of the rate that remains with zero cores at home; the rest scales with cores at home. */
  coreFloor: 0.25,
} as const;

/**
 * Interest rate per tick as a fraction of banked flux.
 * rate = difficulty.interest × interestMult × (coreFloor + (1 − coreFloor) × coresHome / coresTotal)
 * Cores that are carried, loose or lost do not count as home — protecting the Hearth pays.
 */
export function interestRate(difficulty: Diff, coresHome: number, coresTotal: number, interestMult = 1): number {
  const share = coresTotal > 0 ? Math.min(1, Math.max(0, coresHome / coresTotal)) : 0;
  return difficultyOf(difficulty).interest * interestMult * (INTEREST.coreFloor + (1 - INTEREST.coreFloor) * share);
}

/** Flux gained by one interest tick (whole flux, floor). */
export function interestGain(flux: number, difficulty: Diff, coresHome: number, coresTotal: number, interestMult = 1): number {
  const bank = Math.min(Math.max(0, flux), INTEREST.bankCap);
  return Math.floor(bank * interestRate(difficulty, coresHome, coresTotal, interestMult));
}

export const WAVE_BONUS = {
  clearBase: 40,
  clearPerWave: 12,
  /** Multiplier when no core was lost during the wave and every remaining core is home at clear. */
  flawlessMult: 1.25,
  /** Early call: flux per second of countdown skipped, at wave 0 … */
  earlyPerSecond: 1.5,
  /** … plus this much per second for every wave index. */
  earlyPerSecondPerWave: 0.15,
} as const;

/** Flux for clearing wave `waveIndex` (0-based). */
export function waveClearBonus(waveIndex: number, difficulty: Diff, flawless = false, waveBonusMult = 1): number {
  const base = WAVE_BONUS.clearBase + WAVE_BONUS.clearPerWave * Math.max(0, waveIndex);
  return Math.round(base * difficultyOf(difficulty).bounty * (flawless ? WAVE_BONUS.flawlessMult : 1) * waveBonusMult);
}

/** Flux for calling the wave `waveIndex` (the one about to start) with `secondsRemaining` on the countdown. */
export function earlyCallBonus(secondsRemaining: number, waveIndex: number, waveBonusMult = 1): number {
  const perSecond = WAVE_BONUS.earlyPerSecond + WAVE_BONUS.earlyPerSecondPerWave * Math.max(0, waveIndex);
  return Math.round(Math.max(0, secondsRemaining) * perSecond * waveBonusMult);
}

/** Bounty for a kill after every modifier. `beaconBountyPct` is the Beacon's bountyPct if the kill was in range. */
export function killBounty(kind: EnemyKind, difficulty: Diff, opts: { elite?: boolean; bountyMult?: number; beaconBountyPct?: number } = {}): number {
  const base = ENEMIES[kind].bounty * (opts.elite ? ELITE.bountyMult : 1);
  return Math.max(1, Math.round(base * difficultyOf(difficulty).bounty * (opts.bountyMult ?? 1) * (1 + (opts.beaconBountyPct ?? 0))));
}

// ───────────────────────────────────────────────────────────── waves

export const WAVE_CURVE = {
  /** budget(n) = base + linear·n + quadratic·n² (threat), n = 0-based wave index. */
  base: 30,
  linear: 18,
  quadratic: 2.4,
  /** Every 5th wave (index 4, 9, 14 …) is a surge; the wave after it is a breather. */
  surgeEvery: 5,
  surgeMult: 1.12,
  breatherMult: 0.92,
  /** The final wave of a finite mission. */
  finaleMult: 1.15,
  /** Enemy hull scale: 1 + hpGrowth × (n / 19)². */
  hpGrowth: 2.4,
} as const;

/** Rhythm multiplier of a wave: surge / breather / finale / 1. */
export function waveRhythm(waveIndex: number, waveCount: number): number {
  if (!isEndless(waveCount) && waveIndex >= waveCount - 1) return WAVE_CURVE.finaleMult;
  const m = waveIndex % WAVE_CURVE.surgeEvery;
  if (m === WAVE_CURVE.surgeEvery - 1) return WAVE_CURVE.surgeMult;
  if (m === 0 && waveIndex > 0) return WAVE_CURVE.breatherMult;
  return 1;
}

/** Threat budget before rhythm and difficulty. */
export function baseWaveBudget(waveIndex: number): number {
  const n = Math.max(0, waveIndex);
  return WAVE_CURVE.base + WAVE_CURVE.linear * n + WAVE_CURVE.quadratic * n * n;
}

/**
 * Threat budget the director may spend on groups in wave `waveIndex` (0-based).
 * Multiply by the `waveBudgetMult` effect if any mutator sets it.
 */
export function waveBudget(waveIndex: number, waveCount: number, difficulty: Diff): number {
  return Math.round(baseWaveBudget(waveIndex) * waveRhythm(waveIndex, waveCount) * difficultyOf(difficulty).directorBudget);
}

/**
 * Hull (and shield) multiplier applied to every enemy spawned in wave `waveIndex`, on top of the
 * difficulty multiplier. Keeps early unit kinds relevant late and lets budgets stay within the
 * ~300-enemy performance budget. Bounty is NOT scaled — income per hull point tightens over time.
 */
export function waveHpScale(waveIndex: number): number {
  const t = Math.max(0, waveIndex) / 19;
  return 1 + WAVE_CURVE.hpGrowth * t * t;
}

/**
 * Wave index mapped onto the 20-wave tier scale. Missions shorter than 20 waves compress the
 * roster (their last wave is tier 19); 20+ waves and endless use the index as is.
 */
export function tierForWave(waveIndex: number, waveCount: number): number {
  if (isEndless(waveCount) || waveCount >= 20 || waveCount <= 1) return Math.max(0, waveIndex);
  return (Math.max(0, waveIndex) * 19) / (waveCount - 1);
}

/** Enemy kinds whose tier has been reached at this wave (optionally intersected with an allow-list). */
export function availableEnemies(waveIndex: number, waveCount: number, allowed?: readonly EnemyKind[]): EnemyKind[] {
  const tier = tierForWave(waveIndex, waveCount) + 1e-6;
  return ENEMY_KINDS.filter((k) => ENEMIES[k].tier <= tier && (!allowed || allowed.includes(k)));
}

export const STRATAGEM_CURVE = {
  /** No stratagems before this wave index. */
  firstWave: 2,
  base: 4,
  perWave: 1.5,
  /** budget × (cunningBase + difficulty.cunning). */
  cunningBase: 0.5,
  finaleMult: 1.25,
} as const;

/**
 * Stratagem budget for wave `waveIndex` (costs are in stratagems.ts; cheapest is 6).
 * Multiply by the `stratagemBudgetMult` effect if set.
 */
export function stratagemBudget(waveIndex: number, waveCount: number, difficulty: Diff): number {
  if (waveIndex < STRATAGEM_CURVE.firstWave) return 0;
  const finale = !isEndless(waveCount) && waveIndex >= waveCount - 1 ? STRATAGEM_CURVE.finaleMult : 1;
  const raw = (STRATAGEM_CURVE.base + STRATAGEM_CURVE.perWave * waveIndex) * (STRATAGEM_CURVE.cunningBase + difficultyOf(difficulty).cunning);
  return Math.round(raw * finale);
}

/** Elite units (SpawnGroup.elite). Multipliers on the base EnemyDef. */
export const ELITE = {
  hpMult: 2.5,
  shieldMult: 1.5,
  armorAdd: 1,
  speedMult: 1,
  bountyMult: 2.25,
  /** Director pays this multiple of the unit's threat. */
  threatMult: 2.25,
  /** Visual scale. */
  scale: 1.2,
  /** First wave index at which elites may appear. Bosses are never elite. */
  firstWave: 5,
} as const;

/**
 * Chance that a non-boss group is elite when a heuristic/scripted director rolls for it.
 * Add the `eliteChanceAdd` effect, then clamp to [0, 0.6].
 */
export function eliteChance(waveIndex: number, difficulty: Diff): number {
  if (waveIndex < ELITE.firstWave) return 0;
  const raw = (waveIndex - ELITE.firstWave + 1) * 0.012 * (0.5 + difficultyOf(difficulty).cunning);
  return Math.min(0.25, raw);
}

/** Threat the director pays for one unit. */
export function unitThreat(kind: EnemyKind, elite = false): number {
  return ENEMIES[kind].threat * (elite ? ELITE.threatMult : 1);
}

// ───────────────────────────────────────────────────────────── score / medals / insight

export const SCORE = {
  perThreatKilled: 10,
  perWaveCleared: 200,
  perFlawlessWave: 100,
  perCoreKept: 1500,
  victory: 3000,
  /** Per second of countdown skipped by calling waves early. */
  perEarlySecond: 4,
} as const;

export interface ScoreInput {
  /** Sum of threat (unitThreat) of everything killed. */
  threatKilled: number;
  wavesCleared: number;
  flawlessWaves: number;
  coresKept: number;
  victory: boolean;
  /** Total countdown seconds skipped. */
  earlySeconds: number;
  difficulty: Diff;
  /** Product of active mutators' scoreMult (mutatorScoreMult()). */
  mutatorMult?: number;
}

/**
 * score = (10·threatKilled + 200·wavesCleared + 100·flawlessWaves + 4·earlySeconds
 *          + [victory] (3000 + 1500·coresKept)) × difficultyMult × mutatorMult
 */
export function computeScore(input: ScoreInput): number {
  const d = difficultyOf(input.difficulty);
  let base =
    SCORE.perThreatKilled * input.threatKilled +
    SCORE.perWaveCleared * input.wavesCleared +
    SCORE.perFlawlessWave * input.flawlessWaves +
    SCORE.perEarlySecond * input.earlySeconds;
  if (input.victory) base += SCORE.victory + SCORE.perCoreKept * input.coresKept;
  return Math.max(0, Math.round(base * DIFFICULTY_SCORE_MULT[d.id] * (input.mutatorMult ?? 1)));
}

/** Fraction of cores kept needed for each medal (victory required for any medal). */
export const MEDAL_THRESHOLDS = { gold: 1, silver: 0.6, bronze: 0 } as const;

/** gold = every core kept; silver = at least 60%; bronze = any victory; none = defeat. */
export function medalFor(victory: boolean, coresKept: number, coresTotal: number): Medal {
  if (!victory || coresKept <= 0 || coresTotal <= 0) return 'none';
  const kept = coresKept / coresTotal;
  if (kept >= MEDAL_THRESHOLDS.gold) return 'gold';
  // With a single core, keeping it is gold (handled above); silver needs ≥ 60% and at least 2 cores total.
  if (kept >= MEDAL_THRESHOLDS.silver) return 'silver';
  return 'bronze';
}

export const INSIGHT = {
  medal: { none: 0, bronze: 0.5, silver: 0.75, gold: 1 } as Record<Medal, number>,
  difficulty: { recruit: 0.75, warden: 1, veteran: 1.5, nightmare: 2 } as Record<DifficultyId, number>,
  /** Replaying a mission/difficulty already won pays this fraction. */
  repeatFactor: 0.25,
  /** Skirmish: Insight per wave cleared before medal/difficulty factors. */
  skirmishPerWave: 0.2,
  /** Mutator score multiplier is clamped to this range before applying. */
  mutatorClamp: [0.75, 2] as readonly [number, number],
} as const;

/** Recommended MissionDef.insightReward for campaign mission `index` (0-based): 4, 4, 4, 5, 5, 5, 6 … */
export function missionInsightBase(missionIndex: number): number {
  return 4 + Math.floor(Math.max(0, missionIndex) / 3);
}

export interface InsightInput {
  /** MissionDef.insightReward, or skirmishInsightBase(). */
  base: number;
  medal: Medal;
  difficulty: Diff;
  /** False when this mission+difficulty was already won before. */
  firstClear: boolean;
  mutatorMult?: number;
}

/** Insight paid at the debrief. A defeat pays nothing; any victory pays at least 1. */
export function insightReward(input: InsightInput): number {
  const medal = INSIGHT.medal[input.medal];
  if (medal <= 0) return 0;
  const d = difficultyOf(input.difficulty);
  const mut = Math.min(INSIGHT.mutatorClamp[1], Math.max(INSIGHT.mutatorClamp[0], input.mutatorMult ?? 1));
  const raw = input.base * medal * INSIGHT.difficulty[d.id] * (input.firstClear ? 1 : INSIGHT.repeatFactor) * mut;
  return Math.max(1, Math.round(raw));
}

/** Insight base for a skirmish of `wavesCleared` waves (feed into insightReward with firstClear = true). */
export function skirmishInsightBase(wavesCleared: number): number {
  return Math.max(1, Math.round(wavesCleared * INSIGHT.skirmishPerWave));
}

// ───────────────────────────────────────────────────────────── paper balance model

/**
 * Assumptions of the on-paper balance check (documented in README.md):
 *  - a threat point is `hpPerThreat` effective hull;
 *  - one flux invested in towers removes `killHpPerFluxPerWave` hull per wave
 *    (≈ 0.22 blended DPS/flux × ~52 s; re-anchored so that Warden stays below 1, see tools/balance);
 *  - the player keeps `investRatio` of lifetime income in towers and banks the rest;
 *  - calls half of the waves early with `interWave` seconds left; waves last `waveSeconds`.
 */
export const PAPER = {
  hpPerThreat: 22,
  killHpPerFluxPerWave: 11.5,
  investRatio: 0.9,
  earlyCallUse: 0.5,
  interWave: 25,
  waveSeconds: 60,
} as const;

export interface PaperRow {
  wave: number;
  budget: number;
  hpScale: number;
  /** Total effective hull the wave fields. */
  totalHp: number;
  /** Lifetime flux earned before this wave starts (start flux included). */
  wealth: number;
  /** Hull the paper player can remove this wave. */
  capacity: number;
  /** totalHp / capacity — below 1 the paper player holds; above 1 it needs mazing, synergy and abilities. */
  pressure: number;
}

/** Wave-by-wave paper model of a mission at a difficulty. */
export function paperModel(difficulty: Diff, waveCount = 20, missionStartFlux = BASE_START_FLUX): PaperRow[] {
  const d = difficultyOf(difficulty);
  const rows: PaperRow[] = [];
  let wealth = startFlux(missionStartFlux, d);
  const ticksPerWave = (PAPER.waveSeconds + PAPER.interWave * (1 - PAPER.earlyCallUse)) / INTEREST.tick;
  for (let wave = 0; wave < waveCount; wave++) {
    const budget = waveBudget(wave, waveCount, d);
    const hpScale = waveHpScale(wave);
    const totalHp = budget * PAPER.hpPerThreat * hpScale * d.enemyHp * Math.pow(d.enemySpeed, 0.7);
    const capacity = wealth * PAPER.investRatio * PAPER.killHpPerFluxPerWave;
    rows.push({ wave, budget, hpScale, totalHp, wealth, capacity, pressure: totalHp / capacity });
    const banked = wealth * (1 - PAPER.investRatio);
    wealth +=
      budget * d.bounty +
      waveClearBonus(wave, d) +
      PAPER.earlyCallUse * earlyCallBonus(PAPER.interWave, wave + 1) +
      ticksPerWave * Math.min(banked, INTEREST.bankCap) * d.interest;
  }
  return rows;
}
