/** What a finished battle does to the profile. Pure. */
import type { MissionResult, Profile } from '../../core/types';
import type { DebriefData } from '../../core/ui';
import { TECH_BY_ID, canBuyTech } from '../../data';
import type { MissionLaunch, MissionOutcome } from '../types';
import { HISTORY_MAX, newProfile, sanitizeProfile } from './persist';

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

  const key = `${result.missionId}:${result.difficulty}`;
  if (launch.mode === 'skirmish') {
    bump('skirmishes', 1);
    const played: MissionResult = launch.skirmish ? { ...result, skirmish: launch.skirmish } : result;
    p.skirmishHistory = [played, ...profile.skirmishHistory].slice(0, HISTORY_MAX);
    // Only a day's vigil keeps a best score: other seeds would fill the profile with maps nobody sees again.
    if (launch.skirmish?.daily && isBetter(result, profile.best[key])) p.best = { ...profile.best, [key]: result };
    return p;
  }
  if (isBetter(result, profile.best[key])) p.best = { ...profile.best, [key]: result };
  if (!result.victory) return p;
  const gained = launch.mission.unlocks ?? {};
  p.completedMissions = add(profile.completedMissions, [launch.mission.id]);
  p.unlockedTowers = add(profile.unlockedTowers, gained.towers ?? []);
  p.unlockedAbilities = add(profile.unlockedAbilities, gained.abilities ?? []);
  p.codex = add(profile.codex, gained.codex ?? []);
  return p;
}

/**
 * One profile out of the server's and one begun while the server was away. Nothing earned in either is lost;
 * merging twice changes nothing, so totals take the larger number instead of the sum.
 */
export function mergeProfiles(server: unknown, mine: unknown): Profile {
  const a = sanitizeProfile(server);
  const b = sanitizeProfile(mine);
  const best = { ...a.best };
  for (const [key, r] of Object.entries(b.best)) if (isBetter(r, best[key])) best[key] = r;
  const stats = { ...a.stats };
  for (const [key, n] of Object.entries(b.stats)) stats[key] = Math.max(n, stats[key] ?? 0);
  const history = new Map([...a.skirmishHistory, ...b.skirmishHistory].map((r) => [JSON.stringify(r), r]));
  return {
    ...a,
    name: b.name === newProfile().name ? a.name : b.name,
    best, stats,
    unlockedTowers: add(a.unlockedTowers, b.unlockedTowers),
    unlockedAbilities: add(a.unlockedAbilities, b.unlockedAbilities),
    completedMissions: add(a.completedMissions, b.completedMissions),
    insight: Math.max(a.insight, b.insight),
    tech: add(a.tech, b.tech),
    codex: add(a.codex, b.codex),
    skirmishHistory: [...history.values()].sort((x, y) => y.date.localeCompare(x.date)).slice(0, HISTORY_MAX),
  };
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
