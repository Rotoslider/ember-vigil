/** Skirmish: a SkirmishConfig becomes a complete MissionLaunch. */
import type { AiClient } from '../../core/ai';
import type {
  AbilityKind, BiomeId, DialogueLine, EnemyKind, MapDef, MissionDef, Profile, SkirmishConfig, TowerKind,
} from '../../core/types';
import { ABILITY_KINDS, BIOMES, DIFFICULTIES, ENEMY_KINDS, TOWER_KINDS } from '../../core/types';
import { Rng, clamp, hashString } from '../../core/util';
import { pickBark } from '../../content';
import type { BarkSituation, BarkSpeaker } from '../../content';
import { MUTATORS_BY_ID } from '../../data';
import { generateScriptedWaves } from '../../director';
import { atlasGenerateMap, generateMap } from '../../mapgen';
import type { MissionLaunch } from '../types';

/** Always issued in a skirmish, so a new Warden can hold any map; the campaign unlocks the rest. */
export const SKIRMISH_TOWERS: readonly TowerKind[] = ['sentry', 'scorch', 'lance', 'stasis', 'mortar', 'javelin'];
export const SKIRMISH_ABILITIES: readonly AbilityKind[] = ['recall_pulse'];
/** Kinds that only one tower can really answer stay away until the Warden owns it. */
const NEEDS: Partial<Record<EnemyKind, TowerKind>> = { shade: 'beacon', burrower: 'quake' };
/** Length of the written script of an endless run; past it the director improvises. */
const ENDLESS_SCRIPT = 30;
const SKIRMISH_FLUX = 560;
const SKIRMISH_INTERVAL = 25;

export function skirmishTowers(profile: Profile): TowerKind[] {
  return TOWER_KINDS.filter((k) => SKIRMISH_TOWERS.includes(k) || profile.unlockedTowers.includes(k));
}

export function skirmishEnemies(towers: readonly TowerKind[], waves: number): EnemyKind[] {
  return ENEMY_KINDS.filter((k) => {
    if (k === 'cantor') return waves === 0 || waves >= 10;
    if (k === 'seraph') return waves === 0 || waves >= 16;
    const need = NEEDS[k];
    return !need || towers.includes(need);
  });
}

const lines = (rng: Rng, ...asks: [BarkSituation, BarkSpeaker][]): DialogueLine[] =>
  asks.map(([s, who]) => pickBark(s, who, rng)).filter((l) => l !== null);

/** Clamp whatever came from a form or a URL into something playable. */
export function cleanConfig(cfg: SkirmishConfig): SkirmishConfig {
  const waves = Number.isFinite(cfg.waves) ? Math.floor(cfg.waves) : 15;
  return {
    ...cfg,
    seed: (Number.isFinite(cfg.seed) ? Math.floor(cfg.seed) : 1) >>> 0,
    waves: waves <= 0 ? 0 : clamp(waves, 3, 100),
    difficulty: DIFFICULTIES.includes(cfg.difficulty) ? cfg.difficulty : 'warden',
    biome: cfg.biome === 'random' || BIOMES.includes(cfg.biome) ? cfg.biome : 'random',
    size: ['small', 'medium', 'large'].includes(cfg.size) ? cfg.size : 'medium',
    mutators: [...new Set(cfg.mutators)].filter((id) => Object.hasOwn(MUTATORS_BY_ID, id)),
    prompt: cfg.prompt?.trim() || undefined,
  };
}

export function skirmishMission(cfg: SkirmishConfig, map: MapDef, profile: Profile): MissionDef {
  const rng = new Rng((cfg.seed ^ hashString('skirmish')) >>> 0);
  const towers = skirmishTowers(profile);
  const count = cfg.waves || ENDLESS_SCRIPT;
  const enemies = skirmishEnemies(towers, cfg.waves);
  return {
    id: `skirmish-${map.biome}-${cfg.seed}`,
    chapter: 0, index: 99, // past the campaign's rule that keeps the Cantor silent early on
    name: map.name,
    subtitle: map.meta?.lore ?? map.meta?.description,
    map,
    waves: generateScriptedWaves({
      waveCount: count, difficulty: 'warden', // the sim scales the counts by difficulty
      allowedEnemies: enemies, entrances: map.entrances.map((e) => e.id), airLanes: (map.airLanes ?? []).map((l) => l.id),
      seed: cfg.seed, bossWaves: count >= 20 ? [Math.floor(count / 2) - 1, count - 1] : [count - 1],
    }),
    directorMode: cfg.directorMode,
    startFlux: SKIRMISH_FLUX,
    allowedTowers: towers,
    allowedAbilities: ABILITY_KINDS.filter((k) => SKIRMISH_ABILITIES.includes(k) || profile.unlockedAbilities.includes(k)),
    allowedEnemies: enemies,
    briefing: [],
    debriefWin: lines(rng, ['victory', 'vesta'], ['victory', 'rook'], ['victory', 'cantor']),
    debriefLoss: lines(rng, ['defeat', 'vesta'], ['defeat', 'cantor']),
    dialogue: [],
    interWaveTime: SKIRMISH_INTERVAL,
    insightReward: 0, // skirmishes are paid by waves cleared
  };
}

export async function resolveSkirmish(
  raw: SkirmishConfig, profile: Profile, ai: AiClient, onLog?: (line: string) => void,
): Promise<MissionLaunch> {
  const cfg = cleanConfig(raw);
  let map: MapDef | null = null;
  if (cfg.mapSource === 'atlas') {
    try {
      map = await atlasGenerateMap(ai, cfg, onLog); // falls back to field instruments by itself when the AI is down
    } catch (e) {
      console.warn('[app] ATLAS map failed, generating one', e);
      onLog?.('Something in my own charts disagrees with itself. Using the standard survey instead.');
    }
  }
  const biome: BiomeId = cfg.biome === 'random' ? new Rng(cfg.seed).pick(BIOMES) : cfg.biome;
  map ??= generateMap({ seed: cfg.seed, biome, size: cfg.size });
  return {
    mission: skirmishMission(cfg, map, profile),
    difficulty: cfg.difficulty, mode: 'skirmish', campaignId: null, seed: cfg.seed, mutators: cfg.mutators, waveCount: cfg.waves,
  };
}
