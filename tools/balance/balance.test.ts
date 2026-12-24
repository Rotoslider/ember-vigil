/** The harness must play what the game plays: the same mission, sim, director module and bot, wave for wave. */
import { describe, expect, it } from 'vitest';
import type { AiClient } from '../../src/core/ai';
import type { DifficultyId, Settings, WavePlan } from '../../src/core/types';
import { authoredWave } from '../../src/data';
import { buildMission, loadAuthored } from '../../src/game/app/campaign';
import { MISSION_SCRIPTS_BY_ID } from '../../src/content';
import { createDirectorModule } from '../../src/game/comms';
import { emptyHud } from '../../src/game/mission/hud';
import type { MissionRuntime } from '../../src/game/types';
import { createSim } from '../../src/sim';
import { createBot } from '../../src/sim/bot';
import type { BotSkill } from '../../src/sim/bot';
import { play } from './play';

const offline: AiClient = {
  status: async () => ({ server: false, llm: false, tts: false, stt: false }), chat: async () => null, tts: async () => null, stt: async () => null,
  store: { get: async () => null, set: async () => false, list: async () => [], remove: async () => false },
};

/** The game's side: app/campaign builds the mission, the director module plans, as createMissionSession() wires them; no picture, no sound. */
async function game(id: string, difficulty: DifficultyId, skill: BotSkill, seed: number, waves: number): Promise<WavePlan[]> {
  const mission = buildMission(MISSION_SCRIPTS_BY_ID[id], (await loadAuthored())[id]);
  const sim = createSim({
    map: mission.map, difficulty, seed, startFlux: mission.startFlux, waveCount: mission.waves.length, interWaveTime: mission.interWaveTime,
    allowedTowers: mission.allowedTowers, allowedAbilities: mission.allowedAbilities, allowedEnemies: mission.allowedEnemies, mutators: mission.mutators ?? [],
    tech: [], scriptedWaves: mission.waves, missionId: mission.id,
  });
  const hud = { ...emptyHud(), speed: 1 };
  const nothing = (): void => undefined;
  const rt = {
    services: {
      ai: offline, audio: { voice: {} }, settings: () => ({ aiDirector: false, aiAdvisor: false }) as unknown as Settings, profile: () => ({ codex: [], tech: [] }),
      ui: { hud: { peek: () => hud }, screen: { peek: () => 'mission' }, pauseMenu: { peek: () => false } },
    },
    launch: { mission, difficulty, mode: 'campaign', campaignId: 'main', seed, mutators: [], waveCount: mission.waves.length },
    sim, commands: {}, chorusLog: [], nemesisNote: null, registerCommands: nothing, selectedTowerId: () => 0, selectTower: nothing, focusCamera: nothing,
    hud: { pushAlert: nothing, pushComms: nothing, setIntent: nothing, setPreview: nothing, setSpeaking: nothing, setAdvisorBusy: nothing, setListening: nothing },
    time: () => sim.state.time,
  } as unknown as MissionRuntime;
  const director = await createDirectorModule(rt);
  const bot = createBot(sim, { skill, seed: seed * 7919 + 13 });
  const ran: WavePlan[] = [];
  while (sim.state.outcome === 'playing' && ran.length < waves) {
    bot.act();
    sim.step();
    const events = sim.drainEvents();
    for (const e of events) if (e.type === 'waveStart') ran.push(structuredClone(sim.getWavePlan(e.wave)!));
    director.onEvents?.(events);
    director.update?.(1 / 30);
  }
  director.dispose?.();
  return ran;
}

describe('the harness plays the game', () => {
  for (const [id, difficulty] of [['c1m3', 'recruit'], ['c2m2', 'veteran'], ['c5m1', 'warden']] as const) {
    it(`${id} on ${difficulty}: the same plans in the same order`, async () => {
      const waves = 9;
      const live = await game(id, difficulty, 'competent', 3, waves);
      const record = await play({ mission: id, difficulty, skill: 'competent', seed: 3, keepPlans: true });
      const strip = (p: WavePlan): object => ({ ...p, taunt: undefined }); // the game mutes the Cantor early on
      expect(live.length).toBe(waves);
      expect(live.map(strip)).toEqual(record.ran!.slice(0, waves).map(strip));
      const script = MISSION_SCRIPTS_BY_ID[id];
      expect(record.director).toBe(script.directorMode);
      if (script.directorMode === 'script') {
        // Scaled exactly once, by the one function.
        const authored = (await loadAuthored())[id].waves!;
        expect(live.map((p) => p.groups.map((g) => g.count))).toEqual(authored.slice(0, waves).map((w) => authoredWave(w, { difficulty }).groups.map((g) => g.count)));
      }
    }, 180_000);
  }
});
