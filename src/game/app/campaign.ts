/**
 * The playable core campaign: every mission script gets a map and waves, authored when
 * src/content/missions/authored/<id>.ts exists, otherwise generated from the script's briefs with a fixed seed.
 */
import type { BriefingData } from '../../core/ui';
import type { CampaignDef, DifficultyId, EnemyKind, MapDef, MissionDef, Profile, TowerKind, WavePlan } from '../../core/types';
import { hashString } from '../../core/util';
import { CAMPAIGN_META, CHAPTERS, MISSION_SCRIPTS, missionFromScript } from '../../content';
import type { MissionScript } from '../../content';
import { generateScriptedWaves } from '../../director';
import type { Pace } from '../../director';
import { ARCHETYPES, generateMap, validateMap } from '../../mapgen';
import type { Archetype } from '../../mapgen';

export interface AuthoredMission { map?: MapDef; waves?: WavePlan[] }

const AUTHORED = import.meta.glob<AuthoredMission>('../../content/missions/authored/c*.ts');

/** Authored maps and waves by mission id. A file that fails to load is skipped: that mission is generated. */
export async function loadAuthored(): Promise<Record<string, AuthoredMission>> {
  const out: Record<string, AuthoredMission> = {};
  await Promise.all(Object.entries(AUTHORED).map(async ([file, load]) => {
    const id = /([^/]+)\.ts$/.exec(file)?.[1] ?? '';
    try {
      const m = await load();
      out[id] = { map: m.map, waves: m.waves };
    } catch (e) {
      console.warn(`[app] authored mission ${id} did not load`, e);
    }
  }));
  return out;
}

export function paceOf(text: string): Pace {
  if (/^\s*(gentle|stately)/i.test(text)) return 'gentle';
  return /^\s*(hard|brutal)/i.test(text) ? 'brutal' : 'standard';
}

const asCount = <T extends number>(n: number, max: T): T => Math.min(max, Math.max(1, Math.round(n))) as T;

/** Deterministic stand-in map for a script: the first seed that honours the brief's gates, exits and air lanes. */
export function mapFromBrief(script: MissionScript): MapDef {
  const b = script.mapBrief;
  const biome = CHAPTERS.find((c) => c.id === script.chapter)?.biome ?? 'verdant';
  const archetype = (ARCHETYPES as readonly string[]).includes(b.archetype) ? (b.archetype as Archetype) : undefined;
  let first: MapDef | null = null;
  for (let k = 0; k < 8; k++) {
    const map = generateMap({
      seed: (hashString(script.id) + k * 7919) >>> 0, biome, size: b.size, archetype,
      entrances: asCount(b.entrances, 3), exits: asCount(b.exits, 2), airLanes: b.airLanes,
      coreCount: b.cores, name: script.name,
    });
    first ??= map;
    if (map.entrances.length === b.entrances && map.exits.length === b.exits && (map.airLanes?.length ?? 0) === b.airLanes) return map;
  }
  return first as MapDef;
}

export function wavesFromBrief(script: MissionScript, map: MapDef): WavePlan[] {
  const w = script.waveBrief;
  return generateScriptedWaves({
    waveCount: w.count, difficulty: 'warden', // the sim scales the counts by difficulty
    allowedEnemies: script.allowedEnemies, entrances: map.entrances.map((e) => e.id), airLanes: (map.airLanes ?? []).map((l) => l.id),
    seed: hashString(`${script.id}:waves`), bossWaves: w.bossWaves, pace: paceOf(w.pace),
  });
}

/** The ashfall sky already multiplies fog: a density on top of it hides the map, so the biome preset decides. */
export function withoutCalderaFog(m: MissionDef): MissionDef {
  if (m.map.biome !== 'caldera') return m;
  const { fogDensity: _fog, ...env } = m.map.env ?? {};
  return {
    ...m,
    map: { ...m.map, env },
    envEvents: m.envEvents?.map((e) => { const { fogDensity: _f, ...rest } = e.env; return { ...e, env: rest }; }),
  };
}

export function buildMission(script: MissionScript, authored?: AuthoredMission): MissionDef {
  let map = authored?.map;
  if (map) {
    const check = validateMap(map);
    if (!check.ok) {
      console.warn(`[app] authored map of ${script.id} is invalid, generating one: ${check.errors.slice(0, 3).join('; ')}`);
      map = undefined;
    }
  }
  const drawn = !!map;
  // Authored waves name the gates of the authored map; they cannot be used on another one.
  const own = map && authored?.waves?.length ? authored.waves : undefined;
  map ??= mapFromBrief(script);
  return withoutCalderaFog(missionFromScript(script, map, own ?? wavesFromBrief(script, map), drawn));
}

export function buildCoreCampaign(authored: Record<string, AuthoredMission> = {}): CampaignDef {
  return {
    ...CAMPAIGN_META,
    chapters: CHAPTERS.map((c) => ({ ...c, missions: [...c.missions] })),
    missions: MISSION_SCRIPTS.map((s) => buildMission(s, authored[s.id])),
  };
}

// ─────────────────────────────────────────────── lookups and rules
export interface MissionRef { campaign: CampaignDef; mission: MissionDef; at: number }

export function findMission(campaigns: readonly CampaignDef[], id: string): MissionRef | null {
  for (const campaign of campaigns) {
    const at = campaign.missions.findIndex((m) => m.id === id);
    if (at >= 0) return { campaign, mission: campaign.missions[at], at };
  }
  return null;
}

/** The first mission is open; every other one opens when the one before it is won. Won missions stay open. */
export function isUnlocked(ref: MissionRef, profile: Profile): boolean {
  const done = profile.completedMissions;
  return ref.at === 0 || done.includes(ref.mission.id) || done.includes(ref.campaign.missions[ref.at - 1].id);
}

/** The mission "Continue" leads to. */
export function nextOpenMission(c: CampaignDef | undefined, profile: Profile): MissionDef | null {
  if (!c?.missions.length) return null;
  return c.missions.find((m) => !profile.completedMissions.includes(m.id)) ?? c.missions[c.missions.length - 1];
}

export function briefingFor(ref: MissionRef, difficulty: DifficultyId, profile: Profile): BriefingData {
  const earlier = ref.campaign.missions.slice(0, ref.at);
  const seenTowers = new Set<TowerKind>(earlier.flatMap((m) => m.allowedTowers));
  const seenEnemies = new Set<EnemyKind>(earlier.flatMap((m) => m.allowedEnemies));
  return {
    mission: ref.mission,
    difficulty,
    best: profile.best[`${ref.mission.id}:${difficulty}`] ?? null,
    newTowers: ref.mission.allowedTowers.filter((k) => !seenTowers.has(k)),
    newEnemies: ref.mission.allowedEnemies.filter((k) => !seenEnemies.has(k)),
  };
}
