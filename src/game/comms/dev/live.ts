/**
 * The real session with both AI modules on the real services:
 *   /src/game/comms/dev/live.html?waves=5&diff=warden&speed=1&autoplay=1&mode=unbound|adaptive|script&biome=verdant
 * Nothing is written to disk except cached speech: the document store lives in memory here.
 * window.__dev.live = { calls (every AI call with its latency), session, ask(text) }.
 */
import { signal } from '@preact/signals';
import { createAiClient } from '../../../ai';
import { createAudio } from '../../../audio';
import type { AiClient } from '../../../core/ai';
import type { AudioApi } from '../../../core/engine';
import { ABILITY_KINDS, DEFAULT_SETTINGS, ENEMY_KINDS, TOWER_KINDS } from '../../../core/types';
import type { BiomeId, DifficultyId, MissionDef } from '../../../core/types';
import type { Screen, UiCommands, UiState } from '../../../core/ui';
import { MUTATORS, TECH } from '../../../data';
import { createHarness } from '../../../dev/harness';
import { sampleMapForBiome } from '../../../dev/sampleMaps';
import { mountUi } from '../../../ui';
import { createMockBridge } from '../../../ui/dev/mockBridge';
import { createVfx } from '../../../vfx';
import { createMissionSession, emptyHud } from '../../mission';
import type { MissionOutcome, Services } from '../../types';
import { createCommsModule, createDirectorModule } from '../index';

const h = await createHarness();
const P = h.params;
const vfx = createVfx(h.engine);
const audio: AudioApi = createAudio();
void audio.resume().catch(() => undefined);

const real = createAiClient();
const calls: { tag: string; ms: number; ok: boolean; at: number; text: string }[] = [];
async function timed<T>(tag: string, text: string, work: Promise<T | null>): Promise<T | null> {
  const t = performance.now();
  const r = await work;
  calls.push({ tag, ms: Math.round(performance.now() - t), ok: r !== null, at: Math.round(t), text: text.slice(0, 80) });
  return r;
}
const docs = new Map<string, unknown>();
const ai: AiClient = {
  status: (r) => real.status(r),
  chat: (r) => timed(r.tag ?? 'chat', '', real.chat(r)),
  tts: (r) => timed('tts', `${r.speaker}: ${r.text}`, real.tts(r)),
  stt: (b) => timed('stt', '', real.stt(b)),
  store: {
    get: async <T>(k: string) => (docs.get(k) ?? null) as T | null,
    set: async (k, v) => { docs.set(k, v); return true; },
    list: async (p) => [...docs.keys()].filter((k) => k.startsWith(p)),
    remove: async (k) => docs.delete(k),
  },
};

const mock = createMockBridge({ screen: 'mission', animate: false });
const state: UiState = {
  ...mock.bridge.state,
  screen: signal<Screen>('loading'), hud: signal(emptyHud()), pauseMenu: signal(false), voiceLevel: signal(0), settings: signal({ ...DEFAULT_SETTINGS }),
  tech: signal(TECH), mutators: signal(MUTATORS), ai: signal(await ai.status()),
};
const services: Services = {
  engine: h.engine, materials: h.materials, assets: h.assets, vfx, audio, ai, ui: state,
  settings: () => state.settings.value, profile: () => ({ ...state.profile.value, tech: [], codex: [] }), uiSound: () => undefined,
};
const mission: MissionDef = {
  id: 'live', chapter: 1, index: 9, name: 'Proving Ground', map: sampleMapForBiome((P.get('biome') ?? 'verdant') as BiomeId), waves: [],
  directorMode: (P.get('mode') ?? 'unbound') as MissionDef['directorMode'], startFlux: Number(P.get('flux') ?? 900),
  allowedTowers: [...TOWER_KINDS], allowedAbilities: [...ABILITY_KINDS], allowedEnemies: [...ENEMY_KINDS], briefing: [], debriefWin: [], debriefLoss: [],
  interWaveTime: Number(P.get('gap') ?? 20), insightReward: 1,
  dialogue: [
    { trigger: { on: 'missionStart' }, once: true, lines: [{ speaker: 'vesta', text: 'The Hearth is live, Warden. Eight cores, two gates, and a quiet I do not trust.', cue: 'warm' }] },
    { trigger: { on: 'waveClear', wave: 1 }, once: true, lines: [{ speaker: 'rook', text: 'Still standing. I built half of this, so I am allowed to be surprised.', cue: 'dry' }] },
  ],
};
const waveCount = Number(P.get('waves') ?? 5);
const session = await createMissionSession(services, {
  mission, difficulty: (P.get('diff') ?? 'warden') as DifficultyId, mode: 'skirmish', campaignId: null, seed: Number(P.get('seed') ?? 1337),
  mutators: [], waveCount, startSpeed: Number(P.get('speed') ?? 1),
}, { modules: [createDirectorModule, createCommsModule] });

const commands = {
  ...mock.bridge.commands,
  ...Object.fromEntries((Object.keys(session.commands) as (keyof typeof session.commands)[]).map((k) => [k, (...a: unknown[]) => (session.commands[k] as (...x: unknown[]) => void)(...a)])),
  goto: (s: Screen) => { state.screen.value = s; },
} as UiCommands;
const root = document.createElement('div');
root.style.cssText = 'position:fixed;inset:0';
document.body.appendChild(root);
mountUi(root, { state, commands });
state.screen.value = 'mission';
const live = { calls, docs, session, state, outcome: null as MissionOutcome | null, ask: (t: string) => session.commands.askAdvisor(t) };
Object.assign(window.__dev as Record<string, unknown>, { live });
void session.finished.then((o) => { live.outcome = o; state.debrief.value = o.debrief; state.screen.value = 'debrief'; });
h.ready();
