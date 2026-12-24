/**
 * EMBER VIGIL — the vocabulary of declarative effect keys used by mutators (MutatorDef.effects) and
 * tech perks (TechDef.effects).
 *
 * Deliberately small: the sim can implement every key with one line each, and data.test.ts asserts
 * every key below is used by at least one mutator or perk.
 *
 * Combining several sources (all active mutators + all owned perks) — see resolveEffects():
 *   'mul'   values multiply                     (identity 1)
 *   'add'   values add                          (identity 0)
 *   'set'   the smallest non-zero value wins    (identity 0 = "not set")
 *   'flag'  on if any source sets it non-zero   (identity 0)
 *
 * Besides the scalar keys there are three key FAMILIES with a suffix:
 *   damageMult_<DamageType>      e.g. damageMult_kinetic
 *   towerDamageMult_<TowerKind>  e.g. towerDamageMult_sentry
 *   towerCostMult_<TowerKind>    e.g. towerCostMult_dronebay
 */
import { DAMAGE_TYPES, TOWER_KINDS } from '../core/types';
import type { DamageType, TowerKind } from '../core/types';

export type EffectCombine = 'mul' | 'add' | 'set' | 'flag';
export type EffectScope = 'tower' | 'enemy' | 'economy' | 'core' | 'ability' | 'director' | 'world';

export interface EffectKeyDef {
  description: string;
  combine: EffectCombine;
  scope: EffectScope;
}

export const EFFECT_KEYS = {
  // ── towers
  towerDamageMult: { combine: 'mul', scope: 'tower', description: 'Multiplies all tower and drone damage (not Warden abilities).' },
  towerRangeMult: { combine: 'mul', scope: 'tower', description: 'Multiplies tower range (auras and drone leash included).' },
  towerFireRateMult: { combine: 'mul', scope: 'tower', description: 'Multiplies fire rate (divide fireInterval; continuous attacks multiply damage instead).' },
  towerCostMult: { combine: 'mul', scope: 'tower', description: 'Multiplies build and upgrade cost of every tower.' },
  towerCostPerTower: { combine: 'add', scope: 'tower', description: 'Each tower already standing adds this fraction to build/upgrade costs (0.05 = +5% per tower).' },
  towerLimit: { combine: 'set', scope: 'tower', description: 'Maximum number of towers the Warden may have at once (0 = unlimited).' },
  buildTimeMult: { combine: 'mul', scope: 'tower', description: 'Multiplies build and upgrade time.' },
  sellRefundAdd: { combine: 'add', scope: 'tower', description: 'Added to SELL_REFUND (clamped to 0–1).' },
  noSell: { combine: 'flag', scope: 'tower', description: 'Towers cannot be sold.' },
  // ── enemies
  enemyHpMult: { combine: 'mul', scope: 'enemy', description: 'Multiplies enemy hull hp.' },
  enemySpeedMult: { combine: 'mul', scope: 'enemy', description: 'Multiplies enemy move speed.' },
  enemyArmorAdd: { combine: 'add', scope: 'enemy', description: 'Flat armor added to every enemy.' },
  enemyShieldMult: { combine: 'mul', scope: 'enemy', description: 'Multiplies enemy shield pools (native, aura-granted and stratagem-granted).' },
  enemyRegenPct: { combine: 'add', scope: 'enemy', description: 'Every enemy regenerates this fraction of max hull per second (0.015 = 1.5%/s).' },
  // ── director
  waveBudgetMult: { combine: 'mul', scope: 'director', description: 'Multiplies the threat budget of every wave (and scripted group counts).' },
  stratagemBudgetMult: { combine: 'mul', scope: 'director', description: 'Multiplies the stratagem budget of every wave.' },
  eliteChanceAdd: { combine: 'add', scope: 'director', description: 'Added to the per-group elite chance (see eliteChance()).' },
  interWaveTimeMult: { combine: 'mul', scope: 'director', description: 'Multiplies the countdown between waves.' },
  // ── economy
  bountyMult: { combine: 'mul', scope: 'economy', description: 'Multiplies kill bounty.' },
  interestMult: { combine: 'mul', scope: 'economy', description: 'Multiplies the interest rate.' },
  startFluxAdd: { combine: 'add', scope: 'economy', description: 'Flux added to the starting bank (after the difficulty multiplier).' },
  waveBonusMult: { combine: 'mul', scope: 'economy', description: 'Multiplies wave-clear and early-call bonuses.' },
  // ── cores
  coreCountSet: { combine: 'set', scope: 'core', description: 'Overrides the number of Ember cores (0 = use the map value).' },
  coreCountAdd: { combine: 'add', scope: 'core', description: 'Cores added to the map value (ignored when coreCountSet is active).' },
  coreReturnSpeedMult: { combine: 'mul', scope: 'core', description: 'Multiplies how fast loose cores float home.' },
  // ── abilities
  abilityCooldownMult: { combine: 'mul', scope: 'ability', description: 'Multiplies Warden ability cooldowns.' },
  abilityPowerMult: { combine: 'mul', scope: 'ability', description: 'Multiplies Warden ability damage and effect durations.' },
  // ── world
  fogOfWar: { combine: 'flag', scope: 'world', description: 'Enemies are hidden unless inside a tower\'s range (Beacons count); wave preview is withheld.' },
  night: { combine: 'flag', scope: 'world', description: 'Forces a night environment for the mission (render-side; pair with towerRangeMult for the gameplay cost).' },
} as const satisfies Record<string, EffectKeyDef>;

export type ScalarEffectKey = keyof typeof EFFECT_KEYS;

export const EFFECT_FAMILIES = {
  damageMult: { combine: 'mul', scope: 'tower', over: DAMAGE_TYPES, description: 'Multiplies all damage of one damage type (towers, drones and abilities).' },
  towerDamageMult: { combine: 'mul', scope: 'tower', over: TOWER_KINDS, description: 'Multiplies damage of one tower kind.' },
  towerCostMult: { combine: 'mul', scope: 'tower', over: TOWER_KINDS, description: 'Multiplies build and upgrade cost of one tower kind.' },
} as const;

export type EffectFamily = keyof typeof EFFECT_FAMILIES;

export type EffectKey =
  | ScalarEffectKey
  | `damageMult_${DamageType}`
  | `towerDamageMult_${TowerKind}`
  | `towerCostMult_${TowerKind}`;

/** A typed effects record; assignable to the contract's Record<string, number>. */
export type Effects = Partial<Record<EffectKey, number>>;

/** Author helper: type-checks keys at compile time and returns the contract shape. */
export function fx(effects: Effects): Record<string, number> {
  return { ...effects } as Record<string, number>;
}

export type ParsedEffectKey =
  | { family: null; key: ScalarEffectKey }
  | { family: 'damageMult'; suffix: DamageType }
  | { family: 'towerDamageMult' | 'towerCostMult'; suffix: TowerKind };

/** Parse a key string; null when it is not part of the vocabulary. */
export function parseEffectKey(key: string): ParsedEffectKey | null {
  const cut = key.indexOf('_');
  if (cut > 0) {
    const family = key.slice(0, cut);
    const suffix = key.slice(cut + 1);
    if (family === 'damageMult') {
      return (DAMAGE_TYPES as readonly string[]).includes(suffix) ? { family, suffix: suffix as DamageType } : null;
    }
    if (family === 'towerDamageMult' || family === 'towerCostMult') {
      return (TOWER_KINDS as readonly string[]).includes(suffix) ? { family, suffix: suffix as TowerKind } : null;
    }
    return null;
  }
  return Object.prototype.hasOwnProperty.call(EFFECT_KEYS, key) ? { family: null, key: key as ScalarEffectKey } : null;
}

export function isEffectKey(key: string): key is EffectKey {
  return parseEffectKey(key) !== null;
}

/** Identity value of a combine mode. */
export function effectIdentity(combine: EffectCombine): number {
  return combine === 'mul' ? 1 : 0;
}

/** Every effect folded to one number per key, ready for the sim to read. */
export type ResolvedEffects = Record<ScalarEffectKey, number> & {
  /** damageMult_<type> family. */
  damageMultByType: Record<DamageType, number>;
  /** towerDamageMult_<kind> family (the scalar `towerDamageMult` is the all-towers multiplier). */
  towerDamageMultByKind: Record<TowerKind, number>;
  /** towerCostMult_<kind> family (the scalar `towerCostMult` is the all-towers multiplier). */
  towerCostMultByKind: Record<TowerKind, number>;
  /** Keys that were not in the vocabulary (ignored; surfaced for validation/logging). */
  unknown: string[];
};

function combine(mode: EffectCombine, current: number, value: number): number {
  switch (mode) {
    case 'mul':
      return current * value;
    case 'add':
      return current + value;
    case 'set':
      return value > 0 && (current === 0 || value < current) ? value : current;
    case 'flag':
      return current !== 0 || value !== 0 ? 1 : 0;
  }
}

/**
 * Fold any number of effect records (active mutators, owned perks) into resolved totals.
 * Non-finite values and unknown keys are skipped (unknown keys are listed in `.unknown`).
 */
export function resolveEffects(sources: ReadonlyArray<Readonly<Record<string, number>>>): ResolvedEffects {
  const scalars = {} as Record<ScalarEffectKey, number>;
  for (const key of Object.keys(EFFECT_KEYS) as ScalarEffectKey[]) {
    scalars[key] = effectIdentity(EFFECT_KEYS[key].combine);
  }
  const damageMultByType = {} as Record<DamageType, number>;
  for (const t of DAMAGE_TYPES) damageMultByType[t] = 1;
  const towerDamageMultByKind = {} as Record<TowerKind, number>;
  const towerCostMultByKind = {} as Record<TowerKind, number>;
  for (const k of TOWER_KINDS) {
    towerDamageMultByKind[k] = 1;
    towerCostMultByKind[k] = 1;
  }
  const out: ResolvedEffects = { ...scalars, damageMultByType, towerDamageMultByKind, towerCostMultByKind, unknown: [] };

  for (const source of sources) {
    for (const key of Object.keys(source)) {
      const value = source[key];
      const parsed = parseEffectKey(key);
      if (!parsed || !Number.isFinite(value)) {
        if (!out.unknown.includes(key)) out.unknown.push(key);
        continue;
      }
      if (parsed.family === null) {
        out[parsed.key] = combine(EFFECT_KEYS[parsed.key].combine, out[parsed.key], value);
      } else if (parsed.family === 'damageMult') {
        out.damageMultByType[parsed.suffix] *= value;
      } else if (parsed.family === 'towerDamageMult') {
        out.towerDamageMultByKind[parsed.suffix] *= value;
      } else {
        out.towerCostMultByKind[parsed.suffix] *= value;
      }
    }
  }
  return out;
}

/** Effects with nothing active. */
export const NO_EFFECTS: Readonly<ResolvedEffects> = resolveEffects([]);
