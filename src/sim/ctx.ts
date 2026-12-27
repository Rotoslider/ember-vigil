/** Shared simulation context (one per Sim) plus small plain-data helpers. Internal to src/sim. */
import { DAMAGE_TYPES, ENEMY_KINDS, TOWER_KINDS } from '../core/types';
import type {
  DamageType, DifficultyDef, EnemyKind, MapDef, StratagemUse, TowerKind, WavePlan,
} from '../core/types';
import type { Rng } from '../core/util';
import type { ResolvedEffects } from '../data';
import type { Grid } from './grid';
import type { CoreState, EnemyState, SimEvent, SimOptions, SimState, SimStats, TowerState } from './types';

export interface EnemyPerfAcc {
  sent: number;
  killed: number;
  reachedHearth: number;
  escapedWithCore: number;
  progressSum: number;
  resolved: number;
}

/** Per-wave performance accumulators (feed WaveContext). */
export interface WaveStatsAcc {
  wave: number;
  damageByType: Record<DamageType, number>;
  killsByTower: Partial<Record<TowerKind, number>>;
  perf: Partial<Record<EnemyKind, EnemyPerfAcc>>;
  lanes: Record<string, { sum: number; n: number }>;
  killCells: Record<number, number>;
  planned: number;
  resolved: number;
}

export interface GroupRuntime { next: number; left: number }

export interface ExtraSpawn {
  kind: EnemyKind;
  left: number;
  interval: number;
  /** Wave time of the next spawn. */
  next: number;
  entrance: string;
  elite: boolean;
  /** Spawn surfaced at this world point instead of a portal (burrow strike). */
  atX: number;
  atZ: number;
  surfaced: boolean;
}

export interface StratRuntime {
  use: StratagemUse;
  /** 0 = waiting, 1 = armed/in progress, 2 = done. */
  stage: number;
  /** Wave time at which the armed stage resolves (relay release, etc). */
  at: number;
}

export interface WaveRuntime {
  plan: WavePlan | null;
  groups: GroupRuntime[];
  extras: ExtraSpawn[];
  strats: StratRuntime[];
  /** Units planned for the wave so far (groups + queued extras + summons). */
  planned: number;
  spawned: number;
  coresLost: number;
  /** Speed multiplier applied to everything alive/spawning once Enrage has fired (1 = off). */
  enrageMult: number;
  lastCountdown: number;
  /** Units promised by a pending telegraph (burrow strike) that have not surfaced yet. */
  pendingSpawns: number;
}

/** Everything mutable that is not in SimState. Plain data (snapshotted with the state). */
export interface SimPrivate {
  nextEnemyId: number;
  nextTowerId: number;
  nextProjectileId: number;
  nextDroneId: number;
  nextZoneId: number;
  /** Plans supplied with setWavePlan(). */
  plans: Record<number, WavePlan>;
  /** Scripted/fallback plans already resolved (so previews match what runs). */
  resolved: Record<number, WavePlan>;
  wave: WaveRuntime;
  cur: WaveStatsAcc;
  last: WaveStatsAcc | null;
  interestT: number;
  hitFlush: number;
}

export interface Ctx {
  opts: SimOptions;
  map: MapDef;
  grid: Grid;
  fx: ResolvedEffects;
  diff: DifficultyDef;
  mutatorScoreMult: number;
  state: SimState;
  priv: SimPrivate;
  rng: Rng;
  events: SimEvent[];
  enemyById: Map<number, EnemyState>;
  towerById: Map<number, TowerState>;
  coreById: Map<number, CoreState>;
  /** Enemy indices (into state.enemies) per cell, rebuilt every tick. */
  buckets: number[][];
  touched: number[];
  /** Enemies created mid-tick (brood spawn, summons); appended at the end of the tick. */
  pending: EnemyState[];
  /** Set when towers changed; aura/buff caches refresh on the next tick. */
  towersDirty: boolean;
}

export function emit(ctx: Ctx, ev: SimEvent): void {
  ctx.events.push(ev);
}

export function newWaveStats(wave: number): WaveStatsAcc {
  const damageByType = {} as Record<DamageType, number>;
  for (const t of DAMAGE_TYPES) damageByType[t] = 0;
  return { wave, damageByType, killsByTower: {}, perf: {}, lanes: {}, killCells: {}, planned: 0, resolved: 0 };
}

export function perfOf(acc: WaveStatsAcc, kind: EnemyKind): EnemyPerfAcc {
  return (acc.perf[kind] ??= { sent: 0, killed: 0, reachedHearth: 0, escapedWithCore: 0, progressSum: 0, resolved: 0 });
}

export function newStats(): SimStats {
  const damageByType = {} as Record<DamageType, number>;
  for (const t of DAMAGE_TYPES) damageByType[t] = 0;
  const byTower = {} as SimStats['byTower'];
  for (const k of TOWER_KINDS) byTower[k] = { built: 0, kills: 0, damage: 0 };
  const byEnemy = {} as SimStats['byEnemy'];
  for (const k of ENEMY_KINDS) byEnemy[k] = { spawned: 0, killed: 0, escaped: 0, escapedWithCore: 0, coresTaken: 0, reachedHearth: 0 };
  return {
    kills: 0, escaped: 0, escapedWithCore: 0, coresLost: 0, fluxEarned: 0, fluxSpent: 0, towersBuilt: 0, towersSold: 0,
    wavesCleared: 0, flawlessWaves: 0, threatKilled: 0, earlySeconds: 0, damageByType, byTower, byEnemy,
  };
}

/** Deep copy of plain data (objects, arrays, primitives). */
export function deepClone<T>(v: T): T {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) {
    const out = new Array(v.length);
    for (let i = 0; i < v.length; i++) out[i] = deepClone(v[i]);
    return out as unknown as T;
  }
  const out: Record<string, unknown> = {};
  const src = v as Record<string, unknown>;
  for (const k in src) out[k] = deepClone(src[k]);
  return out as T;
}

const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);

/** Order-sensitive FNV-style hash of plain data; numbers are hashed bit-exactly. */
export function hashData(v: unknown, seed = 2166136261): number {
  let h = seed >>> 0;
  const mix = (n: number): void => {
    h ^= n;
    h = Math.imul(h, 16777619) >>> 0;
  };
  const walk = (x: unknown): void => {
    switch (typeof x) {
      case 'number':
        f64[0] = x === 0 ? 0 : x; // −0 and +0 hash alike
        mix(u32[0]);
        mix(u32[1]);
        break;
      case 'boolean':
        mix(x ? 3 : 5);
        break;
      case 'string':
        mix(x.length + 7);
        for (let i = 0; i < x.length; i++) mix(x.charCodeAt(i));
        break;
      case 'undefined':
        mix(11);
        break;
      case 'object':
        if (x === null) mix(13);
        else if (Array.isArray(x)) {
          mix(x.length + 17);
          for (let i = 0; i < x.length; i++) walk(x[i]);
        } else {
          const o = x as Record<string, unknown>;
          for (const k of Object.keys(o).sort()) {
            walk(k);
            walk(o[k]);
          }
          mix(19);
        }
        break;
      default:
        mix(23);
    }
  };
  walk(v);
  return h >>> 0;
}

export const sq = (v: number): number => v * v;

/** Shortest signed angle from a to b. */
export function angleDelta(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  else if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Turn `a` toward `b` by at most `maxStep`. */
export function turnToward(a: number, b: number, maxStep: number): number {
  const d = angleDelta(a, b);
  if (d > maxStep) return a + maxStep;
  if (d < -maxStep) return a - maxStep;
  return a + d;
}

/** sqrt-based replacements for Math.hypot (which is several times slower in V8 and sits in hot loops). */
export const hyp2 = (a: number, b: number): number => Math.sqrt(a * a + b * b);
export const hyp3 = (a: number, b: number, c: number): number => Math.sqrt(a * a + b * b + c * c);
