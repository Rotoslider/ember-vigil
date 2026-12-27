/**
 * EMBER VIGIL — shared data contracts (pure data, no three.js, no DOM).
 * This file is the cross-module contract. Do not edit it from a feature module; if you need a
 * change, add module-local types and report the request.
 */

// ───────────────────────────────────────────────────────────── constants
/** World units (meters) per grid cell. */
export const CELL = 4;
/** World units per elevation level. */
export const LEVEL_H = 1.5;
/** Fixed simulation step in seconds. */
export const SIM_DT = 1 / 30;
/** Sell refund fraction. */
export const SELL_REFUND = 0.75;

export interface Vec2 { x: number; z: number }
export interface Vec3 { x: number; y: number; z: number }

// ───────────────────────────────────────────────────────────── ids
export const TOWER_KINDS = [
  'sentry', 'scorch', 'lance', 'stasis', 'rail', 'quake', 'mortar', 'javelin', 'arc', 'beacon', 'dronebay',
] as const;
export type TowerKind = (typeof TOWER_KINDS)[number];

export const ENEMY_KINDS = [
  'skitter', 'thrall', 'husk', 'dart', 'warder', 'mender', 'shade', 'brood', 'wisp', 'manta',
  'crusher', 'hexer', 'burrower', 'cantor', 'seraph',
] as const;
export type EnemyKind = (typeof ENEMY_KINDS)[number];

export const DAMAGE_TYPES = ['kinetic', 'thermal', 'energy', 'explosive', 'electric', 'seismic'] as const;
export type DamageType = (typeof DAMAGE_TYPES)[number];

export const BIOMES = ['verdant', 'glacier', 'dunes', 'caldera', 'orbital'] as const;
export type BiomeId = (typeof BIOMES)[number];

export const DIFFICULTIES = ['recruit', 'warden', 'veteran', 'nightmare'] as const;
export type DifficultyId = (typeof DIFFICULTIES)[number];

export const ABILITY_KINDS = ['orbital_lance', 'overclock', 'recall_pulse'] as const;
export type AbilityKind = (typeof ABILITY_KINDS)[number];

export const STRATAGEM_KINDS = [
  'shield_escort', // a Warder-style shield dome accompanies a group
  'decoy_feint', // cheap fast units at one entrance to pull attention, main force elsewhere
  'emp_storm', // jams towers in a radius for a few seconds at a chosen time
  'spore_fog', // reduces tower range inside a fog patch for a while
  'burrow_strike', // burrowers surface near the Hearth
  'air_raid', // flyers along an air lane
  'blitz', // a group moves faster for N seconds
  'relay_runners', // darts timed to arrive when cores are loose
  'tower_hex', // a specific tower is disabled for a few seconds
  'enrage', // remaining units gain speed when the wave is nearly dead
] as const;
export type StratagemKind = (typeof STRATAGEM_KINDS)[number];

export type TargetingMode = 'first' | 'last' | 'strong' | 'weak' | 'carrier' | 'near';

// ───────────────────────────────────────────────────────────── map
/**
 * Cell legend (MapDef.cells rows, index [z][x]):
 *  '.' outside the platform (natural terrain / void)
 *  '#' structure: blocked, not buildable (dressed with kit_block_* props)
 *  '=' path: walkable, NOT buildable
 *  'o' open floor: walkable AND buildable (mazing)
 *  'B' build pad: buildable, NOT walkable
 *  'H' Hearth (core housing) cell: walkable goal, not buildable
 *  'E' entrance cell (walkable)   'X' exit cell (walkable)   'G' gate: entrance and exit
 */
export type CellChar = '.' | '#' | '=' | 'o' | 'B' | 'H' | 'E' | 'X' | 'G';

export interface MapPortal {
  id: string; // 'A', 'B', …
  x: number; // cell coords
  z: number;
  /** Direction enemies come FROM (outside → in), unit grid vector, used to orient the portal model. */
  dir: Vec2;
}

export interface AirLane {
  id: string;
  /** Polyline in cell coordinates (fractional allowed): spawn → Hearth → exit. */
  points: Vec2[];
}

export type SkyPreset = 'clear' | 'overcast' | 'storm' | 'aurora' | 'ashfall' | 'dusk' | 'night' | 'space';
export type WeatherKind = 'none' | 'rain' | 'snow' | 'ash' | 'dust' | 'embers' | 'spores';

export interface EnvSettings {
  sky: SkyPreset;
  /** 0–24 h; drives sun elevation/colour unless overridden. */
  timeOfDay: number;
  sunAzimuthDeg: number;
  /** Fog density (exp2), ~0.002–0.02. */
  fogDensity: number;
  fogColor: string;
  exposure: number;
  weather: WeatherKind;
  weatherIntensity: number; // 0–1
  windDir: Vec2;
  windStrength: number; // 0–1
}

export interface MapDef {
  id: string;
  name: string;
  biome: BiomeId;
  width: number; // cells
  height: number; // cells
  cells: string[]; // height rows of width chars (see legend)
  /** Optional elevation rows ('0'–'9' → level); world height = level * LEVEL_H. Missing = all 0. */
  levels?: string[];
  entrances: MapPortal[];
  exits: MapPortal[];
  /** Center cell of the Hearth. */
  hearth: Vec2;
  coreCount: number;
  airLanes?: AirLane[];
  env?: Partial<EnvSettings>;
  seed?: number;
  meta?: {
    author: 'campaign' | 'procedural' | 'atlas';
    description?: string;
    lore?: string;
    tags?: string[];
  };
}

// ───────────────────────────────────────────────────────────── defs (static game data)
export interface TowerLevelStats {
  /** Flux cost to build (Mk I) or to upgrade to this mark. */
  cost: number;
  /** Damage per hit (per second for beam/cone, per pulse for pulse). */
  damage: number;
  /** Seconds between shots; 0 for continuous. */
  fireInterval: number;
  range: number; // world units
  minRange?: number;
  splash?: number; // world-unit radius
  buildTime: number; // seconds to build/upgrade
  /** Kind-specific numbers (slowPct, chainCount, maxCharges, drones, pierce, markPct, bountyPct, burnDps, …). */
  params?: Record<string, number>;
}

export type TowerAttack =
  | 'bullet' | 'cone' | 'beam' | 'aura' | 'pierce' | 'pulse' | 'lob' | 'missile' | 'chain' | 'support' | 'drones';

export interface TowerDef {
  kind: TowerKind;
  name: string;
  role: string; // one-line role
  description: string; // 1–2 sentences for the codex/tooltip
  attack: TowerAttack;
  damageType: DamageType | null;
  targets: { ground: boolean; air: boolean };
  levels: [TowerLevelStats, TowerLevelStats, TowerLevelStats];
  /** Signature emissive colour (hex) — used by materials, vfx, ui. */
  color: string;
  /** Model base name; files are `${model}_mk1.glb` … `_mk3.glb`. */
  model: string;
  /** Turret turn rate rad/s (0 = no aiming). */
  turnRate: number;
}

export type EnemySize = 'small' | 'medium' | 'large' | 'huge' | 'boss';
export type Locomotion = 'walk' | 'hover' | 'fly' | 'burrow';

export type EnemyAbility =
  | { type: 'shieldAura'; radius: number; shield: number }
  | { type: 'heal'; radius: number; hps: number }
  | { type: 'cloak'; revealRange: number }
  | { type: 'spawnOnDeath'; kind: EnemyKind; count: number }
  | { type: 'jamPulse'; radius: number; duration: number; interval: number }
  | { type: 'burrow'; surfaceCells: number }
  | { type: 'bossPhases'; phases: number; summon: EnemyKind; summonCount: number }
  | { type: 'bombard'; radius: number; duration: number; interval: number };

export interface EnemyDef {
  kind: EnemyKind;
  name: string;
  description: string;
  size: EnemySize;
  locomotion: Locomotion;
  hp: number;
  speed: number; // world units / second
  armor: number; // flat reduction per kinetic/explosive hit (min 15% dmg always lands)
  shield: number; // regenerating absorb pool
  shieldRegen: number; // per second after 3 s without shield damage
  /** Damage multipliers by type (default 1). */
  resist: Partial<Record<DamageType, number>>;
  carry: number; // cores it can carry
  bounty: number; // flux on kill
  /** Director budget cost. */
  threat: number;
  radius: number; // collision/selection radius, world units
  flying: boolean;
  abilities: EnemyAbility[];
  model: string; // `enemy_<kind>`
  /** First wave index (0-based, on a 20-wave scale) this unit normally appears. */
  tier: number;
}

export interface DifficultyDef {
  id: DifficultyId;
  name: string;
  description: string;
  enemyHp: number; // multipliers
  enemySpeed: number;
  enemyCount: number;
  bounty: number;
  startFlux: number;
  interest: number; // base interest rate per 10 s on banked flux (e.g. 0.012)
  directorBudget: number;
  /** 0–1: how hard the director counter-picks / uses stratagems. */
  cunning: number;
  /** Extra cores granted (+) or removed (−). */
  coreDelta: number;
}

export interface MutatorDef {
  id: string;
  name: string;
  description: string;
  /** Score multiplier applied when active. */
  scoreMult: number;
  /** Declarative effects the sim understands (key → number), e.g. { enemyArmorAdd: 4, fluxMult: 0.8 }. */
  effects: Record<string, number>;
}

export interface TechDef {
  id: string;
  name: string;
  description: string;
  cost: number; // Insight points
  requires?: string[];
  branch: 'ordnance' | 'engineering' | 'hearth' | 'command';
  effects: Record<string, number>;
}

// ───────────────────────────────────────────────────────────── waves / director
export interface SpawnGroup {
  kind: EnemyKind;
  count: number;
  /** Seconds between spawns inside the group. */
  interval: number;
  /** Seconds after wave start for the first spawn. */
  delay: number;
  /** Portal id (ground) or air lane id (flyers). */
  entrance: string;
  /** Elite: +hp, +bounty, visual aura. In an authored (script) wave, leaving this out lets the sim roll
   *  for it from ELITE.firstWave on; write `false` for a group that must never be elite. */
  elite?: boolean;
  /** Authored waves only: this group exists only at this difficulty and above ('veteran' = Veteran and
   *  Nightmare). Lets one wave list give the harder difficulties extra bite. */
  minDifficulty?: DifficultyId;
  /** Authored waves only: this group exists only up to this difficulty. */
  maxDifficulty?: DifficultyId;
}

export interface StratagemUse {
  kind: StratagemKind;
  /** Seconds after wave start. */
  time: number;
  /** Cell target (emp_storm, spore_fog, burrow_strike). */
  cell?: Vec2;
  /** Tower id (tower_hex). */
  towerId?: number;
  /** Portal / air lane id (decoy_feint, air_raid, blitz, shield_escort). */
  entrance?: string;
}

export interface WavePlan {
  index: number; // 0-based
  groups: SpawnGroup[];
  stratagems: StratagemUse[];
  source: 'script' | 'heuristic' | 'llm';
  /** One short sentence the Cantor says (optional). */
  taunt?: string;
  /** Short label of the idea, e.g. "Armored push from the north with shield escort". */
  intent?: string;
  /** The director's reasoning (shown in the debrief). */
  reasoning?: string;
  /** Authored waves only: no director may add stratagems to this wave beyond the ones written here. */
  lockStratagems?: boolean;
}

export interface TowerReport {
  id: number;
  kind: TowerKind;
  level: number; // 0..2
  x: number; // cell
  z: number;
  kills: number;
  damage: number;
}

/** Everything a director (scripted, heuristic or LLM) may know when planning a wave. */
export interface WaveContext {
  missionId: string;
  mapName: string;
  biome: BiomeId;
  difficulty: DifficultyId;
  waveIndex: number; // wave being planned, 0-based
  waveCount: number; // total waves (Infinity/large for endless)
  /** Threat budget for groups. */
  budget: number;
  /** Separate small budget for stratagems. */
  stratagemBudget: number;
  allowedEnemies: EnemyKind[];
  /** Kinds the mission's authored waves have brought up to and including this wave. When set, a director picks
   *  from these only, whatever their unlock tier (filled by missionContext() in src/director). */
  roster?: EnemyKind[];
  /** Already without MissionDef.bannedStratagems when it comes from missionContext() in src/director. */
  allowedStratagems: StratagemKind[];
  /** pathLength is in CELLS (ground route entrance → Hearth). */
  entrances: { id: string; pathLength: number; x: number; z: number }[];
  /** Map size in cells (for bounds checks on stratagem targets). */
  mapSize?: { width: number; height: number };
  airLanes: string[];
  hearth: Vec2;
  towers: TowerReport[];
  /** Fraction of last wave's damage by type (sums to ~1). */
  damageByType: Partial<Record<DamageType, number>>;
  /** Kills by tower kind in the last wave. */
  killsByTower: Partial<Record<TowerKind, number>>;
  /** How each enemy kind fared last wave. */
  enemyPerformance: Partial<Record<EnemyKind, { sent: number; killed: number; reachedHearth: number; escapedWithCore: number; avgProgress: number }>>;
  /** Flyers sent so far in this mission, all waves (enemyPerformance covers the last wave only). */
  flyersSent?: number;
  /** Per-entrance leak pressure last wave (0–1: how far units from it got on average). */
  lanePressure: Record<string, number>;
  cores: { total: number; home: number; loose: number; carried: number; lost: number };
  playerFlux: number;
  /** Cells (coarse) where most enemies died last wave — the player's kill zones. */
  killZones: { x: number; z: number; kills: number }[];
  /** Nemesis memory lines about this player (most relevant first). */
  memory: string[];
  /** Added to the chance that a group is elite (the Paragons mutator). `scripted` has had its rolls already. */
  eliteChanceAdd?: number;
  /** The scripted wave for this index, if the mission has one (director may adapt it). */
  scripted?: WavePlan;
  /** Deterministic seed for this wave. */
  seed: number;
}

/** A wave director. `plan` may be async (LLM); the game calls it one wave ahead with a deadline. */
export interface Director {
  readonly id: string;
  plan(ctx: WaveContext, signal?: AbortSignal): Promise<WavePlan> | WavePlan;
}

// ───────────────────────────────────────────────────────────── missions / campaign
export type Speaker = 'vesta' | 'rook' | 'atlas' | 'cantor' | 'system';

export interface DialogueLine {
  speaker: Speaker;
  text: string;
  /** Optional delivery cue for the expressive TTS engine, e.g. "urgent", "dry", "warm". */
  cue?: string;
}

export type DialogueTrigger =
  | { on: 'missionStart' }
  | { on: 'waveStart'; wave: number }
  | { on: 'waveClear'; wave: number }
  | { on: 'firstCoreTaken' }
  | { on: 'coreLost'; remaining?: number }
  | { on: 'firstKill'; kind: EnemyKind }
  | { on: 'firstSeen'; kind: EnemyKind }
  | { on: 'towerBuilt'; kind: TowerKind }
  | { on: 'bossSpawn' }
  | { on: 'victory' }
  | { on: 'defeat' };

export interface DialogueBeat {
  trigger: DialogueTrigger;
  lines: DialogueLine[];
  once?: boolean;
}

export interface MissionDef {
  id: string; // 'c1m1'
  chapter: number; // 1..5
  index: number; // order in campaign, 0-based
  name: string;
  subtitle?: string;
  map: MapDef;
  /** Scripted waves; the director may adapt them according to `directorMode`. */
  waves: WavePlan[];
  /**
   * How the live director may treat the authored waves:
   * - 'script'   exactly as written.
   * - 'adaptive' the authored wave is the shape: a director (algorithmic or LLM) may re-spend part of its
   *              threat on counter-picks for the same total, never brings a kind before its authored debut,
   *              and never touches authored bosses.
   * - 'unbound'  the LLM writes its own wave inside the wave budget (authored bosses still appear); when the
   *              LLM is off or late the authored wave is played as in 'adaptive'.
   */
  directorMode: 'script' | 'adaptive' | 'unbound';
  /** Stratagems no director may use in this mission (authored waves may still script them explicitly). */
  bannedStratagems?: StratagemKind[];
  startFlux: number;
  allowedTowers: TowerKind[];
  allowedAbilities: AbilityKind[];
  allowedEnemies: EnemyKind[];
  /** Things unlocked for the rest of the campaign after winning. */
  unlocks?: { towers?: TowerKind[]; abilities?: AbilityKind[]; codex?: string[] };
  briefing: DialogueLine[];
  debriefWin: DialogueLine[];
  debriefLoss: DialogueLine[];
  dialogue: DialogueBeat[];
  /** Seconds between waves. */
  interWaveTime: number;
  /** Mid-mission environment events (weather fronts, nightfall…). */
  envEvents?: { wave: number; env: Partial<EnvSettings>; transition: number }[];
  mutators?: string[];
  insightReward: number;
}

export interface ChapterDef {
  id: number;
  name: string;
  biome: BiomeId;
  blurb: string;
  missions: string[]; // mission ids
}

export interface CampaignDef {
  id: string; // 'main' or expansion id
  name: string;
  blurb: string;
  chapters: ChapterDef[];
  missions: MissionDef[];
  /** 'core' shipped campaign, or 'atlas' AI-written expansion. */
  origin: 'core' | 'atlas';
}

export interface SkirmishConfig {
  mapSource: 'procedural' | 'atlas';
  seed: number;
  biome: BiomeId | 'random';
  size: 'small' | 'medium' | 'large';
  waves: number; // 0 = endless
  difficulty: DifficultyId;
  mutators: string[];
  directorMode: 'adaptive' | 'unbound';
  /** Free-text wish passed to ATLAS, e.g. "two entrances, long spiral, lots of open floor". */
  prompt?: string;
  /** Set for a daily vigil: its day, "2026-12-24". The best score is kept per day. */
  daily?: string;
}

// ───────────────────────────────────────────────────────────── profile / persistence
export type Medal = 'none' | 'bronze' | 'silver' | 'gold';

export interface MissionResult {
  missionId: string;
  difficulty: DifficultyId;
  victory: boolean;
  coresKept: number;
  coresTotal: number;
  score: number;
  medal: Medal;
  timeSec: number;
  kills: number;
  fluxEarned: number;
  towersBuilt: number;
  wavesCleared: number;
  date: string; // ISO
  /** Skirmishes: how it was set up, so that it can be played again. */
  skirmish?: SkirmishConfig;
}

export interface Profile {
  version: number;
  name: string;
  /** Best result per `${missionId}:${difficulty}`. */
  best: Record<string, MissionResult>;
  unlockedTowers: TowerKind[];
  unlockedAbilities: AbilityKind[];
  completedMissions: string[];
  insight: number;
  tech: string[];
  codex: string[];
  stats: Record<string, number>;
  skirmishHistory: MissionResult[];
}

/** `cast`: the original characters. `crew`: the player's own crew advises and the player plays. `watch`: the crew plays and the player watches. */
export type CrewMode = 'cast' | 'crew' | 'watch';
export const CREW_MODES: readonly CrewMode[] = ['cast', 'crew', 'watch'];

export interface Settings {
  quality: 'low' | 'medium' | 'high' | 'ultra';
  resolutionScale: number; // 0.5–2
  volumeMaster: number; // 0–1
  volumeSfx: number;
  volumeMusic: number;
  volumeVoice: number;
  subtitles: boolean;
  aiDirector: boolean; // use the LLM for the Chorus
  aiAdvisor: boolean; // use the LLM for VESTA/ROOK
  aiVoices: boolean; // use TTS
  /** With a crew of the player's own (src/core/crew.ts): who holds the seats outside the campaign, and who plays. */
  crewMode: CrewMode;
  cameraEdgePan: boolean;
  cameraShake: number; // 0–1
  showDamageNumbers: boolean;
  colorblind: boolean;
  showFps: boolean;
  /** Lower the internal resolution a little while the graphics card cannot hold 60 frames a second (default on; src/render/governor.ts). */
  holdFrameRate?: boolean;
}

/**
 * What the name of a graphics device tells about it. `software`: the browser draws without a graphics card. `integrated`: the
 * graphics built into the processor. `separate`: a graphics card of its own. `unknown`: the name does not settle it.
 */
export type GraphicsKind = 'software' | 'integrated' | 'separate' | 'unknown';

/** The device the browser draws with, as far as WebGL tells (src/render/device.ts). */
export interface GraphicsDevice {
  /** A short name a person recognises, e.g. "Intel UHD Graphics 770". Empty when the browser gives none. */
  name: string;
  /** "Direct3D 11", "OpenGL", "Vulkan", "Metal", or empty when it cannot be told. */
  api: string;
  kind: GraphicsKind;
}

export const DEFAULT_SETTINGS: Settings = {
  quality: 'ultra',
  resolutionScale: 1,
  volumeMaster: 0.8,
  volumeSfx: 0.8,
  volumeMusic: 0.55,
  volumeVoice: 1,
  subtitles: true,
  aiDirector: true,
  aiAdvisor: true,
  aiVoices: true,
  crewMode: 'crew',
  cameraEdgePan: false,
  cameraShake: 0.6,
  showDamageNumbers: false,
  colorblind: false,
  showFps: false,
  holdFrameRate: true,
};

// ───────────────────────────────────────────────────────────── helpers
export function cellCenter(cx: number, cz: number): Vec2 {
  return { x: (cx + 0.5) * CELL, z: (cz + 0.5) * CELL };
}
export function worldToCell(x: number, z: number): Vec2 {
  return { x: Math.floor(x / CELL), z: Math.floor(z / CELL) };
}
export function cellAt(map: MapDef, cx: number, cz: number): CellChar {
  if (cz < 0 || cz >= map.height || cx < 0 || cx >= map.width) return '.';
  return (map.cells[cz][cx] ?? '.') as CellChar;
}
export function levelAt(map: MapDef, cx: number, cz: number): number {
  if (!map.levels || cz < 0 || cz >= map.height || cx < 0 || cx >= map.width) return 0;
  const c = map.levels[cz]?.charCodeAt(cx) ?? 48;
  return c >= 48 && c <= 57 ? c - 48 : 0;
}
export const isWalkableChar = (c: CellChar): boolean => c === '=' || c === 'o' || c === 'H' || c === 'E' || c === 'X' || c === 'G';
export const isBuildableChar = (c: CellChar): boolean => c === 'o' || c === 'B';
