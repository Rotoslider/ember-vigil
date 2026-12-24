/**
 * Reference text for tooltips. The bridge may carry it (`HudTowerOption.description/stats`,
 * `HudWave.preview[].name/description`), with tech and mutators applied; whatever it leaves out is filled
 * from the pure tables in src/data (Mk I base values).
 */
import type { DamageType, EnemyKind, TowerKind } from '../../core/types';
import type { HudTowerOption, HudWave } from '../../core/ui';
import { ENEMIES, TOWERS, towerDps } from '../../data';
import type { IconName } from '../icons';

export interface IntelStat { icon: IconName; label: string; value: string }
export interface TowerIntel {
  description: string;
  damageType: DamageType | null;
  ground: boolean;
  air: boolean;
  stats: IntelStat[];
}

const STAT_ICON: [RegExp, IconName][] = [
  [/damage|dps|burn/i, 'damage'], [/rate|interval|salvo|barrels/i, 'rate'], [/range|leash/i, 'range'], [/splash|radius|blast/i, 'splash'], [/slow|charge|time|stagger|ramp/i, 'clock'],
  [/pierce|tow|speed/i, 'move'], [/chain/i, 'link'], [/drone/i, 'air'], [/mark/i, 'crosshair'], [/bounty/i, 'bounty'], [/type/i, 'info'], [/armou?r/i, 'shield'],
];
export const statIcon = (label: string): IconName => STAT_ICON.find(([re]) => re.test(label))?.[1] ?? 'dot';

const num = (v: number): string => (v >= 10 || Number.isInteger(v) ? String(Math.round(v)) : v.toFixed(1));
const pct = (v: number): string => `${Math.round(v * 100)}%`;

const towerCache = new Map<TowerKind, TowerIntel>();
function baseIntel(kind: TowerKind): TowerIntel {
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

/** Tooltip content of a build card: the bridge's live numbers, else base data. */
export function towerIntel(o: Pick<HudTowerOption, 'kind' | 'description' | 'stats'>): TowerIntel {
  const base = baseIntel(o.kind);
  const live = o.stats?.filter((r) => r.label !== 'Type').slice(0, 6).map((r) => ({ icon: statIcon(r.label), label: r.label, value: r.value }));
  return { ...base, description: o.description || base.description, stats: live?.length ? live : base.stats };
}

export function enemyIntel({ kind, name, description }: Pick<HudWave['preview'][number], 'name' | 'description'> & { kind: EnemyKind }): { name: string; description: string; traits: string[]; air: boolean; boss: boolean } {
  const e = ENEMIES[kind];
  const traits: string[] = [];
  if (e.flying) traits.push('Air');
  if (e.locomotion === 'burrow') traits.push('Burrows');
  if (e.armor >= 4) traits.push('Armoured');
  if (e.shield > 0) traits.push('Shielded');
  if (e.carry > 1) traits.push(`Carries ${e.carry}`);
  return { name: name || e.name, description: description || e.description, traits, air: e.flying, boss: e.size === 'boss' };
}
