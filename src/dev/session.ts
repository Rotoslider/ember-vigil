/**
 * The real mission session under the real UI, on a sample map:
 *   /dev/session.html?mission=sample&diff=warden&speed=4
 * Params: biome, waves=<n> (0 = endless), flux, seed, mutators=a,b, env=1 (storm at wave 2, dusk at wave 4),
 * autoplay=1 (bot plays), all=1 (every tower/ability; default on), mock=1 (fake director module: intel, taunts),
 * ui=0 (no UI). window.__game = { session, sim, view, world }, window.__dev.{ outcome, settings, ui }.
 */
import { signal } from '@preact/signals';
import type { AiClient } from '../core/ai';
import type { Screen, UiCommands, UiState } from '../core/ui';
import { ABILITY_KINDS, DEFAULT_SETTINGS, ENEMY_KINDS, TOWER_KINDS } from '../core/types';
import type { BiomeId, DifficultyId, MissionDef } from '../core/types';
import type { AudioApi } from '../core/engine';
import type { MissionModuleFactory, MissionOutcome, Services } from '../game/types';
import { createMissionSession, emptyHud } from '../game/mission';
import { createAudio } from '../audio';
import { createVfx } from '../vfx';
import { MUTATORS, TECH } from '../data';
import { mountUi } from '../ui';
import { createMockBridge } from '../ui/dev/mockBridge';
import { createHarness } from './harness';
import { sampleMapForBiome } from './sampleMaps';

const h = await createHarness();
const P = h.params;
const vfx = createVfx(h.engine);
const audio: AudioApi = createAudio();
void audio.resume().catch(() => undefined);

// the mock bridge supplies plausible menu data; every live signal is ours
const mock = createMockBridge({ screen: 'mission', animate: false });
const settings = signal({ ...DEFAULT_SETTINGS });
const state: UiState = {
  ...mock.bridge.state,
  screen: signal<Screen>('loading'), hud: signal(emptyHud()), pauseMenu: signal(false), voiceLevel: signal(0), settings,
  tech: signal(TECH), mutators: signal(MUTATORS),
};
const SFX: Record<string, string> = { hover: 'ui_hover', click: 'ui_click', back: 'ui_back', error: 'ui_error', confirm: 'ui_confirm' };
const services: Services = {
  engine: h.engine, materials: h.materials, assets: h.assets, vfx, audio,
  ai: {} as AiClient, // no module on this page talks to the AI
  ui: state,
  settings: () => settings.value,
  profile: () => ({ ...state.profile.value, tech: [] }),
  uiSound: (id) => audio.sfx(SFX[id] ?? 'ui_click'),
};

const biome = (P.get('biome') ?? 'verdant') as BiomeId;
const waves = Number(P.get('waves') ?? 12);
const mission: MissionDef = {
  id: 'sample', chapter: 1, index: 0, name: 'Proving Ground', map: sampleMapForBiome(biome), waves: [], directorMode: 'adaptive',
  startFlux: Number(P.get('flux') ?? 900), allowedTowers: [...TOWER_KINDS], allowedAbilities: [...ABILITY_KINDS], allowedEnemies: [...ENEMY_KINDS],
  unlocks: { towers: ['dronebay'] }, briefing: [], dialogue: [], interWaveTime: 20, insightReward: 4,
  debriefWin: [{ speaker: 'vesta', text: 'The Hearth holds, Warden.' }], debriefLoss: [{ speaker: 'rook', text: 'We will rebuild it. We always do.' }],
  envEvents: P.get('env') === '1' ? [{ wave: 1, env: { sky: 'storm', weather: 'rain', weatherIntensity: 0.8 }, transition: 6 }, { wave: 3, env: { sky: 'dusk', weather: 'none', weatherIntensity: 0 }, transition: 8 }] : undefined,
};

/** Stand-in for the director/comms modules: exercises every MissionRuntime helper without AI. */
const mockModule: MissionModuleFactory = (rt) => {
  rt.hud.pushComms({ speaker: 'vesta', text: 'Hearth is live, Warden. Eight cores in the housing.', kind: 'line' });
  rt.registerCommands({ askAdvisor: (text) => { rt.hud.pushComms({ speaker: 'warden', text, kind: 'player' }); rt.hud.pushComms({ speaker: 'vesta', text: 'Understood.', kind: 'line' }); } });
  const publish = (wave: number): void => {
    const plan = rt.sim.getWavePlan(wave);
    if (!plan) return;
    rt.hud.setPreview(plan.groups.map((g) => ({ kind: g.kind, count: g.count, elite: g.elite })));
    rt.hud.setIntent('Intel: they are massing at the west gate.');
  };
  publish(0);
  return {
    onEvents(events) {
      for (const e of events) if (e.type === 'waveStart') {
        rt.chorusLog.push({ wave: e.wave + 1, intent: e.intent ?? '', reasoning: 'mock', source: e.source });
        publish(e.wave + 1);
      }
    },
    update() {},
    resync() { publish(rt.sim.state.wave.index + 1); },
    onEnd() { rt.nemesisNote = 'This Warden trusts the east wall.'; },
    dispose() {},
  };
};

const session = await createMissionSession(services, {
  mission, difficulty: (P.get('diff') ?? 'warden') as DifficultyId, mode: 'skirmish', campaignId: null, seed: Number(P.get('seed') ?? 1337),
  mutators: P.get('mutators')?.split(',').filter(Boolean) ?? [], waveCount: waves, startSpeed: Number(P.get('speed') ?? 1),
}, {
  onProgress: (stage, fraction) => { state.loading.value = { ...state.loading.peek(), title: mission.name, subtitle: stage, progress: fraction }; },
  modules: P.get('mock') === '1' ? [mockModule] : [],
});

const restart = (): void => location.reload();
const commands: UiCommands = {
  ...mock.bridge.commands,
  // looked up on every call: modules may replace methods later
  ...Object.fromEntries((Object.keys(session.commands) as (keyof typeof session.commands)[]).map((k) => [k, (...a: unknown[]) => (session.commands[k] as (...x: unknown[]) => void)(...a)])),
  goto: (screen: Screen) => { state.screen.value = screen; },
  uiSound: services.uiSound,
  restartMission: restart,
  quitToMenu: () => session.quit(),
} as UiCommands;
if (P.get('ui') !== '0') {
  const root = document.createElement('div');
  root.style.cssText = 'position:fixed;inset:0';
  document.body.appendChild(root);
  mountUi(root, { state, commands });
}
state.screen.value = 'mission';
Object.assign(window.__dev as Record<string, unknown>, { session, state, commands, settings, outcome: null });
void session.finished.then((o: MissionOutcome) => {
  (window.__dev as Record<string, unknown>).outcome = o;
  state.debrief.value = o.debrief;
  if (P.get('debrief') !== '0') state.screen.value = 'debrief';
});
h.ready();
