/**
 * The adaptive opponent that needs no LLM. Deterministic: the only randomness is Rng(ctx.seed).
 *
 * analyzeDefense() says what the Warden is bad at; this file turns that into a wave in three beats
 * (vanguard → main push → sting), and difficulty cunning decides how hard it leans on what it knows.
 */
import type { Director, EnemyKind, SpawnGroup, StratagemKind, StratagemUse, WaveContext, WavePlan } from '../core/types';
import { Rng, clamp, clamp01 } from '../core/util';
import { DIFFICULTY, ELITE, ENEMIES, STRATAGEMS, availableEnemies, eliteChance, isEndless, tierForWave, unitThreat } from '../data';
import { analyzeDefense, laneFraction, onLane, plural, travelTime } from './analysis';
import type { DefenseProfile, Insight } from './analysis';
import { groupCost } from './budget';
import { choosable, fillBudget, isSupport, makeElite, makeGroup, startNow } from './compose';
import { FIRST_FLIGHT_CAP, PLAN_LIMITS, isBoss, isFlyer, maxWaveDuration } from './limits';
import { cleanText, emergencyGroup, isFirstFlight, keyTower, legalizeGroups, legalizeStratagems, safeBudget, topKillZone, towerCluster, usableStratagems } from './sanitize';
import { pickTaunt } from './taunts';
import type { TauntKey } from './taunts';

/** How common a kind is before anything is known about the Warden. */
const BASE_WEIGHT: Record<EnemyKind, number> = {
  skitter: 1, thrall: 1.2, husk: 0.9, dart: 0.6, warder: 0.55, mender: 0.5, shade: 0.75, brood: 0.7,
  wisp: 0.65, manta: 0.6, crusher: 0.75, hexer: 0.45, burrower: 0.6, cantor: 0, seraph: 0,
};

export const cunningOf = (ctx: WaveContext): number => DIFFICULTY[ctx.difficulty]?.cunning ?? 0.5;

/** 0.64 on Recruit … 1.54 on Nightmare: how strongly insight bends the composition. */
const aggression = (cunning: number): number => 0.4 + 1.2 * cunning;

/** Selection weight of every kind that may appear in this wave (bosses excluded). */
export function kindWeights(ctx: WaveContext, profile: DefenseProfile): Map<EnemyKind, number> {
  const tier = tierForWave(ctx.waveIndex, ctx.waveCount);
  const aggr = aggression(cunningOf(ctx));
  const out = new Map<EnemyKind, number>();
  for (const k of choosable(ctx)) {
    if (isBoss(k) || !(isFlyer(k) ? ctx.airLanes.length : ctx.entrances.length)) continue;
    let score = 0.4 * profile.weakness[k];
    for (const i of profile.insights) score += 1.4 * i.strength * (i.kinds[k] ?? 0);
    const perf = ctx.enemyPerformance[k];
    if (perf && perf.sent > 0) score += 0.5 * (clamp01(perf.avgProgress) - 0.5);
    let w = BASE_WEIGHT[k] * Math.exp(clamp(aggr * score, -3.5, 3.5));
    if (ENEMIES[k].threat <= 6) w /= 1 + 0.05 * Math.max(0, tier - 8); // the small voices fade late
    if (tier - ENEMIES[k].tier < 2.5 && ENEMIES[k].tier > 0) w *= 1.25; // novelty
    out.set(k, w);
  }
  return out;
}

const argmax = (m: Map<EnemyKind, number>, ok: (k: EnemyKind) => boolean): EnemyKind | undefined => {
  let best: EnemyKind | undefined;
  for (const [k, w] of m) if (ok(k) && (best === undefined || w > (m.get(best) ?? 0))) best = k;
  return best;
};

function weighted<T>(rng: Rng, items: readonly (readonly [T, number])[]): T | undefined {
  const sum = items.reduce((s, [, w]) => s + w, 0);
  let r = rng.next() * sum;
  for (const [k, w] of items) if ((r -= w) < 0) return k;
  return items[items.length - 1]?.[0];
}

function pickLane(ctx: WaveContext, profile: DefenseProfile, rng: Rng, decisive: boolean): string {
  const aggr = aggression(cunningOf(ctx));
  // Side groups lean the same way but keep the other doors honest.
  const list = ctx.entrances.map((e) => [e.id, Math.pow(profile.laneAppeal[e.id] ?? 1, 0.45 * aggr)] as const);
  if (decisive) return list.reduce((a, b) => (b[1] > a[1] ? b : a))[0];
  return weighted(rng, list) ?? ctx.entrances[0].id;
}

export interface Composition {
  groups: SpawnGroup[];
  /** The kind the wave is built around. */
  lead?: EnemyKind;
  mainLane?: string;
}

/** Boss for this wave, if the mission allows one and the moment is right. */
function chooseBoss(ctx: WaveContext, budget: number, profile: DefenseProfile): EnemyKind | undefined {
  const finale = !isEndless(ctx.waveCount) && ctx.waveIndex >= ctx.waveCount - 1;
  if (!finale && (ctx.waveIndex + 1) % 10 !== 0) return undefined;
  const list = availableEnemies(ctx.waveIndex, ctx.waveCount, ctx.allowedEnemies).filter(
    (k) => isBoss(k) && unitThreat(k) <= 0.85 * budget && (isFlyer(k) ? ctx.airLanes.length : ctx.entrances.length) > 0,
  );
  const worth = (k: EnemyKind): number => profile.weakness[k] + (k === 'cantor' && finale ? 1 : 0);
  return list.length ? list.reduce((a, b) => (worth(b) > worth(a) ? b : a)) : undefined;
}

/** Compose groups worth at most `budget`. Also used by AdaptiveDirector for its share of a wave. */
export function composeGroups(
  ctx: WaveContext, budget: number, profile: DefenseProfile, rng: Rng, opts: { boss?: boolean } = {},
): Composition {
  const total = safeBudget(budget);
  const cunning = cunningOf(ctx);
  const aggr = aggression(cunning);
  const tier = tierForWave(ctx.waveIndex, ctx.waveCount);
  const span = 0.75 * maxWaveDuration(ctx.waveIndex);
  const all = kindWeights(ctx, profile);
  const groups: SpawnGroup[] = [];

  const boss = opts.boss === false ? undefined : chooseBoss(ctx, total, profile);
  let left = total - (boss ? unitThreat(boss) : 0);
  const affordable = (k: EnemyKind): boolean => unitThreat(k) <= left * (k === 'skitter' || k === 'thrall' ? 1 : 0.6);

  // ── who comes: one lead, one to three bodies, supports to match
  const top: Insight | undefined = profile.insights.find((i) => Object.entries(i.kinds).some(([k, v]) => v > 0 && all.has(k as EnemyKind)));
  const fighter = (k: EnemyKind): boolean => !isSupport(k) && affordable(k);
  const sure = !!top && top.strength * aggr > 0.4;
  // The first flyers of a mission are a probe beside a ground wave, never what the wave is built on.
  let wings = isFirstFlight(ctx) ? FIRST_FLIGHT_CAP[ctx.difficulty] ?? FIRST_FLIGHT_CAP.warden : Infinity;
  const walks = wings < Infinity && [...all.keys()].some((k) => !isFlyer(k) && fighter(k));
  const leads = (k: EnemyKind): boolean => fighter(k) && !(walks && isFlyer(k));
  const best = argmax(all, leads);
  let lead = best;
  if (!(sure && rng.chance(0.45 + cunning)) && !rng.chance(0.3)) {
    lead = weighted(rng, [...all].filter(([k]) => leads(k))) ?? best;
  }
  const picks: EnemyKind[] = lead ? [lead] : [];
  const bodies = tier < 2 ? 1 : 1 + rng.int(0, 1) + (tier >= 10 ? 1 : 0);
  for (let i = 0; i < bodies; i++) {
    const k = weighted(rng, [...all].filter(([q]) => fighter(q) && !picks.includes(q)));
    if (k) picks.push(k);
  }
  if (walks && picks.slice(1).every(isFlyer)) {
    const k = weighted(rng, [...all].filter(([q]) => leads(q) && !picks.includes(q)));
    if (k) picks.push(k);
  }
  const mainLane = ctx.entrances.length
    ? pickLane(ctx, profile, rng, profile.insights.some((i) => i.key === 'lane' && i.strength * aggr > 0.35))
    : undefined;
  const airLane = (): string => rng.pick(ctx.airLanes);
  const laneFor = (k: EnemyKind, main: boolean): string =>
    isFlyer(k) ? airLane() : main && mainLane !== undefined ? mainLane : pickLane(ctx, profile, rng, false);

  const pushAt = span * 0.34;
  const stingAt = span * 0.68;
  if (boss) groups.push(makeGroup(boss, 1, pushAt + 4, laneFor(boss, true)));

  // Supports walk with ground troops; without any, their auras are wasted.
  if (picks.some((k) => !isFlyer(k)) && mainLane !== undefined) {
    let share = 0.3 * left;
    for (const [k, w] of [...all].sort((a, b) => b[1] - a[1])) {
      if (!isSupport(k) || unitThreat(k) > share) continue;
      const called = (top?.kinds[k] ?? 0) >= 0.8 && sure;
      if (!called && !rng.chance(clamp(0.45 * w, 0.03, 0.85))) continue;
      const n = Math.min(4, Math.floor(share / unitThreat(k)), 1 + Math.floor(left / 450) + (called ? 1 : 0));
      share -= n * unitThreat(k);
      left -= n * unitThreat(k);
      groups.push(makeGroup(k, n, pushAt + 2, mainLane, 8));
    }
  }

  // ── how many of each
  const weights = picks.map((k, i) => (i === 0 ? 1.1 : 0.35 + 0.4 * Math.min(1, all.get(k) ?? 0)));
  const sum = weights.reduce((a, b) => a + b, 0);
  let carry = 0;
  const eliteP = eliteChance(ctx.waveIndex, ctx.difficulty) + (ctx.waveIndex >= ELITE.firstWave ? ctx.eliteChanceAdd ?? 0 : 0);
  picks.forEach((k, i) => {
    const purse = (left * weights[i]) / sum + carry;
    const n = Math.min(44, Math.floor(purse / unitThreat(k)), isFlyer(k) ? wings : Infinity);
    if (isFlyer(k)) wings -= n;
    carry = purse - n * unitThreat(k);
    if (n < 1) return;
    const fast = ENEMIES[k].speed >= 6;
    const elite = rng.chance(Math.min(0.6, eliteP));
    const put = (count: number, delay: number, main: boolean): void => {
      if (count < 1) return;
      const g = makeGroup(k, count, delay, laneFor(k, main), Math.max(10, span * 0.24));
      groups.push(elite && count >= 3 ? makeElite(g) : g);
    };
    if (i === 0) {
      const late = n >= 4 ? Math.floor(n * 0.35) : 0;
      if (tier < 2) {
        put(n - late, 0, true);
        put(late, pushAt, true);
      } else {
        put(n - late, pushAt, true);
        put(late, stingAt, rng.chance(0.5));
      }
    } else if (fast && tier >= 2 && i > 1) {
      put(n, stingAt, false); // runners arrive while the guns are busy
    } else {
      const wave2 = n >= 5 ? Math.floor(n * 0.4) : 0;
      put(n - wave2, i * 1.5, false);
      put(wave2, pushAt + 1 + i, true);
    }
  });

  const probe = walks ? groups.filter((g) => isFlyer(g.kind)) : [];
  fillBudget(groups.filter((g) => !probe.includes(g)), total - probe.reduce((s, g) => s + groupCost(g), 0), { elites: tier >= 8 });
  startNow(groups);
  return { groups: legalizeGroups(groups, total, ctx.waveIndex, [], ctx), lead, mainLane };
}

/** Threat walking through each entrance. */
function groundByLane(groups: readonly SpawnGroup[]): Map<string, number> {
  const by = new Map<string, number>();
  for (const g of groups) if (!isFlyer(g.kind)) by.set(g.entrance, (by.get(g.entrance) ?? 0) + groupCost(g));
  return by;
}

/** The costliest group; with `ground`, the costliest fighters on the busiest entrance. */
const mainGroup = (groups: readonly SpawnGroup[], ground: boolean): SpawnGroup | undefined => {
  const lanes = groundByLane(groups);
  const busiest = [...lanes].reduce<string | undefined>((a, [id, v]) => (a === undefined || v > (lanes.get(a) ?? 0) ? id : a), undefined);
  let best: SpawnGroup | undefined;
  for (const g of groups) {
    if (ground && (isFlyer(g.kind) || isSupport(g.kind) || g.entrance !== busiest)) continue;
    if (!best || groupCost(g) > groupCost(best)) best = g;
  }
  return best;
};

/** Choose and time stratagems around the given groups. `budget` is what may still be spent. */
export function composeStratagems(
  ctx: WaveContext, groups: readonly SpawnGroup[], budget: number, profile: DefenseProfile, rng: Rng,
): StratagemUse[] {
  const cunning = cunningOf(ctx);
  const aggr = aggression(cunning);
  const lead = mainGroup(groups, true) ?? mainGroup(groups, false);
  if (!lead) return [];
  const maxUses = Math.min(PLAN_LIMITS.maxStratagems, 1 + Math.floor(cunning * 3.2));
  const wish = usableStratagems(ctx)
    .map((kind): { kind: StratagemKind; want: number } => {
      let want = 0.15 + 0.3 * rng.next();
      for (const i of profile.insights) want += aggr * i.strength * (i.stratagems[kind] ?? 0);
      return { kind, want };
    })
    .sort((a, b) => b.want - a.want);

  const arrive = (cell: { x: number; z: number }): number =>
    lead.delay + travelTime(ctx, lead.entrance, lead.kind, laneFraction(ctx, lead.entrance, cell));
  // Blinding guns the army never walks past would be a waste.
  const inWay = { towers: isFlyer(lead.kind) ? ctx.towers : ctx.towers.filter((t) => onLane(ctx, lead.entrance, t)) };
  const out: StratagemUse[] = [];
  let left = safeBudget(budget);
  for (const { kind, want } of wish) {
    if (out.length >= maxUses) break;
    if (STRATAGEMS[kind].cost > left || !rng.chance(clamp(0.15 + 0.5 * cunning + 0.4 * want, 0, 0.97))) continue;
    const use: StratagemUse = { kind, time: lead.delay };
    switch (kind) {
      case 'emp_storm': {
        const spot = towerCluster(inWay, STRATAGEMS.emp_storm.params.radius);
        if (!spot || spot.towers < 2) continue;
        use.cell = spot.cell;
        use.time = arrive(spot.cell) - STRATAGEMS.emp_storm.params.warning;
        break;
      }
      case 'spore_fog': {
        const zone = topKillZone(ctx);
        const cell = zone && onLane(ctx, lead.entrance, zone) ? zone : towerCluster(inWay, STRATAGEMS.spore_fog.params.radius)?.cell;
        if (!cell || !inWay.towers.length) continue;
        use.cell = cell;
        use.time = arrive(cell) - 3;
        break;
      }
      case 'tower_hex': {
        const t = keyTower(inWay);
        if (!t) continue;
        use.towerId = t.id;
        use.time = arrive(t) - STRATAGEMS.tower_hex.params.warning;
        break;
      }
      case 'burrow_strike':
        use.cell = { x: Math.round(ctx.hearth.x), z: Math.round(ctx.hearth.z) };
        use.time = lead.delay + travelTime(ctx, lead.entrance, lead.kind, 0.5);
        break;
      case 'decoy_feint': {
        // Knock on the door they guard best, unless it is the only one.
        const ids = ctx.entrances.map((e) => e.id);
        if (!ids.length) continue;
        const others = ids.filter((id) => id !== lead.entrance);
        use.entrance = (others.length ? others : ids).reduce((a, b) =>
          (profile.laneDefense[b] ?? 0) > (profile.laneDefense[a] ?? 0) ? b : a);
        break;
      }
      case 'air_raid':
        if (!ctx.airLanes.length) continue;
        use.entrance = rng.pick(ctx.airLanes);
        use.time = lead.delay + 5;
        break;
      case 'blitz':
        use.entrance = lead.entrance;
        use.time = lead.delay + travelTime(ctx, lead.entrance, lead.kind, 0.35);
        break;
      case 'shield_escort':
        use.entrance = lead.entrance;
        break;
      case 'relay_runners':
        use.entrance = lead.entrance;
        use.time = lead.delay + travelTime(ctx, lead.entrance, lead.kind, 0.8);
        break;
      case 'enrage':
        use.time = 0;
        break;
    }
    left -= STRATAGEMS[kind].cost;
    out.push(use);
  }
  return legalizeStratagems(out, groups, { ...ctx, stratagemBudget: safeBudget(budget) });
}

// ───────────────────────────────────────────────────────────── words

const listOf = (names: string[]): string =>
  names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/** Does this use answer the insight? Fog only answers a kill zone when it is laid on it. */
const serves = (i: Insight, s: StratagemUse, profile: DefenseProfile): boolean =>
  (i.stratagems[s.kind] ?? 0) >= 0.5 &&
  !(i.key === 'killzone' && s.kind === 'spore_fog' && (s.cell?.x !== profile.killZone?.x || s.cell?.z !== profile.killZone?.z));

/** Insights this plan actually acts on, strongest first. */
export function actedOn(profile: DefenseProfile, plan: Pick<WavePlan, 'groups' | 'stratagems'>): Insight[] {
  const threat = plan.groups.reduce((s, g) => s + groupCost(g), 0);
  return profile.insights.filter((i) => {
    if (i.key === 'lane') {
      const by = groundByLane(plan.groups);
      const ground = [...by.values()].reduce((a, b) => a + b, 0);
      const hard = Object.keys(profile.laneDefense).reduce((a, b) => (profile.laneDefense[b] > profile.laneDefense[a] ? b : a));
      return ground > 0 && (by.get(hard) ?? 0) < 0.4 * ground && mainGroup(plan.groups, true)?.entrance !== hard;
    }
    if (plan.stratagems.some((s) => serves(i, s, profile))) return true;
    const matched = plan.groups.reduce((s, g) => s + ((i.kinds[g.kind] ?? 0) >= 0.3 ? groupCost(g) : 0), 0);
    return matched >= 0.15 * threat && matched > 0;
  });
}

/** Up to two of the plan's costliest fighting kinds, as words. */
export function headliners(plan: Pick<WavePlan, 'groups'>): string {
  const by = new Map<EnemyKind, number>();
  for (const g of plan.groups) if (!isBoss(g.kind) && !isSupport(g.kind)) by.set(g.kind, (by.get(g.kind) ?? 0) + groupCost(g));
  return listOf([...by].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k]) => plural(k)));
}

export function describeIntent(plan: Pick<WavePlan, 'groups' | 'stratagems'>): string {
  const boss = plan.groups.find((g) => isBoss(g.kind))?.kind;
  const kinds = headliners(plan);
  const who = boss ? `The ${ENEMIES[boss].name}${kinds ? ` with ${kinds}` : ''}` : kinds || 'Escorts';
  const main = mainGroup(plan.groups, true);
  const where = main ? ` through ${main.entrance}` : ' along the air lanes';
  const tricks = [...new Set(plan.stratagems.map((s) => STRATAGEMS[s.kind].name.toLowerCase()))];
  return cleanText(`${who}${where}${tricks.length ? `, with ${listOf(tricks)}` : ''}`, PLAN_LIMITS.intentChars) ?? 'A steady push';
}

const trickName = (k: StratagemKind): string =>
  k === 'relay_runners' ? 'Relay Runners' : `${/^[AE]/.test(STRATAGEMS[k].name) ? 'an' : 'a'} ${STRATAGEMS[k].name}`;

function answerTo(i: Insight, plan: Pick<WavePlan, 'groups' | 'stratagems'>, profile: DefenseProfile): string {
  if (i.key === 'lane') return `so our weight goes through ${mainGroup(plan.groups, true)?.entrance ?? 'the other door'}`;
  const kinds = [...new Set(plan.groups.map((g) => g.kind))].filter((k) => (i.kinds[k] ?? 0) >= 0.3);
  const tricks = [...new Set(plan.stratagems.filter((s) => serves(i, s, profile)).map((s) => s.kind))];
  const parts = [...kinds.slice(0, 3).map(plural), ...tricks.map(trickName)];
  return `so we send ${listOf(parts)}`;
}

export function explain(profile: DefenseProfile, plan: Pick<WavePlan, 'groups' | 'stratagems'>): string {
  const used = actedOn(profile, plan);
  if (!used.length) return 'We know too little of this Warden yet, so we send a mixed line and watch what stops it.';
  const cap = (s: string): string => s[0].toUpperCase() + s.slice(1);
  return used.slice(0, 2).map((i) => `${cap(i.because)}, ${answerTo(i, plan, profile)}.`).join(' ');
}

export function chooseTaunt(ctx: WaveContext, profile: DefenseProfile, plan: Pick<WavePlan, 'groups' | 'stratagems'>, rng: Rng): string {
  const c = ctx.cores;
  const held = c.home + c.loose + c.carried;
  const say = (k: TauntKey): string => pickTaunt(k, ctx.missionId, ctx.waveIndex);
  if (ctx.waveIndex <= 0) return say(ctx.memory.length ? 'memory' : 'opening');
  if (plan.groups.some((g) => isBoss(g.kind))) return say('boss');
  if (!isEndless(ctx.waveCount) && ctx.waveIndex >= ctx.waveCount - 1) return say('final');
  if (held === 1 && c.total > 1 && rng.chance(0.6)) return say('lastCore');
  const mood: TauntKey[] = ['generic'];
  if (c.lost > 0) mood.push('winning');
  else if (ctx.waveIndex >= 3) mood.push('losing');
  if (ctx.playerFlux > 400 + 120 * ctx.waveIndex) mood.push('hoard');
  if (ctx.memory.length) mood.push('memory');
  if (plan.groups.some((g) => g.kind === 'shade')) mood.push('stealth');
  const used = actedOn(profile, plan);
  const topic = weighted(rng, used.map((i) => [i.key, i.strength] as const));
  if (topic && rng.chance(0.75)) return say(topic);
  return say(rng.pick(mood));
}

export class HeuristicDirector implements Director {
  readonly id = 'heuristic';

  plan(ctx: WaveContext): WavePlan {
    const rng = new Rng(ctx.seed);
    const profile = analyzeDefense(ctx);
    const { groups } = composeGroups(ctx, ctx.budget, profile, rng.fork(1));
    if (!groups.length) groups.push(emergencyGroup(ctx));
    const stratagems = composeStratagems(ctx, groups, ctx.stratagemBudget, profile, rng.fork(2));
    const body = { groups, stratagems };
    return {
      index: ctx.waveIndex,
      ...body,
      source: 'heuristic',
      taunt: chooseTaunt(ctx, profile, body, rng.fork(3)),
      intent: describeIntent(body),
      reasoning: cleanText(explain(profile, body), PLAN_LIMITS.reasoningChars),
    };
  }
}
