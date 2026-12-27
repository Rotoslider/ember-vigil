/** URL parameters for quick starts and automation. The full list is in README.md. */
import type { Screen } from '../../core/ui';
import type { BiomeId, DifficultyId, SkirmishConfig } from '../../core/types';
import { BIOMES, DIFFICULTIES } from '../../core/types';

const START_SCREENS: readonly Screen[] = ['title', 'campaign', 'skirmish', 'expansions', 'tech', 'codex', 'settings', 'services', 'credits', 'briefing', 'debrief'];

export interface StartParams {
  mission: string | null;
  skirmish: SkirmishConfig | null;
  screen: Screen | null;
  difficulty: DifficultyId;
  noIntro: boolean;
  speed: number;
  seed: number | null;
  /** False: keep everything in memory for this page (profile, settings, expansions). */
  save: boolean;
  /** Open every mission, tower and ability for this page only (never saved). */
  unlockAll: boolean;
  /** Backdrop: 'battle' (default), 'quiet' (world only) or 'none'. */
  vista: 'battle' | 'quiet' | 'none';
  /** screen=debrief: the outcome to show. */
  won: boolean;
  /** Keep playing when the page is hidden. */
  background: boolean;
  /** `crew=play`: in skirmishes and expansions the crew plays and the Warden watches (src/game/comms/council.ts). */
  crewPlays: boolean;
}

export const randomSeed = (): number => Math.floor(Math.random() * 0xffffffff) >>> 0;

export function readParams(search: string): StartParams {
  const p = new URLSearchParams(search);
  const oneOf = <T extends string>(key: string, list: readonly T[], fallback: T): T => list.find((v) => v === p.get(key)) ?? fallback;
  const num = (key: string): number | null => {
    const raw = p.get(key);
    return raw !== null && raw.trim() !== '' && Number.isFinite(Number(raw)) ? Number(raw) : null;
  };
  const difficulty = oneOf('diff', DIFFICULTIES, 'warden');
  const seed = num('seed');
  const skirmish: SkirmishConfig | null = p.get('skirmish') === '1' ? {
    mapSource: oneOf('source', ['procedural', 'atlas'] as const, 'procedural'),
    seed: seed ?? randomSeed(),
    biome: oneOf<BiomeId | 'random'>('biome', [...BIOMES, 'random'], 'random'),
    size: oneOf('size', ['small', 'medium', 'large'] as const, 'medium'),
    waves: num('waves') ?? 15,
    difficulty,
    mutators: p.get('mutators')?.split(',').filter(Boolean) ?? [],
    directorMode: oneOf('director', ['adaptive', 'unbound'] as const, 'adaptive'),
    prompt: p.get('prompt') ?? undefined,
  } : null;
  return {
    mission: p.get('mission'), skirmish, difficulty, seed,
    screen: START_SCREENS.find((s) => s === p.get('screen')) ?? null,
    noIntro: p.get('nointro') === '1',
    speed: num('speed') ?? 1,
    save: p.get('save') !== '0',
    unlockAll: p.get('unlock') === 'all',
    vista: oneOf('vista', ['battle', 'quiet', 'none'] as const, 'battle'),
    won: p.get('result') !== 'defeat',
    background: p.get('background') === '1',
    crewPlays: p.get('crew') === 'play',
  };
}
