/** What a finished battle does to the profile. Pure. */
import type { MissionResult, Profile } from '../../core/types';
import type { DebriefData } from '../../core/ui';
import { TECH_BY_ID, canBuyTech } from '../../data';
import type { MissionLaunch, MissionOutcome } from '../types';
import { HISTORY_MAX } from './persist';

const add = <T>(list: readonly T[], more: readonly T[]): T[] => [...new Set([...list, ...more])];

/** A victory beats any defeat, then the higher score wins. */
export function isBetter(a: MissionResult, b: MissionResult | undefined): boolean {
  if (!b) return true;
  return a.victory !== b.victory ? a.victory : a.score > b.score;
}

export function applyOutcome(profile: Profile, launch: MissionLaunch, outcome: MissionOutcome): Profile {
  const { result, debrief, reason } = outcome;
  const p: Profile = { ...profile };
  const bump = (key: string, by: number): void => { p.stats[key] = (p.stats[key] ?? 0) + by; };
  p.stats = { ...profile.stats };
  bump('kills', result.kills);
  bump('timeSec', result.timeSec);
  bump('towersBuilt', result.towersBuilt);
  bump('fluxEarned', result.fluxEarned);
  bump('wavesCleared', result.wavesCleared);
  const endless = launch.waveCount === 0;
  if (endless) p.stats.bestEndlessWave = Math.max(p.stats.bestEndlessWave ?? 0, result.wavesCleared);

  // Leaving is not a defeat, but an endless run can only end that way or in defeat, so it still counts as a run.
  if (reason === 'quit' && !(endless && result.wavesCleared > 0)) return p;
  bump('battles', 1);
  bump(result.victory ? 'victories' : 'defeats', reason === 'quit' ? 0 : 1);
  bump('coresLost', Math.max(0, result.coresTotal - result.coresKept));
  p.insight = profile.insight + debrief.unlocked.insight;

  if (launch.mode === 'skirmish') {
    bump('skirmishes', 1);
    p.skirmishHistory = [result, ...profile.skirmishHistory].slice(0, HISTORY_MAX);
    return p;
  }
  const key = `${result.missionId}:${result.difficulty}`;
  if (isBetter(result, profile.best[key])) p.best = { ...profile.best, [key]: result };
  if (!result.victory) return p;
  const gained = launch.mission.unlocks ?? {};
  p.completedMissions = add(profile.completedMissions, [launch.mission.id]);
  p.unlockedTowers = add(profile.unlockedTowers, gained.towers ?? []);
  p.unlockedAbilities = add(profile.unlockedAbilities, gained.abilities ?? []);
  p.codex = add(profile.codex, gained.codex ?? []);
  return p;
}

/** After a defeat "next mission" is only offered when it was already open. */
export function finalDebrief(debrief: DebriefData, profile: Profile): DebriefData {
  const open = debrief.result.victory || profile.completedMissions.includes(debrief.mission.id);
  return open ? debrief : { ...debrief, nextMissionId: null };
}

/** The profile after buying a perk, or null when it cannot be bought. */
export function buyTech(profile: Profile, id: string): Profile | null {
  if (!canBuyTech(id, profile.tech, profile.insight)) return null;
  return { ...profile, tech: [...profile.tech, id], insight: profile.insight - TECH_BY_ID[id].cost };
}
