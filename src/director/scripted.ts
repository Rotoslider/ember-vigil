/** Directors built around a mission's authored waves. */
import type { DifficultyDef, DifficultyId, Director, EnemyKind, WaveContext, WavePlan } from '../core/types';
import { Rng } from '../core/util';
import { authoredWave } from '../data/authored';
import { analyzeDefense } from './analysis';
import { planCost } from './budget';
import {
  HeuristicDirector, actedOn, chooseTaunt, composeGroups, composeStratagems, describeIntent, explain, headliners, kindWeights,
} from './heuristic';
import { PLAN_LIMITS } from './limits';
import { addStratagems, authoredBase, respend, withStratagems } from './respend';
import { cleanText, clonePlan } from './sanitize';

export const hasScript = (ctx: WaveContext): ctx is WaveContext & { scripted: WavePlan } =>
  !!ctx.scripted && Array.isArray(ctx.scripted.groups) && ctx.scripted.groups.length > 0;

/**
 * An authored plan as it runs at a difficulty, without elite rolls: authoredWave() in src/data, the same function
 * the sim uses. Only for tools and tests that work without a sim: WaveContext.scripted is already scaled.
 */
export function scaleScriptedPlan(plan: WavePlan, difficulty: DifficultyId | DifficultyDef, extra = 1): WavePlan {
  return authoredWave(plan, { difficulty, countMult: extra });
}

/** Plays ctx.scripted exactly as authored; heuristic when there is no script for this wave. */
export class ScriptedDirector implements Director {
  readonly id = 'script';
  private readonly fallback = new HeuristicDirector();

  plan(ctx: WaveContext): WavePlan {
    if (!hasScript(ctx)) return this.fallback.plan(ctx);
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
    if (!hasScript(ctx)) return this.fallback.plan(ctx);
    const script = authoredBase(ctx);
    const profile = analyzeDefense(ctx);
    if (!profile.insights.length) return script; // nothing learned yet: the author knows best

    const rng = new Rng(ctx.seed);
    const weights = kindWeights(ctx, profile);
    // The groups this defence handles best give way first.
    const appeal = (k: EnemyKind): number => weights.get(k) ?? 0.5;
    const changed = respend(ctx, script, (g) => appeal(g.kind), (purse) => composeGroups(ctx, purse, profile, rng.fork(1), { boss: false }).groups);
    const groups = changed?.groups ?? script.groups;

    const left = ctx.stratagemBudget - planCost(script).stratagem;
    const extra = script.lockStratagems || left <= 0 ? [] : addStratagems(ctx, script, composeStratagems(ctx, groups, left, profile, rng.fork(2)), groups);
    if (!changed && !extra.length) return script;

    const body = { groups, stratagems: withStratagems(script, extra) };
    // Only claim credit for what was added.
    const added = { groups: changed?.counter ?? [], stratagems: extra };
    const learned = actedOn(profile, added).length > 0;
    const joined = headliners(added);
    return {
      index: ctx.waveIndex,
      ...body,
      source: 'heuristic',
      taunt: script.taunt ?? chooseTaunt(ctx, profile, body, rng.fork(3)),
      intent: cleanText(script.intent ? joined ? `${script.intent.replace(/[.\s]+$/, '')}, joined by ${joined}` : script.intent : describeIntent(body), PLAN_LIMITS.intentChars),
      reasoning: learned ? cleanText(explain(profile, added), PLAN_LIMITS.reasoningChars) : (script.reasoning ?? 'We keep to the score, with small changes.'),
    };
  }
}
