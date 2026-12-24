/** MissionResult + DebriefData from a finished (or abandoned) battle. Pure. */
import type { CampaignDef, MissionResult, Profile } from '../../core/types';
import { TOWER_KINDS } from '../../core/types';
import type { DebriefData } from '../../core/ui';
import { insightReward, medalFor, mutatorScoreMult, skirmishInsightBase } from '../../data';
import type { Sim } from '../../sim';
import type { MissionLaunch, MissionOutcome } from '../types';

export interface OutcomeInputs {
  reason: MissionOutcome['reason'];
  launch: MissionLaunch;
  sim: Pick<Sim, 'state' | 'summary'>;
  profile: Profile;
  campaigns: readonly CampaignDef[];
  chorusLog: DebriefData['chorusLog'];
  nemesisNote: string | null;
  now?: Date;
}

export function buildOutcome(inp: OutcomeInputs): MissionOutcome {
  const { launch, sim, profile, reason } = inp;
  const mission = launch.mission;
  const sum = sim.summary();
  const victory = reason === 'victory';
  const result: MissionResult = {
    missionId: mission.id, difficulty: launch.difficulty, victory, coresKept: sum.coresKept, coresTotal: sum.coresTotal,
    score: sum.score, medal: medalFor(victory, sum.coresKept, sum.coresTotal), timeSec: Math.round(sum.timeSec), kills: sum.kills,
    fluxEarned: Math.round(sum.fluxEarned), towersBuilt: sum.towersBuilt, wavesCleared: sum.wavesCleared,
    date: (inp.now ?? new Date()).toISOString(),
    ...(launch.skirmish ? { skirmish: launch.skirmish } : {}),
  };
  const skirmish = launch.mode === 'skirmish';
  const insight = insightReward({
    base: skirmish ? skirmishInsightBase(sum.wavesCleared) : mission.insightReward,
    medal: result.medal, difficulty: launch.difficulty,
    firstClear: skirmish || !profile.best[`${mission.id}:${launch.difficulty}`]?.victory,
    mutatorMult: mutatorScoreMult(launch.mutators),
  });
  const campaign = launch.campaignId ? inp.campaigns.find((c) => c.id === launch.campaignId) : undefined;
  const at = campaign ? campaign.missions.findIndex((m) => m.id === mission.id) : -1;
  const byTower = sim.state.stats.byTower;
  const debrief: DebriefData = {
    result,
    mission: { id: mission.id, name: mission.name },
    lines: reason === 'quit' ? [] : victory ? mission.debriefWin : mission.debriefLoss,
    chorusLog: [...inp.chorusLog],
    nemesisNote: inp.nemesisNote,
    unlocked: {
      towers: victory ? (mission.unlocks?.towers ?? []).filter((t) => !profile.unlockedTowers.includes(t)) : [],
      abilities: victory ? (mission.unlocks?.abilities ?? []).filter((a) => !profile.unlockedAbilities.includes(a)) : [],
      insight,
    },
    nextMissionId: at >= 0 ? campaign?.missions[at + 1]?.id ?? null : null,
    towerStats: TOWER_KINDS.filter((k) => byTower[k].built > 0)
      .map((kind) => ({ kind, built: byTower[kind].built, kills: byTower[kind].kills, damage: Math.round(byTower[kind].damage) }))
      .sort((a, b) => b.damage - a.damage),
  };
  return { reason, result, debrief };
}
