/**
 * Profile and settings: defaults, sanitizing, migration, saving.
 *
 * The store is AiClient.store: files on the game server with a localStorage mirror that takes over while
 * the server is away and is sent back later. Nothing read from it is trusted: every field is checked, so a
 * damaged or older document can never break the boot.
 */
import type { AiClient } from '../../core/ai';
import type { AbilityKind, MissionResult, Profile, Settings, SkirmishConfig, TowerKind } from '../../core/types';
import { ABILITY_KINDS, CREW_MODES, DEFAULT_SETTINGS, DIFFICULTIES, TOWER_KINDS } from '../../core/types';
import { clamp } from '../../core/util';
import { MISSION_SCRIPTS, STARTING_ABILITIES, STARTING_CODEX, STARTING_TOWERS } from '../../content';
import { TECH_BY_ID } from '../../data';
import { cleanConfig } from './skirmish';

export const PROFILE_VERSION = 1;
export const PROFILE_KEY = 'profile';
export const SETTINGS_KEY = 'settings';
export const HISTORY_MAX = 50;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const strings = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string'))] : []);
const num = (v: unknown, lo: number, hi: number, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : fallback);
const union = <T>(...lists: readonly (readonly T[])[]): T[] => [...new Set(lists.flat())];

// ─────────────────────────────────────────────── settings
const QUALITIES: readonly Settings['quality'][] = ['low', 'medium', 'high', 'ultra'];

export function sanitizeSettings(raw: unknown): Settings {
  const r = isObj(raw) ? raw : {};
  const d = DEFAULT_SETTINGS;
  const bool = (k: keyof Settings): boolean => (typeof r[k] === 'boolean' ? (r[k] as boolean) : (d[k] as boolean));
  return {
    quality: QUALITIES.includes(r.quality as Settings['quality']) ? (r.quality as Settings['quality']) : d.quality,
    resolutionScale: num(r.resolutionScale, 0.5, 2, d.resolutionScale),
    volumeMaster: num(r.volumeMaster, 0, 1, d.volumeMaster),
    volumeSfx: num(r.volumeSfx, 0, 1, d.volumeSfx),
    volumeMusic: num(r.volumeMusic, 0, 1, d.volumeMusic),
    volumeVoice: num(r.volumeVoice, 0, 1, d.volumeVoice),
    subtitles: bool('subtitles'),
    aiDirector: bool('aiDirector'),
    aiAdvisor: bool('aiAdvisor'),
    aiVoices: bool('aiVoices'),
    crewMode: CREW_MODES.includes(r.crewMode as Settings['crewMode']) ? (r.crewMode as Settings['crewMode']) : d.crewMode,
    cameraEdgePan: bool('cameraEdgePan'),
    cameraShake: num(r.cameraShake, 0, 1, d.cameraShake),
    showDamageNumbers: bool('showDamageNumbers'),
    colorblind: bool('colorblind'),
    showFps: bool('showFps'),
    holdFrameRate: bool('holdFrameRate'),
  };
}

/**
 * Settings as they are saved. The Quality is left out while it is the one the game would choose for this graphics device anyway
 * (performance.ts, `startQuality`): then it goes on following the device, and a player who gets the browser onto the fast card is not
 * left on Low by a setting they never chose.
 *
 * Two things follow, and both are meant. A Quality equal to the device's own cannot be told from one never chosen: Ultra picked by
 * hand on a fast card is not saved, and the game starts on Low should the browser draw with built-in graphics next time. And a
 * document written before this rule names every setting, Ultra among them, chosen or not: that Quality is kept on any device, as
 * every saved Quality is. Settings then says that it is too much (`qualityAdvice` in src/ui/screens/parts/graphics.ts).
 */
export type SavedSettings = Omit<Settings, 'quality'> & { quality?: Settings['quality'] };

export function settingsToSave(s: Settings, startsOn: Settings['quality']): SavedSettings {
  if (s.quality !== startsOn) return s;
  const { quality: _unchosen, ...rest } = s;
  return rest;
}

/** A saved document that names a Quality. */
export const hasQuality = (raw: unknown): boolean => isObj(raw) && QUALITIES.includes(raw.quality as Settings['quality']);

// ─────────────────────────────────────────────── profile
export function newProfile(): Profile {
  return {
    version: PROFILE_VERSION,
    name: 'Warden',
    best: {},
    unlockedTowers: [...STARTING_TOWERS],
    unlockedAbilities: [...STARTING_ABILITIES],
    completedMissions: [],
    insight: 0,
    tech: [],
    codex: [...STARTING_CODEX],
    stats: {},
    skirmishHistory: [],
  };
}

function readResult(v: unknown): MissionResult | null {
  if (!isObj(v) || typeof v.missionId !== 'string') return null;
  const n = (k: string): number => num(v[k], 0, 1e12, 0);
  return {
    missionId: v.missionId,
    difficulty: DIFFICULTIES.find((d) => d === v.difficulty) ?? 'warden',
    victory: v.victory === true,
    coresKept: n('coresKept'), coresTotal: n('coresTotal'), score: n('score'),
    medal: v.medal === 'gold' || v.medal === 'silver' || v.medal === 'bronze' ? v.medal : 'none',
    timeSec: n('timeSec'), kills: n('kills'), fluxEarned: n('fluxEarned'), towersBuilt: n('towersBuilt'), wavesCleared: n('wavesCleared'),
    date: typeof v.date === 'string' && !Number.isNaN(Date.parse(v.date)) ? v.date : new Date(0).toISOString(),
    ...(isObj(v.skirmish) ? { skirmish: cleanConfig(v.skirmish as unknown as SkirmishConfig) } : {}),
  };
}

/** Upgrades by version: MIGRATIONS[n] turns a version n document into n + 1. */
const MIGRATIONS: Record<number, (raw: Obj) => Obj> = {
  // Development profiles used 'tower:sentry' for codex ids.
  0: (raw) => ({ ...raw, codex: strings(raw.codex).map((id) => id.replace(':', '.')) }),
};

export function sanitizeProfile(input: unknown): Profile {
  const fresh = newProfile();
  if (!isObj(input)) return fresh;
  let raw = input;
  for (let v = Math.floor(num(raw.version, 0, 1e6, 0)); v < PROFILE_VERSION; v++) raw = MIGRATIONS[v]?.(raw) ?? raw;

  const completed = strings(raw.completedMissions);
  // What a won mission unlocks is re-applied on every load, so a change to the campaign reaches old profiles.
  const won = MISSION_SCRIPTS.filter((m) => completed.includes(m.id)).map((m) => m.unlocks ?? {});
  const best: Profile['best'] = {};
  if (isObj(raw.best)) for (const [key, value] of Object.entries(raw.best)) {
    const r = readResult(value);
    if (r) best[key] = r;
  }
  const stats: Profile['stats'] = {};
  if (isObj(raw.stats)) for (const [key, value] of Object.entries(raw.stats)) {
    if (typeof value === 'number' && Number.isFinite(value)) stats[key] = value;
  }
  return {
    version: PROFILE_VERSION,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 40) : fresh.name,
    best,
    unlockedTowers: union(fresh.unlockedTowers, TOWER_KINDS.filter((k) => strings(raw.unlockedTowers).includes(k)), won.flatMap((u): TowerKind[] => u.towers ?? [])),
    unlockedAbilities: union(fresh.unlockedAbilities, ABILITY_KINDS.filter((k) => strings(raw.unlockedAbilities).includes(k)), won.flatMap((u): AbilityKind[] => u.abilities ?? [])),
    completedMissions: completed,
    insight: Math.floor(num(raw.insight, 0, 1e6, 0)),
    tech: strings(raw.tech).filter((id) => Object.hasOwn(TECH_BY_ID, id)),
    codex: union(fresh.codex, strings(raw.codex), won.flatMap((u) => u.codex ?? [])),
    stats,
    skirmishHistory: (Array.isArray(raw.skirmishHistory) ? raw.skirmishHistory : []).map(readResult).filter((r): r is MissionResult => r !== null).slice(0, HISTORY_MAX),
  };
}

// ─────────────────────────────────────────────── store access
/** Resolve to `fallback` when `p` rejects or takes longer than `ms`. */
export function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(fallback), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, () => { clearTimeout(t); resolve(fallback); });
  });
}

export interface Saver<T> {
  /** Save soon; several calls in a row become one write. */
  save(value: T): void;
  /** Write now if something is waiting (page hide). */
  flush(): void;
}

export function createSaver<T>(store: AiClient['store'], key: string, delayMs = 400): Saver<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let waiting: { value: T } | null = null;
  const flush = (): void => {
    clearTimeout(timer);
    if (!waiting) return;
    const { value } = waiting;
    waiting = null;
    void store.set(key, value).then((ok) => { if (!ok) console.warn(`[app] could not save ${key}`); }, () => undefined);
  };
  return {
    save(value) {
      waiting = { value };
      clearTimeout(timer);
      timer = setTimeout(flush, delayMs);
    },
    flush,
  };
}

/** A store that lives in memory only: `?save=0`, used by automation so test runs never touch the real profile. */
export function memoryStore(): AiClient['store'] {
  const data = new Map<string, string>();
  return {
    get: <T>(key: string) => Promise.resolve(data.has(key) ? (JSON.parse(data.get(key) as string) as T) : null),
    set: <T>(key: string, value: T) => { data.set(key, JSON.stringify(value ?? null)); return Promise.resolve(true); },
    list: (prefix) => Promise.resolve([...data.keys()].filter((k) => k.startsWith(prefix)).sort()),
    remove: (key) => Promise.resolve(data.delete(key)),
  };
}
