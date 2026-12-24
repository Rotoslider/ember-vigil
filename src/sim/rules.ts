/**
 * Sim-local rules and tuning that the data tables deliberately leave to the simulation
 * (see src/data/README.md "What is stubbed"). Everything else comes from src/data.
 */
export const RULES = {
  /** Ticks between target re-evaluations (staggered by tower id). */
  retargetTicks: 4,
  /** A turret fires once its yaw is within this many radians of the target. */
  aimTolerance: 0.14,
  /** Max turret pitch (rad). */
  maxPitch: 1.2,
  /** Turret muzzle height above the tower base (m). */
  muzzleHeight: 2.2,
  /** Ticks between enemyHit event flushes. */
  hitFlushTicks: 6,
  /** Half-width (m) of the Rail slug's corridor (enemy radius is added). */
  railWidth: 0.9,
  /** Javelin splash deals this fraction to everything but the locked target. */
  missileSplashMult: 0.5,
  /** Missile turn rate (rad/s) at launch and its growth per second of flight. */
  missileTurn: 5,
  missileTurnGrowth: 9,
  /** Missiles self-destruct after this many seconds. */
  missileLife: 6,
  /** Shell apex height = clamp(distance × this, 4, 16) m. */
  shellArc: 0.3,
  /** After a stagger/shock ends the unit cannot be stunned again for this long (no stun-locks). */
  stunImmunity: 0.9,
  /** Bosses suffer this fraction of stun durations. */
  bossStunMult: 0.35,
  /** On top of COMBAT_RULES.carrierSpeedMult a boss loses this share of its speed for every core it carries (a Cantor
   *  with three: 60%), so a defence that has worn it down can still finish it on its way out. Never below a quarter. */
  bossCarrySlow: 0.2,
  /** Regen (points/s) of a Warder-granted aura shield. */
  auraShieldRegen: 10,
  /** Enemy turn rate for the facing smoothing (rad/s). */
  enemyTurnRate: 9,
  /** Random per-unit speed variance (±). */
  speedVariance: 0.05,
  /** Separation push strength (fraction of own speed at full overlap) and pair cap per unit. */
  separation: 0.7,
  separationPairs: 6,
  /** Neighbours examined at most per separation pass, and ticks between passes per unit. */
  separationScan: 14,
  separationTicks: 3,
  /** Ticks between evaluations of enemy auras (Warder dome, Mender heal). */
  auraTicks: 3,
  /** Flyer cruise altitude above the Hearth deck by size (m). */
  flyAltSmall: 6,
  flyAltLarge: 8,
  flyAltBoss: 11,
  /** Flyer lateral spread around the lane centreline (m). */
  flyLaneSpread: 3,
  /** Height a loose core floats above the deck, and above a carrier's back. */
  coreFloat: 1.3,
  /** Radius of the home slot ring around the Hearth centre. */
  coreSlotRadius: 1.7,
  coreSlotHeight: 2.2,
  /** Drone cruise altitude above the deck. */
  droneAlt: 4,
  /** A stuck ground unit (same cell, not stunned) is nudged to its next cell after this long. */
  stuckTime: 12,
  /** Countdown seconds that raise a waveCountdown event. */
  countdownMarks: [30, 20, 10, 5, 4, 3, 2, 1],
  /** Hard cap on live enemies; spawns beyond it wait (protects the frame budget). */
  maxEnemies: 600,
  /** Fog-of-war visibility refresh (ticks). */
  fogTicks: 3,
} as const;
