/**
 * UI ⇄ game bridge. The UI (src/ui, Preact) renders from these signals and calls these commands;
 * it never touches the sim, three.js or audio directly. The game layer (src/game) implements it.
 * A mock implementation for UI development lives in src/ui/dev.
 */
import type { Signal } from '@preact/signals';
import type { AiStatus, ServiceChange, ServiceOutcome, ServicesClient, ServiceTestResult } from './ai';
import type {
  AbilityKind, BiomeId, CampaignDef, DialogueLine, DifficultyId, EnemyKind, GraphicsDevice, MapDef, MissionDef, MissionResult, MutatorDef,
  Profile, Settings, SkirmishConfig, Speaker, TargetingMode, TechDef, TowerKind, WavePlan,
} from './types';

export type Screen =
  | 'boot' | 'title' | 'campaign' | 'briefing' | 'skirmish' | 'expansions' | 'tech' | 'codex'
  | 'settings' | 'services' | 'loading' | 'mission' | 'debrief' | 'credits';

export interface HudTowerOption {
  kind: TowerKind;
  name: string;
  role: string;
  cost: number;
  color: string;
  hotkey: string;
  affordable: boolean;
  unlocked: boolean;
  /** Tooltip text and key numbers with tech/mutators applied (Mk I). */
  description?: string;
  stats?: HudStatRow[];
}

export interface HudStatRow {
  label: string;
  value: string;
  /** Value after the next upgrade, if any. */
  next?: string;
}

export interface HudSelection {
  towerId: number;
  kind: TowerKind;
  name: string;
  level: number; // 0..2
  kills: number;
  damage: number;
  targeting: TargetingMode;
  targetingModes: TargetingMode[];
  upgradeCost: number | null; // null at max
  canUpgrade: boolean;
  sellValue: number;
  stats: HudStatRow[];
  busy: 'building' | 'upgrading' | 'jammed' | null;
  progress: number; // 0–1 for busy
  /** Screen-space anchor (px) of the tower for the radial/context panel. */
  screen: { x: number; y: number } | null;
}

export interface HudWave {
  index: number; // current wave number, 1-based for display (0 before the first wave)
  total: number; // 0 = endless
  inProgress: boolean;
  /** Seconds until the next wave auto-starts (when not in progress). */
  countdown: number;
  enemiesAlive: number;
  enemiesRemaining: number; // not yet spawned + alive
  /** Composition of the NEXT wave as far as the Warden's intel knows. */
  preview: { kind: EnemyKind; count: number; elite?: boolean; name?: string; description?: string }[];
  /** Units the current wave fields in total, and the full length of the running countdown (for progress bars). */
  waveSize?: number;
  countdownTotal?: number;
  /** VESTA's read of the next wave / the Chorus's declared intent. */
  intent: string;
  canCallEarly: boolean;
  earlyBonus: number;
}

export interface HudAbility {
  kind: AbilityKind;
  name: string;
  description: string;
  hotkey: string;
  unlocked: boolean;
  ready: boolean;
  cooldown: number; // seconds remaining
  cooldownTotal: number;
}

export interface CommsEntry {
  id: number;
  speaker: Speaker | 'warden';
  text: string;
  kind: 'line' | 'taunt' | 'player' | 'system' | 'intel';
  time: number; // mission seconds
}

/** What the pointer rests on in the field, for a small card beside it. */
export interface HudHover {
  what: 'enemy' | 'tower';
  kind: EnemyKind | TowerKind;
  id: number;
  name: string;
  /** Enemy: one line about it. Tower: its mark, and what it is busy with. */
  note: string;
  elite: boolean;
  /** Fractions 0–1; null when it has none. */
  hp: number | null;
  shield: number | null;
  carrying: number;
}

export interface HudAlert {
  id: number;
  text: string;
  level: 'info' | 'warn' | 'danger' | 'good';
  /** Optional: what clicking the alert should show. 'core' = the most urgent core out of the Hearth;
   *  a point = move the camera there (world metres). */
  focus?: 'core' | { x: number; z: number };
  /** It has a time of its own and is shown for all of it: newer alerts do not push it off the screen. */
  held?: true;
}

export interface HudState {
  flux: number;
  /** Flux gained by the last interest tick, and current rate (fraction per tick). */
  interestRate: number;
  cores: { total: number; home: number; loose: number; carried: number; lost: number };
  wave: HudWave;
  speed: number; // 1,2,4
  paused: boolean;
  score: number;
  timeSec: number;
  buildMenu: HudTowerOption[];
  placing: TowerKind | null;
  selection: HudSelection | null;
  abilities: HudAbility[];
  /** Ability currently being aimed, if any. */
  aiming: AbilityKind | null;
  comms: CommsEntry[];
  speaking: Speaker | null;
  /** Id of the comms entry under the name plate: what is being said, or the last line that came while nobody spoke. */
  featured?: number | null;
  alerts: HudAlert[];
  /** Enemy or tower under the pointer, if any. */
  hover?: HudHover | null;
  /** Advisor is thinking (LLM in flight). */
  advisorBusy: boolean;
  /** Push-to-talk active. */
  listening: boolean;
  boss: { name: string; hp: number; shield: number } | null; // fractions 0–1
  checkpointAvailable: boolean;
  missionName: string;
  fps: number;
}

export interface BriefingData {
  mission: MissionDef;
  difficulty: DifficultyId;
  best: MissionResult | null;
  /** New towers/enemies introduced in this mission. */
  newTowers: TowerKind[];
  newEnemies: EnemyKind[];
}

export interface DebriefData {
  result: MissionResult;
  mission: { id: string; name: string };
  lines: DialogueLine[];
  /** What the Chorus was thinking each wave (director reasoning). */
  chorusLog: { wave: number; intent: string; reasoning: string; source: WavePlan['source'] }[];
  /** New nemesis memory written after this battle, if any. */
  nemesisNote: string | null;
  unlocked: { towers: TowerKind[]; abilities: AbilityKind[]; insight: number };
  nextMissionId: string | null;
  /** Per tower-kind stats for the after-action table. */
  towerStats: { kind: TowerKind; built: number; kills: number; damage: number }[];
}

export interface LoadingState {
  title: string;
  subtitle: string;
  progress: number; // 0–1
  tip: string;
  /** ATLAS narration while generating a map. */
  log: string[];
  /** Biome of what is loading (tints the screen). */
  biome?: BiomeId;
}

/** State of an ATLAS expansion being written. */
export interface ExpansionState {
  status: 'idle' | 'writing' | 'failed';
  progress: number; // 0–1
  log: string[];
  error: string | null;
  /** The request being written (or that failed), so the screen can show it and retry after a reload. */
  prompt?: string;
}

/** What a surveyed skirmish holds, before it is launched. */
export interface SkirmishForecast {
  /** The configuration this belongs to (a stale forecast is not shown). */
  key: string;
  /** Null when ATLAS will draw the map: nobody knows yet. */
  map: MapDef | null;
  /** How hard the ground is, and what the game does so that the difficulty still means the same. */
  ground: { label: 'Gentle' | 'Fair' | 'Harsh'; score: number; reason: string; hull: number } | null;
  /** Enemy hull factor for a Warden who does not own the heavy answers yet; 1 with them. */
  arsenal: number;
  /** The Chorus of this seed: who comes, what it likes to do, how the pressure moves. */
  kinds: EnemyKind[];
  attack: string;
  rhythm: string;
}

/** What a member of the player's own crew has written down after her battles (src/ai/lessons.ts), newest first. */
export interface CrewLearned {
  name: string;
  /** On the side of the Hearth. */
  hearth: string[];
  /** In the enemy's seat: about how the others defend. */
  chorus: string[];
}

/** A battle that was saved and left (the pause menu's "Save and leave"): what the menus say of it. */
export interface SavedBattleInfo {
  mission: string;
  mode: 'campaign' | 'skirmish' | 'expansion';
  difficulty: DifficultyId;
  /** The wave it was in, counted from 1 (0: before the first), of how many (0: endless). */
  wave: number;
  waves: number;
  embersKept: number;
  embersTotal: number;
  /** Mission time so far. */
  timeSec: number;
  /** ISO time of the save. */
  savedAt: string;
  /** Why it cannot be taken up again; then it can only be discarded. */
  refused?: string;
}

export interface UiState {
  screen: Signal<Screen>;
  /** Overlay on top of a mission. */
  pauseMenu: Signal<boolean>;
  hud: Signal<HudState>;
  profile: Signal<Profile>;
  settings: Signal<Settings>;
  ai: Signal<AiStatus>;
  campaigns: Signal<CampaignDef[]>;
  briefing: Signal<BriefingData | null>;
  debrief: Signal<DebriefData | null>;
  loading: Signal<LoadingState>;
  tech: Signal<TechDef[]>;
  mutators: Signal<MutatorDef[]>;
  /** Nemesis memory lines (title screen / codex flavour). */
  nemesis: Signal<string[]>;
  /** 0–1 smoothed voice level of whoever is speaking (portrait visualizers). Updated every frame. */
  voiceLevel: Signal<number>;
  /** Who is speaking outside missions (briefing/debrief), with the index of the line in the list being read. */
  menuSpeaking: Signal<{ speaker: Speaker; line: number } | null>;
  expansion: Signal<ExpansionState>;
  /** Forecast for the skirmish being set up (see surveySkirmish). */
  forecast: Signal<SkirmishForecast | null>;
  /** The battle that was saved and left, if there is one. */
  saved: Signal<SavedBattleInfo | null>;
  /** What the player's own crew has learned from its battles, by member; empty without one. */
  crewLearned: Signal<CrewLearned[]>;
}

export interface UiCommands {
  // navigation
  goto(screen: Screen): void;
  openBriefing(missionId: string, difficulty: DifficultyId): void;
  startMission(missionId: string, difficulty: DifficultyId): void;
  startSkirmish(cfg: SkirmishConfig): void;
  /** Fill UiState.forecast for this setup. Cheap; call it on every change. */
  surveySkirmish(cfg: SkirmishConfig): void;
  generateExpansion(prompt: string): void;
  restartMission(): void;
  quitToMenu(): void;
  /** Keep the battle in progress and leave it; it replaces the one that was saved before. */
  saveAndLeave(): void;
  /** Take up the saved battle again. It starts paused. */
  resumeSaved(): void;
  discardSaved(): void;
  nextMission(): void;
  // in-mission
  selectBuild(kind: TowerKind | null): void;
  upgradeSelected(): void;
  sellSelected(): void;
  setTargeting(mode: TargetingMode): void;
  deselect(): void;
  aimAbility(kind: AbilityKind | null): void;
  setSpeed(speed: number): void;
  togglePause(): void;
  setPauseMenu(open: boolean): void;
  callNextWave(): void;
  rewindCheckpoint(): void;
  /** Typed message to VESTA. */
  askAdvisor(text: string): void;
  /** Push-to-talk. */
  talk(start: boolean): void;
  focusHearth(): void;
  /** Move the camera to a core (index into hud.cores order) that is carried or loose. */
  focusCore(index: number): void;
  /** Move the camera to a point of the field (world metres), e.g. HudAlert.focus. */
  focusPoint(x: number, z: number): void;
  // meta
  buyTech(id: string): void;
  updateSettings(patch: Partial<Settings>): void;
  resetProfile(): void;
  /** UI feedback sounds: 'hover' | 'click' | 'back' | 'error' | 'confirm'. */
  uiSound(id: string): void;
  /** Briefing/debrief: voice this line now (index = its position in the list); stopVoice cuts it. */
  speakLine(line: DialogueLine, index: number): void;
  stopVoice(): void;
}

/** One of the browser's own voices. `online`: the browser sends the text to its maker to have it spoken. */
export interface BuiltinVoiceInfo {
  id: string;
  label: string;
  online: boolean;
}

/** A recording for the hearing test, under way. */
export interface HearingTest {
  /** The key is up: what was understood. */
  stop(): Promise<ServiceTestResult>;
}

/**
 * What the AI services screen talks to: the server's services, and what only the game itself can do. API keys pass through `save`, `test`,
 * `sample`, `models` and `voices` on their way to the game server; nothing here, and nothing in UiState, keeps one.
 */
export interface ServicesDesk extends ServicesClient {
  /** Say a clip through the character's voice chain; ends what is being said. */
  play(audio: ArrayBuffer, speaker: Speaker): Promise<void>;
  /** End what is being said. */
  silence(): void;
  /** The browser's own voices, and which character gets which when the player picks none. */
  builtinVoices(): Promise<{ voices: BuiltinVoiceInfo[]; cast: Record<Speaker, string> }>;
  /** Speak with one of them. Resolves when it is being heard, or could not be. */
  sayBuiltin(text: string, speaker: Speaker, voice?: string): Promise<ServiceOutcome>;
  /** The browser's own speech recognition: is there one, and does what is said stay on this computer? */
  builtinHearing(): Promise<{ available: boolean; staysHere: boolean }>;
  /** Hold to talk, for the test. `builtin`: with the browser's own. `onListening`: the microphone is open. */
  hear(opts: { builtin: boolean; draft?: ServiceChange; onListening?: () => void }): HearingTest;
}

/**
 * What the screens may know about the graphics device and the frame rate. It is kept out of UiState on purpose: mission modules see
 * that, and none of this is for a server or a language model.
 */
export interface GraphicsDesk {
  /** The chip the browser draws with; null until the renderer is up. */
  device: Signal<GraphicsDevice | null>;
  /** The Quality the game starts on with this device until the player chooses one. */
  startQuality(): Settings['quality'];
  /**
   * The player has seen what Settings says about a device that is slow by its kind. The notice that names the device in a battle is
   * then not repeated at later visits. Kept in the browser.
   */
  noted(): void;
  /** The performance report: a few plain lines, made on this computer, for the player to copy. */
  report(): string;
}

export interface UiBridge {
  state: UiState;
  commands: UiCommands;
  /** Missing on the development pages. */
  services?: ServicesDesk;
  /** Missing on development pages without a renderer. */
  graphics?: GraphicsDesk;
}
