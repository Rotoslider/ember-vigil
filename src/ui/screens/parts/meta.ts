/** Presentation metadata shared by the menu screens: biomes, difficulties, small helpers. */
import type { BiomeId, CampaignDef, DifficultyId, Medal, MissionDef, Profile } from '../../../core/types';
import { DIFFICULTIES } from '../../../core/types';
import { DIFFICULTY } from '../../../data';
import type { Tone } from '../../theme';

export interface BiomeMeta { name: string; mood: string; hi: string; base: string; lo: string }
export const BIOME: Record<BiomeId, BiomeMeta> = {
  verdant: { name: 'Verdant', mood: 'Rain, canopy, bioluminescence', hi: '#b8ffdf', base: '#43e6a4', lo: '#0d5a44' },
  glacier: { name: 'Glacier', mood: 'Blue ice and long sightlines', hi: '#dcf6ff', base: '#7fd4ff', lo: '#1c5278' },
  dunes: { name: 'Dunes', mood: 'Open floor, glass storms', hi: '#ffe9bd', base: '#ffc061', lo: '#7d4c14' },
  caldera: { name: 'Caldera', mood: 'Ashfall over molten rock', hi: '#ffc9ae', base: '#ff6d3d', lo: '#7a1f0c' },
  orbital: { name: 'Orbital', mood: 'Vacuum on every side', hi: '#e6e9ff', base: '#a9b6ff', lo: '#39427f' },
};
/** Inline style exposing the biome colour as --bio / --bio-hi / --bio-lo. */
export const biomeStyle = (b: BiomeId): Record<string, string> => ({ '--bio': BIOME[b].base, '--bio-hi': BIOME[b].hi, '--bio-lo': BIOME[b].lo });

export const DIFF_TONE: Record<DifficultyId, Tone> = { recruit: 'green', warden: 'cyan', veteran: 'amber', nightmare: 'red' };
export const DIFF_LIST = DIFFICULTIES.map((id) => ({ id, name: DIFFICULTY[id].name, description: DIFFICULTY[id].description, tone: DIFF_TONE[id] }));
export const diffName = (d: DifficultyId): string => DIFFICULTY[d]?.name ?? d;

const MEDAL_RANK: Record<Medal, number> = { none: 0, bronze: 1, silver: 2, gold: 3 };
export function bestMedal(p: Profile, missionId: string): Medal {
  let m: Medal = 'none';
  for (const d of DIFFICULTIES) {
    const r = p.best[`${missionId}:${d}`]?.medal;
    if (r && MEDAL_RANK[r] > MEDAL_RANK[m]) m = r;
  }
  return m;
}
export function medalCounts(p: Profile): Record<'gold' | 'silver' | 'bronze', number> {
  const n = { gold: 0, silver: 0, bronze: 0 };
  for (const r of Object.values(p.best)) if (r.medal !== 'none') n[r.medal]++;
  return n;
}

export type MissionStatus = 'locked' | 'open' | 'done';
export function missionStatus(c: CampaignDef, p: Profile, index: number): MissionStatus {
  const m = c.missions[index];
  if (!m) return 'locked';
  if (p.completedMissions.includes(m.id)) return 'done';
  return index === 0 || p.completedMissions.includes(c.missions[index - 1].id) ? 'open' : 'locked';
}
/** The mission "Continue" leads to: the first one not completed yet (or the last). */
export function nextMissionOf(c: CampaignDef | undefined, p: Profile): MissionDef | null {
  if (!c || !c.missions.length) return null;
  return c.missions.find((m) => !p.completedMissions.includes(m.id)) ?? c.missions[c.missions.length - 1];
}
export const missionBiome = (c: CampaignDef | undefined, m: MissionDef): BiomeId => m.map?.biome ?? c?.chapters.find((x) => x.missions.includes(m.id))?.biome ?? 'verdant';

export const cap = (s: string): string => s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

/** Codex ids are 'tower.sentry' in src/content; older profiles may hold 'tower:sentry'. */
export const codexSet = (ids: readonly string[]): Set<string> => new Set(ids.map((s) => s.replace(':', '.')));

/** Difficulty chosen in the campaign screen; survives navigation. */
export const menuMemory: { difficulty: DifficultyId; missionId: string | null } = { difficulty: 'warden', missionId: null };

export function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
