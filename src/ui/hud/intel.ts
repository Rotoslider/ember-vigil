/**
 * Static reference text for tooltips (descriptions, base stats, enemy names). The bridge carries only
 * live state, so this one file reads the pure data tables in src/data. Everything here is Mk I base
 * data: live values (after tech, mutators, buffs) come from `hud.selection.stats`.
 */
import type { AbilityKind, EnemyKind, TowerKind } from '../../core/types';
import { ABILITIES, ENEMIES, TOWERS, towerDps } from '../../data';
import type { IconName } from '../icons';

export interface IntelStat { icon: IconName; label: string; value: string }
export interface TowerIntel {
  description: string;
  damageType: string | null;
  ground: boolean;
  air: boolean;
  stats: IntelStat[];
}

const num = (v: number): string => (v >= 10 || Number.isInteger(v) ? String(Math.round(v)) : v.toFixed(1));
const pct = (v: number): string => `${Math.round(v * 100)}%`;

const towerCache = new Map<TowerKind, TowerIntel>();
export function towerIntel(kind: TowerKind): TowerIntel {
  const hit = towerCache.get(kind);
  if (hit) return hit;
  const d = TOWERS[kind];
  const s = d.levels[0];
  const p = s.params ?? {};
  const stats: IntelStat[] = [];
  const dps = towerDps(kind, 0);
  if (dps > 0) stats.push({ icon: 'damage', label: 'Damage/s', value: num(dps) });
  if (p.slowPct) stats.push({ icon: 'clock', label: 'Slow', value: pct(p.slowPct) });
  if (p.markPct) stats.push({ icon: 'crosshair', label: 'Mark', value: `+${pct(p.markPct)}` });
  if (p.bountyPct) stats.push({ icon: 'bounty', label: 'Bounty', value: `+${pct(p.bountyPct)}` });
  stats.push({ icon: 'range', label: 'Range', value: s.minRange ? `${num(s.minRange)}–${num(s.range)} m` : `${num(s.range)} m` });
  if (s.fireInterval > 0) stats.push({ icon: 'rate', label: 'Interval', value: `${s.fireInterval.toFixed(s.fireInterval < 1 ? 2 : 1)} s` });
  if (s.splash) stats.push({ icon: 'splash', label: 'Splash', value: `${num(s.splash)} m` });
  if (p.pierce) stats.push({ icon: 'move', label: 'Pierce', value: num(p.pierce) });
  if (p.chains) stats.push({ icon: 'link', label: 'Chains', value: num(p.chains) });
  if (p.drones) stats.push({ icon: 'air', label: 'Drones', value: num(p.drones) });
  const out: TowerIntel = { description: d.description, damageType: d.damageType, ground: d.targets.ground, air: d.targets.air, stats: stats.slice(0, 4) };
  towerCache.set(kind, out);
  return out;
}

export function enemyIntel(kind: EnemyKind): { name: string; description: string; traits: string[] } {
  const e = ENEMIES[kind];
  const traits: string[] = [];
  if (e.flying) traits.push('Air');
  if (e.locomotion === 'burrow') traits.push('Burrows');
  if (e.armor >= 4) traits.push('Armoured');
  if (e.shield > 0) traits.push('Shielded');
  if (e.carry > 1) traits.push(`Carries ${e.carry}`);
  return { name: e.name, description: e.description, traits };
}

export const abilityCooldown = (kind: AbilityKind): number => ABILITIES[kind].cooldown;
