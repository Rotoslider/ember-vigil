/**
 * The one way any director changes an authored wave: thin the author's groups, spend what that frees on
 * counter-picks, and give the change back, so the total threat stays the author's. AdaptiveDirector and the
 * LLM (validateAdaptation) both go through here, so both obey the same limits, whatever they propose.
 */
import type { SpawnGroup, StratagemUse, WaveContext, WavePlan } from '../core/types';
import { DIFFICULTY, unitThreat } from '../data';
import { groupCost, planCost } from './budget';
import { choosable, fillBudget, isSupport } from './compose';
import { PLAN_LIMITS, groupEnd, isBoss, isFlyer, maxWaveDuration, minInterval, round2 } from './limits';
import { capFirstFlight, clonePlan, legalizeGroups, legalizeStratagems } from './sanitize';

/** A changed wave costs the authored threat, give or take this much. */
export const THREAT_WINDOW = 0.1;

const cunning = (ctx: Pick<WaveContext, 'difficulty'>): number => DIFFICULTY[ctx.difficulty]?.cunning ?? 0.5;
export const threatOf = (groups: readonly SpawnGroup[]): number => groups.reduce((s, g) => s + groupCost(g), 0);
const fighting = (groups: readonly SpawnGroup[]): number => threatOf(groups.filter((g) => !isBoss(g.kind)));

const unitsIn = (groups: readonly SpawnGroup[]): number => groups.reduce((s, g) => s + g.count, 0);

/** Share of the authored threat (bosses not counted) a director may re-spend: 12 / 30 / 45 / 57% by difficulty. */
export const respendShare = (ctx: Pick<WaveContext, 'difficulty'>): number => 0.6 * cunning(ctx);

/** Stratagems a director may add to an authored wave: 1 / 2 / 3 / 4 by difficulty. */
export const maxAddedStratagems = (ctx: Pick<WaveContext, 'difficulty'>): number =>
  Math.min(PLAN_LIMITS.maxStratagems, 1 + Math.floor(cunning(ctx) * 3.2));

/** ctx.scripted, ready to be changed: a copy with the right index and the first-flight cap applied. */
export function authoredBase(ctx: WaveContext & { scripted: WavePlan }): WavePlan {
  const script: WavePlan = { ...clonePlan(ctx.scripted), index: ctx.waveIndex };
  script.groups = capFirstFlight(script.groups, threatOf(script.groups), ctx);
  return script;
}

/** Units a group may give up: a fifth of it stays, never less than one, and supports stay whole. */
const spare = (g: SpawnGroup): number => (isBoss(g.kind) || isSupport(g.kind) ? 0 : Math.ceil((g.count - 1) * 0.8));

/** Threat that can be freed in this wave: the share, or less when the groups are too small to give it. */
export function respendPurse(ctx: Pick<WaveContext, 'difficulty'>, groups: readonly SpawnGroup[]): number {
  const free = groups.reduce((s, g) => s + spare(g) * unitThreat(g.kind, g.elite), 0);
  return Math.min(free, respendShare(ctx) * fighting(groups));
}

export interface Respent {
  /** The whole wave, in spawn order. */
  groups: SpawnGroup[];
  /** The added part of it, after repair. */
  counter: SpawnGroup[];
}

/**
 * `thinFirst` ranks the authored groups (lowest gives way first); `propose` returns counter-picks for a purse.
 * Proposals may be anything: bosses, kinds outside the roster, wrong gates and overspending are removed here.
 * Null when nothing usable is left or the result would leave the threat window: play the script.
 */
export function respend(
  ctx: WaveContext, script: Pick<WavePlan, 'groups'>, thinFirst: (g: SpawnGroup) => number, propose: (purse: number) => readonly SpawnGroup[],
  issues: string[] = [],
): Respent | null {
  const total = threatOf(script.groups);
  const kept = script.groups.map((g) => ({ ...g }));
  const limit = respendPurse(ctx, kept);
  let purse = 0;
  for (const g of [...kept].sort((a, b) => thinFirst(a) - thinFirst(b))) {
    const unit = unitThreat(g.kind, g.elite);
    const n = Math.min(spare(g), Math.floor((limit - purse) / unit + 1e-9));
    if (n > 0) {
      g.count -= n;
      purse += n * unit;
    }
  }
  if (purse <= 0) return null;

  const roster = choosable(ctx);
  const portals = ctx.entrances.map((e) => e.id);
  const legal = propose(purse).filter((g) => {
    const why = isBoss(g.kind) ? 'bosses belong to the author'
      : !roster.includes(g.kind) ? 'not introduced yet'
        : !(isFlyer(g.kind) ? ctx.airLanes : portals).includes(g.entrance) ? `no entrance ${g.entrance}` : '';
    if (why) issues.push(`${g.kind} dropped: ${why}`);
    return !why;
  });
  const counter = legalizeGroups(legal, purse, ctx.waveIndex, issues)
    .sort((a, b) => groupCost(b) - groupCost(a)).slice(0, Math.max(0, PLAN_LIMITS.maxGroups - kept.length));
  if (!counter.length) return null;

  // Join the author's schedule instead of front-loading it, and do not outlast it.
  const seconds = Math.max(maxWaveDuration(ctx.waveIndex), ...script.groups.map(groupEnd));
  const offset = Math.min(8, Math.max(...kept.map((g) => g.delay)) * 0.25);
  for (const g of counter) g.delay = round2(g.delay + offset);
  // Too many bodies for one wave: the counter-picks give way, not the author.
  const cap = Math.max(PLAN_LIMITS.maxEnemies, unitsIn(script.groups));
  const fit = (): void => {
    for (let over = unitsIn(kept) + unitsIn(counter) - cap; over > 0; over--) {
      const big = counter.reduce((a, b) => (b.count > a.count ? b : a));
      if (big.count > 1) big.count--;
    }
  };
  fit();
  // Change goes to the counter-picks, what they cannot use back to the author's groups, never beyond their own size.
  fillBudget(counter, purse, { groupCap: PLAN_LIMITS.maxGroupCount });
  fit();
  let left = purse - threatOf(counter);
  for (let grew = true; grew; ) {
    grew = false;
    kept.forEach((g, i) => {
      const unit = unitThreat(g.kind, g.elite);
      if (unit > left || g.count >= script.groups[i].count || unitsIn(kept) + unitsIn(counter) >= cap) return;
      g.count++;
      left -= unit;
      grew = true;
    });
  }
  const groups = capFirstFlight([...kept, ...counter], total, ctx, issues);

  for (const g of groups) {
    if (groupEnd(g) <= seconds) continue;
    if (g.count > 1) g.interval = Math.min(g.interval, Math.max(minInterval(g.kind), Math.floor((100 * seconds) / (g.count - 1)) / 100));
    g.delay = round2(Math.max(0, seconds - (g.count - 1) * g.interval));
  }
  const spent = threatOf(groups);
  if (Math.abs(spent - total) > THREAT_WINDOW * total) {
    issues.push(`threat ${Math.round(spent)} against ${Math.round(total)} as authored: script kept`);
    return null;
  }
  // capFirstFlight() returns copies: tell added groups by their place in the schedule.
  const key = (g: SpawnGroup): string => `${g.kind}|${g.entrance}|${g.delay}|${g.elite === true}`;
  const own = new Set(kept.map(key));
  return { groups: groups.sort((a, b) => a.delay - b.delay), counter: groups.filter((g) => !own.has(key(g))) };
}

/** Legal additions to the authored stratagems: none on a locked wave, no kind twice, within what the budget leaves. */
export function addStratagems(
  ctx: WaveContext, script: WavePlan, uses: readonly StratagemUse[], groups: readonly SpawnGroup[], issues: string[] = [],
): StratagemUse[] {
  if (script.lockStratagems) {
    if (uses.length) issues.push('stratagems of this wave are locked: additions dropped');
    return [];
  }
  const left = ctx.stratagemBudget - planCost(script).stratagem;
  const room = Math.min(maxAddedStratagems(ctx), PLAN_LIMITS.maxStratagems - script.stratagems.length);
  if (left <= 0 || room <= 0 || !uses.length) return [];
  const fresh = uses.filter((u) => !script.stratagems.some((s) => s.kind === u.kind));
  return legalizeStratagems(fresh, groups, { ...ctx, stratagemBudget: left }, issues).slice(0, room);
}

/** Authored stratagems first in the list, all in time order. */
export const withStratagems = (script: WavePlan, extra: readonly StratagemUse[]): StratagemUse[] =>
  [...script.stratagems, ...extra].sort((a, b) => a.time - b.time);
