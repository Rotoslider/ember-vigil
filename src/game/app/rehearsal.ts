/** A complete debrief without playing: the bot fights the mission headless at full speed. For screenshots and UI work. */
import type { CampaignDef, Profile } from '../../core/types';
import { createSim } from '../../sim';
import { buildOutcome, createAutoplay } from '../mission';
import type { MissionLaunch, MissionOutcome } from '../types';

/** About ten game minutes; enough for a debrief with real numbers. */
const MAX_TICKS = 18_000;

export function rehearse(launch: MissionLaunch, won: boolean, profile: Profile, campaigns: readonly CampaignDef[]): MissionOutcome {
  const m = launch.mission;
  const sim = createSim({
    map: m.map, difficulty: launch.difficulty, seed: launch.seed, startFlux: m.startFlux, waveCount: launch.waveCount, interWaveTime: m.interWaveTime,
    allowedTowers: m.allowedTowers, allowedAbilities: m.allowedAbilities, allowedEnemies: m.allowedEnemies, mutators: launch.mutators,
    tech: profile.tech, scriptedWaves: m.waves, missionId: m.id,
  });
  const bot = createAutoplay(sim);
  const chorusLog: MissionOutcome['debrief']['chorusLog'] = [];
  for (let i = 0; i < MAX_TICKS && sim.state.outcome === 'playing'; i++) {
    sim.step();
    bot.step();
    for (const e of sim.drainEvents()) {
      if (e.type === 'waveStart') chorusLog.push({ wave: e.wave + 1, intent: e.intent ?? 'As written', reasoning: 'Rehearsal: no director was attached.', source: e.source });
    }
  }
  const outcome = buildOutcome({
    reason: won ? 'victory' : 'defeat', launch, sim, profile, campaigns, chorusLog,
    nemesisNote: 'Rehearsal. The Warden built along the road, and we learned nothing new.',
  });
  if (!won) outcome.result.coresKept = 0; // the bot may well have held the station
  return outcome;
}
