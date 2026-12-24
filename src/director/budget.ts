/** Wave costs, in the units of WaveContext.budget and WaveContext.stratagemBudget. */
import type { SpawnGroup, WavePlan } from '../core/types';
import { ENEMIES, STRATAGEMS, unitThreat } from '../data';

/** Threat cost of one spawn group (elites pay ELITE.threatMult). Unknown kinds cost 0. */
export function groupCost(g: Pick<SpawnGroup, 'kind' | 'count' | 'elite'>): number {
  if (!Object.hasOwn(ENEMIES, g.kind)) return 0;
  return unitThreat(g.kind, g.elite === true) * Math.max(0, g.count);
}

/** Total price of a plan. Units brought by stratagems are free by design (see data/README.md). */
export function planCost(plan: Pick<WavePlan, 'groups' | 'stratagems'>): { threat: number; stratagem: number } {
  let threat = 0;
  let stratagem = 0;
  for (const g of plan.groups) threat += groupCost(g);
  for (const s of plan.stratagems) stratagem += Object.hasOwn(STRATAGEMS, s.kind) ? STRATAGEMS[s.kind].cost : 0;
  return { threat, stratagem };
}
