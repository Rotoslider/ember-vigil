/** Human/LLM-readable views of a plan. */
import type { EnemyKind, WaveContext, WavePlan } from '../core/types';
import type { Rng } from '../core/util';
import { clamp01 } from '../core/util';
import { ENEMIES, STRATAGEMS } from '../data';
import { planCost } from './budget';
import { isFirstFlight } from './sanitize';

export interface PreviewEntry { kind: EnemyKind; count: number; elite?: boolean }

/** Units in the plan's groups (stratagem units and death-spawns not included). */
export function totalEnemies(plan: Pick<WavePlan, 'groups'>): number {
  return plan.groups.reduce((s, g) => s + g.count, 0);
}

/** One line per group and stratagem, in time order. */
export function describePlan(plan: WavePlan): string {
  const cost = planCost(plan);
  const t = (v: number): string => `t+${Math.round(v)}s`;
  const lines = [
    `Wave ${plan.index + 1} [${plan.source}] — ${totalEnemies(plan)} units, ${Math.round(cost.threat)} threat, ${cost.stratagem} stratagem${plan.intent ? ` — ${plan.intent}` : ''}`,
  ];
  for (const g of [...plan.groups].sort((a, b) => a.delay - b.delay)) {
    lines.push(`  ${t(g.delay)} ${g.count}x ${g.elite ? 'elite ' : ''}${ENEMIES[g.kind].name} at ${g.entrance}, every ${g.interval}s`);
  }
  for (const s of [...plan.stratagems].sort((a, b) => a.time - b.time)) {
    const at = s.cell ? ` on cell ${s.cell.x},${s.cell.z}` : s.towerId !== undefined ? ` on tower ${s.towerId}` : s.entrance ? ` at ${s.entrance}` : '';
    lines.push(`  ${t(s.time)} ${STRATAGEMS[s.kind].name}${at}`);
  }
  if (plan.reasoning) lines.push(`  Reasoning: ${plan.reasoning}`);
  return lines.join('\n');
}

/**
 * What the Warden's intel shows, in order of arrival. accuracy 1 = the truth; lower values blur
 * counts and leave whole entries out. The largest entry is always reported, an entry that is shown says
 * truthfully whether it is elite, and nothing is ever invented. With `ctx`, the first flyers of a mission are always reported, and in true numbers.
 */
export function previewOf(plan: Pick<WavePlan, 'groups'>, accuracy: number, rng: Rng, ctx?: WaveContext): PreviewEntry[] {
  const first = !!ctx && isFirstFlight(ctx);
  const miss = 1 - clamp01(Number.isFinite(accuracy) ? accuracy : 1);
  const merged = new Map<string, PreviewEntry>();
  for (const g of [...plan.groups].sort((a, b) => a.delay - b.delay)) {
    const elite = g.elite === true;
    const key = `${g.kind}:${elite}`;
    const e = merged.get(key);
    if (e) e.count += g.count;
    else merged.set(key, { kind: g.kind, count: g.count, ...(elite ? { elite: true } : {}) });
  }
  const list = [...merged.values()];
  if (miss <= 0 || !list.length) return list;
  const biggest = list.reduce((a, b) => (b.count * ENEMIES[b.kind].threat > a.count * ENEMIES[a.kind].threat ? b : a));
  return list
    .filter((e) => e === biggest || (first && ENEMIES[e.kind].flying) || !rng.chance(miss * 0.6))
    .map((e) => {
      if (ENEMIES[e.kind].size === 'boss' || (first && ENEMIES[e.kind].flying)) return e;
      let count = Math.max(1, Math.round(e.count * (1 + rng.range(-0.6, 0.6) * miss)));
      if (miss > 0.4 && count > 10) count = Math.round(count / 5) * 5; // vague reports use round numbers
      return { ...e, count };
    });
}
