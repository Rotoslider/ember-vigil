/**
 * EMBER VIGIL — simulation public types: options, state the renderer reads, the event union and
 * the snapshot format. Pure data only (everything here survives structuredClone).
 *
 * Conventions: world metres, +Y up; yaw/heading = atan2(dx, dz) (0 faces +Z, like the models);
 * `p*` fields are the position at the previous tick (interpolate with the frame alpha).
 * Fields under an "internal" comment are sim bookkeeping: readable, but not part of the contract.
 */
import type {
  AbilityKind, DamageType, DifficultyId, EnemyKind, MapDef, StratagemKind, TargetingMode, TowerKind,
  Vec3, WaveContext, WavePlan,
} from '../core/types';

// ───────────────────────────────────────────────────────────── options
export interface SimOptions {
  map: MapDef;
  difficulty: DifficultyId;
  seed: number;
  /** MissionDef.startFlux (raw; the difficulty multiplier and startFluxAdd are applied by the sim). */
  startFlux: number;
  /** 0 = endless. */
  waveCount: number;
  /** Seconds between waves (before interWaveTimeMult). */
  interWaveTime: number;
  allowedTowers: TowerKind[];
  allowedAbilities: AbilityKind[];
  /** Mutator ids (src/data/mutators.ts). Unknown ids are ignored. */
  mutators: string[];
  /** Owned tech perk ids (src/data/tech.ts). */
  tech: string[];
  /** More effects in the vocabulary of src/data/effects.ts, e.g. a skirmish's compensation for its ground. */
  effects?: Record<string, number>;
  /** Mission waves. Used for a wave when no plan was supplied with setWavePlan(); counts are scaled
   *  by difficulty.enemyCount × waveBudgetMult and elites are rolled (plans set explicitly are used verbatim). */
  scriptedWaves?: WavePlan[];
  /** Restricts the fallback planner and WaveContext.allowedEnemies (default: all, gated by tier). */
  allowedEnemies?: EnemyKind[];
  /** Restricts WaveContext.allowedStratagems (default: all, gated by minWave). */
  allowedStratagems?: StratagemKind[];
  /** Copied into WaveContext.missionId. */
  missionId?: string;
}

// ───────────────────────────────────────────────────────────── entities
/** advance = heading for the Hearth, grab = taking cores at the Hearth, flee = heading for an exit. */
export type EnemyMode = 'advance' | 'grab' | 'flee';

export interface EnemyState {
  id: number;
  kind: EnemyKind;
  x: number; y: number; z: number;
  px: number; py: number; pz: number;
  /** Facing yaw (rad), smoothed. */
  heading: number;
  hp: number; maxHp: number;
  shield: number; maxShield: number;
  /** Current speed ÷ its own base speed (0 while stunned/grabbing; >1 when blitzing/enraged). */
  speedFactor: number;
  /** Current slow fraction 0–0.7 (Stasis). */
  slow: number;
  /** Seconds of burn left (0 = not burning). */
  burn: number;
  /** Seconds of stun left (Arc shock or Quake stagger). */
  shock: number;
  /** Extra damage taken while painted by a Beacon (0 = not marked), e.g. 0.15. */
  marked: number;
  /** Cores currently carried. */
  carrying: number;
  /** True while hidden and untargetable (Shade outside every reveal source). */
  cloaked: boolean;
  /** True for a cloaking unit that is currently revealed (draw it shimmering). */
  revealed: boolean;
  burrowed: boolean;
  elite: boolean;
  flying: boolean;
  mode: EnemyMode;
  /** False when the Fog of War mutator hides it (always true otherwise). */
  visible: boolean;
  radius: number;
  /** Portal or air-lane id it spawned from. */
  entrance: string;
  /** Wave index it belongs to. */
  wave: number;
  /** Furthest fraction of the way to the Hearth it has reached, 0–1. */
  progress: number;
  /** Speed stratagem flags (view: trails / red eyes). */
  hasted: boolean;
  enraged: boolean;
  /** Seconds left as the bearer of a shield-escort dome (0 = none). */
  escort: number;
  /** Boss phase reached (bossPhases units), 0-based count of triggered phases. */
  phase: number;

  // internal
  lane: number;
  speedBase: number;
  armor: number;
  hpScale: number;
  nativeShield: number;
  auraShield: number;
  auraRegen: number;
  auraPrimed: boolean;
  shieldDelay: number;
  regen: number;
  burnDps: number;
  burnTower: number;
  stunImmune: number;
  haste: number;
  hasteMult: number;
  grabT: number;
  abilityT: number;
  revealT: number;
  laneIdx: number;
  laneS: number;
  goalDist: number;
  cell: number;
  stuckT: number;
  bountyPct: number;
  healRate: number;
  hitAcc: number;
  hitShieldAcc: number;
  hitType: DamageType;
  startDist: number;
  reachedHearth: boolean;
  sepX: number;
  sepZ: number;
  summoned: boolean;
  dead: boolean;
}

export type TowerStatus = 'building' | 'upgrading' | 'active' | 'jammed';

export interface TowerState {
  id: number;
  kind: TowerKind;
  /** 0..2 (Mk I..III). While upgrading this is still the old mark. */
  level: number;
  cx: number; cz: number;
  x: number; y: number; z: number;
  /** Turret aim (rad). yaw = atan2(dx, dz); pitch > 0 looks up. */
  yaw: number; pitch: number;
  state: TowerStatus;
  /** building/upgrading: 0→1 completion. jammed: 1→0 time remaining. active: 1. */
  progress: number;
  /** arc: stored charges (float, 0..maxCharges). lance: ramp 0–1. javelin: lock 0–1. Others 0. */
  charge: number;
  /** Current target enemy id (0 = none). */
  targetId: number;
  kills: number;
  damage: number;
  targeting: TargetingMode;
  /** Effective range right now (effects, Beacon buff, spore fog applied). */
  range: number;
  /** True while a continuous attack is on (scorch cone, lance beam). */
  firing: boolean;
  /** Inside an Overclock zone. */
  overclocked: boolean;
  /** Standing in spore fog. */
  fogged: boolean;

  // internal
  cooldown: number;
  buildLeft: number;
  buildTotal: number;
  jamLeft: number;
  jamTotal: number;
  spent: number;
  muzzle: number;
  rampT: number;
  lockT: number;
  retarget: number;
  rangeBuff: number;
  aimed: boolean;
  lastTarget: number;
}

export type CoreStatus = 'home' | 'carried' | 'dropped' | 'returning' | 'towed' | 'lost';

export interface CoreState {
  id: number;
  /** Hearth slot index (home position ring; see WorldApi.anchors.coreSlots). */
  slot: number;
  state: CoreStatus;
  x: number; y: number; z: number;
  px: number; py: number; pz: number;
  /** Enemy carrying it (0 = none). */
  carrierId: number;
  /** Drone towing it (0 = none). */
  droneId: number;
  /** True while Recall Pulse is rushing it home. */
  rushing: boolean;

  // internal
  hang: number;
  rush: number;
  immune: number;
  carryIdx: number;
  towMult: number;
  rushMult: number;
  homeX: number; homeY: number; homeZ: number;
}

export type ProjectileKind = 'bullet' | 'shell' | 'missile';

export interface ProjectileState {
  id: number;
  kind: ProjectileKind;
  towerId: number;
  towerKind: TowerKind;
  x: number; y: number; z: number;
  px: number; py: number; pz: number;
  vx: number; vy: number; vz: number;
  /** Homing target enemy id (0 = ballistic / target lost). */
  targetId: number;
  /** Aim point (shell landing point, last known target position). */
  tx: number; ty: number; tz: number;

  // internal
  sx: number; sy: number; sz: number;
  age: number;
  flight: number;
  damage: number;
  splash: number;
  level: number;
  speed: number;
  dead: boolean;
}

export type DroneStatus = 'docked' | 'hunting' | 'attacking' | 'towing' | 'returning';

export interface DroneState {
  id: number;
  towerId: number;
  /** Dock index on the bay (0..drones-1). */
  slot: number;
  x: number; y: number; z: number;
  px: number; py: number; pz: number;
  heading: number;
  state: DroneStatus;
  /** Enemy being hunted/attacked (0 = none). */
  targetId: number;
  /** Core being towed or fetched (0 = none). */
  coreId: number;
  /** True on ticks it is firing at its target. */
  firing: boolean;
}

export type ZoneKind = 'emp' | 'fog' | 'overclock' | 'orbital' | 'burrow' | 'hex';

/** Timed area effects. (Stasis is a tower aura — read `tower.range` — not a zone.) */
export interface ZoneState {
  id: number;
  kind: ZoneKind;
  x: number; y: number; z: number;
  radius: number;
  /** Seconds of telegraph left before it takes effect (0 = in effect). */
  warning: number;
  /** Seconds left in effect once the warning has run out. */
  timeLeft: number;
  /** Total effect duration (for fades). */
  duration: number;
  /** Strip zones (orbital): unit direction and size; 0 otherwise. */
  dirX: number; dirZ: number; length: number; width: number;
  /** tower_hex: the tower being hexed. */
  towerId: number;
  // internal
  power: number;
  count: number;
}

export interface AbilityState {
  kind: AbilityKind;
  unlocked: boolean;
  /** Seconds remaining. */
  cooldown: number;
  cooldownTotal: number;
  ready: boolean;
}

export interface WaveStatus {
  /** Current/last started wave, 0-based (−1 before the first wave). */
  index: number;
  /** Total waves (0 = endless). */
  total: number;
  inProgress: boolean;
  /** Seconds until the next wave auto-starts (0 while a wave is in progress). */
  countdown: number;
  /** Full length of the running countdown. */
  countdownTotal: number;
  /** Enemies alive right now. */
  alive: number;
  /** Not yet spawned + alive. */
  remaining: number;
  /** Units the current wave fields in total (stratagem extras included as they are queued). */
  total_units: number;
  /** Seconds since the current wave started. */
  time: number;
  canCallEarly: boolean;
  /** Flux paid if the next wave were called right now. */
  earlyBonus: number;
  /**
   * The countdown to the next wave stands still (Sim.holdNextWave): whoever plays is deciding what to build. Everything else
   * runs on: towers, effects, cores drifting home. Interest is not paid meanwhile, so that waiting earns nothing.
   */
  held?: boolean;
}

export interface CoreCounts { total: number; home: number; loose: number; carried: number; lost: number }

export interface SimStats {
  kills: number;
  /** Enemies that left through an exit (with or without a core). */
  escaped: number;
  escapedWithCore: number;
  coresLost: number;
  fluxEarned: number;
  fluxSpent: number;
  towersBuilt: number;
  towersSold: number;
  wavesCleared: number;
  flawlessWaves: number;
  threatKilled: number;
  earlySeconds: number;
  damageByType: Record<DamageType, number>;
  byTower: Record<TowerKind, { built: number; kills: number; damage: number }>;
  /**
   * `escapedWithCore` counts the carriers that left the map with Embers, `coresTaken` the Embers that left with them: a Crusher
   * leaves with two and a Cantor with three. The `coresTaken` of all kinds add up to `coresLost`.
   */
  byEnemy: Record<EnemyKind, { spawned: number; killed: number; escaped: number; escapedWithCore: number; coresTaken: number; reachedHearth: number }>;
}

export type Outcome = 'playing' | 'victory' | 'defeat';

/** Everything the view/HUD needs, read every frame. The object identity of `sim.state` is stable;
 *  arrays inside are replaced by restore(), so never cache them across frames. */
export interface SimState {
  tick: number;
  /** Mission seconds (tick × SIM_DT). */
  time: number;
  outcome: Outcome;
  flux: number;
  score: number;
  /** Interest rate of the next tick (fraction of banked flux) and seconds until it. */
  interestRate: number;
  interestIn: number;
  enemies: EnemyState[];
  towers: TowerState[];
  cores: CoreState[];
  projectiles: ProjectileState[];
  drones: DroneState[];
  zones: ZoneState[];
  abilities: AbilityState[];
  wave: WaveStatus;
  coreCounts: CoreCounts;
  stats: SimStats;
  /** Hearth centre (world). */
  hearth: Vec3;
  /** Mutator flags the view must honour. */
  fogOfWar: boolean;
  night: boolean;
  /** 0 = unlimited. */
  towerLimit: number;
  /** Bumped whenever the walkable grid changes (tower built/sold) — refresh path previews. */
  pathVersion: number;
}

// ───────────────────────────────────────────────────────────── events
export type JamSource = 'hexer' | 'seraph' | 'emp' | 'hex';
export type FluxReason = 'bounty' | 'interest' | 'waveClear' | 'earlyCall' | 'build' | 'upgrade' | 'sell';
export type StratagemPhase = 'warn' | 'start' | 'end';

export interface HitRecord {
  id: number;
  x: number; y: number; z: number;
  /** Hull damage in the window. */
  amount: number;
  /** Shield damage in the window. */
  shield: number;
  /** Dominant (last) damage type. */
  damageType: DamageType;
}

export type SimEvent =
  // enemies
  | { type: 'enemySpawn'; id: number; kind: EnemyKind; x: number; y: number; z: number; entrance: string; elite: boolean; wave: number; cause: 'wave' | 'stratagem' | 'brood' | 'summon' }
  /** Aggregated damage: at most one record per enemy every HIT_FLUSH_TICKS ticks. */
  | { type: 'enemyHit'; hits: HitRecord[] }
  | { type: 'enemyDeath'; id: number; kind: EnemyKind; x: number; y: number; z: number; heading: number; towerId: number; towerKind: TowerKind | null; damageType: DamageType; bounty: number; elite: boolean; carrying: number; flying: boolean }
  | { type: 'enemyExit'; id: number; kind: EnemyKind; x: number; y: number; z: number; exitId: string; carrying: number }
  | { type: 'shieldBreak'; id: number; x: number; y: number; z: number; cause: 'damage' | 'auraLost' }
  | { type: 'cloakReveal'; id: number; x: number; y: number; z: number; revealed: boolean }
  | { type: 'burrowDive'; id: number; x: number; y: number; z: number }
  | { type: 'burrowEmerge'; id: number; x: number; y: number; z: number }
  | { type: 'bossPhase'; id: number; kind: EnemyKind; phase: number; phases: number; x: number; y: number; z: number }
  | { type: 'jamPulse'; id: number; kind: EnemyKind; x: number; y: number; z: number; radius: number; duration: number; towerIds: number[] }
  | { type: 'heal'; id: number; x: number; y: number; z: number; radius: number; targets: number }
  // towers
  | { type: 'towerBuilt'; id: number; kind: TowerKind; cx: number; cz: number; x: number; y: number; z: number; cost: number; buildTime: number }
  | { type: 'towerReady'; id: number; kind: TowerKind; level: number }
  | { type: 'towerUpgraded'; id: number; kind: TowerKind; level: number; cost: number; buildTime: number }
  | { type: 'towerSold'; id: number; kind: TowerKind; cx: number; cz: number; x: number; y: number; z: number; refund: number }
  | { type: 'towerJammed'; id: number; duration: number; source: JamSource }
  | { type: 'towerFire'; id: number; kind: TowerKind; level: number; muzzle: number; x: number; y: number; z: number; tx: number; ty: number; tz: number; targetId: number; hits: number }
  | { type: 'beamStart'; id: number; kind: TowerKind; targetId: number }
  | { type: 'beamStop'; id: number; kind: TowerKind }
  | { type: 'chainLightning'; id: number; level: number; points: Vec3[]; targetIds: number[] }
  | { type: 'pulse'; id: number; level: number; x: number; y: number; z: number; radius: number; hits: number }
  | { type: 'projectileSpawn'; id: number; kind: ProjectileKind; towerId: number; x: number; y: number; z: number; tx: number; ty: number; tz: number; targetId: number; flight: number }
  | { type: 'projectileHit'; id: number; kind: ProjectileKind; towerId: number; x: number; y: number; z: number; radius: number; targetId: number; hits: number }
  | { type: 'droneLaunch'; id: number; towerId: number; x: number; y: number; z: number; task: 'hunt' | 'tow' }
  // cores
  | { type: 'coreGrabbed'; coreId: number; enemyId: number; from: 'hearth' | 'loose'; x: number; y: number; z: number }
  | { type: 'coreDropped'; coreId: number; enemyId: number; x: number; y: number; z: number }
  | { type: 'coreReturning'; coreId: number; x: number; y: number; z: number }
  | { type: 'coreTowed'; coreId: number; droneId: number; x: number; y: number; z: number }
  | { type: 'coreReturned'; coreId: number; slot: number; home: number }
  | { type: 'coreLost'; coreId: number; exitId: string; x: number; y: number; z: number; remaining: number }
  // waves
  | { type: 'waveCountdown'; wave: number; seconds: number }
  | { type: 'waveStart'; wave: number; source: WavePlan['source']; taunt?: string; intent?: string; units: number; early: boolean }
  | { type: 'waveClear'; wave: number; bonus: number; flawless: boolean }
  | { type: 'checkpoint'; wave: number }
  | { type: 'stratagem'; kind: StratagemKind; phase: StratagemPhase; x: number; y: number; z: number; radius: number; duration: number; towerId?: number; enemyId?: number; entrance?: string }
  // economy / abilities
  | { type: 'fluxChanged'; flux: number; delta: number; reason: FluxReason; x?: number; y?: number; z?: number }
  | { type: 'interest'; amount: number; rate: number }
  | { type: 'abilityUsed'; kind: AbilityKind; x: number; y: number; z: number; dirX: number; dirZ: number; radius: number; delay: number; duration: number }
  | { type: 'orbitalStrike'; x: number; y: number; z: number; dirX: number; dirZ: number; length: number; width: number; hits: number }
  | { type: 'gameOver'; outcome: 'victory' | 'defeat'; coresKept: number; coresTotal: number; score: number; wave: number };

export type SimEventType = SimEvent['type'];
export type SimEventOf<T extends SimEventType> = Extract<SimEvent, { type: T }>;

// ───────────────────────────────────────────────────────────── commands / queries
export type BuildRefusal =
  | 'game over' | 'tower locked' | 'out of bounds' | 'not buildable' | 'occupied' | 'tower limit reached'
  | 'insufficient flux' | 'enemy in cell' | 'would block the path' | 'would trap enemies';

export interface BuildCheck {
  ok: boolean;
  reason?: BuildRefusal;
  /** Flux this build would cost right now. */
  cost: number;
}

/** Effective numbers of one mark (tech and mutators applied). */
export interface TowerNumbers {
  range: number;
  /** Per hit, or per second when fireInterval is 0 (continuous attacks). */
  hitDamage: number;
  fireInterval: number;
  dps: number;
  /** Damage multiplier in force for this kind (already in hitDamage and dps; applies to burns too). */
  damageMult: number;
}

/** The part of TowerInfo that exists before the tower does. */
export type TowerPreview = Pick<TowerInfo, 'kind' | 'level' | 'range' | 'minRange' | 'hitDamage' | 'fireInterval' | 'dps' | 'damageMult' | 'next'>;

/** A WaveContext plus what the directors need and the contract has no field for. */
export interface SimWaveContext extends WaveContext {
  /** Flyers sent in the whole mission, the running wave included (`enemyPerformance` covers a single wave). */
  flyersSent: number;
}

export interface TowerInfo {
  id: number;
  kind: TowerKind;
  name: string;
  level: number;
  state: TowerStatus;
  progress: number;
  targeting: TargetingMode;
  targetingModes: TargetingMode[];
  kills: number;
  damage: number;
  /** Effective numbers at the current mark (effects applied). */
  range: number;
  minRange: number;
  hitDamage: number;
  fireInterval: number;
  dps: number;
  /** Damage multiplier of tech and mutators, already in the numbers above. */
  damageMult: number;
  /** Same numbers after the next upgrade, or null at Mk III. */
  next: TowerNumbers | null;
  upgradeCost: number | null;
  canUpgrade: boolean;
  sellValue: number;
  canSell: boolean;
  spent: number;
}

export interface WavePreviewEntry { kind: EnemyKind; count: number; elite: boolean; entrance: string }

export interface SimSummary {
  victory: boolean;
  outcome: Outcome;
  coresKept: number;
  coresTotal: number;
  score: number;
  timeSec: number;
  kills: number;
  fluxEarned: number;
  towersBuilt: number;
  wavesCleared: number;
}

/** Opaque checkpoint. Plain data: safe to structuredClone / postMessage / store. */
export interface SimSnapshot {
  version: 1;
  seed: number;
  mapId: string;
  rng: number;
  state: SimState;
  priv: unknown;
}

export type { TargetingMode };
