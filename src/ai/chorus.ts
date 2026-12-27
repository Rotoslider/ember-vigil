/**
 * LlmDirector: the Chorus, thinking. WaveContext -> battlefield report -> LLM -> legal WavePlan.
 *
 * Two jobs. With an authored wave in the context (missionContext() of src/director) the model re-spends a part of
 * it: validateAdaptation() puts its counter-picks into the wave under the same limits as AdaptiveDirector.
 * Without one it composes the wave: validateWavePlan() trims overspending, topUp() spends what it left over.
 * Either way arithmetic is ours and bosses of an authored wave are outside the model's reach.
 * Every failure ends in the fallback director; plan() never rejects.
 */
import { modelReady, type AiClient, type ChatResult } from '../core/ai';
import type { Director, EnemyKind, SpawnGroup, TowerReport, WaveContext, WavePlan } from '../core/types';
import { CELL, ENEMY_KINDS } from '../core/types';
import {
  FIRST_FLIGHT_CAP, HeuristicDirector, PLAN_LIMITS, analyzeDefense, groupCost, isFirstFlight, maxAddedStratagems, maxWaveDuration, pickTaunt, planCost, respendPurse,
  totalEnemies, usableStratagems, validateAdaptation, validateWavePlan,
} from '../director';
import { ELITE, ENEMIES, STRATAGEMS, TOWERS, availableEnemies, towerCanTarget, unitThreat } from '../data';
import { WORLD_PRIMER, calledAs, persona, speechRules } from './personas';
import { clampSentences, compass, finite, isObject, oneOf, pct, plain, splitCue, wordCount, type JsonObject } from './text';

export const TAUNT_MAX_WORDS = 22;

export interface LlmDirectorOptions {
  /** Used when the LLM is off, late or unusable. Default: HeuristicDirector. */
  fallback?: Director;
  /** Default 15 s. The game plans one wave ahead, so this fits inside a wave. */
  timeoutMs?: number;
  /** Let the model reason first. Sharper, several times slower; only with a long timeout. */
  think?: boolean;
  temperature?: number;
}

/** What happened on the last plan() call, for debugging and the debrief. */
export interface DirectorTrace {
  waveIndex: number;
  source: WavePlan['source'];
  ok: boolean;
  /** Why the fallback was used. */
  reason?: 'offline' | 'timeout' | 'unusable' | 'no budget' | 'aborted' | 'error';
  issues: string[];
  ms: number;
  raw?: unknown;
}

/** Plain-language job of each kind, from the Chorus's side. */
const ROLE: Record<EnemyKind, string> = {
  skitter: 'cheap fast swarm; overwhelms slow single-target guns (lance, rail); dies to flame and splash',
  thrall: 'plain infantry, honest hit points',
  husk: 'heavy plates: shrugs off sentry fire, resists flame; weak to lance, rail, quake; good shield for what follows',
  dart: 'very fast thief; outruns mortar and slow turrets, grabs loose cores; paper-thin',
  warder: 'shield dome for neighbours; blunts lance beams; arc coils break it; walks inside a group',
  mender: 'hovering healer; immune to quake; walks behind the tough ones',
  shade: 'cloaked until close or seen by a beacon; slips past long-range guns',
  brood: 'bursts into skitters on death; punishes defences without flame or splash',
  wisp: 'quick light flyer; ignores the road entirely',
  manta: 'armoured flyer; only javelin, lance, rail and arc really hurt it',
  crusher: 'enormous; carries two cores; soaks up a whole kill zone; weak to quake, lance, rail',
  hexer: 'jams nearby towers; best against tight clusters; hovers over quakes',
  burrower: 'tunnels under every gun, surfaces at the Hearth; only quake reaches it',
  cantor: 'boss: shield phases, carries three cores, slower with each',
  seraph: 'flying boss: silences towers under it',
};

const STRATAGEM_HINT: Partial<Record<keyof typeof STRATAGEMS, string>> = {
  shield_escort: 'needs entrance of a group',
  decoy_feint: 'needs entrance; use the gate the main force does NOT use, just before it',
  emp_storm: 'needs cell: the middle of a tower cluster, timed to when the main group passes it',
  spore_fog: 'needs cell: where the long-range guns stand',
  burrow_strike: 'needs cell near the Hearth',
  air_raid: 'needs entrance = an air lane; pointless against strong anti-air',
  blitz: 'needs entrance of a group; time it to the kill zone',
  relay_runners: 'good when cores often lie loose',
  tower_hex: 'needs towerId of the tower that does the killing, timed to when the group passes it',
  enrage: 'the last survivors sprint',
};

const CUNNING: Record<WaveContext['difficulty'], string> = {
  recruit: 'The Warden is new. Make one clear, readable attack with at most one counter-pick.',
  warden: 'Counter the biggest weakness you see, but keep the attack readable.',
  veteran: 'Counter hard. Combine two ideas that need different answers from the Warden.',
  nightmare: 'Show no mercy. Layer the attack so that the answer to one part leaves the next part open.',
};

const walkSeconds = (kind: EnemyKind, cells: number): number => Math.round((cells * CELL) / ENEMIES[kind].speed);

function distToSegment(p: { x: number; z: number }, a: { x: number; z: number }, b: { x: number; z: number }): { d: number; t: number } {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = dx * dx + dz * dz;
  const t = len ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.z - a.z) * dz) / len)) : 0;
  return { d: Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t), t };
}

/** Where a cell is, in words a planner can use. */
function area(ctx: WaveContext, p: { x: number; z: number }): string {
  if (Math.hypot(p.x - ctx.hearth.x, p.z - ctx.hearth.z) <= 4) return 'at the Hearth';
  let best = { id: '', d: Infinity, t: 0 };
  for (const e of ctx.entrances) {
    const s = distToSegment(p, e, ctx.hearth);
    if (s.d < best.d) best = { id: e.id, ...s };
  }
  if (!best.id) return 'on the field';
  return best.t < 0.33 ? `at gate ${best.id}` : `on the road from ${best.id}`;
}

/** Tower list grouped by area, kind and mark, with a centre cell per area. */
function towerLines(ctx: WaveContext): string[] {
  if (!ctx.towers.length) return ['none yet'];
  const areas = new Map<string, TowerReport[]>();
  for (const t of ctx.towers) {
    const a = area(ctx, t);
    areas.set(a, [...(areas.get(a) ?? []), t]);
  }
  const lines = [...areas].map(([name, list]) => {
    const kinds = new Map<string, number>();
    for (const t of list) {
      const k = `${t.kind} Mk${t.level + 1}`;
      kinds.set(k, (kinds.get(k) ?? 0) + 1);
    }
    const cx = Math.round(list.reduce((s, t) => s + t.x, 0) / list.length);
    const cz = Math.round(list.reduce((s, t) => s + t.z, 0) / list.length);
    return `${name} (centre cell ${cx},${cz}): ${[...kinds].map(([k, n]) => `${n}x ${k}`).join(', ')}`;
  });
  const top = [...ctx.towers].sort((a, b) => b.damage - a.damage).slice(0, 3).filter((t) => t.damage > 0);
  if (top.length) {
    lines.push(`hardest hitters: ${top.map((t) => `id ${t.id} ${t.kind} at ${t.x},${t.z} (${Math.round(t.damage)} damage, ${t.kills} kills)`).join('; ')}`);
  }
  const air = ctx.towers.filter((t) => towerCanTarget(t.kind, t.level as 0 | 1 | 2, true) && TOWERS[t.kind].damageType);
  const kinds = [...new Set(air.map((t) => t.kind))];
  lines.push(`can shoot flyers: ${air.length} of ${ctx.towers.length}${kinds.length ? ` (${kinds.join(', ')}); the others cannot` : ''}`);
  return lines;
}

function lastWaveLines(ctx: WaveContext): string[] {
  const out: string[] = [];
  for (const [kind, p] of Object.entries(ctx.enemyPerformance)) {
    if (!p || !p.sent) continue;
    const bits = [`${p.killed} of ${p.sent} died`, `got ${pct(p.avgProgress)} of the way`];
    if (p.reachedHearth) bits.push(`${p.reachedHearth} touched the Hearth`);
    if (p.escapedWithCore) bits.push(`${p.escapedWithCore} ESCAPED WITH A CORE`);
    out.push(`${kind}: ${bits.join(', ')}`);
  }
  const killers = Object.entries(ctx.killsByTower).filter(([, n]) => (n ?? 0) > 0).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0));
  if (killers.length) out.push(`killed by: ${killers.slice(0, 5).map(([k, n]) => `${k} ${n}`).join(', ')}`);
  const dmg = Object.entries(ctx.damageByType).filter(([, v]) => (v ?? 0) >= 0.05).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0));
  if (dmg.length) out.push(`damage taken: ${dmg.map(([k, v]) => `${k} ${pct(v ?? 0)}`).join(', ')}`);
  const pressure = Object.entries(ctx.lanePressure);
  if (pressure.length) out.push(`how far each lane got: ${pressure.map(([k, v]) => `${k} ${pct(v)}`).join(', ')}`);
  const zones = [...ctx.killZones].sort((a, b) => b.kills - a.kills).slice(0, 3).filter((k) => k.kills > 0);
  if (zones.length) out.push(`their kill zones: ${zones.map((k) => `cell ${Math.round(k.x)},${Math.round(k.z)} ${area(ctx, k)} (${k.kills} deaths)`).join('; ')}`);
  return out.length ? out : ['no fighting yet'];
}

const isBossKind = (k: EnemyKind): boolean => ENEMIES[k]?.size === 'boss';

/** An authored wave stands: the model re-spends a part of it. Otherwise it composes the wave (around authored bosses). */
export const adapts = (ctx: WaveContext): boolean => !!ctx.scripted?.groups.some((g) => !isBossKind(g.kind));

/** What the model may use: legal kinds of this wave and the threat it may spend on them. Bosses are the author's. */
function offer(ctx: WaveContext): { kinds: EnemyKind[]; locked: SpawnGroup[]; budget: number } {
  const authored = ctx.scripted?.groups ?? [];
  const known = new Set<EnemyKind>(ctx.roster ?? [...availableEnemies(ctx.waveIndex, ctx.waveCount, ctx.allowedEnemies), ...authored.map((g) => g.kind)]);
  const locked = authored.filter((g) => isBossKind(g.kind));
  const adapt = adapts(ctx);
  const budget = adapt ? respendPurse(ctx, authored) : ctx.budget - locked.reduce((s, g) => s + groupCost(g), 0);
  const kinds = ctx.allowedEnemies.filter(
    (k) =>
      known.has(k) && !((ctx.scripted || adapt) && isBossKind(k)) && unitThreat(k) <= budget
      && (ENEMIES[k].flying ? ctx.airLanes.length > 0 : ctx.entrances.length > 0),
  );
  return { kinds, locked, budget };
}

/** Stratagems the model may still pay for, next to the authored ones. */
function tricks(ctx: WaveContext): { kinds: ReturnType<typeof usableStratagems>; budget: number } {
  const own = ctx.scripted?.stratagems ?? [];
  const budget = ctx.scripted?.lockStratagems ? 0 : ctx.stratagemBudget - planCost({ groups: [], stratagems: own }).stratagem;
  const kinds = usableStratagems(ctx).filter((k) =>
    STRATAGEMS[k].cost <= budget && !own.some((s) => s.kind === k) && (k !== 'tower_hex' || ctx.towers.length));
  return { kinds, budget: Math.max(0, budget) };
}

/** The user message. Exported for the probe and tests. */
export function buildDirectorPrompt(ctx: WaveContext, recentTaunts: readonly string[] = []): string {
  const { kinds, locked, budget } = offer(ctx);
  const adapt = adapts(ctx);
  const lanes = ctx.entrances.map((e) =>
    `gate ${e.id}: ${compass(e.x - ctx.hearth.x, e.z - ctx.hearth.z)} of the Hearth, cell ${Math.round(e.x)},${Math.round(e.z)}, road of ${Math.round(e.pathLength)} cells`);
  const road = ctx.entrances.length ? ctx.entrances.reduce((s, e) => s + e.pathLength, 0) / ctx.entrances.length : 30;
  const profile = analyzeDefense(ctx);
  const ranked = [...kinds].sort((a, b) => profile.weakness[b] - profile.weakness[a]);
  const n = Math.max(1, Math.min(4, Math.floor(ranked.length / 2)));
  const { kinds: strat, budget: stratBudget } = tricks(ctx);
  const total = ctx.waveCount > 0 && ctx.waveCount < 1000 ? ` of ${ctx.waveCount}` : ' (endless)';
  const c = ctx.cores;
  const seconds = maxWaveDuration(ctx.waveIndex);
  const sections: string[] = [
    `WAVE ${ctx.waveIndex + 1}${total} on ${ctx.mapName} (${ctx.biome}).`,
    `BUDGET: ${Math.floor(budget)} threat for ${adapt ? 'counter-picks' : 'units'}, ${Math.floor(stratBudget)} for stratagems${adapt ? ` (at most ${maxAddedStratagems(ctx)})` : ''}. Last spawn within ${seconds} s.`,
    `MAP\n${[...lanes, ...(ctx.airLanes.length ? [`air lanes (flyers only): ${ctx.airLanes.join(', ')}`] : ['no air lanes']), `Hearth at cell ${ctx.hearth.x},${ctx.hearth.z}`].join('\n')}`,
    `WARDEN'S CORES: ${c.home} at the Hearth, ${c.loose + c.carried} adrift, ${c.lost} already ours, of ${c.total}. Warden's bank: ${Math.round(ctx.playerFlux)} flux.`,
    `WARDEN'S TOWERS\n${towerLines(ctx).join('\n')}`,
    `LAST WAVE\n${lastWaveLines(ctx).join('\n')}`,
  ];
  if (profile.insights.length) sections.push(`WHAT WE HAVE NOTICED\n${profile.insights.slice(0, 5).map((i) => `- ${i.because}`).join('\n')}`);
  if (ctx.towers.length && ranked.length > 1) {
    sections.push(`SIMULATION: against these towers the hardest of ours to kill are ${ranked.slice(0, n).join(', ')}; the easiest are ${ranked.slice(-n).reverse().join(', ')}.`);
  }
  if (ctx.memory.length) sections.push(`WE REMEMBER THIS WARDEN\n${ctx.memory.slice(0, 5).map((m) => `- ${plain(m, 240)}`).join('\n')}`);
  const wings = isFirstFlight(ctx) && kinds.some((k) => ENEMIES[k].flying) ? FIRST_FLIGHT_CAP[ctx.difficulty] : 0;
  sections.push(
    !kinds.length ? 'UNITS: the budget buys none this wave, use "groups": [].' : `UNITS (cost each; how many the whole budget buys; walk time to the Hearth)\n${kinds
      .map((k) => `${k}: ${ENEMIES[k].threat}; ${Math.max(1, Math.floor(budget / ENEMIES[k].threat))}; ${walkSeconds(k, road)} s; ${ROLE[k]}`)
      .join('\n')}${wings ? `\nThe Warden has never met a flyer: at most ${wings} in the whole wave.` : ''}`,
  );
  if (ctx.waveIndex >= ELITE.firstWave) sections.push(`"elite": true makes a group much tougher at ${ELITE.threatMult}x its cost.`);
  sections.push(
    strat.length
      ? `STRATAGEMS (cost)\n${strat.map((k) => `${k}: ${STRATAGEMS[k].cost}; ${STRATAGEMS[k].description} ${STRATAGEM_HINT[k] ?? ''}`).join('\n')}`
      : 'STRATAGEMS: none available this wave, use [].',
  );
  const own = ctx.scripted;
  if (own && adapt) {
    const fixed = own.stratagems.map((s) => `${STRATAGEMS[s.kind].name} at ${Math.round(s.time)}s`);
    sections.push(
      `THE COMPOSED WAVE (it plays anyway): ${own.groups.map((g) => `${g.count} ${g.elite ? 'elite ' : ''}${g.kind} at ${g.entrance} from ${Math.round(g.delay)}s`).join('; ')}${fixed.length ? `. With ${fixed.join(', ')}` : ''}.\n`
        + `You may take ${Math.floor(budget)} threat out of it and spend exactly that on your counter-picks, from the UNITS above only. The rest stays as composed.`
        + (locked.length ? ` ${locked.map((g) => ENEMIES[g.kind].name).join(' and ')} (boss) comes too: do not list it, support it.` : ''),
    );
  } else if (locked.length) {
    sections.push(`${locked.map((g) => ENEMIES[g.kind].name).join(' and ')} (boss) also comes; it is already paid for, do not list it. Support it.`);
  }
  if (recentTaunts.length) sections.push(`TAUNTS ALREADY USED (say something new, with a different opening)\n${recentTaunts.map((t) => `- ${t}`).join('\n')}`);
  sections.push(CUNNING[ctx.difficulty] ?? CUNNING.warden);
  return sections.join('\n\n');
}

/** Functions, not constants: who holds the Cantor's seat is known when the wave is planned (src/core/crew.ts). */
const TAUNT_RULES = (): string => `THE TAUNT: one or two short sentences, at most 20 words in all, addressed to the Warden. It must refer to something specific that really happened or stands on this map (a tower kind, a gate, a kind of ours that nearly made it, cores we took, an old battle). Polite, observant, unsettling. Write numbers as words. It never mentions cells or distances. It may hint at the plan but never lists units or numbers of what is coming.
${speechRules('cantor')}`;

/** The model writes the whole wave. */
const SYSTEM = (): string => `${WORLD_PRIMER}
You are the mind of the Chorus, planning its next attack to win: steal cores.

${persona('cantor').name}: ${persona('cantor').bible}

HOW TO PLAN
1. Read what killed us and what got through. Do not repeat what failed. Find what these towers cannot answer: wrong damage type, no anti-air, one unguarded gate, a tight cluster, slow guns.
2. Pick a lead unit that exploits it, and one to three supporting kinds that protect or distract for it. Use 2 to 6 groups.
3. Time it. Slow, tough units start first; fast ones start later so that they arrive together or just behind. Healers and shields travel with the group they serve (same entrance, similar delay).
4. Divide the threat budget between the groups with "share", a percentage; the shares add up to 100. Healers and shield bearers need only a small share. The game turns shares into unit counts, so do not count units. Stratagems are paid from their own budget: list the most important first and stop when their costs reach it.
5. Flyers use an air lane id as entrance, everything else uses a gate id. Use only the listed units and stratagems.

Reply with one JSON object, keys in this order:
{"reasoning": "2 short sentences in our voice (we): what we saw, and why these units answer it",
 "groups": [{"kind": "unit id", "share": 45, "interval": 0.8, "delay": 0, "entrance": "gate or air lane id", "elite": false}],
 "stratagems": [{"kind": "stratagem id", "time": 20, "entrance": "id if needed", "cell": {"x": 0, "z": 0}, "towerId": 0}],
 "intent": "label of the idea, at most 8 words",
 "taunt": "what ${calledAs('cantor')} says to the Warden"}
interval = seconds between units of a group; delay = seconds until its first unit. Leave out stratagem fields that are not needed.

${TAUNT_RULES()}`;

/** The wave is written; the model bends a part of it against this Warden. */
const SYSTEM_ADAPT = (): string => `${WORLD_PRIMER}
You are the mind of the Chorus. The next attack is already composed; you bend a part of it against this Warden to steal cores.

${persona('cantor').name}: ${persona('cantor').bible}

HOW TO ADAPT
1. Read what killed us and what got through. Find what these towers cannot answer: wrong damage type, no anti-air, one unguarded gate, a tight cluster, slow guns.
2. Choose one to three groups of counter-picks that exploit it. Divide the counter-pick budget between them with "share", a percentage; the shares add up to 100. The game turns shares into unit counts, so do not count units.
3. In "thin" name the unit kinds of the composed wave that this defence handles best. They pay for your groups.
4. Time your groups to help the composed ones: arrive together, or just behind while the guns are busy. Healers and shields travel with the group they serve (same entrance, similar delay).
5. Flyers use an air lane id as entrance, everything else uses a gate id. Use only the listed units and stratagems. Stratagems are paid from their own budget: list the most important first and stop when their costs reach it.

Reply with one JSON object, keys in this order:
{"reasoning": "2 short sentences in our voice (we): what we saw, and why these units answer it",
 "thin": ["unit id"],
 "groups": [{"kind": "unit id", "share": 100, "interval": 0.8, "delay": 0, "entrance": "gate or air lane id", "elite": false}],
 "stratagems": [{"kind": "stratagem id", "time": 20, "entrance": "id if needed", "cell": {"x": 0, "z": 0}, "towerId": 0}],
 "intent": "label of the whole attack, at most 8 words",
 "taunt": "what ${calledAs('cantor')} says to the Warden"}
interval = seconds between units of a group; delay = seconds until its first unit. Leave out stratagem fields that are not needed.

${TAUNT_RULES()}`;

/**
 * Models divide a budget well and multiply badly, so they give each group a `share` and the counts are
 * worked out here. Shares are normalised to the whole budget. A reply that uses counts passes unchanged.
 */
export function sharesToCounts(raw: unknown, budget: number): unknown {
  if (!isObject(raw) || !Array.isArray(raw.groups)) return raw;
  const groups = raw.groups.filter(isObject).map((g) => ({ g, kind: oneOf(g.kind, ENEMY_KINDS), share: Math.max(0, finite(g.share) ?? 0) }));
  const total = groups.reduce((s, x) => s + (x.kind ? x.share : 0), 0);
  if (total <= 0) return raw;
  return {
    ...raw,
    groups: groups.map(({ g, kind, share }) => {
      if (!kind || share <= 0) return g;
      const count = ((share / total) * budget) / unitThreat(kind, g.elite === true);
      return { ...g, count: Math.max(1, Math.floor(count + 0.05)) };
    }),
  };
}

/** Spend what the model left over by growing its own groups in proportion. */
export function topUp(plan: WavePlan, ctx: WaveContext, target = 0.9): WavePlan {
  const spent = planCost(plan).threat;
  if (spent <= 0 || spent >= ctx.budget * target) return plan;
  const f = (ctx.budget * 0.98) / spent;
  // A plan that must grow several times over keeps the wave's length by spawning faster.
  const groups = plan.groups.map((g) => {
    if (ENEMIES[g.kind].size === 'boss') return g;
    const count = Math.min(PLAN_LIMITS.maxGroupCount, Math.floor(g.count * f));
    return { ...g, count, interval: count > g.count ? (g.interval * Math.max(1, g.count - 1)) / Math.max(1, count - 1) || g.interval : g.interval };
  });
  // Rounding leaves change on small counts: hand it to the cheapest group that can use it.
  let left = ctx.budget - groups.reduce((s, g) => s + groupCost(g), 0);
  const byCost = groups.filter((g) => ENEMIES[g.kind].size !== 'boss').sort((a, b) => unitThreat(b.kind, b.elite) - unitThreat(a.kind, a.elite));
  for (const g of byCost) {
    const unit = unitThreat(g.kind, g.elite);
    const add = Math.min(Math.floor(left / unit), Math.ceil(g.count * 0.5), PLAN_LIMITS.maxGroupCount - g.count);
    if (add > 0) {
      g.count += add;
      left -= add * unit;
    }
  }
  const grown = validateWavePlan({ ...plan, groups }, ctx);
  return grown.ok && planCost(grown.plan).threat > spent ? grown.plan : plan;
}

/** Mostly the same words: a repeat to anyone listening. */
function similar(a: string, b: string): boolean {
  const words = (s: string): Set<string> => new Set(s.toLowerCase().match(/[a-z]{3,}/g) ?? []);
  const x = words(a);
  const y = words(b);
  let same = 0;
  for (const w of x) if (y.has(w)) same++;
  return same >= 0.6 * Math.max(1, Math.min(x.size, y.size)) && same >= 4;
}

/** A taunt fit to be spoken, or an authored one that matches what we noticed. */
export function finishTaunt(raw: unknown, ctx: WaveContext, used: readonly string[] = []): string {
  const text = clampSentences(splitCue(plain(raw)).text.replace(/^"|"$/g, ''), TAUNT_MAX_WORDS);
  const breaks = /\b(I|I'm|my|JSON|budget|threat|stratagems?)\b|[a-z]-?\d|\d[a-z]/.test(text);
  if (wordCount(text) >= 3 && !breaks && !used.some((u) => similar(u, text))) return /[.!?]$/.test(text) ? text : `${text}.`;
  const key = analyzeDefense(ctx).insights[0]?.key ?? (ctx.waveIndex === 0 ? 'opening' : 'generic');
  return pickTaunt(key, ctx.missionId, ctx.waveIndex);
}

export class LlmDirector implements Director {
  readonly id = 'llm';
  /** Diagnostics of the latest plan() call. */
  lastTrace: DirectorTrace | null = null;
  private readonly fallback: Director;
  private readonly recent: string[] = [];
  private mission = '';

  constructor(private readonly client: AiClient, private readonly opts: LlmDirectorOptions = {}) {
    this.fallback = opts.fallback ?? new HeuristicDirector();
  }

  async plan(ctx: WaveContext, signal?: AbortSignal): Promise<WavePlan> {
    const start = performance.now();
    if (ctx.missionId !== this.mission) {
      this.mission = ctx.missionId;
      this.recent.length = 0;
    }
    const finish = (plan: WavePlan, trace: Omit<DirectorTrace, 'waveIndex' | 'source' | 'ms'>): WavePlan => {
      this.lastTrace = { waveIndex: ctx.waveIndex, source: plan.source, ms: Math.round(performance.now() - start), ...trace };
      if (plan.taunt) {
        this.recent.push(plan.taunt);
        if (this.recent.length > 6) this.recent.shift();
      }
      return plan;
    };
    const giveUp = async (reason: NonNullable<DirectorTrace['reason']>, issues: string[] = [], raw?: unknown): Promise<WavePlan> =>
      finish(await this.fallBack(ctx, signal), { ok: false, reason, issues, raw });

    try {
      const { kinds, locked, budget } = offer(ctx);
      const adapt = adapts(ctx);
      if (!kinds.length && !(adapt && tricks(ctx).kinds.length)) return await giveUp('no budget');
      if (!modelReady(await this.client.status(), 'director')) return await giveUp('offline');
      const reply = await this.ask(ctx, signal);
      if (!reply) return await giveUp(signal?.aborted ? 'aborted' : 'timeout');
      const raw = reply.json ?? reply.text;
      if (adapt) {
        const { plan, issues, ok } = validateAdaptation(sharesToCounts(raw, budget), ctx);
        if (!ok) return await giveUp('unusable', issues, raw);
        const taunt = finishTaunt(isObject(raw) ? raw.taunt : undefined, ctx, this.recent);
        return finish({ ...plan, taunt, intent: plan.intent ?? ctx.scripted?.intent ?? `${totalEnemies(plan)} voices, ${plan.groups.length} parts` }, { ok: true, issues, raw });
      }
      const inner: WaveContext = { ...ctx, budget, allowedEnemies: kinds };
      const { plan, issues, ok } = validateWavePlan(sharesToCounts(raw, budget), inner);
      if (!ok) return await giveUp('unusable', issues, raw);
      const full = topUp(plan, inner);
      if (full !== plan) issues.push(`spent only ${pct(planCost(plan).threat / budget)} of the budget: topped up`);
      const fields: JsonObject = isObject(raw) ? raw : {};
      const out: WavePlan = {
        ...full,
        source: 'llm',
        groups: [...full.groups, ...locked.map((g) => ({ ...g }))].sort((a, b) => a.delay - b.delay),
        stratagems: [...(ctx.scripted?.stratagems ?? []).map((s) => ({ ...s })), ...full.stratagems].sort((a, b) => a.time - b.time),
        taunt: finishTaunt(fields.taunt ?? plan.taunt, ctx, this.recent),
      };
      out.intent ??= `${totalEnemies(out)} voices, ${out.groups.length} parts`;
      return finish(out, { ok: true, issues, raw });
    } catch (err) {
      return giveUp('error', [err instanceof Error ? err.message : String(err)]);
    }
  }

  private ask(ctx: WaveContext, signal?: AbortSignal): Promise<ChatResult | null> {
    const req = {
      messages: [
        { role: 'system' as const, content: adapts(ctx) ? SYSTEM_ADAPT() : SYSTEM() },
        { role: 'user' as const, content: buildDirectorPrompt(ctx, this.recent.slice(-4)) },
      ],
      json: true,
      maxTokens: 1000,
      temperature: this.opts.temperature ?? 0.7,
      timeoutMs: this.opts.timeoutMs ?? 15_000,
      tag: 'director',
      signal,
      think: this.opts.think ?? false,
    };
    return this.client.chat(req);
  }

  private async fallBack(ctx: WaveContext, signal?: AbortSignal): Promise<WavePlan> {
    try {
      return await this.fallback.plan(ctx, signal);
    } catch {
      return new HeuristicDirector().plan(ctx);
    }
  }
}

