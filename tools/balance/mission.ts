/** Turns a mission spec string into everything a run needs. */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ABILITY_KINDS, BIOMES, ENEMY_KINDS, TOWER_KINDS } from '../../src/core/types';
import type { AbilityKind, BiomeId, CampaignDef, EnemyKind, MapDef, MissionDef, StratagemKind, TowerKind, WavePlan } from '../../src/core/types';
import { hashString } from '../../src/core/util';
import { MISSION_SCRIPTS, MISSION_SCRIPTS_BY_ID } from '../../src/content';
import { TECH, dailyChallenge } from '../../src/data';
import { createAiClient } from '../../src/ai';
import { SAMPLE_MAP_A } from '../../src/dev/sampleMaps';
import { generateScriptedWaves } from '../../src/director';
import type { Pace } from '../../src/director';
import { ARCHETYPES, MAP_SIZE_NAMES, generateMap, groundEffects } from '../../src/mapgen';
import type { Archetype, MapSize } from '../../src/mapgen';
import { resolveSkirmish, skirmishEffects, skirmishMission } from '../../src/game/app/skirmish';
import { newProfile, sanitizeProfile } from '../../src/game/app/persist';

/** 'mission' = what the game plays: the mission's own directorMode through the game's planner. The others override it. */
export const DIRECTOR_CHOICES = ['mission', 'script', 'adaptive', 'heuristic'] as const;
export type DirectorChoice = (typeof DIRECTOR_CHOICES)[number];

export interface BalanceMission {
  id: string;
  map: MapDef;
  waves: WavePlan[];
  waveCount: number;
  startFlux: number;
  interWaveTime: number;
  allowedTowers: TowerKind[];
  allowedAbilities: AbilityKind[];
  allowedEnemies: EnemyKind[];
  mutators: string[];
  directorMode: MissionDef['directorMode'];
  bannedStratagems: StratagemKind[];
  /** MissionLaunch.effects: what the game does about easy and hard ground. */
  effects?: Record<string, number>;
  /** 'authored', 'stand-in' (generated from the brief) or 'skirmish'. */
  source: 'authored' | 'stand-in' | 'skirmish';
}

const paceOf = (text: string): Pace => (/^gentle/.test(text) ? 'gentle' : /^hard|brutal/.test(text) ? 'brutal' : 'standard');

function skirmish(id: string, map: MapDef, waveCount: number, seed: number): BalanceMission {
  const enemies = map.airLanes?.length ? [...ENEMY_KINDS] : ENEMY_KINDS.filter((k) => k !== 'wisp' && k !== 'manta' && k !== 'seraph');
  return {
    id, map, waveCount, startFlux: 450, interWaveTime: 25, allowedTowers: [...TOWER_KINDS], allowedAbilities: [...ABILITY_KINDS],
    allowedEnemies: enemies, mutators: [], directorMode: 'adaptive', bannedStratagems: [], source: 'skirmish',
    waves: generateScriptedWaves({
      waveCount, difficulty: 'warden', allowedEnemies: enemies, entrances: map.entrances.map((e) => e.id),
      airLanes: (map.airLanes ?? []).map((l) => l.id), seed,
    }),
  };
}

/**
 * A skirmish exactly as the game launches it. `skir` has the whole arsenal, `skir<n>` what n won missions have unlocked.
 * `h0.9` sets the enemy hull instead of the compensation for the ground (h1 = none): for calibrating it.
 */
function gameSkirmish(spec: string, waves: number, director: MissionDef['directorMode']): BalanceMission {
  const [what, arch, size = 'medium', seedText = '1', biomeText = '', hull = ''] = spec.split(':');
  const seed = Number(seedText) || 1;
  const biome = (BIOMES as readonly string[]).includes(biomeText) ? (biomeText as BiomeId) : BIOMES[seed % BIOMES.length];
  const archetype = (ARCHETYPES as readonly string[]).includes(arch) ? (arch as Archetype) : undefined;
  const map = generateMap({ seed, biome, size: size as MapSize, archetype });
  const profile = newProfile();
  // skir0 … skir13: what the campaign has unlocked after so many missions
  if (what !== 'skir') Object.assign(profile, sanitizeProfile({ completedMissions: MISSION_SCRIPTS.slice(0, Number(what.slice(4))).map((m) => m.id) }));
  else { profile.unlockedTowers = [...TOWER_KINDS]; profile.unlockedAbilities = [...ABILITY_KINDS]; }
  const m = skirmishMission({
    mapSource: 'procedural', seed, biome, size: size as MapSize, waves, difficulty: 'warden', mutators: [], directorMode: director === 'unbound' ? 'unbound' : 'adaptive',
  }, map, profile);
  return {
    id: spec, map, waves: m.waves, waveCount: waves, startFlux: m.startFlux, interWaveTime: m.interWaveTime, allowedTowers: m.allowedTowers,
    allowedAbilities: m.allowedAbilities, allowedEnemies: m.allowedEnemies, mutators: [], directorMode: m.directorMode, bannedStratagems: [], source: 'skirmish',
    effects: hull ? { enemyHpMult: Number(hull.slice(1)) } : skirmishEffects(m),
  };
}

/** Mission n (from 1) of an ATLAS campaign saved as JSON: the store's document, or anything with a `campaign` in it. */
function expansionMission(spec: string): BalanceMission {
  const [, file, n = '1'] = /^exp:(.+)#(\d+)$/.exec(spec) ?? [];
  if (!file) throw new Error(`"${spec}": use exp:<file.json>#<mission>`);
  const { campaign } = JSON.parse(readFileSync(file, 'utf8')) as { campaign: CampaignDef };
  const m = campaign.missions[Number(n) - 1];
  if (!m) throw new Error(`${file} has ${campaign.missions.length} missions`);
  return {
    id: `${campaign.name}#${n} ${m.name}`, map: m.map, waves: m.waves, waveCount: m.waves.length, startFlux: m.startFlux, interWaveTime: m.interWaveTime,
    allowedTowers: m.allowedTowers, allowedAbilities: m.allowedAbilities, allowedEnemies: m.allowedEnemies, mutators: m.mutators ?? [],
    directorMode: m.directorMode, bannedStratagems: m.bannedStratagems ?? [], source: 'skirmish', effects: groundEffects(m.map),
  };
}

/** The daily vigil of a date, with its mutators, for a Warden with the whole arsenal. */
async function vigil(day: string): Promise<BalanceMission> {
  const cfg = dailyChallenge(day);
  const profile = newProfile();
  profile.unlockedTowers = [...TOWER_KINDS];
  profile.unlockedAbilities = [...ABILITY_KINDS];
  const { mission: m, mutators, effects, waveCount } = await resolveSkirmish(cfg, profile, createAiClient('http://127.0.0.1:1/api'));
  return {
    id: `daily:${day}`, map: m.map, waves: m.waves, waveCount, startFlux: m.startFlux, interWaveTime: m.interWaveTime, allowedTowers: m.allowedTowers,
    allowedAbilities: m.allowedAbilities, allowedEnemies: m.allowedEnemies, mutators, directorMode: m.directorMode, bannedStratagems: [], source: 'skirmish', effects,
  };
}

/**
 * daily:<yyyy-mm-dd>          that day's vigil
 * exp:<file.json>#<n>         mission n of a saved ATLAS campaign, as the game launches it
 * skir:<archetype|any>:<size>:<seed>[:biome[:h<hull>]]   a skirmish as the game launches it (skir<n>: the arsenal after n missions)
 * sample                      the dev sample map, 20 waves
 * gen:<archetype>[:size[:seed]]  a generated skirmish
 * c1m1 … c5m1                 authored file when present, otherwise a map and waves generated from the brief
 */
export async function loadMission(spec: string, opts: { waves?: number; standIn?: boolean } = {}): Promise<BalanceMission> {
  if (spec === 'sample') return skirmish('sample', SAMPLE_MAP_A, opts.waves ?? 20, 1337);
  if (spec.startsWith('daily:')) return vigil(spec.slice(6));
  if (spec.startsWith('exp:')) return expansionMission(spec);
  if (/^skir\d*:/.test(spec)) return gameSkirmish(spec, opts.waves ?? 20, 'adaptive');
  if (spec.startsWith('gen:')) {
    const [, arch, size = 'medium', seedText = '1'] = spec.split(':');
    if (!(ARCHETYPES as readonly string[]).includes(arch)) throw new Error(`unknown archetype "${arch}" (${ARCHETYPES.join(', ')})`);
    if (!(MAP_SIZE_NAMES as readonly string[]).includes(size)) throw new Error(`unknown size "${size}"`);
    const seed = Number(seedText) || 1;
    const biome = BIOMES[hashString(arch) % BIOMES.length] as BiomeId;
    const map = generateMap({ seed, biome, size: size as MapSize, archetype: arch as Archetype });
    return skirmish(spec, map, opts.waves ?? 20, seed);
  }
  const script = MISSION_SCRIPTS_BY_ID[spec];
  if (!script) throw new Error(`unknown mission "${spec}". Use sample, gen:<archetype>[:size[:seed]] or ${MISSION_SCRIPTS.map((m) => m.id).join(' ')}`);
  const file = new URL(`../../src/content/missions/authored/${spec}.ts`, import.meta.url);
  let map: MapDef;
  let waves: WavePlan[];
  let source: BalanceMission['source'] = 'authored';
  if (!opts.standIn && existsSync(fileURLToPath(file))) {
    ({ map, waves } = (await import(file.href)) as { map: MapDef; waves: WavePlan[] });
  } else {
    source = 'stand-in';
    const b = script.mapBrief;
    const seed = hashString(spec) % 100000;
    map = generateMap({
      seed, biome: MISSION_BIOME[script.chapter - 1], size: b.size, entrances: b.entrances as 1 | 2 | 3, exits: b.exits as 1 | 2,
      airLanes: b.airLanes, archetype: (ARCHETYPES as readonly string[]).includes(b.archetype) ? (b.archetype as Archetype) : undefined,
    });
    map = { ...map, coreCount: b.cores };
    waves = generateScriptedWaves({
      waveCount: script.waveBrief.count, difficulty: 'warden', allowedEnemies: script.allowedEnemies,
      entrances: map.entrances.map((e) => e.id), airLanes: (map.airLanes ?? []).map((l) => l.id), seed,
      bossWaves: script.waveBrief.bossWaves, pace: paceOf(script.waveBrief.pace),
    });
  }
  return {
    id: spec, map, waves, waveCount: waves.length, startFlux: script.startFlux, interWaveTime: script.interWaveTime,
    allowedTowers: script.allowedTowers, allowedAbilities: script.allowedAbilities, allowedEnemies: script.allowedEnemies,
    mutators: script.mutators ?? [], source,
    directorMode: script.directorMode, bannedStratagems: script.bannedStratagems ?? [],
  };
}
/** Broad reference set for balance work: the sample map and two generated maps of every archetype. */
export const STUDY_MISSIONS: string[] = ['sample', ...ARCHETYPES.flatMap((a) => [`gen:${a}:medium:4`, `gen:${a}:medium:21`])];

const MISSION_BIOME: BiomeId[] = ['verdant', 'glacier', 'dunes', 'caldera', 'orbital'];

/** Tech a player plausibly owns when reaching campaign mission `index`: the cheapest perks its Insight buys. */
export function plausibleTech(index: number): string[] {
  let insight = 0;
  for (let i = 0; i < index; i++) insight += (4 + Math.floor(i / 3)) * 0.75;
  const owned: string[] = [];
  const todo = [...TECH].sort((a, b) => a.cost - b.cost || (a.id < b.id ? -1 : 1));
  for (let again = true; again;) {
    again = false;
    for (const t of todo) {
      if (owned.includes(t.id) || t.cost > insight || !(t.requires ?? []).every((r) => owned.includes(r))) continue;
      owned.push(t.id);
      insight -= t.cost;
      again = true;
    }
  }
  return owned;
}

export const allMissionIds = (): string[] => MISSION_SCRIPTS.map((m) => m.id);
export const missionIndex = (id: string): number => MISSION_SCRIPTS_BY_ID[id]?.index ?? 0;
