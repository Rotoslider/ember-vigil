/** GameDigest: the compact snapshot of a running mission that VESTA and ROOK think from. */
import type {
  AbilityKind, BiomeId, DamageType, DifficultyId, EnemyKind, TowerKind, Vec2,
} from '../core/types';
import { ABILITIES, ENEMIES, TOWERS, towerCanTarget } from '../data';
import type { PreviewEntry } from '../director';
import { compass, pct, plural } from './text';

export interface DigestTower {
  id: number;
  kind: TowerKind;
  level: number; // 0..2
  /** Cell. */
  x: number;
  z: number;
  /** Totals for this mission. */
  kills: number;
  damage: number;
  /** Mission time (s) at which it was finished; lets ROOK judge it fairly. */
  builtAt?: number;
  upgradeCost?: number | null;
  sellValue?: number;
  /** Under construction, or on its way to the next mark: it cannot be upgraded until that is done. */
  busy?: 'building' | 'upgrading';
}

/** Filled by the game layer; once or twice per second is plenty. All of it is known to the player. */
export interface GameDigest {
  missionId: string;
  missionName: string;
  biome: BiomeId;
  difficulty: DifficultyId;
  /** Mission clock, seconds. */
  timeSec: number;
  speed: number;
  paused: boolean;
  /** `index` is 0-based: the running wave, or the next one between waves. `total` 0 = endless. */
  wave: { index: number; total: number; inProgress: boolean; countdown: number; enemiesAlive: number };
  flux: number;
  cores: { total: number; home: number; loose: number; carried: number; lost: number };
  towers: DigestTower[];
  entrances: { id: string; x: number; z: number }[];
  airLanes: string[];
  hearth: Vec2;
  /** Per entrance 0-1: how far the last wave's units got on average. */
  lanePressure: Record<string, number>;
  /** Towers this mission allows, with today's price. */
  allowedTowers: { kind: TowerKind; cost: number }[];
  abilities: { kind: AbilityKind; ready: boolean; cooldown: number }[];
  /** Living enemies by kind. */
  enemies: Partial<Record<EnemyKind, number>>;
  /** Next wave as the Warden's intel shows it (previewOf), never the true plan. */
  preview: PreviewEntry[];
  selectedTowerId?: number | null;
  damageByType?: Partial<Record<DamageType, number>>;
}

/** "the north gate"; the id is added when two gates share a direction. */
export function gateName(d: Pick<GameDigest, 'entrances' | 'hearth'>, id: string): string {
  const dir = (e: { x: number; z: number }): string => compass(e.x - d.hearth.x, e.z - d.hearth.z);
  const e = d.entrances.find((x) => x.id === id);
  if (!e) return `gate ${id}`;
  if (d.entrances.length === 1) return 'the gate';
  const mine = dir(e);
  return d.entrances.filter((x) => dir(x) === mine).length > 1 ? `gate ${id}` : `the ${mine} gate`;
}

/** Where a cell is, in words: nearest of the gates and the Hearth, or between them. */
export function placeName(d: Pick<GameDigest, 'entrances' | 'hearth'>, p: Vec2): string {
  const toHearth = Math.hypot(p.x - d.hearth.x, p.z - d.hearth.z);
  if (toHearth <= 4) return 'by the Hearth';
  let best: { id: string; dist: number } | undefined;
  for (const e of d.entrances) {
    const dist = Math.hypot(p.x - e.x, p.z - e.z);
    if (!best || dist < best.dist) best = { id: e.id, dist };
  }
  if (!best) return 'on the field';
  if (best.dist > 7 && toHearth < best.dist) return `${compass(p.x - d.hearth.x, p.z - d.hearth.z)} of the Hearth`;
  return best.dist <= 7 ? `by ${gateName(d, best.id)}` : `on the road from ${gateName(d, best.id)}`;
}

/**
 * What the free-text `near` of a build command means on this map ("north gate", "gate B", "the hearth", "the lance"), and how the
 * game says it. Null when it names nothing here.
 */
export function locate(near: string, d: Pick<GameDigest, 'entrances' | 'hearth' | 'towers'>): { at: Vec2; name: string } | null {
  const s = near.toLowerCase();
  const gate = (e: { id: string; x: number; z: number }): { at: Vec2; name: string } => ({ at: { x: e.x, z: e.z }, name: gateName(d, e.id) });
  const id = /\b(?:gate|entrance|lane|portal)\s+([a-z0-9]{1,6})\b/.exec(s)?.[1];
  const exact = d.entrances.find((e) => e.id.toLowerCase() === (id ?? s.trim()));
  if (exact) return gate(exact);
  const dir = /\b(north|south)?[\s-]?(east|west)(?:ern)?\b|\b(north|south)(?:ern)?\b/.exec(s)?.[0].replace(/[\s-]|ern$/g, '');
  if (dir) {
    // "The north gate" where gates stand to the northwest and the northeast is neither of them: the Warden has to say which.
    const partly = d.entrances.filter((e) => compass(e.x - d.hearth.x, e.z - d.hearth.z).includes(dir));
    const named = d.entrances.find((e) => gateName(d, e.id) === `the ${dir} gate`) ?? (partly.length === 1 ? partly[0] : undefined);
    if (named) return gate(named);
  }
  if (/hearth|core|cage|centre|center|base/.test(s)) return { at: { ...d.hearth }, name: 'the Hearth' };
  const t = d.towers.find((x) => s.includes(x.kind) || s.includes(TOWERS[x.kind].name.toLowerCase()));
  if (t) return { at: { x: t.x, z: t.z }, name: `the ${TOWERS[t.kind].name}` };
  if (/gate|entrance/.test(s) && d.entrances.length === 1) return gate(d.entrances[0]);
  return null;
}

/** The gate or the Hearth that a cell is told by: "the Hearth" for "northeast of the Hearth", "the north gate" for "on the road from the north gate". */
export const areaOf = (d: Pick<GameDigest, 'entrances' | 'hearth'>, p: Vec2): string => placeName(d, p).replace(/^(?:by |on the road from |\w+ of )/, '');

/** Cell for the free-text `near` of a build command. The game layer picks the best buildable cell around it. */
export const resolveNear = (near: string, d: Pick<GameDigest, 'entrances' | 'hearth' | 'towers'>): Vec2 | null => locate(near, d)?.at ?? null;

/**
 * The towers that stand at a gate or at the Hearth, as the report words it: "the Scorch by the Hearth" is one whose line says
 * "by the Hearth"; if there is none, one that is placed from there ("northeast of the Hearth", "on the road from the north gate").
 * Null when the place is not on this map.
 */
export function towersAt(place: string, kind: TowerKind | undefined, d: Pick<GameDigest, 'entrances' | 'hearth' | 'towers'>): { name: string; hits: DigestTower[] } | null {
  const where = locate(place, { ...d, towers: [] });
  if (!where) return null;
  const mine = d.towers.filter((t) => !kind || t.kind === kind);
  const close = mine.filter((t) => placeName(d, t) === `by ${where.name}`);
  return { name: where.name, hits: close.length ? close : mine.filter((t) => placeName(d, t).endsWith(` ${where.name}`)) };
}

const MARK = ['Mk I', 'Mk II', 'Mk III'];
export const markName = (level: number): string => MARK[Math.max(0, Math.min(2, level))] ?? 'Mk I';
export const enemyCount = (e: PreviewEntry): string =>
  plural(e.count, `${e.elite ? 'elite ' : ''}${ENEMIES[e.kind].name}`);

export const canHitAir = (t: Pick<DigestTower, 'kind' | 'level'>): boolean =>
  TOWERS[t.kind].damageType !== null && towerCanTarget(t.kind, t.level, true);

/** The entrance last wave got furthest at, when it stands out. */
export function weakLane(d: GameDigest): { id: string; pressure: number } | null {
  const list = d.entrances.map((e) => ({ id: e.id, pressure: d.lanePressure[e.id] ?? 0 })).sort((a, b) => b.pressure - a.pressure);
  return list.length > 1 && list[0].pressure >= 0.6 && list[0].pressure - list[list.length - 1].pressure >= 0.2 ? list[0] : null;
}

/** A tower that has had a fair chance and done very little of the shooting. */
export function idleTower(d: GameDigest): DigestTower | null {
  const guns = d.towers.filter((t) => TOWERS[t.kind].damageType !== null && t.kind !== 'dronebay' && (t.builtAt === undefined || d.timeSec - t.builtAt > 90));
  if (guns.length < 3) return null;
  const mean = guns.reduce((s, t) => s + t.damage, 0) / guns.length;
  const worst = guns.reduce((a, b) => (b.damage < a.damage ? b : a));
  return mean > 300 && worst.damage < mean * 0.12 ? worst : null;
}

/** The digest as prompt text. */
export function digestText(d: GameDigest): string {
  const w = d.wave;
  const lines = [
    `Mission ${d.missionName} (${d.difficulty}). ${w.inProgress ? `Wave ${w.index + 1}${w.total ? ` of ${w.total}` : ''} is running, ${w.enemiesAlive} enemies alive` : `Between waves; wave ${w.index + 1}${w.total ? ` of ${w.total}` : ''} starts in ${Math.round(w.countdown)} s`}. Speed ${d.speed}x${d.paused ? ', PAUSED' : ''}.`,
    `Flux: ${Math.floor(d.flux)}.`,
    `Cores: ${d.cores.home} at the Hearth, ${d.cores.loose} loose, ${d.cores.carried} being carried off, ${d.cores.lost} lost, of ${d.cores.total}.`,
    `Gates: ${d.entrances.map((e) => `${e.id} = ${gateName(d, e.id)}${d.lanePressure[e.id] !== undefined ? ` (last wave got ${pct(d.lanePressure[e.id])} of the way)` : ''}`).join('; ')}. ${d.airLanes.length ? 'Flyers can come here.' : 'No air lane here.'}`,
  ];
  if (d.towers.length) {
    lines.push(`Towers:\n${d.towers.slice(0, 40).map((t) =>
      `id ${t.id}: ${TOWERS[t.kind].name} ${markName(t.level)} ${placeName(d, t)}, ${t.kills} kills, ${Math.round(t.damage)} damage` +
      `${t.busy === 'building' ? ', being built' : t.busy ? `, upgrading to ${markName(t.level + 1)}` : t.upgradeCost ? `, upgrade ${t.upgradeCost}` : t.upgradeCost === null ? ', fully upgraded' : ''}${d.selectedTowerId === t.id ? ' (SELECTED)' : ''}`).join('\n')}`);
    const air = d.towers.filter(canHitAir);
    lines.push(`Anti-air: ${air.length} of ${d.towers.length} towers can hit flyers${air.length ? ` (${[...new Set(air.map((t) => TOWERS[t.kind].name))].join(', ')})` : ''}.`);
  } else lines.push('Towers: none built.');
  lines.push(`Can build: ${d.allowedTowers.map((t) => `${t.kind} ${t.cost}${t.cost > d.flux ? ' TOO EXPENSIVE NOW' : ''} (${TOWERS[t.kind].role.toLowerCase()}${TOWERS[t.kind].damageType === null ? '' : TOWERS[t.kind].targets.air ? ', hits flyers' : ', cannot hit flyers'})`).join('; ')}.`);
  if (d.abilities.length) lines.push(`Abilities: ${d.abilities.map((a) => `${a.kind} ${a.ready ? 'READY' : `ready in ${Math.ceil(a.cooldown)} s`} (${ABILITIES[a.kind].description.split('.')[0]})`).join('; ')}.`);
  const alive = Object.entries(d.enemies).filter(([, n]) => (n ?? 0) > 0);
  if (alive.length) lines.push(`On the field: ${alive.map(([k, n]) => `${n} ${ENEMIES[k as EnemyKind].name}`).join(', ')}.`);
  if (d.preview.length) lines.push(`Next wave, by our intel: ${d.preview.map((e) => `${enemyCount(e)}${ENEMIES[e.kind].flying ? ' (flyers)' : ''}`).join(', ')}.`);
  return lines.join('\n');
}
