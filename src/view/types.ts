/**
 * View-layer contracts: how the simulation becomes pixels and sound.
 *
 * The mission view is a set of independent systems (enemies, towers, actors, fx, interaction),
 * each owning a directory under src/view/. Every frame the facade (src/view/index.ts) hands all
 * systems the sim events drained since the last frame and then updates them in order.
 * Systems never mutate the sim; they read `ctx.sim.state` and interpolate with `frame.alpha`.
 * Cross-system lookups (where is that enemy's core anchor? where is muzzle 2 of tower 7?) go
 * through `ctx.query`, which the owning systems fill in during construction.
 */
import type * as THREE from 'three';
import type { AssetStoreApi, AudioApi, EngineApi, MaterialLibraryApi, VfxApi, WorldApi } from '../core/engine';
import type { AbilityKind, EnemyKind, Settings, TowerKind } from '../core/types';
import type { Sim, SimEvent } from '../sim';

export interface FrameInfo {
  /** Real seconds since the last rendered frame. */
  dt: number;
  /** Game seconds advanced this frame (dt × speed; 0 while paused). Use for anything that should
   *  speed up / freeze with the game (animation, gait, spin, recoil). */
  gameDt: number;
  /** 0–1: position between the previous sim tick (p* fields) and the current one. */
  alpha: number;
  /** Interpolated mission time in seconds. */
  time: number;
  speed: number;
  paused: boolean;
}

/** Lookups provided by the enemy system. All return false when the id is unknown. */
export interface EnemyQuery {
  /** Interpolated world position of the enemy's root (ground contact / flight position). */
  position(id: number, out: THREE.Vector3): boolean;
  /** World position of a named rig anchor ('hit_center', 'core_anchor', 'fx_main'); `index` selects
   *  core_anchor, core_anchor.001, … Falls back to an estimate when the model lacks the node. */
  anchor(id: number, name: 'hit_center' | 'core_anchor' | 'fx_main', out: THREE.Vector3, index?: number): boolean;
  /** Enemy under a ray (for hover tooltips / debugging), or 0. */
  pick(ray: THREE.Ray): number;
  /** Heavy units' footfalls (large, huge, boss): strength 0–1 (1 = the Cantor). The event object is reused:
   *  copy what you keep. Returns an unsubscribe function. */
  onFootfall?(cb: (step: Readonly<{ id: number; kind: EnemyKind; x: number; y: number; z: number; strength: number }>) => void): () => void;
  /** Size factor for a core carried by this enemy (small carriers show a smaller core); 1 for unknown ids. */
  carryScale?(id: number): number;
}

/** Lookups provided by the tower system. */
export interface TowerQuery {
  /** World position of muzzle `index` (wraps around the tower's muzzle count). */
  muzzle(id: number, index: number, out: THREE.Vector3): boolean;
  /** World position of a named fx anchor ('fx_main', 'fx_vent', 'fx_pad0', …); falls back to fx_main, then the tower top. */
  anchor(id: number, name: string, out: THREE.Vector3): boolean;
  /** Tower under a ray, or 0. */
  pick(ray: THREE.Ray): number;
}

/** Lookups provided by the actor system (cores, drones, projectiles). */
export interface ActorQuery {
  corePosition(coreId: number, out: THREE.Vector3): boolean;
  dronePosition(droneId: number, out: THREE.Vector3): boolean;
}

export interface ViewQueries {
  enemies: EnemyQuery;
  towers: TowerQuery;
  actors: ActorQuery;
}

export interface ViewContext {
  engine: EngineApi;
  world: WorldApi;
  assets: AssetStoreApi;
  materials: MaterialLibraryApi;
  vfx: VfxApi;
  audio: AudioApi;
  sim: Sim;
  settings: Settings;
  /** Filled in by the systems as they are constructed (enemies → towers → actors). */
  query: ViewQueries;
  /** Scene node all view objects hang under (removed on dispose). */
  root: THREE.Group;
}

export interface ViewSystem {
  /** Load models, build pools. Called once before the first frame. */
  init(): Promise<void>;
  /** Sim events since the last frame (possibly from several ticks when the game runs fast). */
  onEvents(events: readonly SimEvent[], frame: FrameInfo): void;
  update(frame: FrameInfo): void;
  /** The sim state was replaced (checkpoint rewind): drop transient visuals and rebuild from sim.state. */
  resync(): void;
  dispose(): void;
}

/** What the player is currently doing with the pointer; set by the game layer, drawn by the interaction system. */
export interface InteractionState {
  /** Tower kind being placed, or null. */
  placing: TowerKind | null;
  /** Ability being aimed, or null. */
  aiming: AbilityKind | null;
  /** Cell under the cursor (null when off the platform). */
  hoverCell: { cx: number; cz: number } | null;
  /** World point under the cursor on the platform (for free-aim abilities). */
  hoverPoint: THREE.Vector3 | null;
  /** Aim direction for strip abilities (unit xz), if the player is dragging one out. */
  aimDir: { x: number; z: number } | null;
  /** Result of sim.canBuild for hoverCell while placing. */
  placeOk: boolean;
  placeReason: string | null;
  selectedTowerId: number;
  hoverTowerId: number;
}

/** The assembled mission view the game layer drives. */
export interface MissionViewApi {
  readonly ctx: ViewContext;
  readonly interaction: InteractionState;
  init(onProgress?: (done: number, total: number) => void): Promise<void>;
  /** Call once per rendered frame, after stepping the sim, with the events drained from it. */
  frame(events: readonly SimEvent[], frame: FrameInfo): void;
  resync(): void;
  /** Tower under a ray (selection), or 0. */
  pickTower(ray: THREE.Ray): number;
  /** Screen-space position (px) of a tower's top, for anchoring HUD panels; null if off-screen. */
  towerScreenPos(towerId: number): { x: number; y: number } | null;
  dispose(): void;
}
