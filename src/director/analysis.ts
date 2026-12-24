/**
 * Reads a WaveContext the way an opponent would: what does this defence kill badly, which door is
 * weak, what just worked. Produces weights and named insights; decides nothing.
 */
import { CELL, DAMAGE_TYPES, ENEMY_KINDS, TOWER_KINDS } from '../core/types';
import type { DamageType, EnemyKind, StratagemKind, TowerKind, TowerReport, Vec2, WaveContext } from '../core/types';
import { clamp, clamp01, lerp, smoothstep } from '../core/util';
import { ENEMIES, TOWERS, timeToKill, towerCanTarget, towerEffectiveDps, towerNominalTargets, towerParam, towerTotalCost } from '../data';
import { keyTower, topKillZone, towerCluster } from './sanitize';
import type { TauntKey } from './taunts';

export interface Insight {
  key: TauntKey;
  /** 0–1. */
  strength: number;
  /** Observation as a clause, e.g. "Kinetic fire does 80% of your work". */
  because: string;
  kinds: Partial<Record<EnemyKind, number>>;
  stratagems: Partial<Record<StratagemKind, number>>;
}

export interface DefenseProfile {
  /** Share of the Warden's damage by type; last wave's results blended with what stands now. */
  damageShare: Record<DamageType, number>;
  /** >0: this defence is worse than a balanced one at killing the kind (log2 scale, ±2.5). */
  weakness: Record<EnemyKind, number>;
  /** Relative attractiveness of each entrance (sums to 1), before cunning is applied. */
  laneAppeal: Record<string, number>;
  /** 0–1 share of the defence that faces each entrance (sums to 1). */
  laneDefense: Record<string, number>;
  /** Cell where most of the last wave died. */
  killZone?: Vec2;
  /** Strongest first. */
  insights: Insight[];
}

const level = (t: Pick<TowerReport, 'level'>): number => clamp(Math.round(t.level) || 0, 0, 2);
const pct = (v: number): string => `${Math.round(v * 100)}%`;

// Static table lookups (tower × mark × enemy); caching does not affect determinism.
const rateCache = new Map<string, number>();

/** Threat per second one tower removes from a stream of `enemy`, times how long it holds it in range. */
function clearRate(tower: TowerKind, lv: number, enemy: EnemyKind): number {
  const key = `${tower}${lv}${enemy}`;
  const hit = rateCache.get(key);
  if (hit !== undefined) return hit;
  const def = TOWERS[tower];
  const s = def.levels[lv];
  const e = ENEMIES[enemy];
  let v = 0;
  if (def.damageType && towerCanTarget(tower, lv, e.flying)) {
    const ttk = timeToKill(tower, lv, enemy, { maxTime: 150 });
    // One shot cannot kill faster than the gun cycles.
    let cycle = s.fireInterval;
    if (def.attack === 'chain') cycle = towerParam(tower, lv, 'chargeTime', 1);
    if (def.attack === 'missile') cycle /= Math.max(1, towerParam(tower, lv, 'salvo', 1));
    const crowd = e.threat <= 9 ? 1 : e.threat <= 32 ? 0.5 : 0;
    const targets = lerp(1, towerNominalTargets(tower, lv), crowd);
    if (Number.isFinite(ttk)) v = ((e.threat * targets) / Math.max(ttk, cycle, 0.05)) * (s.range / e.speed);
    if (e.locomotion === 'burrow' && tower !== 'quake') v *= 0.25;
    if (enemy === 'shade') v *= 0.6;
  }
  rateCache.set(key, v);
  return v;
}

const REFERENCE: readonly TowerKind[] = ['sentry', 'scorch', 'lance', 'rail', 'quake', 'mortar', 'javelin', 'arc'];
let referenceCache: Record<EnemyKind, number> | undefined;
function reference(): Record<EnemyKind, number> {
  if (referenceCache) return referenceCache;
  const r = {} as Record<EnemyKind, number>;
  for (const k of ENEMY_KINDS) {
    r[k] = REFERENCE.reduce((s, t) => s + clearRate(t, 0, k) / towerTotalCost(t, 0), 0) / REFERENCE.length;
  }
  return (referenceCache = r);
}

function weaknessOf(towers: readonly TowerReport[]): Record<EnemyKind, number> {
  const out = {} as Record<EnemyKind, number>;
  const ref = reference();
  const ratio = {} as Record<EnemyKind, number>;
  let mean = 0;
  for (const k of ENEMY_KINDS) {
    ratio[k] = towers.reduce((s, t) => s + clearRate(t.kind, level(t), k), 0) / Math.max(1e-9, ref[k]);
    mean += ratio[k] / ENEMY_KINDS.length;
  }
  for (const k of ENEMY_KINDS) {
    out[k] = mean <= 0 ? 0 : ratio[k] <= 0 ? 2.5 : clamp(Math.log2(mean / ratio[k]), -2.5, 2.5);
  }
  return out;
}

function shares(ctx: WaveContext, towers: readonly TowerReport[]): { share: Record<DamageType, number>; known: number } {
  const zero = (): Record<DamageType, number> =>
    Object.fromEntries(DAMAGE_TYPES.map((t) => [t, 0])) as Record<DamageType, number>;
  const norm = (r: Record<DamageType, number>): number => {
    const sum = DAMAGE_TYPES.reduce((s, t) => s + r[t], 0);
    if (sum > 0) for (const t of DAMAGE_TYPES) r[t] /= sum;
    return sum;
  };
  const built = zero();
  for (const t of towers) {
    const type = TOWERS[t.kind].damageType;
    if (type) built[type] += towerEffectiveDps(t.kind, level(t));
  }
  const seen = zero();
  for (const t of DAMAGE_TYPES) {
    const v = ctx.damageByType[t];
    if (v !== undefined && Number.isFinite(v)) seen[t] = Math.max(0, v);
  }
  const hasBuilt = norm(built) > 0;
  const hasSeen = norm(seen) > 0;
  if (hasBuilt && hasSeen) {
    for (const t of DAMAGE_TYPES) built[t] = 0.5 * built[t] + 0.5 * seen[t];
    return { share: built, known: 1 };
  }
  if (hasBuilt) return { share: built, known: 1 };
  if (hasSeen) return { share: seen, known: 1 };
  // Nothing on the field yet: fall back on what the Chorus remembers about this Warden's habits.
  const habit = zero();
  const text = ctx.memory.slice(0, 12).join(' ').toLowerCase();
  for (const k of TOWER_KINDS) {
    const type = TOWERS[k].damageType;
    if (type && text.includes(TOWERS[k].name.toLowerCase())) habit[type] += 1;
  }
  return { share: habit, known: norm(habit) > 0 ? 0.5 : 0 };
}

/** Distance (cells) from p to the straight line entrance → Hearth. */
function segmentDistance(p: Vec2, a: Vec2, b: Vec2): { d: number; t: number } {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len2 = dx * dx + dz * dz;
  const t = len2 > 0 ? clamp01(((p.x - a.x) * dx + (p.z - a.z) * dz) / len2) : 0;
  return { d: Math.hypot(p.x - a.x - t * dx, p.z - a.z - t * dz), t };
}

/** How much of the point p belongs to each entrance's lane, in ctx.entrances order (sums to 1). */
function laneShares(ctx: WaveContext, p: Vec2): number[] {
  const w = ctx.entrances.map((e) => {
    const { d, t } = segmentDistance(p, e, ctx.hearth);
    return Math.exp(-((d / 5) ** 2)) * (1.15 - 0.9 * t) + 1e-4;
  });
  const sum = w.reduce((a, b) => a + b, 0);
  return w.map((v) => v / sum);
}

/** False when a cell clearly guards some other entrance than this one. */
export function onLane(ctx: WaveContext, entrance: string, cell: Vec2): boolean {
  const i = ctx.entrances.findIndex((e) => e.id === entrance);
  return i < 0 || laneShares(ctx, cell)[i] >= 0.5 / ctx.entrances.length;
}

function lanes(ctx: WaveContext, towers: readonly TowerReport[]): { defense: Record<string, number>; appeal: Record<string, number> } {
  const defense: Record<string, number> = {};
  const appeal: Record<string, number> = {};
  const n = ctx.entrances.length;
  if (!n) return { defense, appeal };
  const guns: Record<string, number> = {};
  const kills: Record<string, number> = {};
  // Each tower / kill belongs to the lanes it is near; whatever sits at the Hearth is shared.
  const deal = (into: Record<string, number>, p: Vec2, amount: number): void => {
    const w = laneShares(ctx, p);
    ctx.entrances.forEach((e, i) => (into[e.id] = (into[e.id] ?? 0) + amount * w[i]));
  };
  for (const e of ctx.entrances) guns[e.id] = kills[e.id] = 0;
  let gunSum = 0;
  let killSum = 0;
  for (const t of towers) {
    const v = towerTotalCost(t.kind, level(t));
    deal(guns, t, v);
    gunSum += v;
  }
  for (const k of ctx.killZones) {
    if (!(k.kills > 0)) continue;
    deal(kills, k, k.kills);
    killSum += k.kills;
  }
  const seen = ctx.entrances.map((e) => ctx.lanePressure[e.id]).filter((v) => Number.isFinite(v));
  const meanPressure = seen.length ? seen.reduce((a, b) => a + b, 0) / seen.length : 0.5;
  const lengths = ctx.entrances.map((e) => (e.pathLength > 0 ? e.pathLength : 1));
  const meanLen = lengths.reduce((a, b) => a + b, 0) / n;
  let sum = 0;
  ctx.entrances.forEach((e, i) => {
    const g = gunSum > 0 ? guns[e.id] / gunSum : 1 / n;
    const k = killSum > 0 ? kills[e.id] / killSum : g;
    defense[e.id] = 0.6 * g + 0.4 * k;
    const p = Number.isFinite(ctx.lanePressure[e.id]) ? ctx.lanePressure[e.id] : meanPressure;
    const score = -1.6 * (defense[e.id] * n - 1) + 1.6 * (p - meanPressure) + 0.4 * (1 - lengths[i] / meanLen);
    appeal[e.id] = Math.exp(clamp(score, -4, 4));
    sum += appeal[e.id];
  });
  for (const e of ctx.entrances) appeal[e.id] /= sum;
  return { defense, appeal };
}

const FLYERS = { wisp: 1, manta: 1.1, seraph: 1 } as const;

export function analyzeDefense(ctx: WaveContext): DefenseProfile {
  const towers = ctx.towers.filter((t) => Object.hasOwn(TOWERS, t.kind));
  const { share, known } = shares(ctx, towers);
  const weakness = weaknessOf(towers);
  const { defense, appeal } = lanes(ctx, towers);
  const insights: Insight[] = [];
  const add = (
    key: TauntKey, strength: number, because: string,
    kinds: Insight['kinds'], stratagems: Insight['stratagems'] = {},
  ): void => {
    if (strength > 0.05) insights.push({ key, strength: clamp01(strength), because, kinds, stratagems });
  };
  const byKind = (k: TowerKind): number =>
    towers.reduce((s, t) => s + (t.kind === k ? towerEffectiveDps(k, level(t)) : 0), 0);
  const dps = towers.reduce((s, t) => s + towerEffectiveDps(t.kind, level(t)), 0);
  const typed = (t: DamageType, lo: number, hi: number): number => smoothstep(lo, hi, share[t]) * known;
  const did = (t: DamageType, name: string): string =>
    known >= 1 ? `${name} does ${pct(share[t])} of your work` : `we remember how you favour ${name.toLowerCase()}`;

  // ── damage types. Rails pierce armor, so only the rest of the kinetic share invites plates.
  const guns = byKind('sentry') + byKind('rail');
  const blunt = guns > 0 ? byKind('sentry') / guns : 1;
  add('kinetic', typed('kinetic', 0.3, 0.7) * blunt, did('kinetic', 'Kinetic fire'), { husk: 1.2, crusher: 1, manta: 0.6 });
  add('energy', typed('energy', 0.25, 0.6), did('energy', 'Beam fire'), { warder: 1.3, hexer: 0.7, skitter: 0.4, mender: 0.3 }, { shield_escort: 1 });
  add('thermal', typed('thermal', 0.3, 0.65), did('thermal', 'Flame'), { husk: 0.9, burrower: 0.8, crusher: 0.7, wisp: 0.3 }, { spore_fog: 0.3 });
  add('explosive', typed('explosive', 0.3, 0.65), did('explosive', 'Artillery'), { dart: 1, wisp: 0.5, shade: 0.5, burrower: 0.4 }, { blitz: 0.5 });
  add('electric', typed('electric', 0.3, 0.65), did('electric', 'Lightning'), { husk: 0.8, crusher: 0.8, burrower: 0.8, manta: 0.4, warder: -1, hexer: -0.8 });
  add('seismic', typed('seismic', 0.25, 0.6), did('seismic', 'Ground shock'), { mender: 0.8, hexer: 0.9, wisp: 0.6, manta: 0.6, burrower: -1, crusher: -0.5 }, { air_raid: 0.5 });

  // ── sky
  if (ctx.airLanes.length && dps > 0) {
    const reach = towers.reduce((s, t) => {
      const d = towerEffectiveDps(t.kind, level(t));
      return s + (t.kind === 'javelin' ? d * 1.5 : towerCanTarget(t.kind, level(t), true) ? d * 0.6 : 0);
    }, 0) / dps;
    add('noAir', 1 - smoothstep(0.05, 0.35, reach),
      reach <= 0.001 ? 'Nothing you have built can hit a flyer' : 'Very little of your defence can hit a flyer',
      FLYERS, { air_raid: 1.2 });
    const jav = byKind('javelin') / dps;
    add('skyguard', 0.8 * smoothstep(0.2, 0.5, jav), `${pct(jav)} of your firepower only watches the sky`,
      { wisp: -1.5, manta: -1.5, thrall: 0.5, husk: 0.4, shade: 0.3 }, { air_raid: -1 });
  }

  // ── lanes and kill zones
  const ids = ctx.entrances.map((e) => e.id);
  const killSum = ctx.killZones.reduce((s, k) => s + Math.max(0, k.kills), 0);
  if (ids.length > 1 && (towers.length || killSum > 0)) {
    const hard = ids.reduce((a, b) => (defense[b] > defense[a] ? b : a));
    const excess = defense[hard] * ids.length - 1;
    add('lane', 0.85 * smoothstep(0.15, 0.8, excess), `Entrance ${hard} faces ${pct(defense[hard])} of your defence`, {}, { decoy_feint: 0.8 });
  }
  const zone = topKillZone(ctx);
  if (zone && killSum >= 5) {
    const top = Math.max(...ctx.killZones.map((k) => k.kills)) / killSum;
    add('killzone', smoothstep(0.25, 0.7, top) * (ids.length > 1 ? 0.6 : 1), `${pct(top)} of our dead fell in one place`,
      { burrower: 1.1, wisp: 0.3, manta: 0.3 }, { burrow_strike: 1.1, spore_fog: 0.9 });
  }

  // ── cores
  const c = ctx.cores;
  const adrift = Math.max(0, c.loose) + Math.max(0, c.carried);
  const reached = Object.values(ctx.enemyPerformance).reduce((s, p) => s + (p?.reachedHearth ?? 0), 0);
  if (adrift > 0) add('loose', 0.6 + 0.15 * adrift, `${adrift} of your cores left the Hearth`, { dart: 1.4, wisp: 0.4 }, { relay_runners: 1.4 });
  else if (reached > 0) add('loose', Math.min(0.6, 0.25 + 0.05 * reached), 'Some of us touched the Hearth last time', { dart: 1 }, { relay_runners: 1 });

  // ── control and support
  const slow = towers.reduce((s, t) => s + (t.kind === 'stasis' ? towerParam('stasis', level(t), 'slowPct', 0) : 0), 0) / Math.max(1, ids.length);
  add('slow', smoothstep(0.1, 0.6, slow), 'Your stasis fields hold us in your guns too long', { dart: 0.7, skitter: 0.3 }, { blitz: 1.4, enrage: 0.6 });
  if (towers.length >= 4 && !towers.some((t) => t.kind === 'beacon')) {
    add('stealth', 0.45, 'You have no Beacon to reveal us', { shade: 0.9 });
  }

  // ── concentration
  const cluster = towerCluster(ctx, 12);
  if (cluster && towers.length >= 4) {
    add('cluster', 0.7 * smoothstep(0.35, 0.8, cluster.share), `${cluster.towers} of your towers stand within one storm`, { hexer: 0.7 }, { emp_storm: 1.3 });
  }
  const key = keyTower(ctx);
  const dmg = towers.reduce((s, t) => s + Math.max(0, t.damage), 0);
  if (key && dmg > 0 && towers.length >= 3) {
    const part = Math.max(0, key.damage) / dmg;
    add('keyTower', 0.8 * smoothstep(0.25, 0.6, part), `One ${TOWERS[key.kind]?.name ?? key.kind} does ${pct(part)} of the killing`, {}, { tower_hex: 1.4 });
  }

  // ── reinforce success
  let best: EnemyKind | undefined;
  let bestProgress = 0;
  for (const k of ENEMY_KINDS) {
    const p = ctx.enemyPerformance[k];
    if (p && p.sent > 0 && p.avgProgress > bestProgress) {
      best = k;
      bestProgress = p.avgProgress;
    }
  }
  if (best) {
    add('worked', 0.7 * smoothstep(0.45, 0.95, bestProgress), `Our ${plural(best)} got ${pct(clamp01(bestProgress))} of the way last time`, { [best]: 0.8 });
  }

  // Array.sort is stable, so ties keep the order above.
  insights.sort((a, b) => b.strength - a.strength);
  return { damageShare: share, weakness, laneAppeal: appeal, laneDefense: defense, killZone: zone, insights };
}

export const plural = (kind: EnemyKind): string => `${ENEMIES[kind].name}s`;

/**
 * Seconds for a unit to walk `fraction` of a lane. WaveContext does not state the unit of
 * pathLength; it is read as cells, like every other coordinate in the context.
 */
export function travelTime(ctx: WaveContext, entrance: string, kind: EnemyKind, fraction = 1): number {
  const e = ctx.entrances.find((p) => p.id === entrance);
  const cells = e && e.pathLength > 0 ? e.pathLength : 30;
  return (cells * CELL * fraction) / ENEMIES[kind].speed;
}

/** Rough share of the walk done when a unit from `entrance` passes a cell. */
export function laneFraction(ctx: WaveContext, entrance: string, cell: Vec2): number {
  const e = ctx.entrances.find((p) => p.id === entrance);
  return e ? segmentDistance(cell, e, ctx.hearth).t : 0.5;
}
