/**
 * EMBER VIGIL — difficulty table.
 *
 * Field semantics (the contract comment only says "multipliers"; this is how the data module means them):
 *   enemyHp / enemySpeed  multiply EnemyDef.hp (and shield) / speed.
 *   enemyCount            multiplies group counts of SCRIPTED waves (nearest unit, min 1; see authoredWave() in authored.ts).
 *   directorBudget        multiplies waveBudget() for adaptive / unbound directors. A wave uses one
 *                         or the other, never both.
 *   bounty                multiplies kill bounty and wave-clear bonus.
 *   startFlux             MULTIPLIER on MissionDef.startFlux (see startFlux() in economy.ts).
 *   interest              absolute base rate per 10 s interest tick with every core at home.
 *   cunning               0–1; scales stratagemBudget(), elite chance and how hard the heuristic
 *                         director counter-picks.
 *   coreDelta             cores added to / removed from MapDef.coreCount (never below 1).
 */
import type { DifficultyDef, DifficultyId } from '../core/types';

export const DIFFICULTY: Record<DifficultyId, DifficultyDef> = {
  recruit: {
    id: 'recruit',
    name: 'Recruit',
    description: 'A forgiving posting. Softer Chorus, generous flux, a spare Ember and a director that rarely gets clever.',
    enemyHp: 0.75,
    enemySpeed: 0.92,
    enemyCount: 0.85,
    bounty: 1.15,
    startFlux: 1.25,
    interest: 0.015,
    directorBudget: 0.85,
    cunning: 0.2,
    coreDelta: 1,
  },
  warden: {
    id: 'warden',
    name: 'Warden',
    description: 'The intended experience. The Chorus adapts to what you build and expects you to adapt back.',
    enemyHp: 1,
    enemySpeed: 1,
    enemyCount: 1,
    bounty: 1,
    startFlux: 1,
    interest: 0.012,
    directorBudget: 1,
    cunning: 0.5,
    coreDelta: 0,
  },
  veteran: {
    id: 'veteran',
    name: 'Veteran',
    description: 'Tougher, faster, more numerous — and the director counters your favourite towers on purpose.',
    enemyHp: 1.35,
    enemySpeed: 1.05,
    enemyCount: 1.1,
    bounty: 0.92,
    startFlux: 0.9,
    interest: 0.01,
    directorBudget: 1.15,
    cunning: 0.75,
    coreDelta: 0,
  },
  nightmare: {
    id: 'nightmare',
    name: 'Nightmare',
    description: 'The Chorus at full voice. One Ember fewer, thin margins, and every stratagem it knows.',
    enemyHp: 1.65,
    enemySpeed: 1.1,
    enemyCount: 1.2,
    bounty: 0.85,
    startFlux: 0.85,
    interest: 0.008,
    directorBudget: 1.25,
    cunning: 0.95,
    coreDelta: -1,
  },
};

/** Score multiplier per difficulty (not part of the frozen DifficultyDef contract). */
export const DIFFICULTY_SCORE_MULT: Record<DifficultyId, number> = {
  recruit: 0.75,
  warden: 1,
  veteran: 1.4,
  nightmare: 2,
};

/** Accept either an id or a def wherever a difficulty is needed. */
export function difficultyOf(d: DifficultyId | DifficultyDef): DifficultyDef {
  return typeof d === 'string' ? DIFFICULTY[d] : d;
}
