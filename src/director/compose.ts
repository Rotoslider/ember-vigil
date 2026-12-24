/** Group-building helpers shared by the heuristic director and the script generator. */
import type { EnemyKind, SpawnGroup, WaveContext } from '../core/types';
import { ELITE, availableEnemies, unitThreat } from '../data';
import { groupCost } from './budget';
import { PLAN_LIMITS, defaultInterval, isBoss, minInterval, round2 } from './limits';

export const SUPPORTS: readonly EnemyKind[] = ['warder', 'mender', 'hexer'];
export const isSupport = (k: EnemyKind): boolean => SUPPORTS.includes(k);

/** Kinds a director may choose from in this wave: the authored roster when there is one, else by unlock tier. */
export const choosable = (ctx: Pick<WaveContext, 'waveIndex' | 'waveCount' | 'allowedEnemies' | 'roster'>): EnemyKind[] =>
  ctx.roster ? [...ctx.roster] : availableEnemies(ctx.waveIndex, ctx.waveCount, ctx.allowedEnemies ?? []);

/** A group whose spawns span at most `window` seconds (spacing never tighter than legal). */
export function makeGroup(kind: EnemyKind, count: number, delay: number, entrance: string, window = 14): SpawnGroup {
  const n = Math.max(1, Math.floor(count));
  const interval = n > 1 ? Math.max(minInterval(kind), Math.min(defaultInterval(kind), window / (n - 1))) : defaultInterval(kind);
  return { kind, count: n, interval: round2(interval), delay: round2(Math.max(0, delay)), entrance };
}

export function makeElite(g: SpawnGroup): SpawnGroup {
  const count = Math.max(1, Math.floor(g.count / ELITE.threatMult));
  return { ...makeGroup(g.kind, count, g.delay, g.entrance), elite: true };
}

/**
 * Spend what is left of `budget` by growing existing groups, in order of preference, then by
 * promoting them to elites. Bosses and supports are left alone.
 */
export function fillBudget(groups: SpawnGroup[], budget: number, opts: { groupCap?: number; elites?: boolean } = {}): void {
  const cap = Math.min(opts.groupCap ?? 28, PLAN_LIMITS.maxGroupCount);
  const pool = groups.filter((g) => !isBoss(g.kind) && !isSupport(g.kind));
  let left = budget - groups.reduce((s, g) => s + groupCost(g), 0);
  let units = groups.reduce((s, g) => s + g.count, 0);
  for (let grew = true; grew; ) {
    grew = false;
    for (const g of pool) {
      const c = unitThreat(g.kind, g.elite);
      if (c > left || g.count >= cap || units >= PLAN_LIMITS.maxEnemies) continue;
      g.count++;
      units++;
      left -= c;
      grew = true;
    }
  }
  if (!opts.elites) return;
  for (const g of pool) {
    const extra = (unitThreat(g.kind, true) - unitThreat(g.kind)) * g.count;
    if (!g.elite && extra <= left) {
      g.elite = true;
      left -= extra;
    }
  }
}

/** Shift a schedule so something spawns the moment the wave starts. */
export function startNow(groups: SpawnGroup[]): void {
  const t0 = Math.min(...groups.map((g) => g.delay));
  if (Number.isFinite(t0)) for (const g of groups) g.delay = round2(g.delay - t0);
}
