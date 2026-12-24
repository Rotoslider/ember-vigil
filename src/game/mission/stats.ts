/** Pure presentation helpers: sim TowerInfo → HUD rows, wave preview merging, refusal texts. */
import type { DamageType, TowerKind } from '../../core/types';
import type { HudStatRow, HudWave } from '../../core/ui';
import { ENEMIES, TOWERS, towerParam } from '../../data';
import type { BuildRefusal, CoreState, TowerPreview, WavePreviewEntry } from '../../sim';

const num = (v: number): string => (v >= 100 ? String(Math.round(v)) : v >= 10 ? v.toFixed(0) : v.toFixed(1).replace(/\.0$/, ''));
const pct = (v: number): string => `${Math.round(v * 100)}%`;
const DAMAGE_LABEL: Record<DamageType, string> = {
  kinetic: 'Kinetic', thermal: 'Thermal', energy: 'Energy', explosive: 'Explosive', electric: 'Electric', seismic: 'Seismic',
};

/** The one or two kind-specific numbers worth showing (key into TowerLevelStats.params). */
const EXTRA: Record<TowerKind, { label: string; key: string; fmt: (v: number) => string }[]> = {
  sentry: [{ label: 'Barrels', key: 'barrels', fmt: num }],
  scorch: [{ label: 'Burn', key: 'burnDps', fmt: (v) => `${num(v)}/s` }],
  lance: [{ label: 'Max ramp', key: 'rampMax', fmt: (v) => `×${num(v)}` }],
  stasis: [{ label: 'Slow', key: 'slowPct', fmt: pct }],
  rail: [{ label: 'Pierce', key: 'pierce', fmt: num }, { label: 'Armour ignored', key: 'armorPierce', fmt: pct }],
  quake: [{ label: 'Stagger', key: 'stagger', fmt: (v) => `${v.toFixed(2)} s` }],
  mortar: [],
  javelin: [{ label: 'Salvo', key: 'salvo', fmt: num }],
  arc: [{ label: 'Chain jumps', key: 'chains', fmt: num }, { label: 'Charges', key: 'maxCharges', fmt: num }],
  beacon: [{ label: 'Mark', key: 'markPct', fmt: (v) => `+${pct(v)} dmg` }, { label: 'Bounty', key: 'bountyPct', fmt: (v) => `+${pct(v)}` }],
  dronebay: [{ label: 'Drones', key: 'drones', fmt: num }, { label: 'Tow speed', key: 'towSpeedMult', fmt: (v) => `×${num(v)}` }],
};

/** Stat table for the selection panel and build cards: current value and, when it changes, the value after the next upgrade. */
export function statRows(info: TowerPreview): HudStatRow[] {
  const def = TOWERS[info.kind];
  const rows: HudStatRow[] = [];
  const add = (label: string, value: string, next?: string): void => {
    rows.push(next !== undefined && next !== value ? { label, value, next } : { label, value });
  };
  const n = info.next;
  if (info.hitDamage > 0) {
    const perSec = info.fireInterval <= 0 ? '/s' : '';
    add('Damage', num(info.hitDamage) + perSec, n ? num(n.hitDamage) + perSec : undefined);
  }
  if (info.fireInterval > 0) add('Fire rate', `${(1 / info.fireInterval).toFixed(2)}/s`, n && n.fireInterval > 0 ? `${(1 / n.fireInterval).toFixed(2)}/s` : undefined);
  if (info.dps > 0 && (info.fireInterval > 0 || info.hitDamage <= 0)) add('DPS', num(info.dps), n ? num(n.dps) : undefined);
  add('Range', `${num(info.range)} m`, n ? `${num(n.range)} m` : undefined);
  if (info.minRange > 0) add('Min range', `${num(info.minRange)} m`);
  const splash = def.levels[info.level].splash;
  if (splash) add('Blast', `${num(splash)} m`, n ? `${num(def.levels[info.level + 1].splash ?? 0)} m` : undefined);
  // Burning is damage too: tech and mutators raise it like the direct hit (but not with the fire rate).
  const param = (level: number, key: string): number => towerParam(info.kind, level, key) * (key === 'burnDps' ? info.damageMult : 1);
  for (const e of EXTRA[info.kind]) {
    const v = param(info.level, e.key);
    if (v || n) add(e.label, e.fmt(v), n ? e.fmt(param(info.level + 1, e.key)) : undefined);
  }
  if (def.damageType) add('Type', DAMAGE_LABEL[def.damageType]);
  return rows;
}

/** Merge a per-entrance sim preview into the HUD's kind/elite list, named like the comms director's. */
export function mergePreview(entries: readonly WavePreviewEntry[]): HudWave['preview'] {
  const by = new Map<string, HudWave['preview'][number]>();
  for (const e of entries) {
    const key = `${e.kind}:${e.elite ? 1 : 0}`;
    const hit = by.get(key);
    if (hit) hit.count += e.count;
    else {
      const { name, description } = ENEMIES[e.kind];
      by.set(key, { kind: e.kind, count: e.count, ...(e.elite ? { elite: true } : {}), name, description });
    }
  }
  return [...by.values()];
}

/** Where a core stands in the HUD's row of pips. */
const PIP_RANK: Record<CoreState['state'], number> = { home: 0, dropped: 1, returning: 1, towed: 1, carried: 2, lost: 3 };

/**
 * The core behind pip `index` of the HUD, which lists home, loose, carried and lost cores in that order. Pips of one
 * state look alike, so the carried ones run from the closest to escaping (`toExit`, metres its carrier still has to go).
 */
export function coreAtPip(cores: readonly CoreState[], index: number, toExit: (c: CoreState) => number = () => 0): CoreState | undefined {
  return [...cores].sort((a, b) => PIP_RANK[a.state] - PIP_RANK[b.state] || (a.state === 'carried' && b.state === 'carried' ? toExit(a) - toExit(b) : 0))[index];
}

const REFUSAL: Record<BuildRefusal, string> = {
  'game over': 'The battle is over',
  'tower locked': 'That tower is not available here',
  'out of bounds': 'Outside the station',
  'not buildable': 'Cannot build there',
  occupied: 'Cell already occupied',
  'tower limit reached': 'Tower limit reached',
  'insufficient flux': 'Not enough flux',
  'enemy in cell': 'Hostiles in the way',
  'would block the path': 'That would seal the route',
  'would trap enemies': 'That would trap hostiles inside the maze',
};
export const refusalText = (r: BuildRefusal | string | null | undefined): string => (r ? (REFUSAL as Record<string, string>)[r] ?? r : 'Cannot build there');
