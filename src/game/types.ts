/**
 * Game-layer contracts: the app shell (src/game/app), the mission session (src/game/mission) and the
 * mission modules that plug AI characters into a running mission (src/game/comms).
 */
import type { AiClient } from '../core/ai';
import type { AssetStoreApi, AudioApi, EngineApi, MaterialLibraryApi, VfxApi } from '../core/engine';
import type {
  DifficultyId, MissionDef, MissionResult, Profile, Settings, SkirmishConfig, Speaker, Vec3,
} from '../core/types';
import type { CommsEntry, DebriefData, HudAlert, HudWave, UiCommands, UiState } from '../core/ui';
import type { Sim, SimEvent, SimSnapshot, SimSummary } from '../sim';
import type { MissionViewApi } from '../view/types';
import type { World } from '../world';

/** Long-lived services created once by the app shell. */
export interface Services {
  engine: EngineApi;
  materials: MaterialLibraryApi;
  assets: AssetStoreApi;
  vfx: VfxApi;
  audio: AudioApi;
  ai: AiClient;
  /** The UI signals (the app shell owns the UiBridge; sessions write `ui.hud`, `ui.pauseMenu`, `ui.voiceLevel`). */
  ui: UiState;
  /** Current settings / profile (read the latest value each time; they change live). */
  settings(): Settings;
  profile(): Profile;
  /** UI feedback sound ('hover' | 'click' | 'back' | 'error' | 'confirm'). */
  uiSound(id: string): void;
}

export interface MissionLaunch {
  /** Fully resolved mission: map and waves present. */
  mission: MissionDef;
  difficulty: DifficultyId;
  mode: 'campaign' | 'skirmish' | 'expansion';
  /** Campaign/expansion id, or null for skirmish. */
  campaignId: string | null;
  seed: number;
  /** Mutator ids (mission mutators + player-chosen). */
  mutators: string[];
  /** Number of waves to play (mission.waves.length normally; 0 = endless). */
  waveCount: number;
  /** Extra sim effects (src/data/effects.ts), e.g. a skirmish's compensation for easy or hard ground. Not scored. */
  effects?: Record<string, number>;
  /** Skirmishes: the setup it came from, kept with the result. */
  skirmish?: SkirmishConfig;
  /** Game speed to start at (1 by default; automation may pass 4). */
  startSpeed?: number;
  /** The crew plays and the Warden watches (src/game/comms/council.ts). Never in the campaign. */
  crewPlays?: boolean;
  /** A battle taken up from a save: what its modules gave to be carried over (MissionModule.carry), under their own names. */
  carried?: Record<string, unknown>;
}

/** The in-mission subset of UiCommands, implemented by the session (askAdvisor/talk come from modules). */
export type MissionCommands = Pick<
  UiCommands,
  | 'selectBuild' | 'upgradeSelected' | 'sellSelected' | 'setTargeting' | 'deselect' | 'aimAbility' | 'setSpeed'
  | 'togglePause' | 'setPauseMenu' | 'callNextWave' | 'rewindCheckpoint' | 'askAdvisor' | 'talk' | 'focusHearth' | 'focusCore'
>;

/** HUD helpers modules use instead of writing the hud signal themselves. */
export interface HudController {
  pushAlert(text: string, level: HudAlert['level'], focus?: HudAlert['focus']): void;
  pushComms(entry: { speaker: CommsEntry['speaker']; text: string; kind: CommsEntry['kind'] }): void;
  /** VESTA's read of the next wave / the Chorus's declared intent. */
  setIntent(text: string): void;
  setPreview(entries: HudWave['preview']): void;
  /** `text`: the line they are saying, as it was passed to pushComms. */
  setSpeaking(speaker: Speaker | null, text?: string): void;
  setAdvisorBusy(busy: boolean): void;
  setListening(listening: boolean): void;
}

/** What a mission module gets to work with. */
export interface MissionRuntime {
  readonly services: Services;
  readonly launch: MissionLaunch;
  readonly sim: Sim;
  readonly world: World;
  readonly view: MissionViewApi;
  readonly hud: HudController;
  /** Execute player commands programmatically (advisor orders). */
  readonly commands: MissionCommands;
  /** Modules provide the implementations of askAdvisor / talk (and may wrap others). */
  registerCommands(partial: Partial<MissionCommands>): void;
  /** Per-wave record of what the Chorus was thinking — shown in the debrief. Modules append. */
  readonly chorusLog: DebriefData['chorusLog'];
  /** Nemesis memory written after the battle (set by the director module in onEnd). */
  nemesisNote: string | null;
  /** Currently selected tower id (0 = none) and a way to change it. */
  selectedTowerId(): number;
  selectTower(id: number): void;
  /** Smoothly move the camera to look at a world position. */
  focusCamera(pos: Vec3): void;
  /** Mission seconds. */
  time(): number;
  /** Stand the battle still while a module decides something, or let it run again. Apart from the player's own pause. */
  hold(on: boolean): void;
  /** Hand the building to the bot (`competent`, as `?autoplay=`), or take it back (false). */
  autoplay(mode: string | boolean): void;
}

export interface MissionModule {
  /** Sim events of this frame (same list the view got). */
  onEvents(events: readonly SimEvent[]): void;
  /** Real-time update (dt in real seconds). */
  update(dt: number): void;
  /** The sim was rewound to a checkpoint. */
  resync(): void;
  /** The battle is over; awaited (with a timeout) before the debrief is built. */
  onEnd?(end: { victory: boolean; summary: SimSummary }): Promise<void> | void;
  /** The Warden ended a battle that was still being fought. Not awaited, and called before dispose(); onEnd is not called. */
  onAbandon?(end: { summary: SimSummary }): void;
  /**
   * The battle is being saved, to be taken up again later with new modules: what this one wants to find then, as plain data under
   * a name of its own. It comes back as `launch.carried`.
   */
  carry?(): Record<string, unknown>;
  dispose(): void;
}

export type MissionModuleFactory = (rt: MissionRuntime) => MissionModule | Promise<MissionModule>;

export interface MissionHooks {
  onProgress?(stage: string, fraction: number): void;
  /** Modules to attach (the app passes the director and comms modules). */
  modules?: MissionModuleFactory[];
  /** Go on from here instead of from the first wave (same launch); the session starts paused. */
  resume?: SimSnapshot;
  /** The chorusLog of the resumed battle so far. */
  resumeLog?: DebriefData['chorusLog'];
  /**
   * The battle is decided. Called once, seconds before `finished`, so that the result can be saved before the ending has
   * played. `finished` then brings the same result with the complete debrief, or 'quit' if the player leaves the ending.
   */
  onVerdict?(outcome: MissionOutcome): void;
}

export interface MissionOutcome {
  reason: 'victory' | 'defeat' | 'quit';
  result: MissionResult;
  debrief: DebriefData;
}

export interface MissionSession {
  readonly runtime: MissionRuntime;
  /** Route the UI's in-mission commands here. */
  readonly commands: MissionCommands;
  /** Resolves when the mission ends (victory, defeat or quit). Never rejects. */
  readonly finished: Promise<MissionOutcome>;
  /**
   * Abandon the mission (resolves `finished` with reason 'quit'). `saved`: it was saved and is only left, so nobody is told
   * that it was abandoned.
   */
  quit(opts?: { saved?: boolean }): void;
  /** What the modules give to be carried over into the battle when it is taken up from a save. */
  carried(): Record<string, unknown>;
  dispose(): void;
}

/** Implemented in src/game/mission. */
export type CreateMissionSession = (services: Services, launch: MissionLaunch, hooks?: MissionHooks) => Promise<MissionSession>;
