/**
 * Render-side contracts (three.js types allowed here; never import this from src/sim).
 * Implementations: src/render (EngineApi), src/assets (AssetStoreApi), src/materials
 * (MaterialLibraryApi), src/vfx (VfxApi), src/audio (AudioApi), src/world (WorldApi).
 */
import type * as THREE from 'three';
import type { EnvSettings, MapDef, Settings, Speaker, Vec3, WeatherKind } from './types';

export type QualityLevel = Settings['quality'];

/** three.js layer indices shared by all render modules. */
export const LAYERS = {
  DEFAULT: 0,
  /** Rendered into the screen-space distortion buffer (heat haze, shockwaves) instead of colour. */
  DISTORTION: 10,
  /** Excluded from shadow casting & depth prepass (particles, beams). */
  FX: 11,
  /** Editor/debug gizmos. */
  DEBUG: 12,
  /** Seen by shadow cameras only (shadow proxies for instanced/animated units). */
  SHADOW_ONLY: 13,
} as const;

export interface CameraRigApi {
  /** Look-at target on the ground plane. */
  readonly target: THREE.Vector3;
  /** Limit panning to this world-space rectangle (the map) with margin. */
  setBounds(minX: number, minZ: number, maxX: number, maxZ: number): void;
  /** Smoothly frame a point. distance/yaw/pitch optional (radians). */
  focus(pos: Vec3, opts?: { distance?: number; yawDeg?: number; pitchDeg?: number; immediate?: boolean }): void;
  /** Trauma-based camera shake; amount 0–1 adds to current trauma. */
  shake(amount: number): void;
  /** Enable/disable user input (menus, cinematics). */
  setEnabled(on: boolean): void;
  /** Scripted orbit for menus/cinematics. Returns a stop function. */
  orbit(center: Vec3, opts?: { distance?: number; pitchDeg?: number; speedDegPerSec?: number }): () => void;
  /** Pan when the cursor touches a screen edge (settings toggle). */
  setEdgePan(on: boolean): void;
  update(dt: number): void;
}

export interface PostFxApi {
  /** Full-screen additive flash (orbital strike, core lost). */
  flash(color: string, intensity: number, durationSec?: number): void;
  /** 0–1 red pulsing vignette (cores in danger). */
  setDanger(v: number): void;
  /** 0–1 desaturation + cooling of the grade as the Hearth loses power. */
  setPowerLoss(v: number): void;
  /** One-shot chromatic/zoom pulse (big explosions). */
  pulse(strength: number): void;
  setBloom(strength: number): void;
  /** Tilt-shift / DoF amount 0–1 (menus use more). */
  setDof(amount: number): void;
}

export interface EngineApi {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly canvas: HTMLCanvasElement;
  readonly cameraRig: CameraRigApi;
  readonly postfx: PostFxApi;
  /** The directional sun/moon light (for modules that need its direction). */
  readonly sun: THREE.DirectionalLight;
  /** Seconds since start (render time, unaffected by game speed). */
  readonly elapsed: number;

  /** Apply sky/sun/fog/exposure. `transitionSec` blends smoothly (weather fronts, nightfall). */
  setEnvironment(env: Partial<EnvSettings>, transitionSec?: number): void;
  getEnvironment(): EnvSettings;
  setQuality(q: QualityLevel, resolutionScale?: number): void;

  /** Scene depth of the last opaque pass, for soft particles (may be one frame old). Null if unavailable. */
  getDepthTexture(): THREE.Texture | null;
  /** Uniform holding (near, far, 1/width, 1/height) kept current by the engine. */
  readonly depthParams: { value: THREE.Vector4 };

  /** Per-frame callbacks (render dt in seconds). Returns an unsubscribe function. */
  onUpdate(fn: (dt: number, elapsed: number) => void): () => void;
  /** Start/stop the RAF loop. */
  start(): void;
  stop(): void;
  /** Render one frame manually (used by tools/screenshots when the loop is stopped). */
  renderFrame(dt: number): void;

  /** Trigger a sky lightning flash (storms also strike on their own). */
  lightning(strength?: number): void;
  /** Ray from normalized device coords (−1..1). */
  rayFromNdc(x: number, y: number): THREE.Ray;
  resize(width: number, height: number): void;
  dispose(): void;
}

// ───────────────────────────────────────────────────────────── assets / materials
export interface AssetStoreApi {
  /** Load `public/models/<name>.glb` (cached), with library materials applied. Never rejects: a
   *  missing file yields a labelled placeholder so the game keeps running. Returns a fresh clone. */
  load(name: string): Promise<THREE.Object3D>;
  /** The cached original (read-only: never add it to a scene or mutate it). For rig parsing / instancing. */
  template(name: string): Promise<THREE.Object3D>;
  /** Preload a list; resolves when all settled. `onProgress(done, total)`. */
  preload(names: string[], onProgress?: (done: number, total: number) => void): Promise<void>;
  /** True if the GLB exists (after it has been attempted). */
  has(name: string): boolean;
}

export interface MaterialLibraryApi {
  /** Get the shared engine material for a palette name from docs/ASSET_SPEC.md (cached). */
  get(name: string): THREE.Material;
  /** Clone with a tint/emissive override (per tower signature colour etc.). Cached by key. */
  variant(name: string, opts: { color?: string; emissive?: string; emissiveIntensity?: number; key?: string }): THREE.Material;
  /** Replace every material in a loaded GLB by library materials (by material name). */
  apply(root: THREE.Object3D, opts?: { signatureColor?: string }): void;
  /** Global uniforms shared by library shaders. */
  readonly uniforms: {
    time: { value: number };
    /** 0–1 base power (light strips, emissive deck lines dim as cores are lost). */
    powerLevel: { value: number };
  };
  /** Global wind for foliage/cloth shaders. */
  setWind(dirX: number, dirZ: number, strength: number, turbulence?: number): void;
  /** A blast pushing foliage away from (x,z). */
  addImpulse(x: number, z: number, radius: number, strength?: number): void;
  update(dt: number): void;
}

// ───────────────────────────────────────────────────────────── vfx
export interface FxHandle {
  /** Stop emitting; existing particles finish. */
  stop(): void;
  /** Move a looping/attached effect. */
  setPosition?(p: Vec3): void;
  setIntensity?(v: number): void;
  /** Re-aim a directional looping effect (flame cone). */
  setDirection?(d: Vec3): void;
  setScale?(s: number): void;
  readonly alive: boolean;
}

export interface BeamHandle extends FxHandle {
  set(from: Vec3, to: Vec3, intensity?: number): void;
}

export interface VfxApi {
  /** One-shot effect by id (see FX_IDS exported from src/vfx). `scale` ~ world radius multiplier. */
  burst(id: string, pos: Vec3, opts?: { dir?: Vec3; scale?: number; color?: string }): void;
  /** Looping emitter at a position; stop() it yourself. */
  loop(id: string, pos: Vec3, opts?: { dir?: Vec3; scale?: number; color?: string }): FxHandle;
  /** Persistent beam (lance, tow tether). */
  beam(id: string, from: Vec3, to: Vec3, opts?: { color?: string; width?: number }): BeamHandle;
  /** One-shot jagged bolt (arc tower, storms). */
  lightning(from: Vec3, to: Vec3, opts?: { color?: string; width?: number; branches?: number; duration?: number }): void;
  /** Tracer / fast projectile streak from → to. */
  tracer(from: Vec3, to: Vec3, opts?: { color?: string; speed?: number; width?: number }): void;
  /** Expanding ring on the ground + optional distortion. */
  shockwave(pos: Vec3, radius: number, opts?: { color?: string; duration?: number; distortion?: number }): void;
  /** Ground decal (scorch, crater, creep). Fades after `life` seconds (0 = permanent until cleared). */
  decal(id: string, pos: Vec3, size: number, opts?: { rotation?: number; life?: number; color?: string }): void;
  /** Floating text (damage numbers, +flux). */
  text(text: string, pos: Vec3, opts?: { color?: string; size?: number }): void;
  /** Ambient weather particles around the camera. */
  setWeather(kind: WeatherKind, intensity: number, wind?: { x: number; z: number }): void;
  /** Ground height lookup so bounces, dust, decals and shockwaves land on the real surface (null = y 0). */
  setGroundSampler(fn: ((x: number, z: number) => number) | null): void;
  update(dt: number): void;
  /** Remove everything (mission end). */
  clear(): void;
  dispose(): void;
}

// ───────────────────────────────────────────────────────────── audio
export type MusicState = 'silent' | 'menu' | 'briefing' | 'build' | 'combat' | 'crisis' | 'boss' | 'victory' | 'defeat';

/** A sound that leads up to a moment of the battle (AudioApi.cue). */
export interface SfxCueHandle {
  /** The moment will not come, or came early. Harmless once the sound is over. */
  stop(fadeSec?: number): void;
}

export interface SfxLoopHandle {
  stop(fadeSec?: number): void;
  setPosition(p: Vec3): void;
  setGain(v: number): void;
  setPitch(v: number): void;
}

export interface VoicePlayback {
  /** Resolves when the line finished (or was interrupted). */
  done: Promise<void>;
  stop(): void;
}

export interface AudioApi {
  /** Must be called from a user gesture once. */
  resume(): Promise<void>;
  /**
   * What the browser counted as lost because its output was not fed in time, since the page was loaded: how often, and how many
   * seconds of sound. Null where the browser does not count (src/audio/output.ts).
   */
  outputGaps?(): { gaps: number; lostSec: number } | null;
  setVolumes(v: { master: number; sfx: number; music: number; voice: number }): void;
  /** One-shot synthesized SFX by id (see SFX_IDS exported from src/audio). Positional if `pos` given. */
  sfx(id: string, opts?: { pos?: Vec3; gain?: number; pitch?: number }): void;
  loop(id: string, opts?: { pos?: Vec3; gain?: number; pitch?: number }): SfxLoopHandle;
  /** A one-shot that ends exactly `until` game seconds from now (a charge before its shot, a whistle before the impact).
   *  A sound longer than that joins part-way; it follows changes of the game speed and waits while the game is paused. */
  cue(id: string, opts: { until: number; pos?: Vec3; gain?: number; pitch?: number }): SfxCueHandle;
  /** Listener follows the camera. */
  setListener(pos: Vec3, forward: Vec3, up: Vec3): void;
  music: {
    setState(s: MusicState): void;
    /** 0–1 combat intensity inside the current state. */
    setIntensity(v: number): void;
    /** Biome flavours the scale/instrumentation. */
    setBiome(b: string): void;
    /** 0–1 core threat: fades in the Chorus motif. */
    setThreat(v: number): void;
  };
  voice: {
    /** Play encoded audio (wav) through the speaker's FX chain. Queues behind the current line unless `interrupt`. */
    /** `joined`: this clip continues the previous one of the same transmission (no radio blip between them);
     *  `more`: another piece follows (no closing blip). */
    play(data: ArrayBuffer, speaker: Speaker, opts?: { interrupt?: boolean; joined?: boolean; more?: boolean }): VoicePlayback;
    /** 0–1 smoothed output level of the current voice line (drives portraits/visualizers). */
    level(): number;
    /** Who is speaking right now, if anyone. */
    current(): Speaker | null;
    stopAll(): void;
  };
  /** Scale time-dependent sounds with game speed; duck/lowpass on pause. */
  /**
   * `standStill`: the battle stands at speed 0 because a module is deciding something (a council's alarm), not because the
   * player paused it. The effects wind down as in a pause, but the music stays open and at its level: a pause filter over a
   * heavy wave takes away nearly everything that is heard, and nobody asked for a pause.
   */
  setGameSpeed(speed: number, standStill?: boolean): void;
  /** Stop every sfx and loop (mission end). */
  stopAllSfx(fadeSec?: number): void;
  /** Resolves when the given sounds (or the whole bank) are rendered — for loading screens. */
  whenReady(ids?: readonly string[]): Promise<void>;
  dispose(): void;
}

// ───────────────────────────────────────────────────────────── world
export interface WorldBuildContext {
  engine: EngineApi;
  assets: AssetStoreApi;
  materials: MaterialLibraryApi;
  vfx?: VfxApi;
  quality: QualityLevel;
}

export interface WorldApi {
  readonly map: MapDef;
  /** Everything the world added to the scene. */
  readonly root: THREE.Group;
  /** World position of the walkable/buildable surface at a cell center (y includes elevation). */
  cellToWorld(cx: number, cz: number): THREE.Vector3;
  /** Surface height at an arbitrary world x,z on the platform (ramps interpolate). */
  heightAt(x: number, z: number): number;
  /** Intersect a ray with the platform surface → cell coords (or null). */
  pickCell(ray: THREE.Ray): { cx: number; cz: number; point: THREE.Vector3 } | null;
  /** World-space anchor points placed by the builder. */
  readonly anchors: {
    hearth: THREE.Vector3;
    /** Positions of the Hearth's core slots (length ≥ map.coreCount). */
    coreSlots: THREE.Vector3[];
    entrances: Record<string, THREE.Vector3>;
    exits: Record<string, THREE.Vector3>;
  };
  /** 0–1: fraction of cores still on the map — drives base lighting, Hearth glow, alarms. */
  setPower(level: number): void;
  /** Highlight buildable cells (placement mode). `blocked` cells are shown red. */
  showBuildGrid(on: boolean, opts?: { occupied?: Set<number>; hover?: { cx: number; cz: number; ok: boolean } | null }): void;
  /** Reactive field stamps (world space). */
  scorch(pos: Vec3, radius: number, strength?: number): void;
  trail(pos: Vec3, radius: number): void;
  impulse(pos: Vec3, radius: number, strength: number): void;
  /** Chorus creep 0–1 around an entrance (grows with waves). */
  setCreep(entranceId: string, amount: number): void;
  /** A tower was built/removed at a cell (pad lights, socket animation). */
  setCellOccupied(cx: number, cz: number, occupied: boolean): void;
  update(dt: number, elapsed: number): void;
  dispose(): void;
}
