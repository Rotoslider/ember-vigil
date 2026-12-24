/** Test data: the campaign as the game loads it (mode, bans, map, waves). */
import type { MapDef, WavePlan } from '../core/types';
import type { MissionRules } from './contract';
import { MISSION_SCRIPTS } from '../content';

const files = import.meta.glob<{ map: MapDef; waves: WavePlan[] }>('../content/missions/authored/c*.ts', { eager: true });

export const AUTHORED: (MissionRules & { id: string; map: MapDef; waves: WavePlan[] })[] = MISSION_SCRIPTS.flatMap((m) => {
  const file = files[`../content/missions/authored/${m.id}.ts`];
  return file ? [{ id: m.id, directorMode: m.directorMode, bannedStratagems: m.bannedStratagems, map: file.map, waves: file.waves }] : [];
});
