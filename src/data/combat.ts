/**
 * EMBER VIGIL — combat and core rule constants plus the canonical damage formula.
 * Pure, allocation-free when an `out` object is passed; safe to call from the sim's hot loop.
 */
import type { DamageType } from '../core/types';

export const COMBAT_RULES = {
  /** A kinetic/explosive hit always lands at least this fraction of its (resisted) damage through armor. */
  minArmorDamage: 0.15,
  /** Seconds without shield damage before a shield starts regenerating. */
  shieldRegenDelay: 3,
  /** Seconds a cloaked unit stays visible after leaving every reveal source. */
  recloakDelay: 2,
  /** Maximum total slow from any combination of sources (slows do not stack; this is the hard cap). */
  maxSlow: 0.7,
  /** An enemy carrying one or more cores moves at this fraction of its speed. */
  carrierSpeedMult: 0.9,
  /** A boss loses this much more of its speed for every core it carries. */
  bossCarrySlow: 0,
  /** 1: a boss that carries cores has no shield of its own (its phases still call reinforcements). 0: it keeps it. */
  bossCarryNoShield: 0,
} as const;

/** Damage types reduced by flat armor (discrete hits). */
export const ARMOR_TYPES: Readonly<Record<DamageType, boolean>> = {
  kinetic: true,
  explosive: true,
  thermal: false,
  energy: false,
  electric: false,
  seismic: false,
};

/** Multiplier of each damage type against the SHIELD pool. */
export const SHIELD_MULT: Readonly<Record<DamageType, number>> = {
  kinetic: 1,
  thermal: 1,
  energy: 0.5,
  explosive: 1,
  electric: 2,
  seismic: 1,
};

/** Ember core behaviour. */
export const CORE_RULES = {
  /** Seconds a dropped core hangs in place before drifting home. */
  hangTime: 1.5,
  /** Base speed (m/s) at which a loose core floats home along the path. */
  returnSpeed: 2.2,
  /** Distance (m) within which an enemy with free capacity grabs a loose core. */
  grabRadius: 2.5,
  /** Seconds an enemy spends at the Hearth taking a core. */
  hearthGrabTime: 0.6,
} as const;

export interface HitTarget {
  armor: number;
  /** Current shield pool. */
  shield: number;
  resist: Partial<Record<DamageType, number>>;
}

export interface HitMods {
  /** 0–1 fraction of armor ignored (Rail). */
  armorPierce?: number;
  /** Extra damage taken from the marked status (Beacon), e.g. 0.15. */
  markPct?: number;
}

export interface HitResult {
  /** Damage removed from hull hp. */
  hull: number;
  /** Damage removed from the shield pool. */
  shield: number;
}

/**
 * Resolve one hit (or one tick of continuous damage) against a target.
 *
 *  1. amount × (1 + mark).
 *  2. Shield first: the pool takes amount × SHIELD_MULT[type]; shields ignore armor and resist.
 *     If the pool breaks, the unspent fraction of the hit carries over to the hull.
 *  3. Hull: × resist[type], then flat armor for kinetic/explosive (armor × (1 − armorPierce)),
 *     never less than `minArmorDamage` of the resisted amount.
 *
 * Does not mutate the target; the caller subtracts `hull` and `shield`.
 */
export function resolveHit(amount: number, type: DamageType, target: HitTarget, mods?: HitMods, out?: HitResult): HitResult {
  const result = out ?? { hull: 0, shield: 0 };
  result.hull = 0;
  result.shield = 0;
  if (!(amount > 0)) return result;

  let remaining = amount * (1 + (mods?.markPct ?? 0));

  if (target.shield > 0) {
    const mult = SHIELD_MULT[type];
    const vsShield = remaining * mult;
    if (vsShield <= target.shield) {
      result.shield = vsShield;
      return result;
    }
    result.shield = target.shield;
    remaining -= target.shield / mult;
  }

  let hull = remaining * (target.resist[type] ?? 1);
  if (ARMOR_TYPES[type] && target.armor > 0) {
    const armor = target.armor * (1 - (mods?.armorPierce ?? 0));
    hull = Math.max(hull - armor, hull * COMBAT_RULES.minArmorDamage);
  }
  result.hull = hull;
  return result;
}
