/**
 * Building blocks of plan repair. No fallback logic lives here (that is validate.ts), so the
 * heuristic director can use the same functions on its own output without an import cycle.
 */
import { STRATAGEM_KINDS } from '../core/types';
import type { EnemyKind, SpawnGroup, StratagemKind, StratagemUse, TowerReport, Vec2, WaveContext, WavePlan } from '../core/types';
import { clamp } from '../core/util';
import { ELITE, ENEMIES, STRATAGEMS, TOWERS, availableEnemies, tierForWave, towerTotalCost, unitThreat } from '../data';
import { groupCost } from './budget';
import { fillBudget, isSupport, makeGroup } from './compose';
import {
  FIRST_FLIGHT_CAP, PLAN_LIMITS, defaultInterval, groupEnd, isBoss, isFlyer, maxWaveDuration, minInterval, round2,
} from './limits';

/** WaveContext carries no map size; pass it here when known and cell targets are checked exactly. */
export type SizedWaveContext = WaveContext & { mapSize?: { width: number; height: number } };

/** The sim adds how many flyers the whole mission has sent (SimWaveContext); without it the last wave's record decides. */
export type FlightWaveContext = WaveContext & { flyersSent?: number };

/** True while the Warden has never been sent a flyer in this mission. */
export function isFirstFlight(ctx: FlightWaveContext): boolean {
  if (ctx.flyersSent !== undefined) return !(ctx.flyersSent > 0);
  return !Object.entries(ctx.enemyPerformance ?? {}).some(([k, p]) => ENEMIES[k as EnemyKind]?.flying && (p?.sent ?? 0) > 0);
}

export const safeBudget = (v: number): number => (v > 0 && Number.isFinite(v) ? v : 0);

/** Drops markup/control characters, collapses whitespace, cuts at a word boundary. */
export function cleanText(v: unknown, max: number): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v
    .slice(0, max * 8)
    .replace(/<[^<>]*>/g, ' ')
    .replace(/[\p{Cc}\p{Cf}\p{Cs}<>]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return undefined;
  if (s.length <= max) return s;
  let cut = s.slice(0, max - 1);
  const sp = cut.lastIndexOf(' ');
  if (sp > max * 0.6) cut = cut.slice(0, sp);
  // slice() may have split a surrogate pair
  return cut.replace(/[\uD800-\uDBFF]$/, '').replace(/[\s,;:.–—-]+$/, '') + '…';
}

/** Cell bounds: the real map size when known, else a box around everything the context mentions. */
export function cellBounds(ctx: SizedWaveContext): { x0: number; z0: number; x1: number; z1: number } {
  const m = ctx.mapSize;
  if (m && m.width > 0 && m.height > 0) return { x0: 0, z0: 0, x1: m.width - 1, z1: m.height - 1 };
  let x1 = 0;
  let z1 = 0;
  for (const p of [ctx.hearth, ...ctx.entrances, ...ctx.towers, ...ctx.killZones]) {
    if (Number.isFinite(p.x)) x1 = Math.max(x1, p.x);
    if (Number.isFinite(p.z)) z1 = Math.max(z1, p.z);
  }
  return { x0: 0, z0: 0, x1: Math.floor(x1), z1: Math.floor(z1) };
}

export const towerValue = (t: TowerReport): number =>
  TOWERS[t.kind] ? towerTotalCost(t.kind, clamp(Math.round(t.level) || 0, 0, 2)) : 0;

/** The tower most worth silencing: the one that did the work, or failing that the dearest. */
export function keyTower(ctx: Pick<WaveContext, 'towers'>, exclude: ReadonlySet<number> = new Set()): TowerReport | undefined {
  const total = ctx.towers.reduce((s, t) => s + Math.max(0, t.damage), 0);
  const score = (t: TowerReport): number => (total > 0 ? Math.max(0, t.damage) / total : 0) + towerValue(t) / 4000;
  let best: TowerReport | undefined;
  for (const t of ctx.towers) if (!exclude.has(t.id) && (!best || score(t) > score(best))) best = t;
  return best;
}

/** Centre cell of the most valuable cluster of towers within `radius` metres of one another. */
export function towerCluster(ctx: Pick<WaveContext, 'towers'>, radius: number): { cell: Vec2; towers: number; share: number } | undefined {
  const r = radius / 4;
  let best: { cell: Vec2; towers: number; value: number } | undefined;
  let total = 0;
  for (const a of ctx.towers) {
    total += towerValue(a);
    let value = 0;
    let towers = 0;
    for (const b of ctx.towers) {
      if (Math.hypot(a.x - b.x, a.z - b.z) <= r) {
        value += towerValue(b);
        towers++;
      }
    }
    if (!best || value > best.value) best = { cell: { x: a.x, z: a.z }, towers, value };
  }
  return best && { cell: best.cell, towers: best.towers, share: total > 0 ? best.value / total : 0 };
}

export function topKillZone(ctx: WaveContext): Vec2 | undefined {
  let best: { x: number; z: number; kills: number } | undefined;
  for (const k of ctx.killZones) if (k.kills > 0 && (!best || k.kills > best.kills)) best = k;
  return best && { x: Math.round(best.x), z: Math.round(best.z) };
}

// ───────────────────────────────────────────────────────────── groups

/** Clamp one group's numbers. Kind and entrance must already be legal. */
export function clampGroup(g: SpawnGroup, waveIndex: number): SpawnGroup {
  const boss = isBoss(g.kind);
  const out: SpawnGroup = {
    kind: g.kind,
    count: clamp(Math.round(Number.isFinite(g.count) ? g.count : 1), 1, boss ? 1 : PLAN_LIMITS.maxGroupCount),
    interval: round2(
      clamp(Number.isFinite(g.interval) ? g.interval : defaultInterval(g.kind), minInterval(g.kind), PLAN_LIMITS.maxInterval),
    ),
    delay: round2(clamp(Number.isFinite(g.delay) ? g.delay : 0, 0, maxWaveDuration(waveIndex))),
    entrance: g.entrance,
  };
  if (g.elite && !boss && waveIndex >= ELITE.firstWave) out.elite = true;
  return out;
}

/** Trim counts, roughly in proportion, until threat and unit caps hold. Order is preserved. */
export function trimGroups(groups: SpawnGroup[], budget: number, issues: string[] = []): SpawnGroup[] {
  const cap = safeBudget(budget);
  let list = groups.map((g) => ({ ...g }));
  const cost = (): number => list.reduce((s, g) => s + groupCost(g), 0);
  const units = (): number => list.reduce((s, g) => s + g.count, 0);
  const threat = cost();
  if (threat <= cap && units() <= PLAN_LIMITS.maxEnemies) return list;
  if (threat > cap) issues.push(`threat ${Math.round(threat)} over budget ${Math.round(cap)}: trimmed`);
  else issues.push(`${units()} units over the cap of ${PLAN_LIMITS.maxEnemies}: trimmed`);

  // A unit the budget cannot buy at all loses its elite status, then its place.
  list = list.filter((g) => {
    if (unitThreat(g.kind, g.elite) <= cap) return true;
    if (g.elite && unitThreat(g.kind) <= cap) {
      delete g.elite;
      return true;
    }
    issues.push(`one ${g.kind} costs more than the whole budget: dropped`);
    return false;
  });
  const wanted = list.map((g) => g.count);
  const f = Math.min(1, cap / Math.max(1e-9, cost()), PLAN_LIMITS.maxEnemies / Math.max(1, units()));
  for (const g of list) g.count = Math.max(1, Math.floor(g.count * f));
  while (list.length && (cost() > cap || units() > PLAN_LIMITS.maxEnemies)) {
    let worst = -1;
    for (let i = 0; i < list.length; i++) {
      if (list[i].count > 1 && (worst < 0 || groupCost(list[i]) > groupCost(list[worst]))) worst = i;
    }
    if (worst >= 0) list[worst].count--;
    else {
      // Every group is down to a single unit: the last idea in the plan goes first.
      const gone = list.pop();
      wanted.pop();
      if (gone) issues.push(`no budget left for ${gone.kind}: dropped`);
    }
  }
  // Rounding left some change; give it back to whoever lost the most.
  for (;;) {
    const left = cap - cost();
    const room = units() < PLAN_LIMITS.maxEnemies;
    let best = -1;
    let bestGap = 1e-6;
    for (let i = 0; i < list.length; i++) {
      const gap = wanted[i] * f - list[i].count;
      if (room && gap > bestGap && list[i].count < wanted[i] && unitThreat(list[i].kind, list[i].elite) <= left) {
        best = i;
        bestGap = gap;
      }
    }
    if (best < 0) return list;
    list[best].count++;
  }
}

/** Compress timing so the last spawn happens within maxWaveDuration. */
export function fitDuration(groups: SpawnGroup[], waveIndex: number, issues: string[] = []): SpawnGroup[] {
  const cap = maxWaveDuration(waveIndex);
  const end = Math.max(0, ...groups.map(groupEnd));
  if (end <= cap) return groups;
  issues.push(`wave spawns for ${Math.round(end)} s, cap is ${cap} s: compressed`);
  const f = cap / end;
  return groups.map((g) => {
    const interval = Math.max(minInterval(g.kind), Math.floor(g.interval * f * 100) / 100);
    const count = Math.min(g.count, 1 + Math.floor(cap / interval));
    const span = (count - 1) * interval;
    return { ...g, count, interval, delay: Math.max(0, Math.floor(Math.min(g.delay * f, cap - span) * 100) / 100) };
  });
}

/**
 * A mission's first flyers come as a handful, never a swarm (FIRST_FLIGHT_CAP). The largest flocks give way
 * first, bosses last, and what they cost goes to the ground troops of the same wave, up to `budget`.
 */
export function capFirstFlight(groups: SpawnGroup[], budget: number, ctx: WaveContext, issues: string[] = []): SpawnGroup[] {
  if (!isFirstFlight(ctx)) return groups;
  const cap = FIRST_FLIGHT_CAP[ctx.difficulty] ?? FIRST_FLIGHT_CAP.warden;
  const flyers = (list: readonly SpawnGroup[]): number => list.reduce((s, g) => s + (isFlyer(g.kind) ? g.count : 0), 0);
  const sent = flyers(groups);
  if (sent <= cap) return groups;
  issues.push(`first flyers of the mission: ${sent} cut to ${cap}`);
  const cost = (list: readonly SpawnGroup[]): number => list.reduce((s, g) => s + groupCost(g), 0);
  const purse = Math.min(cost(groups), safeBudget(budget));
  const list = groups.map((g) => ({ ...g }));
  for (let over = sent - cap; over > 0; over--) {
    let big: SpawnGroup | undefined;
    for (const g of list) if (isFlyer(g.kind) && g.count > 0 && (!big || (isBoss(big.kind) && !isBoss(g.kind)) || (!isBoss(g.kind) && g.count >= big.count))) big = g;
    if (big) big.count--;
  }
  const kept = list.filter((g) => g.count > 0);
  const air = kept.filter((g) => isFlyer(g.kind));
  const ground = kept.filter((g) => !isFlyer(g.kind));
  const left = purse - cost(air);
  if (!ground.some((g) => !isBoss(g.kind) && !isSupport(g.kind)) && kept.length < PLAN_LIMITS.maxGroups) {
    // Nobody walks in this plan: a dozen or so foot soldiers take the flyers' place.
    const portal = ctx.entrances?.[0]?.id;
    const walkers = availableEnemies(ctx.waveIndex, ctx.waveCount, ctx.allowedEnemies ?? [])
      .filter((k) => !isFlyer(k) && !isBoss(k) && !isSupport(k) && unitThreat(k) <= left - cost(ground));
    const fit = (k: EnemyKind): number => Math.abs((left - cost(ground)) / unitThreat(k) - 12);
    if (portal !== undefined && walkers.length) ground.push(makeGroup(walkers.reduce((a, b) => (fit(b) < fit(a) ? b : a)), 1, 0, portal));
  }
  fillBudget(ground, left, { groupCap: PLAN_LIMITS.maxGroupCount });
  return [...air, ...ground];
}

/** Kind/entrance legality is the caller's job; everything numeric is settled here. With `ctx` the first-flight cap applies. */
export function legalizeGroups(
  groups: SpawnGroup[], budget: number, waveIndex: number, issues: string[] = [], ctx?: WaveContext,
): SpawnGroup[] {
  let clamped = groups.slice(0, PLAN_LIMITS.maxGroups).map((g) => clampGroup(g, waveIndex));
  if (ctx) clamped = capFirstFlight(clamped, budget, ctx, issues);
  const fitted = fitDuration(trimGroups(clamped, budget, issues), waveIndex, issues);
  return fitted.sort((a, b) => a.delay - b.delay);
}

/** Last resort when nothing else produced a unit: the cheapest thing this mission allows. */
export function emergencyGroup(ctx: WaveContext): SpawnGroup {
  const portal = ctx.entrances?.[0]?.id; // a malformed context must not throw here
  const lane = ctx.airLanes?.[0];
  let best: SpawnGroup | undefined;
  for (const kind of ctx.allowedEnemies ?? []) {
    if (!Object.hasOwn(ENEMIES, kind)) continue;
    const entrance = isFlyer(kind) ? lane : portal;
    if (entrance === undefined) continue;
    if (!best || unitThreat(kind) < unitThreat(best.kind)) best = { kind, count: 1, interval: defaultInterval(kind), delay: 0, entrance };
  }
  best ??= { kind: 'skitter', count: 1, interval: defaultInterval('skitter'), delay: 0, entrance: portal ?? 'A' };
  const max = isBoss(best.kind) ? 1 : isFlyer(best.kind) && isFirstFlight(ctx) ? FIRST_FLIGHT_CAP[ctx.difficulty] ?? 4 : 12;
  best.count = clamp(Math.floor(safeBudget(ctx.budget) / unitThreat(best.kind)), 1, max);
  return best;
}

// ───────────────────────────────────────────────────────────── stratagems

const unlocked = (kind: StratagemKind, ctx: WaveContext): boolean =>
  STRATAGEMS[kind].minWave <= tierForWave(ctx.waveIndex, ctx.waveCount) + 1e-6;

/** Allowed by the mission and old enough to be used this wave. An Air Raid is never the first the Warden sees of flyers: no intel announces it. */
export function usableStratagems(ctx: WaveContext): StratagemKind[] {
  return STRATAGEM_KINDS.filter((k) => ctx.allowedStratagems.includes(k) && unlocked(k, ctx) && !(k === 'air_raid' && isFirstFlight(ctx)));
}

function busiestEntrance(groups: readonly SpawnGroup[]): string | undefined {
  const by = new Map<string, number>();
  for (const g of groups) by.set(g.entrance, (by.get(g.entrance) ?? 0) + groupCost(g));
  let best: string | undefined;
  for (const [id, c] of by) if (best === undefined || c > (by.get(best) ?? 0)) best = id;
  return best;
}

/**
 * Repair a list of stratagem uses against the context and the plan's (already legal) groups.
 * Missing or bad targets are replaced with a sensible one; uses with no possible target are
 * dropped; then uses are kept in order for as long as the stratagem budget lasts.
 */
export function legalizeStratagems(
  uses: readonly StratagemUse[], groups: readonly SpawnGroup[], ctx: SizedWaveContext, issues: string[] = [],
): StratagemUse[] {
  const out: StratagemUse[] = [];
  const budget = safeBudget(ctx.stratagemBudget);
  const box = cellBounds(ctx);
  const hexed = new Set<number>();
  let spent = 0;
  for (const u of uses) {
    const drop = (why: string): void => void issues.push(`stratagem ${u.kind} dropped: ${why}`);
    if (!ctx.allowedStratagems.includes(u.kind)) { drop('not allowed here'); continue; }
    if (!unlocked(u.kind, ctx)) { drop('too early in the mission'); continue; }
    if (u.kind === 'air_raid' && isFirstFlight(ctx)) { drop('the Warden has not met a flyer yet'); continue; }
    if (out.length >= PLAN_LIMITS.maxStratagems) { drop('too many'); continue; }
    const same = out.filter((o) => o.kind === u.kind).length;
    if (same >= (u.kind === 'enrage' ? 1 : PLAN_LIMITS.maxSameStratagem)) { drop('repeated'); continue; }
    const cost = STRATAGEMS[u.kind].cost;
    if (spent + cost > budget) { drop('over the stratagem budget'); continue; }

    const time = round2(clamp(Number.isFinite(u.time) ? u.time : 0, 0, PLAN_LIMITS.maxStratagemTime));
    const use: StratagemUse = { kind: u.kind, time };
    const inBounds = (c: Vec2 | undefined): c is Vec2 =>
      !!c && Number.isFinite(c.x) && Number.isFinite(c.z) && c.x >= box.x0 && c.x <= box.x1 && c.z >= box.z0 && c.z <= box.z1;
    const given = u.cell && { x: Math.round(u.cell.x), z: Math.round(u.cell.z) };
    switch (u.kind) {
      case 'emp_storm':
      case 'spore_fog': {
        if (!ctx.towers.length) { drop('there are no towers to hit'); continue; }
        const spot = towerCluster(ctx, STRATAGEMS[u.kind].params.radius)?.cell;
        const target = inBounds(given) ? given : u.kind === 'spore_fog' ? (topKillZone(ctx) ?? spot) : spot;
        if (!target) { drop('no target'); continue; }
        if (target !== given) issues.push(`${u.kind}: target cell missing or off the map, retargeted`);
        use.cell = { x: clamp(Math.round(target.x), box.x0, box.x1), z: clamp(Math.round(target.z), box.z0, box.z1) };
        break;
      }
      case 'burrow_strike': {
        const reach = STRATAGEMS.burrow_strike.params.surfaceCells;
        const h = { x: Math.round(ctx.hearth.x), z: Math.round(ctx.hearth.z) };
        if (inBounds(given) && Math.hypot(given.x - h.x, given.z - h.z) <= reach) use.cell = given;
        else {
          if (given) issues.push('burrow_strike: must surface beside the Hearth, retargeted');
          use.cell = { x: clamp(h.x, box.x0, box.x1), z: clamp(h.z, box.z0, box.z1) };
        }
        break;
      }
      case 'tower_hex': {
        let id = u.towerId;
        if (id === undefined || hexed.has(id) || !ctx.towers.some((t) => t.id === id)) {
          const next = keyTower(ctx, hexed)?.id;
          if (next === undefined) { drop('no such tower'); continue; }
          issues.push(`tower_hex: tower ${id ?? '?'} does not exist or is already hexed, retargeted to ${next}`);
          id = next;
        }
        hexed.add(id);
        use.towerId = id;
        break;
      }
      case 'air_raid': {
        const lane = ctx.airLanes.includes(u.entrance ?? '') ? u.entrance : ctx.airLanes[0];
        if (lane === undefined) { drop('this map has no air lanes'); continue; }
        use.entrance = lane;
        break;
      }
      case 'decoy_feint':
      case 'relay_runners': {
        const id = ctx.entrances.some((e) => e.id === u.entrance) ? u.entrance : undefined;
        const portal = id ?? (u.kind === 'decoy_feint' ? ctx.entrances[0]?.id : undefined);
        if (portal !== undefined) use.entrance = portal;
        else if (u.kind === 'decoy_feint') { drop('no entrance'); continue; }
        break;
      }
      case 'blitz':
      case 'shield_escort': {
        const used = groups.some((g) => g.entrance === u.entrance);
        const id = used ? u.entrance : busiestEntrance(groups);
        if (id === undefined) { drop('no group to attach to'); continue; }
        if (!used) issues.push(`${u.kind}: nothing spawns at ${JSON.stringify(u.entrance ?? null).slice(0, 24)}, moved to ${id}`);
        use.entrance = id;
        break;
      }
      case 'enrage':
        break;
    }
    out.push(use);
    spent += cost;
  }
  return out.sort((a, b) => a.time - b.time);
}

/** Deep copy of a plan's own fields. */
export function clonePlan(p: WavePlan): WavePlan {
  return {
    ...p,
    groups: p.groups.map((g) => ({ ...g })),
    stratagems: (p.stratagems ?? []).map((s) => ({ ...s, ...(s.cell ? { cell: { ...s.cell } } : {}) })),
  };
}
