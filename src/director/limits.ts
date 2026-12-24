/** Hard limits every plan obeys, whoever wrote it. */
import type { DifficultyId, EnemyKind, EnemySize } from '../core/types';
import { ENEMIES } from '../data';
import { clamp } from '../core/util';

export const PLAN_LIMITS = {
  maxGroups: 24,
  /** Units in one group. */
  maxGroupCount: 60,
  /** Units in one wave (stratagem units not included; the engine targets ~300 on the field). */
  maxEnemies: 260,
  maxInterval: 12,
  maxStratagems: 6,
  maxSameStratagem: 2,
  /** Latest StratagemUse.time — units are still walking after the last spawn. */
  maxStratagemTime: 180,
  tauntChars: 160,
  intentChars: 120,
  reasoningChars: 420,
} as const;

/** Most flyers in the first wave of a mission that has any: the Warden may not own a gun that looks up yet. */
export const FIRST_FLIGHT_CAP: Record<DifficultyId, number> = { recruit: 3, warden: 4, veteran: 6, nightmare: 8 };

const MIN_INTERVAL: Record<EnemySize, number> = { small: 0.25, medium: 0.5, large: 0.9, huge: 2.5, boss: 8 };

/** Tightest legal spacing for a kind — keeps bodies from spawning inside each other. */
export const minInterval = (kind: EnemyKind): number => MIN_INTERVAL[ENEMIES[kind].size];

/** Comfortable default spacing for a kind. */
export const defaultInterval = (kind: EnemyKind): number =>
  ({ small: 0.55, medium: 1.2, large: 2.4, huge: 6, boss: 12 })[ENEMIES[kind].size];

/** Seconds within which the last unit of a wave must have spawned. */
export const maxWaveDuration = (waveIndex: number): number => clamp(45 + 3 * waveIndex, 45, 110);

export const isBoss = (kind: EnemyKind): boolean => ENEMIES[kind].size === 'boss';
export const isFlyer = (kind: EnemyKind): boolean => ENEMIES[kind].flying;
export const round2 = (v: number): number => Math.round(v * 100) / 100;
/** Seconds after wave start at which the group's last unit spawns. */
export const groupEnd = (g: { count: number; interval: number; delay: number }): number =>
  g.delay + Math.max(0, g.count - 1) * g.interval;
