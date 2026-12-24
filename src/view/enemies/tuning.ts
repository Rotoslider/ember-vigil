/** Per-kind animation character. Everything is in model units and seconds; gait lengths derive from the rig itself. */
import type { EnemyKind } from '../../core/types';

export interface Tuning {
  /** Fraction of a leg's cycle spent on the ground (< 0.5 = running with flight phases). */
  duty: number;
  /** Multiplier on the stance travel the rig allows. */
  stride: number;
  /** Foot lift as a fraction of leg length. */
  lift: number;
  /** Rear-to-front phase lag per leg pair (0 = clean alternation, 0.25 = wave gait). */
  wave: number;
  /** Body bob / roll / pitch / sway amounts. */
  bob: number; roll: number; pitch: number; sway: number;
  /** Lowering of the body from the rest pose (fraction of leg length). */
  crouch: number;
  /** Responsiveness of turning and leaning (1/s). */
  agility: number;
  /** Tail lag responsiveness (1/s) and idle wave amount (rad). */
  tailLag: number; tailWave: number;
  /** Wing beats per second at cruise, upstroke bias (rad). */
  flap: number; wingBias: number;
  /** Hover height added by the view, and forward lean per m/s. */
  hover: number; lean: number;
  /** Crystal pulse rate (Hz) and depth. */
  pulse: number; pulseDepth: number;
  /** Seconds a corpse takes to fall apart. */
  death: number;
  /** Strength of footfall events, 0 = none. */
  quake: number;
}

const BASE: Tuning = {
  duty: 0.6, stride: 1, lift: 0.17, wave: 0, bob: 0.018, roll: 0.03, pitch: 0.02, sway: 0.02, crouch: 0.03, agility: 9,
  tailLag: 7, tailWave: 0.1, flap: 0, wingBias: 0, hover: 0, lean: 0.02, pulse: 0.55, pulseDepth: 0.3, death: 1.2, quake: 0,
};
const t = (o: Partial<Tuning>): Tuning => ({ ...BASE, ...o });

export const TUNING: Record<EnemyKind, Tuning> = {
  skitter: t({ duty: 0.5, stride: 1, lift: 0.2, wave: 0.04, bob: 0.03, roll: 0.05, agility: 14, pulse: 1.1, death: 0.95 }),
  thrall: t({}),
  husk: t({ duty: 0.66, lift: 0.13, wave: 0.06, bob: 0.014, roll: 0.035, agility: 5, pulse: 0.35, death: 1.5, quake: 0.12 }),
  dart: t({ duty: 0.4, stride: 1.25, lift: 0.26, bob: 0.06, roll: 0.05, pitch: 0.05, crouch: 0.07, agility: 12, tailLag: 9, tailWave: 0.06, lean: 0.03, pulse: 1.3, death: 1.0 }),
  warder: t({ duty: 0.64, bob: 0.014, roll: 0.02, agility: 7, pulse: 0.45 }),
  mender: t({ hover: 0.55, lean: 0.05, agility: 4, tailLag: 3.2, tailWave: 0.2, pulse: 0.5, pulseDepth: 0.45, death: 1.4 }),
  shade: t({ duty: 0.58, lift: 0.12, stride: 1, bob: 0.01, crouch: 0.1, roll: 0.025, agility: 11, tailWave: 0.14, pulse: 0.3 }),
  brood: t({ duty: 0.66, lift: 0.15, wave: 0.08, bob: 0.022, roll: 0.045, agility: 5, pulse: 0.8, pulseDepth: 0.4, death: 1.5, quake: 0.08 }),
  wisp: t({ flap: 6.5, wingBias: -0.12, lean: 0.035, agility: 10, tailLag: 8, tailWave: 0.14, pulse: 1.5, death: 1.5 }),
  manta: t({ flap: 0.62, wingBias: -0.02, lean: 0.02, agility: 3, tailLag: 4, tailWave: 0.12, pulse: 0.4, death: 1.7 }),
  crusher: t({ duty: 0.7, lift: 0.14, wave: 0.12, bob: 0.02, roll: 0.03, pitch: 0.016, agility: 3, tailLag: 4, pulse: 0.25, death: 2.4, quake: 0.55 }),
  hexer: t({ hover: 0.6, lean: 0.045, agility: 4.5, tailLag: 3.5, tailWave: 0.16, pulse: 0.9, pulseDepth: 0.45, death: 1.3 }),
  burrower: t({ agility: 6, tailWave: 0.16, pulse: 0.6, death: 1.7 }),
  cantor: t({ duty: 0.72, lift: 0.15, wave: 0.13, bob: 0.016, roll: 0.022, pitch: 0.014, agility: 1.8, tailLag: 2.2, tailWave: 0.06, pulse: 0.22, pulseDepth: 0.45, death: 4.2, quake: 1 }),
  seraph: t({ flap: 0.42, wingBias: -0.16, lean: 0.02, agility: 1.6, tailLag: 2.2, tailWave: 0.09, pulse: 0.28, pulseDepth: 0.45, death: 4.2 }),
};

/** Size of a carried Ember core on each kind (1 = the full 0.8 m core); cradles are modelled for these. */
export const CARRY_SCALE: Partial<Record<EnemyKind, number>> = { skitter: 0.5, dart: 0.5, wisp: 0.42, shade: 0.55, thrall: 0.65, warder: 0.75 };

/** Corpse/dissolve and bar sizes by body size. */
export const SIZE_WEIGHT = { small: 0.35, medium: 0.7, large: 1.2, huge: 2.2, boss: 3.4 } as const;
