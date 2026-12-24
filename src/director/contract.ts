/**
 * The mission contract (MissionDef.directorMode): what a live director may do to an authored wave. The game's
 * planner, the LLM and tools/balance all come through here, so what the bots measure is what the player gets.
 */
import type { DifficultyId, Director, EnemyKind, MissionDef, StratagemKind, StratagemUse, WaveContext, WavePlan } from '../core/types';
import { Rng } from '../core/util';
import { STRATAGEMS, tierForWave } from '../data';
import { groupExists } from '../data/authored';
import { analyzeDefense } from './analysis';
import { kindWeights } from './heuristic';
import { PLAN_LIMITS, isBoss } from './limits';
import { addStratagems, authoredBase, respend, threatOf, withStratagems } from './respend';
import { cleanText } from './sanitize';
import { AdaptiveDirector, ScriptedDirector, hasScript } from './scripted';
import type { ValidationResult } from './validate';
import { enumOf, readGroups, readStratagems, unwrap } from './validate';
import { ENEMY_KINDS } from '../core/types';

/** The parts of a MissionDef that bind a director. */
export type MissionRules = Pick<MissionDef, 'directorMode'> & Partial<Pick<MissionDef, 'waves' | 'bannedStratagems'>>;

/** An authored wave under this share of the wave budget is a rest. */
export const REST_SHARE = 0.5;

/** Units a stratagem brings of its own accord in this wave. */
export function stratagemKinds(kind: StratagemKind, waveIndex: number, waveCount: number): EnemyKind[] {
  switch (kind) {
    case 'decoy_feint': return ['skitter'];
    case 'relay_runners': return ['dart'];
    case 'burrow_strike': return ['burrower'];
    case 'air_raid': return tierForWave(waveIndex, waveCount) >= STRATAGEMS.air_raid.params.mantaMinWave ? ['wisp', 'manta'] : ['wisp'];
    default: return [];
  }
}

/** Kinds the authored waves have brought up to and including `waveIndex`, at this difficulty. */
export function authoredRoster(waves: readonly WavePlan[], waveIndex: number, difficulty: DifficultyId): EnemyKind[] {
  const seen = new Set<EnemyKind>();
  waves.forEach((w, i) => {
    const at = w.index ?? i;
    if (at > waveIndex) return;
    for (const g of w.groups) if (groupExists(g, difficulty)) seen.add(g.kind);
    for (const s of w.stratagems ?? []) for (const k of stratagemKinds(s.kind, at, waves.length)) seen.add(k);
  });
  return ENEMY_KINDS.filter((k) => seen.has(k));
}

/** Authored at under half the wave budget: a breath the author wants the player to have. */
export const isRest = (ctx: WaveContext): boolean => hasScript(ctx) && threatOf(ctx.scripted.groups) < REST_SHARE * ctx.budget;

/**
 * The sim's report, narrowed to what the mission allows. `scripted` in it is already scaled (the sim did that).
 * - adaptive, and unbound without the LLM: the roster is what the author has introduced, the budget is the
 *   authored threat, and a rest gets no stratagem that brings units.
 * - unbound with the LLM: the wave budget, and only the bosses of the authored wave (no boss of its own in
 *   any wave). A rest stays a rest: its budget is the authored threat, and no stratagem brings units.
 * - always: no banned stratagems, and none at all on a locked wave.
 */
export function missionContext(ctx: WaveContext, rules: MissionRules, planner: 'baseline' | 'llm' = 'baseline'): WaveContext {
  const banned = rules.bannedStratagems ?? [];
  const out: WaveContext = { ...ctx, allowedStratagems: ctx.allowedStratagems.filter((k) => !banned.includes(k)) };
  if (!hasScript(ctx)) return out;
  if (ctx.scripted.lockStratagems) out.allowedStratagems = [];
  if (rules.directorMode === 'script') return out;
  if (rules.directorMode === 'unbound' && planner === 'llm') {
    const groups = ctx.scripted.groups.filter((g) => isBoss(g.kind));
    const stratagems = ctx.scripted.lockStratagems ? ctx.scripted.stratagems : [];
    out.scripted = groups.length || stratagems.length ? { ...ctx.scripted, groups, stratagems } : undefined;
    // Bosses are the author's in every wave, also in one that has none: the model never buys its own.
    out.allowedEnemies = ctx.allowedEnemies.filter((k) => !isBoss(k));
    if (isRest(ctx)) {
      // A breath the author wants the player to have: the model may rewrite it, not fill it.
      out.budget = Math.round(threatOf(ctx.scripted.groups));
      out.allowedStratagems = out.allowedStratagems.filter((k) => !stratagemKinds(k, ctx.waveIndex, ctx.waveCount).length);
    }
    return out;
  }
  const own = ctx.scripted.groups.map((g) => g.kind);
  const roster = authoredRoster(rules.waves ?? [], ctx.waveIndex, ctx.difficulty);
  out.roster = ENEMY_KINDS.filter((k) => roster.includes(k) || own.includes(k));
  out.allowedEnemies = [...out.roster];
  out.budget = Math.round(threatOf(ctx.scripted.groups));
  const rest = isRest(ctx);
  out.allowedStratagems = out.allowedStratagems.filter((k) => {
    const brings = stratagemKinds(k, ctx.waveIndex, ctx.waveCount);
    return !brings.length || (!rest && brings.every((b) => out.roster?.includes(b)));
  });
  return out;
}

const SCRIPT: Director = new ScriptedDirector();
const ADAPTIVE: Director = new AdaptiveDirector();

/** The wave of a mission without the LLM: `ctx` as the sim reports it. */
export function baselinePlan(ctx: WaveContext, rules: MissionRules): WavePlan {
  return (rules.directorMode === 'script' ? SCRIPT : ADAPTIVE).plan(missionContext(ctx, rules)) as WavePlan;
}

/**
 * The Paragons mutator on a wave the model composed itself: whole groups turn elite at their full count, as authored
 * groups do in the sim. The model has already weighed the elites of an ordinary battle, so only the added chance is rolled.
 */
export function rollAddedElites(plan: WavePlan, ctx: Pick<WaveContext, 'seed' | 'eliteChanceAdd'>): WavePlan {
  const p = ctx.eliteChanceAdd ?? 0;
  if (p <= 0) return plan;
  const rng = new Rng(ctx.seed).fork(5);
  return { ...plan, groups: plan.groups.map((g) => (rng.chance(p) && !isBoss(g.kind) ? { ...g, elite: true } : g)) };
}

/**
 * An LLM reply that adapts an authored wave → a legal plan. The reply's groups are counter-picks (count or
 * anything readGroups() takes), `thin` names authored kinds to give way first, `stratagems` are additions.
 * Whatever it says, respend() decides what enters the wave. `ok` is false when nothing in it was usable; the
 * plan is then AdaptiveDirector's. `ctx` comes from missionContext() and must have `scripted`. Never throws.
 */
export function validateAdaptation(raw: unknown, ctx: WaveContext): ValidationResult {
  const issues: string[] = [];
  const give = (why: string): ValidationResult => ({ plan: ADAPTIVE.plan(ctx) as WavePlan, issues: [...issues, why].slice(0, 40), ok: false });
  const o = unwrap(raw);
  if (!o || !hasScript(ctx)) return give(o ? 'no authored wave to adapt' : 'reply is not a JSON object');
  const script = authoredBase(ctx);
  const weights = kindWeights(ctx, analyzeDefense(ctx));
  const named = (Array.isArray(o.thin) ? o.thin.slice(0, 20) : []).map((k) => enumOf(k, ENEMY_KINDS));
  const proposal = Array.isArray(o.groups) && o.groups.length ? readGroups(o.groups, ctx, issues) : [];
  const changed = proposal.length
    ? respend(ctx, script, (g) => (weights.get(g.kind) ?? 0.5) - (named.includes(g.kind) ? 1000 : 0), () => proposal, issues) : null;
  const groups = changed?.groups ?? script.groups;
  const uses: StratagemUse[] = readStratagems(o.stratagems, issues);
  const extra = addStratagems(ctx, script, uses, groups, issues);
  if (!changed && !extra.length) return give('nothing usable in the reply');
  const plan: WavePlan = { index: ctx.waveIndex, groups, stratagems: withStratagems(script, extra), source: 'llm' };
  const taunt = cleanText(o.taunt, PLAN_LIMITS.tauntChars);
  const intent = cleanText(o.intent, PLAN_LIMITS.intentChars);
  const reasoning = cleanText(o.reasoning, PLAN_LIMITS.reasoningChars);
  if (taunt) plan.taunt = taunt;
  if (intent) plan.intent = intent;
  if (reasoning) plan.reasoning = reasoning;
  return { plan, issues: issues.slice(0, 40), ok: true };
}
