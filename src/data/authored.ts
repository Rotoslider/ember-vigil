/**
 * An authored wave → what actually runs. This is the only place where counts are scaled by difficulty,
 * difficulty-gated groups are dropped and elites are rolled, and it happens once: the sim calls it when it
 * resolves a wave (preview, WaveContext.scripted, spawn). Directors and the harness work on the result.
 */
import { DIFFICULTIES } from '../core/types';
import type { DifficultyDef, DifficultyId, SpawnGroup, WavePlan } from '../core/types';
import { Rng } from '../core/util';
import { difficultyOf } from './difficulty';
import { ENEMIES } from './enemies';

/** Does this group exist at this difficulty (SpawnGroup.minDifficulty / maxDifficulty)? */
export function groupExists(g: Pick<SpawnGroup, 'minDifficulty' | 'maxDifficulty'>, difficulty: DifficultyId): boolean {
  const at = DIFFICULTIES.indexOf(difficulty);
  return !(g.minDifficulty && at < DIFFICULTIES.indexOf(g.minDifficulty)) && !(g.maxDifficulty && at > DIFFICULTIES.indexOf(g.maxDifficulty));
}

export interface AuthoredWaveOptions {
  difficulty: DifficultyId | DifficultyDef;
  /** Extra count multiplier (mutators). Default 1. */
  countMult?: number;
  /** Chance that a group without an `elite` field is elite, all of it. Default 0: no rolls. */
  eliteChance?: number;
  /** Seed of the elite rolls. */
  seed?: number;
}

/**
 * Counts round to the nearest unit, at least one; bosses stay single. Every group takes its elite roll in
 * authored order, also the ones that do not exist here, so gating a group never changes its neighbours.
 * If the gates would leave nothing, they are ignored: a wave is never empty.
 */
export function authoredWave(src: WavePlan, o: AuthoredWaveOptions): WavePlan {
  const def = difficultyOf(o.difficulty);
  const scale = def.enemyCount * (o.countMult ?? 1);
  const p = o.eliteChance ?? 0;
  const rng = new Rng(o.seed ?? 0);
  const gated = src.groups.some((g) => groupExists(g, def.id));
  const groups: SpawnGroup[] = [];
  for (const raw of src.groups) {
    const { minDifficulty: _min, maxDifficulty: _max, ...g } = raw;
    const boss = ENEMIES[g.kind]?.size === 'boss';
    if (!boss) g.count = Math.max(1, Math.round(g.count * scale));
    if (g.elite === undefined && !boss && p > 0) g.elite = rng.chance(p);
    if (!gated || groupExists(raw, def.id)) groups.push(g);
  }
  return {
    ...src,
    groups,
    stratagems: (src.stratagems ?? []).map((s) => ({ ...s, ...(s.cell ? { cell: { ...s.cell } } : {}) })),
  };
}
