/** Directors built around a mission's authored waves. */
import type { DifficultyDef, DifficultyId, Director, EnemyKind, WaveContext, WavePlan } from '../core/types';
import { Rng } from '../core/util';
import { difficultyOf, unitThreat } from '../data';
import { analyzeDefense } from './analysis';
import { groupCost, planCost } from './budget';
import { fillBudget, isSupport } from './compose';
import {
  HeuristicDirector, actedOn, chooseTaunt, composeGroups, composeStratagems, cunningOf, describeIntent, explain, headliners, kindWeights,
} from './heuristic';
import { PLAN_LIMITS, isBoss } from './limits';
import { capFirstFlight, cleanText, clonePlan, legalizeGroups } from './sanitize';

const usable = (p: WavePlan | undefined): p is WavePlan => !!p && Array.isArray(p.groups) && p.groups.length > 0;

/**
 * Applies DifficultyDef.enemyCount to an authored plan (counts round up; bosses stay single).
 * Do this once, before putting the plan in WaveContext.scripted: directors return final plans and
 * nothing downstream should scale them again.
 */
export function scaleScriptedPlan(plan: WavePlan, difficulty: DifficultyId | DifficultyDef, extra = 1): WavePlan {
  const out = clonePlan(plan);
  const f = difficultyOf(difficulty).enemyCount * extra;
  for (const g of out.groups) if (!isBoss(g.kind)) g.count = Math.max(1, Math.ceil(g.count * f - 1e-9));
  return out;
}

/** Plays ctx.scripted exactly as authored; heuristic when there is no script for this wave. */
export class ScriptedDirector implements Director {
  readonly id = 'script';
  private readonly fallback = new HeuristicDirector();

  plan(ctx: WaveContext): WavePlan {
    if (!usable(ctx.scripted)) return this.fallback.plan(ctx);
    return { ...clonePlan(ctx.scripted), index: ctx.waveIndex };
  }
}

/**
 * Keeps the author's wave but re-spends a cunning-scaled share of its threat (12% on Recruit, 57%
 * on Nightmare) on counter-picks, for the same total. Bosses and authored stratagems are never touched.
 */
export class AdaptiveDirector implements Director {
  readonly id = 'adaptive';
  private readonly fallback = new HeuristicDirector();

  plan(ctx: WaveContext): WavePlan {
    if (!usable(ctx.scripted)) return this.fallback.plan(ctx);
    const script: WavePlan = { ...clonePlan(ctx.scripted), index: ctx.waveIndex };
    script.groups = capFirstFlight(script.groups, planCost(script).threat, ctx);
    const profile = analyzeDefense(ctx);
    if (!profile.insights.length) return script; // nothing learned yet: the author knows best

    const rng = new Rng(ctx.seed);
    const total = planCost(script).threat;
    const share = 0.6 * cunningOf(ctx);
    const weights = kindWeights(ctx, profile);
    const appeal = (k: EnemyKind): number => weights.get(k) ?? 0.5;

    // Take units from the groups this defence handles best, leaving at least one of each so the
    // author's cast still appears.
    const kept = script.groups.map((g) => ({ ...g }));
    let purse = 0;
    const order = kept.filter((g) => !isBoss(g.kind)).sort((a, b) => appeal(a.kind) - appeal(b.kind));
    for (const g of order) {
      const unit = unitThreat(g.kind, g.elite);
      const max = isSupport(g.kind) ? 0 : Math.ceil((g.count - 1) * 0.8);
      const n = Math.min(max, Math.floor((share * total - purse) / unit + 1e-9));
      if (n > 0) {
        g.count -= n;
        purse += n * unit;
      }
    }

    const counter = purse > 0 ? composeGroups(ctx, purse, profile, rng.fork(1), { boss: false }).groups : [];
    if (counter.length) {
      // Join the author's schedule instead of front-loading it.
      const last = Math.max(...kept.map((g) => g.delay));
      const offset = Math.min(8, last * 0.25);
      for (const g of counter) g.delay += offset;
    }
    const merged = [...kept, ...counter];
    // Return the rounding change so the total is the author's.
    fillBudget(merged, total, { groupCap: PLAN_LIMITS.maxGroupCount });
    const fits = kept.length + counter.length <= PLAN_LIMITS.maxGroups;
    const groups = purse > 0 && fits ? legalizeGroups(merged, total, ctx.waveIndex, [], ctx) : script.groups;

    const left = ctx.stratagemBudget - planCost(script).stratagem;
    const room = PLAN_LIMITS.maxStratagems - script.stratagems.length;
    const extra = left > 0 && room > 0
      ? composeStratagems(ctx, groups, left, profile, rng.fork(2)).filter((u) => !script.stratagems.some((s) => s.kind === u.kind)).slice(0, room)
      : [];
    if (groups === script.groups && !extra.length) return script;

    const body = { groups, stratagems: [...script.stratagems, ...extra].sort((a, b) => a.time - b.time) };
    // Only claim credit for what was added.
    const added = { groups: groups === script.groups ? [] : counter.filter((g) => groupCost(g) > 0), stratagems: extra };
    const learned = actedOn(profile, added).length > 0;
    const joined = headliners(added);
    return {
      index: ctx.waveIndex,
      ...body,
      source: 'heuristic',
      taunt: script.taunt ?? chooseTaunt(ctx, profile, body, rng.fork(3)),
      intent: cleanText(script.intent ? `${script.intent}${joined ? `, joined by ${joined}` : ''}` : describeIntent(body), PLAN_LIMITS.intentChars),
      reasoning: learned ? cleanText(explain(profile, added), PLAN_LIMITS.reasoningChars) : (script.reasoning ?? 'We keep to the score, with small changes.'),
    };
  }
}
