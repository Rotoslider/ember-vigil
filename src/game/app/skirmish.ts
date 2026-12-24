/** Skirmish: a SkirmishConfig becomes a complete MissionLaunch. */
import type { AiClient } from '../../core/ai';
import type {
  AbilityKind, BiomeId, DialogueLine, EnemyKind, MapDef, MissionDef, Profile, SkirmishConfig, TowerKind,
} from '../../core/types';
import { ABILITY_KINDS, BIOMES, DIFFICULTIES, ENEMY_KINDS, TOWER_KINDS } from '../../core/types';
import { Rng, clamp, hashString } from '../../core/util';
import { pickBark } from '../../content';
import type { BarkSituation, BarkSpeaker } from '../../content';
import type { SkirmishForecast } from '../../core/ui';
import { ENEMIES, MUTATORS_BY_ID, dailyChallenge, dailyId } from '../../data';
import { RHYTHMS, THEME_NAMES, generateScriptedWaves } from '../../director';
import type { Rhythm, Theme } from '../../director';
import { atlasGenerateMap, generateMap, groundEffects, rateGround, validateMap } from '../../mapgen';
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

/** In every skirmish. The rest of the cast changes with the seed. */
const REGULARS: readonly EnemyKind[] = ['skitter', 'thrall', 'dart', 'husk'];
/** How many kinds join the regulars, by length of the game. */
const guests = (waves: number): number => (waves < 8 ? 2 : waves < 12 ? 4 : waves <= 20 ? 6 : 8);

/** Who comes and how: the same for the same seed, so a run can be named, shared and learned. */
export interface ChorusScore { kinds: EnemyKind[]; lead: Theme; rhythm: Rhythm; bossWaves: number[] }

export function chorusScore(seed: number, waves: number, allowed: readonly EnemyKind[], map: Pick<MapDef, 'entrances' | 'airLanes'>): ChorusScore {
  const rng = new Rng((seed ^ hashString('chorus-score')) >>> 0);
  const sky = (map.airLanes?.length ?? 0) > 0;
  const usable = allowed.filter((k) => sky || !ENEMIES[k].flying);
  const bosses = usable.filter((k) => ENEMIES[k].size === 'boss');
  const others = usable.filter((k) => !REGULARS.includes(k) && !bosses.includes(k));
  const count = waves || ENDLESS_SCRIPT;
  const picked = rng.shuffle([...others]).slice(0, waves ? Math.min(guests(waves), Math.ceil(others.length * 0.7)) : others.length);
  // An air lane nobody flies is a broken promise.
  const flyer = others.find((k) => k === 'wisp');
  if (sky && flyer && !picked.some((k) => ENEMIES[k].flying)) picked[picked.length - 1] = flyer;
  const kinds = usable.filter((k) => REGULARS.includes(k) || bosses.includes(k) || picked.includes(k));
  return {
    kinds,
    lead: rng.pick(THEME_NAMES.filter((t) => (t !== 'flight' || kinds.includes('wisp')) && (t !== 'pincer' || map.entrances.length > 1))),
    rhythm: waves ? rng.pick(RHYTHMS) : 'surges',
    bossWaves: !waves ? [19, count - 1] : count >= 20 ? [Math.floor(count / 2) - 1, count - 1] : [count - 1],
  };
}

const lines = (rng: Rng, ...asks: [BarkSituation, BarkSpeaker][]): DialogueLine[] =>
  asks.map(([s, who]) => pickBark(s, who, rng)).filter((l) => l !== null);

/** Clamp whatever came from a form or a URL into something playable. */
export function cleanConfig(raw: SkirmishConfig): SkirmishConfig {
  // A daily vigil is what its day says, whatever else the request holds.
  const cfg = raw.daily && /^\d{4}-\d\d-\d\d$/.test(raw.daily) ? dailyChallenge(raw.daily) : { ...raw, daily: undefined };
  const waves = Number.isFinite(cfg.waves) ? Math.floor(cfg.waves) : 15;
  return {
    ...cfg,
    mapSource: cfg.mapSource === 'atlas' ? 'atlas' : 'procedural',
    directorMode: cfg.directorMode === 'unbound' ? 'unbound' : 'adaptive',
    seed: (Number.isFinite(cfg.seed) ? Math.floor(cfg.seed) : 1) >>> 0,
    waves: waves <= 0 ? 0 : clamp(waves, 3, 100),
    difficulty: DIFFICULTIES.includes(cfg.difficulty) ? cfg.difficulty : 'warden',
    biome: cfg.biome === 'random' || BIOMES.includes(cfg.biome) ? cfg.biome : 'random',
    size: ['small', 'medium', 'large'].includes(cfg.size) ? cfg.size : 'medium',
    mutators: [...new Set(cfg.mutators)].filter((id) => Object.hasOwn(MUTATORS_BY_ID, id)),
    prompt: typeof cfg.prompt === 'string' ? cfg.prompt.trim() || undefined : undefined,
  };
}

export function skirmishMission(cfg: SkirmishConfig, map: MapDef, profile: Profile): MissionDef {
  const rng = new Rng((cfg.seed ^ hashString('skirmish')) >>> 0);
  const towers = skirmishTowers(profile);
  const count = cfg.waves || ENDLESS_SCRIPT;
  const score = chorusScore(cfg.seed, cfg.waves, skirmishEnemies(towers, cfg.waves), map);
  return {
    id: cfg.daily ? dailyId(cfg.daily) : `skirmish-${map.biome}-${cfg.seed}`,
    chapter: 0, index: 99, // past the campaign's rule that keeps the Cantor silent early on
    name: map.name,
    subtitle: map.meta?.lore ?? map.meta?.description,
    map,
    waves: generateScriptedWaves({
      waveCount: count, difficulty: 'warden', // the sim scales the counts by difficulty
      allowedEnemies: score.kinds, entrances: map.entrances.map((e) => e.id), airLanes: (map.airLanes ?? []).map((l) => l.id),
      seed: cfg.seed, bossWaves: score.bossWaves, lead: score.lead, rhythm: score.rhythm, shuffle: true,
    }),
    directorMode: cfg.directorMode,
    startFlux: SKIRMISH_FLUX,
    allowedTowers: towers,
    allowedAbilities: ABILITY_KINDS.filter((k) => SKIRMISH_ABILITIES.includes(k) || profile.unlockedAbilities.includes(k)),
    allowedEnemies: score.kinds,
    briefing: [],
    debriefWin: lines(rng, ['victory', 'vesta'], ['victory', 'rook'], ['victory', 'cantor']),
    debriefLoss: lines(rng, ['defeat', 'vesta'], ['defeat', 'cantor']),
    dialogue: [],
    interWaveTime: SKIRMISH_INTERVAL,
    insightReward: 0, // skirmishes are paid by waves cleared
  };
}

// ───────────────────────────────────────────────────────────── fairness
/**
 * What a missing answer is worth in enemy hull. Without the Arc and the Rail nothing in the stores stops the second half of a
 * skirmish: a new Warden's six towers lost 7 of 8 Veteran games that the whole arsenal wins (docs/SKIRMISH.md). Tech is not
 * counted: that is what the Warden has earned.
 */
const ARSENAL = { bare: 0.53, orbital_lance: 1.18, arc: 1.28, rail: 1.25 } as const;
export function arsenalFactor(towers: readonly TowerKind[], abilities: readonly AbilityKind[]): number {
  return Math.min(1, ARSENAL.bare * (abilities.includes('orbital_lance') ? ARSENAL.orbital_lance : 1) * (towers.includes('arc') ? ARSENAL.arc : 1) * (towers.includes('rail') ? ARSENAL.rail : 1));
}

/** Evens out ground and arsenal, so that a difficulty means about the same for every seed and every Warden. */
export function skirmishEffects(m: Pick<MissionDef, 'map' | 'allowedTowers' | 'allowedAbilities'>): Record<string, number> {
  const ground = groundEffects(m.map);
  return { ...ground, enemyHpMult: Math.round(100 * ground.enemyHpMult * arsenalFactor(m.allowedTowers, m.allowedAbilities)) / 100 };
}

// ───────────────────────────────────────────────────────────── the ground
/** The surveyed map of a setup. The last one is kept: the form asks for it, then the launch does. */
let surveyed: { key: string; map: MapDef } | null = null;
function surveyMap(cfg: SkirmishConfig): MapDef {
  const biome: BiomeId = cfg.biome === 'random' ? new Rng(cfg.seed).pick(BIOMES) : cfg.biome;
  const key = `${cfg.seed}:${biome}:${cfg.size}`;
  if (surveyed?.key !== key) surveyed = { key, map: generateMap({ seed: cfg.seed, biome, size: cfg.size }) };
  return surveyed.map;
}

/** ATLAS never draws the same road twice, so what it drew is kept: the same seed and wish bring the same map back. */
const atlasKey = (cfg: SkirmishConfig): string =>
  `atlas-maps/${cfg.seed}-${hashString(`${cfg.biome}|${cfg.size}|${(cfg.prompt ?? '').toLowerCase()}`).toString(36)}`;

async function atlasMap(cfg: SkirmishConfig, ai: AiClient, onLog?: (line: string) => void): Promise<MapDef> {
  const key = atlasKey(cfg);
  const kept = await ai.store.get<MapDef>(key).catch(() => null);
  if (kept && validateMap(kept).ok) {
    onLog?.('I have charted this one before. The same wish, the same number. Here is the sheet.');
    return kept;
  }
  const map = await atlasGenerateMap(ai, cfg, onLog); // falls back to field instruments by itself when the AI is down
  if (map.meta?.author === 'atlas') void ai.store.set(key, map).catch(() => undefined);
  return map;
}

export const ATTACK_TEXT: Record<Theme, string> = {
  swarm: 'Swarms', column: 'Marching columns', siege: 'Siege lines', raid: 'Raids for loose cores', flight: 'Attacks from the air', pincer: 'Several gates at once',
};
export const RHYTHM_TEXT: Record<Rhythm, string> = {
  surges: 'A surge every fifth wave, then a rest', crescendo: 'Builds without a break', twin_peaks: 'A great wave halfway, another at the end', ambush: 'Heavy from the first minutes',
};

/** Names a setup, so that an old forecast is never shown beside a new form. */
export const forecastKey = (cfg: SkirmishConfig): string => [cfg.mapSource, cfg.seed, cfg.biome, cfg.size, cfg.waves].join('|');

/** What the form can say about a setup before anything is launched. */
export function forecast(raw: SkirmishConfig, profile: Profile): SkirmishForecast {
  const cfg = cleanConfig(raw);
  const key = forecastKey(raw);
  const towers = skirmishTowers(profile);
  const arsenal = arsenalFactor(towers, profile.unlockedAbilities);
  if (cfg.mapSource === 'atlas') return { key, map: null, ground: null, arsenal, kinds: [], attack: '', rhythm: '' };
  const map = surveyMap(cfg);
  const score = chorusScore(cfg.seed, cfg.waves, skirmishEnemies(towers, cfg.waves), map);
  const { label, score: hard, reason, hull } = rateGround(map);
  return { key, map, ground: { label, score: hard, reason, hull }, arsenal, kinds: score.kinds, attack: ATTACK_TEXT[score.lead], rhythm: RHYTHM_TEXT[score.rhythm] };
}

export async function resolveSkirmish(
  raw: SkirmishConfig, profile: Profile, ai: AiClient, onLog?: (line: string) => void,
): Promise<MissionLaunch> {
  const cfg = cleanConfig(raw);
  let map: MapDef | null = null;
  if (cfg.mapSource === 'atlas') {
    try {
      map = await atlasMap(cfg, ai, onLog);
    } catch (e) {
      console.warn('[app] ATLAS map failed, generating one', e);
      onLog?.('Something in my own charts disagrees with itself. Using the standard survey instead.');
    }
  }
  map ??= surveyMap(cfg);
  const mission = skirmishMission(cfg, map, profile);
  return {
    mission,
    difficulty: cfg.difficulty, mode: 'skirmish', campaignId: null, seed: cfg.seed, mutators: cfg.mutators, waveCount: cfg.waves,
    effects: skirmishEffects(mission), skirmish: cfg,
  };
}
