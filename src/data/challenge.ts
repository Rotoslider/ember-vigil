/**
 * Challenge codes and the daily vigil. A code holds everything that makes a surveyed skirmish what it is: the seed
 * (ground, cast, script), world, size, length, difficulty, director and mutators. Nothing here leaves the machine.
 */
import type { BiomeId, MutatorDef, SkirmishConfig } from '../core/types';
import { BIOMES, DIFFICULTIES } from '../core/types';
import { Rng, hashString } from '../core/util';
import { MUTATORS } from './mutators';

/** Crockford's alphabet: no I, L, O or U to misread. */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const SIZES = ['small', 'medium', 'large'] as const;
/** Bump when a field changes; codes of another version are refused instead of giving another map. */
const VERSION = 1n;
/** Mutators by position. Append only: a new order would change the meaning of old codes. */
const CODE_MUTATORS: readonly string[] = [
  'fog_of_war', 'iron_chorus', 'glass_embers', 'rich_veins', 'no_refunds', 'swift_tide', 'night_raid', 'tower_tax', 'undying_chorus', 'paragons',
  'skeleton_crew', 'crescendo', 'static_skies', 'heavy_embers',
];
const FIELD_BITS = { version: 3n, seed: 32n, biome: 3n, size: 2n, waves: 7n, difficulty: 2n, director: 1n, mutators: 16n } as const;
const SUM_BITS = 9n;
/** 66 bits of fields and 9 of check sum. */
const CHARS = 15;

const checkSum = (v: bigint): bigint => BigInt(hashString(v.toString(36))) & ((1n << SUM_BITS) - 1n);

/** The code of a surveyed skirmish, e.g. "4F0K2-9QZ1A-7M3XC". ATLAS maps have none: the model never draws the same road twice. */
export function challengeCode(cfg: SkirmishConfig): string | null {
  if (cfg.mapSource !== 'procedural') return null;
  const mask = CODE_MUTATORS.reduce((m, id, i) => (cfg.mutators.includes(id) ? m | (1 << i) : m), 0);
  const values: Record<keyof typeof FIELD_BITS, number> = {
    version: Number(VERSION), seed: cfg.seed >>> 0, biome: cfg.biome === 'random' ? 0 : BIOMES.indexOf(cfg.biome) + 1, size: SIZES.indexOf(cfg.size),
    waves: Math.min(127, Math.max(0, Math.floor(cfg.waves))), difficulty: DIFFICULTIES.indexOf(cfg.difficulty), director: cfg.directorMode === 'unbound' ? 1 : 0, mutators: mask,
  };
  let v = 0n;
  for (const [key, bits] of Object.entries(FIELD_BITS) as [keyof typeof FIELD_BITS, bigint][]) v = (v << bits) | BigInt(values[key]);
  v = (v << SUM_BITS) | checkSum(v);
  let out = '';
  for (let i = 0; i < CHARS; i++) { out = ALPHABET[Number(v & 31n)] + out; v >>= 5n; }
  return out.replace(/(.{5})(?=.)/g, '$1-');
}

/** Reads a code back, forgiving case, spaces, dashes and O/0, I/1. Null when it is not one. */
export function readChallengeCode(text: string): SkirmishConfig | null {
  const s = text.toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (s.length !== CHARS || [...s].some((c) => !ALPHABET.includes(c))) return null;
  let v = [...s].reduce((n, c) => (n << 5n) | BigInt(ALPHABET.indexOf(c)), 0n);
  const sum = v & ((1n << SUM_BITS) - 1n);
  v >>= SUM_BITS;
  if (checkSum(v) !== sum) return null;
  const f = {} as Record<keyof typeof FIELD_BITS, number>;
  for (const [key, bits] of (Object.entries(FIELD_BITS) as [keyof typeof FIELD_BITS, bigint][]).reverse()) { f[key] = Number(v & ((1n << bits) - 1n)); v >>= bits; }
  if (BigInt(f.version) !== VERSION || f.biome > BIOMES.length || f.size >= SIZES.length) return null;
  return {
    mapSource: 'procedural', seed: f.seed, biome: f.biome ? BIOMES[f.biome - 1] : 'random', size: SIZES[f.size], waves: f.waves, difficulty: DIFFICULTIES[f.difficulty],
    directorMode: f.director ? 'unbound' : 'adaptive', mutators: CODE_MUTATORS.filter((_, i) => f.mutators & (1 << i)),
  };
}

// ───────────────────────────────────────────────────────────── the daily vigil
/** The player's own calendar day, "2026-12-24". */
export function dayKey(date: Date = new Date()): string {
  const two = (n: number): string => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/**
 * One rule that bites and one that only changes the plan, never two that fight each other. Without Tower Tax: alone it
 * takes the bot from 55% to 17% of its cores, twice as much as any other (docs/SKIRMISH.md).
 */
const DAILY_HARD: readonly MutatorDef['id'][] = ['iron_chorus', 'swift_tide', 'night_raid', 'undying_chorus', 'crescendo', 'skeleton_crew', 'fog_of_war'];
const DAILY_SOFT: readonly MutatorDef['id'][] = ['no_refunds', 'paragons', 'static_skies', 'heavy_embers', 'rich_veins'];
const CLASH: readonly (readonly [string, string])[] = [['crescendo', 'rich_veins'], ['skeleton_crew', 'no_refunds']];

/** The vigil of a day: the same ground, cast and rules for everybody who plays on that day. */
export function dailyChallenge(day: string = dayKey()): SkirmishConfig {
  const rng = new Rng((hashString(`ember-daily:${day}`)) >>> 0);
  const hard = rng.pick(DAILY_HARD);
  const soft = rng.pick(DAILY_SOFT.filter((id) => !CLASH.some(([a, b]) => a === hard && b === id)));
  return {
    mapSource: 'procedural', seed: rng.int(1, 0x7fffffff), biome: rng.pick(BIOMES) as BiomeId, size: rng.pick(['small', 'medium', 'medium'] as const),
    waves: 15, difficulty: 'warden', directorMode: 'adaptive', mutators: MUTATORS.map((m) => m.id).filter((id) => id === hard || id === soft), daily: day,
  };
}

/** Mission id of a day's vigil: its best score is kept under this. */
export const dailyId = (day: string): string => `daily-${day}`;

/** Days in a row, up to today or yesterday, on which the vigil was held. */
export function dailyStreak(best: Readonly<Record<string, { victory: boolean }>>, today: Date = new Date()): number {
  const held = (d: Date): boolean => DIFFICULTIES.some((x) => best[`${dailyId(dayKey(d))}:${x}`]?.victory);
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12);
  let n = 0;
  if (!held(d)) d.setDate(d.getDate() - 1);
  for (; held(d); d.setDate(d.getDate() - 1)) n++;
  return n;
}
