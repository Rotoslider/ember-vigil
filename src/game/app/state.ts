/** The UiState signals with sane defaults. The app shell owns them; sessions write hud, pauseMenu and voiceLevel. */
import { signal } from '@preact/signals';
import type { AiStatus } from '../../core/ai';
import type {
  BriefingData, CrewLearned, DebriefData, ExpansionState, HudState, LoadingState, SavedBattleInfo, Screen, SkirmishForecast, UiState,
} from '../../core/ui';
import type { CampaignDef, MutatorDef, Profile, Settings, Speaker, TechDef } from '../../core/types';
import { MUTATORS, TECH } from '../../data';
import { emptyHud } from '../mission';

export const EMPTY_LOADING: LoadingState = { title: '', subtitle: '', progress: 0, tip: '', log: [] };
export const IDLE_EXPANSION: ExpansionState = { status: 'idle', progress: 0, log: [], error: null };

export function createUiState(profile: Profile, settings: Settings): UiState {
  return {
    screen: signal<Screen>('boot'),
    pauseMenu: signal(false),
    hud: signal<HudState>(emptyHud()),
    profile: signal<Profile>(profile),
    settings: signal<Settings>(settings),
    ai: signal<AiStatus>({ server: false, llm: false, tts: false, stt: false }),
    campaigns: signal<CampaignDef[]>([]),
    briefing: signal<BriefingData | null>(null),
    debrief: signal<DebriefData | null>(null),
    loading: signal<LoadingState>(EMPTY_LOADING),
    tech: signal<TechDef[]>([...TECH]),
    mutators: signal<MutatorDef[]>([...MUTATORS]),
    nemesis: signal<string[]>([]),
    voiceLevel: signal(0),
    menuSpeaking: signal<{ speaker: Speaker; line: number } | null>(null),
    expansion: signal<ExpansionState>(IDLE_EXPANSION),
    forecast: signal<SkirmishForecast | null>(null),
    saved: signal<SavedBattleInfo | null>(null),
    crewLearned: signal<CrewLearned[]>([]),
  };
}
