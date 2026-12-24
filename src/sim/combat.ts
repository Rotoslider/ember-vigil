/** Damage resolution, statuses, kills, bounty and flux bookkeeping. */
import type { DamageType, TowerKind } from '../core/types';
import { ENEMIES, effectiveTowerDamageMult, killBounty, resolveHit, unitThreat } from '../data';
import type { HitMods, HitResult, HitTarget } from '../data';
import { dropCores } from './cores';
import type { Ctx } from './ctx';
import { emit, perfOf } from './ctx';
import { spawnChildren } from './enemies';
import { RULES } from './rules';
import type { EnemyState, FluxReason, JamSource, TowerState } from './types';

// local aliases: imported bindings are noticeably slower than locals in hot loops under some loaders
const DEFS = ENEMIES;

const hit: HitResult = { hull: 0, shield: 0 };
const tgt: HitTarget = { armor: 0, shield: 0, resist: {} };
const mods: HitMods = { armorPierce: 0, markPct: 0 };

/** Damage multiplier of a tower (global × per kind × per damage type effects). */
export function towerDamageMult(ctx: Ctx, kind: TowerKind): number {
  return effectiveTowerDamageMult(kind, ctx.fx);
}

export function addFlux(ctx: Ctx, delta: number, reason: FluxReason, x?: number, y?: number, z?: number): void {
  if (delta === 0) return;
  const s = ctx.state;
  s.flux += delta;
  if (delta > 0 && reason !== 'sell') s.stats.fluxEarned += delta;
  if (delta < 0) s.stats.fluxSpent -= delta;
  if (x === undefined) emit(ctx, { type: 'fluxChanged', flux: s.flux, delta, reason });
  else emit(ctx, { type: 'fluxChanged', flux: s.flux, delta, reason, x, y, z });
}

/**
 * Apply `amount` (final, multipliers already applied) of `type` to an enemy. `tower` is the
 * attacker for attribution (null = Warden ability). Returns hull + shield damage dealt.
 */
export function damageEnemy(
  ctx: Ctx, e: EnemyState, amount: number, type: DamageType, tower: TowerState | null, armorPierce = 0,
): number {
  if (e.dead || !(amount > 0)) return 0;
  tgt.armor = e.armor;
  tgt.shield = e.shield;
  tgt.resist = DEFS[e.kind].resist;
  mods.armorPierce = armorPierce;
  mods.markPct = e.marked;
  resolveHit(amount, type, tgt, mods, hit);
  const hull = hit.hull;
  const sh = hit.shield;
  if (sh > 0) {
    e.shield -= sh;
    e.shieldDelay = 0;
    if (e.shield <= 1e-6) {
      e.shield = 0;
      emit(ctx, { type: 'shieldBreak', id: e.id, x: e.x, y: e.y, z: e.z, cause: 'damage' });
    }
  }
  e.hp -= hull;
  const total = hull + sh;
  const stats = ctx.state.stats;
  stats.damageByType[type] += total;
  ctx.priv.cur.damageByType[type] += total;
  if (tower) {
    tower.damage += total;
    stats.byTower[tower.kind].damage += total;
  }
  e.hitAcc += hull;
  e.hitShieldAcc += sh;
  e.hitType = type;
  if (e.hp <= 0) {
    killEnemy(ctx, e, tower, type);
    return total;
  }
  bossPhases(ctx, e);
  return total;
}

function bossPhases(ctx: Ctx, e: EnemyState): void {
  const def = DEFS[e.kind];
  for (const a of def.abilities) {
    if (a.type !== 'bossPhases') continue;
    while (e.phase < a.phases && e.hp <= e.maxHp * (1 - (e.phase + 1) / (a.phases + 1))) {
      e.phase++;
      e.shield = e.maxShield;
      e.shieldDelay = 0;
      emit(ctx, { type: 'bossPhase', id: e.id, kind: e.kind, phase: e.phase, phases: a.phases, x: e.x, y: e.y, z: e.z });
      spawnChildren(ctx, e, a.summon, a.summonCount, 'summon');
    }
  }
}

export function killEnemy(ctx: Ctx, e: EnemyState, tower: TowerState | null, type: DamageType): void {
  if (e.dead) return;
  e.dead = true;
  e.hp = 0;
  const s = ctx.state;
  const def = DEFS[e.kind];
  const bounty = killBounty(e.kind, ctx.diff, { elite: e.elite, bountyMult: ctx.fx.bountyMult, beaconBountyPct: e.bountyPct });
  s.stats.kills++;
  s.stats.byEnemy[e.kind].killed++;
  s.stats.threatKilled += unitThreat(e.kind, e.elite);
  if (tower) {
    tower.kills++;
    s.stats.byTower[tower.kind].kills++;
    const cur = ctx.priv.cur;
    cur.killsByTower[tower.kind] = (cur.killsByTower[tower.kind] ?? 0) + 1;
  }
  resolveEnemyStats(ctx, e, true, false);
  const cell = ctx.grid.cellAt(e.x, e.z);
  if (cell >= 0) ctx.priv.cur.killCells[cell] = (ctx.priv.cur.killCells[cell] ?? 0) + 1;
  emit(ctx, {
    type: 'enemyDeath', id: e.id, kind: e.kind, x: e.x, y: e.y, z: e.z, heading: e.heading,
    towerId: tower ? tower.id : 0, towerKind: tower ? tower.kind : null, damageType: type, bounty,
    elite: e.elite, carrying: e.carrying, flying: e.flying,
  });
  addFlux(ctx, bounty, 'bounty', e.x, e.y, e.z);
  if (e.carrying > 0) dropCores(ctx, e);
  for (const a of def.abilities) {
    if (a.type === 'spawnOnDeath') spawnChildren(ctx, e, a.kind, a.count, 'brood');
  }
}

/** Fold a finished enemy (killed or escaped) into the per-wave performance stats. */
export function resolveEnemyStats(ctx: Ctx, e: EnemyState, killed: boolean, escapedWithCore: boolean): void {
  const cur = ctx.priv.cur;
  const p = perfOf(cur, e.kind);
  p.resolved++;
  cur.resolved++;
  p.progressSum += e.progress;
  if (killed) p.killed++;
  if (escapedWithCore) p.escapedWithCore++;
  const lane = (cur.lanes[e.entrance] ??= { sum: 0, n: 0 });
  lane.sum += e.progress;
  lane.n++;
}

/** Stun (Arc shock, Quake stagger). Bosses resist; a short immunity window prevents stun-locks. */
export function stunEnemy(e: EnemyState, seconds: number): void {
  if (e.dead || seconds <= 0 || e.stunImmune > 0) return;
  const t = DEFS[e.kind].size === 'boss' ? seconds * RULES.bossStunMult : seconds;
  if (t > e.shock) e.shock = t;
}

/** Burn DoT: never stacks; the strongest burn wins and an equal one refreshes. `dps` is final. */
export function burnEnemy(e: EnemyState, dps: number, time: number, towerId: number): void {
  if (e.dead || dps <= 0 || time <= 0) return;
  if (e.burn <= 0 || dps > e.burnDps) {
    e.burnDps = dps;
    e.burnTower = towerId;
    e.burn = time;
  } else if (dps === e.burnDps) {
    e.burnTower = towerId;
    if (time > e.burn) e.burn = time;
  }
}

/** Jam a tower. Overclocked towers shake it off. Returns true if it took. */
export function jamTower(ctx: Ctx, t: TowerState, duration: number, source: JamSource): boolean {
  if (duration <= 0 || t.overclocked) return false;
  if (duration > t.jamLeft) {
    t.jamLeft = duration;
    t.jamTotal = duration;
  }
  emit(ctx, { type: 'towerJammed', id: t.id, duration, source });
  return true;
}
