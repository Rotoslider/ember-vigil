/**
 * EMBER VIGIL — numbers derived from the tables: DPS, DPS per flux, time-to-kill, paper threat.
 * Used by the README tables, the consistency tests, UI tooltips and the advisor/director heuristics.
 * Nothing here is authoritative for the sim — it is the same arithmetic, idealised (target always
 * in range, never jammed, no overkill).
 */
import { SIM_DT } from '../core/types';
import type { EnemyDef, EnemyKind, TowerKind } from '../core/types';
import { COMBAT_RULES, resolveHit } from './combat';
import type { HitResult } from './combat';
import { ENEMIES } from './enemies';
import { SELL_REFUND } from '../core/types';
import type { ResolvedEffects } from './effects';
import { TOWERS, towerCanTarget, towerTotalCost } from './towers';

function p(kind: TowerKind, level: number, key: string): number {
  return TOWERS[kind].levels[level].params?.[key] ?? 0;
}

/**
 * Sustained single-target DPS of a tower mark (before resist/armor/shield).
 *   bullet / pierce / lob / pulse  damage ÷ fireInterval
 *   missile                        damage × salvo ÷ fireInterval
 *   cone                           damage + burnDps
 *   beam                           damage × (1 + rampMax) / 2   (mid-ramp; see towerPeakDps)
 *   chain                          damage ÷ chargeTime          (after stored charges are spent)
 *   drones                         drones × droneDps
 *   aura / support                 0
 */
export function towerDps(kind: TowerKind, level: number): number {
  const def = TOWERS[kind];
  const s = def.levels[level];
  switch (def.attack) {
    case 'bullet':
    case 'pierce':
    case 'lob':
    case 'pulse':
      return s.damage / s.fireInterval;
    case 'missile':
      return (s.damage * Math.max(1, p(kind, level, 'salvo'))) / s.fireInterval;
    case 'cone':
      return s.damage + p(kind, level, 'burnDps');
    case 'beam':
      return (s.damage * (1 + Math.max(1, p(kind, level, 'rampMax')))) / 2;
    case 'chain':
      return s.damage / Math.max(0.01, p(kind, level, 'chargeTime'));
    case 'drones':
      return p(kind, level, 'drones') * p(kind, level, 'droneDps');
    case 'aura':
    case 'support':
      return 0;
  }
}

/** Best-case single-target DPS: fully ramped beam, arc discharging stored charges; otherwise towerDps. */
export function towerPeakDps(kind: TowerKind, level: number): number {
  const def = TOWERS[kind];
  const s = def.levels[level];
  if (def.attack === 'beam') return s.damage * Math.max(1, p(kind, level, 'rampMax'));
  if (def.attack === 'chain') return s.damage / s.fireInterval;
  return towerDps(kind, level);
}

/**
 * Paper assumption of how many targets one attack is worth in a typical mid-game stream
 * (area and chain attacks). Used only for the "effective" DPS column.
 */
export function towerNominalTargets(kind: TowerKind, level: number): number {
  const def = TOWERS[kind];
  switch (def.attack) {
    case 'cone':
      return 2.5;
    case 'pulse':
      return 3.5;
    case 'lob':
      return 2.25; // ~3 in the blast with edge falloff
    case 'pierce':
      return Math.min(2, Math.max(1, p(kind, level, 'pierce')));
    case 'missile':
      return 1.15; // small splash; the salvo is already in towerDps
    case 'chain': {
      const falloff = p(kind, level, 'falloff');
      const hits = Math.min(3, 1 + p(kind, level, 'chains'));
      let sum = 0;
      for (let i = 0; i < hits; i++) sum += Math.pow(falloff, i);
      return sum;
    }
    default:
      return 1;
  }
}

/** towerDps × towerNominalTargets. */
export function towerEffectiveDps(kind: TowerKind, level: number): number {
  return towerDps(kind, level) * towerNominalTargets(kind, level);
}

/** Single-target DPS per flux of cumulative cost. */
export function towerDpsPerFlux(kind: TowerKind, level: number): number {
  return towerDps(kind, level) / towerTotalCost(kind, level);
}

/** Effective (multi-target) DPS per flux of cumulative cost. */
export function towerEffectiveDpsPerFlux(kind: TowerKind, level: number): number {
  return towerEffectiveDps(kind, level) / towerTotalCost(kind, level);
}

export interface TtkOptions {
  /** Hull/shield multiplier (difficulty × waveHpScale × elite …). Default 1. */
  hpMult?: number;
  /** Beacon mark on the target, e.g. 0.15. */
  markPct?: number;
  /** Give up after this many seconds (returns Infinity). Default 300. */
  maxTime?: number;
}

/**
 * Seconds for ONE tower of this mark to kill ONE enemy of this kind that stays in range
 * (burrowers are treated as surfaced). Infinity when the tower cannot target or cannot out-damage
 * the shield regeneration. Stepped at SIM_DT with the canonical resolveHit().
 */
export function timeToKill(tower: TowerKind, level: number, enemy: EnemyKind, opts: TtkOptions = {}): number {
  const def = TOWERS[tower];
  const s = def.levels[level];
  const e: EnemyDef = ENEMIES[enemy];
  const type = def.damageType;
  if (!type || def.attack === 'aura' || def.attack === 'support') return Infinity;
  if (!towerCanTarget(tower, level, e.flying)) return Infinity;

  const hpMult = opts.hpMult ?? 1;
  const maxTime = opts.maxTime ?? 300;
  const mods = { armorPierce: p(tower, level, 'armorPierce'), markPct: opts.markPct ?? 0 };
  const groundMult = !e.flying && !def.targets.ground ? p(tower, level, 'groundDamageMult') : 1;
  const maxShield = e.shield * hpMult;
  const target = { armor: e.armor, shield: maxShield, resist: e.resist };
  const hit: HitResult = { hull: 0, shield: 0 };
  let hp = e.hp * hpMult;
  let sinceShieldHit = 0;

  const apply = (amount: number): void => {
    resolveHit(amount * groundMult, type, target, mods, hit);
    if (hit.shield > 0) {
      target.shield -= hit.shield;
      sinceShieldHit = 0;
    }
    hp -= hit.hull;
  };

  const dt = SIM_DT;
  let cooldown = def.attack === 'missile' ? p(tower, level, 'lockTime') : 0;
  let charges = p(tower, level, 'maxCharges');
  const chargeTime = Math.max(0.01, p(tower, level, 'chargeTime'));
  const rampMax = Math.max(1, p(tower, level, 'rampMax'));
  const rampTime = Math.max(0.01, p(tower, level, 'rampTime'));

  for (let t = 0; t < maxTime; t += dt) {
    switch (def.attack) {
      case 'bullet':
      case 'pierce':
      case 'lob':
      case 'pulse':
        if (cooldown <= 0) {
          apply(s.damage);
          cooldown += s.fireInterval;
        }
        break;
      case 'missile':
        if (cooldown <= 0) {
          const salvo = Math.max(1, p(tower, level, 'salvo'));
          for (let i = 0; i < salvo; i++) apply(s.damage);
          cooldown += s.fireInterval;
        }
        break;
      case 'cone':
        apply((s.damage + p(tower, level, 'burnDps')) * dt);
        break;
      case 'beam':
        apply(s.damage * (1 + (rampMax - 1) * Math.min(1, t / rampTime)) * dt);
        break;
      case 'chain':
        charges = Math.min(p(tower, level, 'maxCharges'), charges + dt / chargeTime);
        if (cooldown <= 0 && charges >= 1) {
          apply(s.damage);
          charges -= 1;
          cooldown = s.fireInterval;
        }
        break;
      case 'drones':
        apply(p(tower, level, 'drones') * p(tower, level, 'droneDps') * dt);
        break;
    }
    if (hp <= 0) return t + dt;
    cooldown -= dt;
    sinceShieldHit += dt;
    if (maxShield > 0 && sinceShieldHit >= COMBAT_RULES.shieldRegenDelay) {
      target.shield = Math.min(maxShield, target.shield + e.shieldRegen * hpMult * dt);
    }
  }
  return Infinity;
}

/**
 * Paper threat of an enemy from its raw stats (see the formula in enemies.ts). Ability premiums
 * for auras/heals/jams are NOT included, so authored threat is expected to sit at or above this.
 */
export function enemyPaperThreat(kind: EnemyKind): number {
  const e = ENEMIES[kind];
  const ehp = e.hp * (1 + 0.04 * e.armor) + 1.5 * e.shield;
  let mobility = Math.pow(e.speed / 3.6, 0.7);
  if (e.locomotion === 'fly') mobility *= 1.35;
  if (e.locomotion === 'burrow') mobility *= 1.4;
  let extra = 0;
  for (const a of e.abilities) {
    if (a.type === 'cloak') mobility *= 1.25;
    if (a.type === 'spawnOnDeath') extra += a.count * ENEMIES[a.kind].threat;
    if (a.type === 'bossPhases') extra += a.phases * a.summonCount * ENEMIES[a.summon].threat;
  }
  const carry = 1 + 0.1 * Math.max(0, e.carry - 1);
  return (ehp * mobility * carry) / 22 + extra;
}

/**
 * Flux to build (level 0) or upgrade to `level` with every cost effect applied:
 * base × towerCostMult × towerCostMult_<kind> × (1 + towerCostPerTower × towersStanding), rounded.
 */
export function effectiveTowerCost(kind: TowerKind, level: number, effects: ResolvedEffects, towersStanding = 0): number {
  const base = TOWERS[kind].levels[level].cost;
  const mult = effects.towerCostMult * effects.towerCostMultByKind[kind] * (1 + effects.towerCostPerTower * Math.max(0, towersStanding));
  return Math.max(1, Math.round(base * mult));
}

/** Damage multiplier for a tower kind: towerDamageMult × towerDamageMult_<kind> × damageMult_<its type>. */
export function effectiveTowerDamageMult(kind: TowerKind, effects: ResolvedEffects): number {
  const type = TOWERS[kind].damageType;
  return effects.towerDamageMult * effects.towerDamageMultByKind[kind] * (type ? effects.damageMultByType[type] : 1);
}

/**
 * Flux refunded for selling: `spent` (what was actually paid for this tower, upgrades included)
 * × clamp(SELL_REFUND + sellRefundAdd, 0, 1); 0 when `noSell` is active.
 */
export function sellValue(spent: number, effects: ResolvedEffects): number {
  if (effects.noSell) return 0;
  const refund = Math.min(1, Math.max(0, SELL_REFUND + effects.sellRefundAdd));
  return Math.floor(Math.max(0, spent) * refund);
}
