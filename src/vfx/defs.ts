/** Declarative effect description used by the effect library and executed by VfxSystem. */
import type { Rng } from '../core/util';
import type { ParticleTypeDef } from './particles';
import type { RibbonDef } from './lines';
import type { BeamStyle } from './beams';

export type R2 = number | readonly [number, number];
export type Tint = number | 'tint';

export interface EmitterDef {
  p: ParticleTypeDef;
  /** Burst count (scaled by nothing; author for scale 1). */
  n?: R2;
  /** Continuous emission, particles / second (loops, or bursts with `dur`). */
  rate?: number;
  delay?: number;
  /** For rate emitters inside a burst: emission time. Loops emit until stopped. */
  dur?: number;
  shape?: 'point' | 'sphere' | 'disc' | 'line';
  /** sphere/disc radius range, or line length range along dir. */
  rad?: R2;
  /** Offset along the effect direction. */
  fwd?: R2;
  /** World-up offset. */
  y?: R2;
  /** Emission cone: angle range in degrees measured from the effect direction. */
  cone?: readonly [number, number];
  /** Speed along the sampled cone direction. */
  speed?: R2;
  /** Speed along the spawn shape's outward direction (negative = implode). */
  out?: R2;
  /** Extra world +Y speed. */
  up?: R2;
  life: R2;
  size: R2;
  rot?: number | 'rand';
  /** Random spin ± rad/s. */
  spin?: number;
  /** Multiply by the effect colour (default / per-call override). */
  tint?: boolean;
  alpha?: R2;
  /** Random brightness multiplier. */
  bright?: R2;
  /** Spawn on the ground plane under the effect (ground glows, dust rings). */
  onGround?: boolean;
}

export interface LightDef { color: Tint; intensity: number; radius: number; life: number; delay?: number; y?: number; fwd?: number; /** loops: 0–1 flicker */ flicker?: number }
export interface RingDef { radius: number; life: number; color: Tint; alpha?: number; distortion?: number; delay?: number }
export interface DecalDef { id: 'scorch' | 'crater' | 'creep' | 'glow_ring'; size: number; life: number; delay?: number; color?: Tint; alpha?: number }
export interface CarrierDef {
  n: R2; cone: readonly [number, number]; speed: R2; up?: R2; life: R2; gravity: number; drag?: number; bounce?: number;
  y?: R2; delay?: number;
  /** Rate emitters dropped along the flight path (sub-emitters). */
  trail: EmitterDef[];
  ribbon?: RibbonDef;
  /** Effect id fired where the carrier dies / lands. */
  death?: string;
  deathScale?: number;
}
export interface BoltDef {
  /** radial: from the centre outward; sky: from high above down to a point in `rad`; orbit: between two points on a shell of radius `rad`. */
  mode: 'radial' | 'sky' | 'orbit';
  n?: R2;
  /** Repeat interval in seconds (loops or within `dur`). */
  every?: number;
  dur?: number;
  delay?: number;
  len?: R2;
  rad?: R2;
  y?: R2;
  cone?: readonly [number, number];
  color: Tint;
  width: number;
  life: number;
  branches?: number;
  /** Add a flash light + sparks at the far end. */
  hit?: boolean;
}

export interface FxRuntime {
  readonly time: number;
  readonly rng: Rng;
  burstXYZ(id: string, x: number, y: number, z: number, dx: number, dy: number, dz: number, scale: number): void;
  beamAcquire(style: BeamStyle, hex: number, width: number, flare: number): number;
  beamSet(i: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, intensity: number, width: number): void;
  beamRelease(i: number): void;
  ring(x: number, y: number, z: number, radius: number, life: number, hex: number, alpha: number, distortion: number): void;
  flashLight(x: number, y: number, z: number, hex: number, intensity: number, radius: number, life: number): void;
  /** Re-aim an instance's emission basis. */
  aim(inst: FxInstanceView, dx: number, dy: number, dz: number): void;
  shake(amount: number): void;
  screenFlash(color: string, intensity: number, duration: number): void;
  screenPulse(strength: number): void;
}

/** Mutable view of a running effect instance handed to scripts. */
export interface FxInstanceView {
  x: number; y: number; z: number;
  dx: number; dy: number; dz: number;
  scale: number; age: number; groundY: number;
  /** True when the caller passed an explicit direction. */
  hasDir: boolean;
  readonly state: Float32Array;
}
/** phase: 0 start, 1 tick, 2 end. */
export type FxScript = (rt: FxRuntime, inst: FxInstanceView, phase: 0 | 1 | 2, dt: number) => void;

export interface EffectDef {
  /** Default colour for `tint` layers; overridable per call. */
  color?: number;
  /** Nominal world radius at scale 1 (documentation / callers computing a scale). */
  radius?: number;
  /** Default direction when the caller gives none (default +Y). */
  dir?: readonly [number, number, number];
  emitters?: EmitterDef[];
  lights?: LightDef[];
  rings?: RingDef[];
  decals?: DecalDef[];
  carriers?: CarrierDef[];
  bolts?: BoltDef[];
  /** Ribbon attached to a looping effect's position. */
  ribbon?: RibbonDef;
  shake?: number;
  pulse?: number;
  flash?: readonly [string, number, number];
  /** Minimum lifetime of a one-shot instance (scripts). */
  duration?: number;
  script?: FxScript;
}

export const lo = (r: R2): number => (typeof r === 'number' ? r : r[0]);
export const hi = (r: R2): number => (typeof r === 'number' ? r : r[1]);
