/** Tower weapons, impacts and explosions. */
import type { EffectDef } from '../defs';
import * as T from './types';
import { COL } from './types';

/** Layered explosion: flash → fireball → dark smoke → sparks/debris → shockwave → scorch → light. */
export function explosion(R: number, opts: { carriers?: number; crater?: boolean; shake?: number; pulse?: number } = {}): EffectDef {
  const n = (v: number): number => Math.max(1, Math.round(v)), big = R > 2;
  return {
    color: 0xffb060, radius: R,
    emitters: [
      // the flash is one or two frames; after that the fireball has to carry the picture by its shape, not by clipping
      { p: T.FLASH_T, tint: true, n: 1, life: 0.09, size: R * 2.5, y: R * 0.25, alpha: big ? 0.55 : 0.75 },
      { p: T.STAR_T, tint: true, n: 1, life: 0.09, size: R * 4.4, y: R * 0.25, alpha: big ? 0.5 : 0.7 },
      { p: T.HALO_T, tint: true, n: 1, life: 0.4, size: R * 5, y: R * 0.3, alpha: big ? 0.35 : 0.6 },
      { p: T.GROUND_GLOW_T, tint: true, n: 1, life: 0.7, size: R * 6, onGround: true, rot: 0 },
      // fireball: a rising core plus a wider low burst
      { p: T.FIRE, n: n(7 + R * 4), shape: 'sphere', rad: [0, R * 0.3], cone: [0, 70], speed: [R * 1.0, R * 3.6], up: [R * 0.3, R * 1.2], life: [0.6, 1.05], size: [R * 0.85, R * 1.5], y: R * 0.25, spin: 0.8 },
      { p: T.FIRE, n: n(5 + R * 3), shape: 'sphere', rad: [0, R * 0.3], cone: [55, 95], speed: [R * 2.2, R * 5], life: [0.45, 0.8], size: [R * 0.6, R * 1.05], y: R * 0.2, spin: 0.8 },
      { p: T.FIRE_FAST, n: n(5 + R * 2.5), cone: [0, 85], speed: [R * 5, R * 11], life: [0.28, 0.5], size: [R * 0.3, R * 0.6], y: R * 0.2 },
      // smoke: hot core smoke then a darker rising column
      { p: T.SMOKE_HOT, n: n(4 + R * 2), delay: 0.05, shape: 'sphere', rad: [0, R * 0.5], cone: [0, 85], speed: [R * 0.8, R * 2.6], up: [0.6, 2.0], life: [0.9, 1.7], size: [R * 0.75, R * 1.25], y: R * 0.3, spin: 0.5 },
      { p: T.SMOKE_DARK, n: n(3 + R * 1.6), delay: 0.16, shape: 'sphere', rad: [0, R * 0.45], cone: [0, 40], speed: [R * 0.5, R * 1.6], up: [1.8, 4.2], life: [1.2, 2.2], size: [R * 0.7, R * 1.25], y: R * 0.5, spin: 0.4 },
      // sparks & debris
      { p: T.SPARK, n: n(26 + R * 22), cone: [0, 88], speed: [R * 3, R * 10], life: [0.5, 1.5], size: [0.05, 0.11], y: R * 0.15 },
      { p: T.DEBRIS_HOT, n: n(4 + R * 4), cone: [0, 70], speed: [R * 2.5, R * 6.5], life: [0.9, 1.8], size: [0.09, 0.2], spin: 16, y: R * 0.15 },
      { p: T.DEBRIS, n: n(6 + R * 5), cone: [0, 72], speed: [R * 2, R * 6], life: [1.4, 2.6], size: [0.09, 0.24], spin: 14, y: R * 0.15 },
      // ground dust skirt
      { p: T.DUST, n: n(10 + R * 5), shape: 'disc', rad: [R * 0.3, R * 0.7], out: [R * 2.6, R * 5.2], life: [0.8, 1.5], size: [R * 0.55, R * 1.0], onGround: true, y: [0.2, 0.5], alpha: [0.5, 0.9] },
      { p: T.HEAT, n: 3, shape: 'sphere', rad: [0, R * 0.4], speed: [0.5, 1.5], life: [0.6, 1.1], size: [R * 2, R * 3], y: R * 0.5 },
    ],
    carriers: opts.carriers ? [{
      n: opts.carriers, cone: [8, 68], speed: [R * 2.6, R * 5.2], up: [1, 3], life: [0.9, 1.7], gravity: 13, y: R * 0.3,
      trail: [
        { p: T.FIRE_TRAIL, rate: 70, life: [0.22, 0.45], size: [R * 0.09, R * 0.18], speed: [0, 0.6] },
        { p: T.SMOKE_DARK, rate: 26, life: [0.6, 1.0], size: [R * 0.16, R * 0.3], speed: [0, 0.5], alpha: [0.4, 0.7] },
      ],
      death: 'ember_spark', deathScale: 1.4,
    }] : undefined,
    rings: [{ radius: R * 3.4, life: 0.42, color: 0xffd2a0, distortion: 1 }],
    decals: [{ id: opts.crater ? 'crater' : 'scorch', size: R * (opts.crater ? 1.9 : 1.6), life: 45 }],
    lights: [{ color: 'tint', intensity: 230 * Math.pow(R, 1.35), radius: 6 + R * 7, life: 0.45, y: R * 0.6 }],
    shake: opts.shake, pulse: opts.pulse,
  };
}

export const COMBAT: Record<string, EffectDef> = {
  // ───────────────────────────── sentry
  muzzle_sentry: {
    color: 0xffd6a0,
    emitters: [
      { p: T.STAR_T, tint: true, n: 1, life: 0.06, size: [1.0, 1.4] },
      { p: T.FLASH_T, tint: true, n: 1, life: 0.07, size: 1.1 },
      { p: T.FIRE_FAST, n: 3, cone: [0, 8], speed: [9, 20], life: [0.07, 0.12], size: [0.3, 0.5], fwd: [0.1, 0.5] },
      { p: T.SPARK, n: [2, 4], cone: [0, 22], speed: [8, 18], life: [0.15, 0.35], size: 0.04 },
      { p: T.WISP, n: 1, cone: [0, 30], speed: [0.6, 1.6], life: [0.4, 0.8], size: [0.35, 0.6], alpha: 0.5 },
    ],
    lights: [{ color: 'tint', intensity: 70, radius: 8, life: 0.08 }],
  },
  impact_kinetic: {
    color: 0xffd6a0,
    emitters: [
      { p: T.STAR_T, tint: true, n: 1, life: 0.07, size: [0.6, 0.9] },
      { p: T.SPARK, n: [5, 8], cone: [0, 75], speed: [3, 10], life: [0.25, 0.7], size: [0.035, 0.06] },
      { p: T.DUST, n: [1, 2], cone: [0, 60], speed: [0.5, 1.6], life: [0.4, 0.8], size: [0.3, 0.55], alpha: 0.6 },
      { p: T.DEBRIS, n: [1, 3], cone: [0, 60], speed: [2, 5], life: [0.6, 1.1], size: [0.04, 0.08], spin: 14 },
    ],
    lights: [{ color: 'tint', intensity: 18, radius: 4, life: 0.08 }],
  },
  // ───────────────────────────── rail
  muzzle_rail: {
    color: COL.rail,
    emitters: [
      { p: T.STREAK_T, tint: true, n: 1, life: 0.16, size: 7, rot: 0 },
      { p: T.STAR_T, tint: true, n: 1, life: 0.14, size: 3.2 },
      { p: T.FLASH_T, tint: true, n: 1, life: 0.18, size: 2.6 },
      { p: T.RING_T, tint: true, n: 1, life: 0.28, size: 2.4, fwd: 0.6 },
      { p: T.RING_T, tint: true, n: 1, life: 0.36, size: 1.5, fwd: 1.6, delay: 0.03 },
      { p: T.SPARK_T, tint: true, n: 16, cone: [0, 14], speed: [18, 42], life: [0.15, 0.4], size: 0.05 },
      { p: T.ARC_T, tint: true, n: 4, shape: 'sphere', rad: [0.2, 0.7], life: [0.08, 0.18], size: [0.8, 1.5] },
      { p: T.STEAM, n: 4, cone: [120, 180], speed: [1.5, 4], life: [0.5, 1.0], size: [0.5, 0.9], alpha: 0.5 },
      { p: T.HEAT, n: 2, life: 0.4, size: 2.2 },
    ],
    lights: [{ color: 'tint', intensity: 420, radius: 16, life: 0.16 }],
  },
  rail_impact: {
    color: COL.rail,
    emitters: [
      { p: T.STAR_T, tint: true, n: 1, life: 0.14, size: 3.4 },
      { p: T.FLASH_T, tint: true, n: 1, life: 0.16, size: 2.2 },
      { p: T.HALO_T, tint: true, n: 1, life: 0.3, size: 4 },
      { p: T.RING_T, tint: true, n: 1, life: 0.3, size: 2.6 },
      { p: T.SPARK_T, tint: true, n: 22, cone: [0, 60], speed: [8, 26], life: [0.2, 0.6], size: 0.05 },
      { p: T.SPARK, n: 14, cone: [0, 80], speed: [4, 12], life: [0.4, 1.0], size: 0.05 },
      { p: T.ARC_T, tint: true, n: 3, shape: 'sphere', rad: [0.2, 0.6], life: [0.08, 0.2], size: [0.8, 1.4] },
      { p: T.DEBRIS, n: 6, cone: [0, 70], speed: [3, 8], life: [0.8, 1.5], size: [0.05, 0.12], spin: 14 },
      { p: T.WISP, n: 3, cone: [0, 60], speed: [0.6, 2], life: [0.6, 1.1], size: [0.6, 1.0], alpha: 0.6 },
    ],
    lights: [{ color: 'tint', intensity: 320, radius: 12, life: 0.2 }],
  },
  // ───────────────────────────── generic impacts
  impact_energy: {
    color: COL.energy,
    emitters: [
      { p: T.FLASH_T, tint: true, n: 1, life: 0.14, size: 1.3 },
      { p: T.FLARE_T, tint: true, n: 1, life: 0.12, size: 1.8 },
      { p: T.RING_T, tint: true, n: 1, life: 0.22, size: 1.5 },
      { p: T.MOTE_T, tint: true, n: [6, 9], cone: [0, 100], speed: [2, 7], life: [0.25, 0.6], size: [0.07, 0.13] },
    ],
    lights: [{ color: 'tint', intensity: 40, radius: 6, life: 0.12 }],
  },
  impact_thermal: {
    color: COL.fire,
    emitters: [
      { p: T.FLASH_T, tint: true, n: 1, life: 0.12, size: 1.2 },
      { p: T.FIRE, n: [3, 4], cone: [0, 60], speed: [1, 3.5], life: [0.3, 0.55], size: [0.45, 0.8] },
      { p: T.EMBER, n: [4, 6], cone: [0, 80], speed: [1, 4], life: [0.5, 1.1], size: [0.05, 0.09] },
      { p: T.WISP, n: 1, cone: [0, 30], speed: [0.5, 1.2], life: [0.6, 1.0], size: [0.5, 0.8], alpha: 0.55 },
    ],
    lights: [{ color: 'tint', intensity: 35, radius: 6, life: 0.15 }],
  },
  impact_electric: {
    color: COL.electric,
    emitters: [
      { p: T.STAR_T, tint: true, n: 1, life: 0.1, size: 1.7 },
      { p: T.FLASH_T, tint: true, n: 1, life: 0.12, size: 1.3 },
      { p: T.ARC_T, tint: true, n: [3, 5], shape: 'sphere', rad: [0.1, 0.5], life: [0.08, 0.2], size: [0.7, 1.3] },
      { p: T.SPARK_T, tint: true, n: [7, 10], cone: [0, 110], speed: [4, 13], life: [0.15, 0.45], size: 0.04 },
    ],
    bolts: [{ mode: 'radial', n: 2, len: [0.6, 1.3], color: 'tint', width: 0.035, life: 0.14 }],
    lights: [{ color: 'tint', intensity: 60, radius: 7, life: 0.12 }],
  },
  // ───────────────────────────── scorch
  flame_scorch: {
    color: COL.fire, radius: 9, dir: [0, 0, 1],
    emitters: [
      { p: T.FLAME_JET, rate: 95, cone: [0, 5.5], speed: [15, 20], life: [0.6, 0.9], size: [1.0, 1.5], fwd: [0.1, 0.4], spin: 1.2 },
      { p: T.FLAME_JET, rate: 40, cone: [0, 10], speed: [10, 16], life: [0.5, 0.8], size: [0.7, 1.1], fwd: [0.2, 0.8], spin: 1.2 },
      { p: T.JET_CORE, rate: 70, cone: [0, 2.5], speed: [19, 24], life: [0.16, 0.26], size: [0.3, 0.42], fwd: [0, 0.3] },
      { p: T.SPARK, rate: 34, cone: [0, 14], speed: [10, 22], life: [0.4, 1.0], size: [0.04, 0.07] },
      { p: T.EMBER, rate: 16, shape: 'line', rad: [3, 9], cone: [40, 120], speed: [0.5, 2.5], up: [0.5, 2], life: [0.7, 1.5], size: [0.05, 0.09] },
      { p: T.SMOKE_DARK, rate: 12, shape: 'line', rad: [5.5, 9.5], cone: [50, 110], speed: [0.3, 1.5], up: [1, 2.6], life: [1.2, 2.2], size: [0.9, 1.5], alpha: [0.35, 0.6] },
      { p: T.GROUND_GLOW_T, tint: true, rate: 12, shape: 'line', rad: [1.5, 8], life: [0.2, 0.35], size: [3, 4.5], onGround: true, alpha: 0.6 },
      { p: T.HALO_T, tint: true, rate: 14, shape: 'line', rad: [0.5, 6], life: [0.15, 0.25], size: [2.4, 3.6], alpha: 0.6 },
      { p: T.HEAT, rate: 10, shape: 'line', rad: [1, 8], speed: [0.2, 1], life: [0.5, 0.9], size: [1.6, 2.6] },
    ],
    lights: [
      { color: 'tint', intensity: 130, radius: 13, life: 0, fwd: 2.5, flicker: 0.45 },
      { color: 'tint', intensity: 100, radius: 12, life: 0, fwd: 6.5, flicker: 0.6 },
    ],
  },
  burn_small: {
    color: COL.fire,
    emitters: [
      { p: T.FLAME_LICK, rate: 16, shape: 'sphere', rad: [0, 0.35], speed: [0, 0.4], life: [0.4, 0.7], size: [0.45, 0.8] },
      { p: T.EMBER, rate: 5, shape: 'sphere', rad: [0, 0.3], cone: [0, 60], speed: [0.3, 1.5], life: [0.6, 1.2], size: [0.04, 0.07] },
      { p: T.WISP, rate: 3, shape: 'sphere', rad: [0, 0.2], up: [1.2, 2.2], life: [0.9, 1.5], size: [0.5, 0.8], y: 0.6, alpha: 0.5 },
      { p: T.HALO_T, tint: true, rate: 5, life: [0.2, 0.35], size: [1.3, 1.9], alpha: 0.5 },
    ],
  },
  // ───────────────────────────── lance
  lance_impact: {
    color: COL.energy,
    emitters: [
      { p: T.FLASH_T, tint: true, rate: 30, life: [0.06, 0.1], size: [0.8, 1.3] },
      { p: T.STAR_T, tint: true, rate: 14, life: [0.06, 0.12], size: [1.3, 2.3] },
      { p: T.HALO_T, tint: true, rate: 8, life: 0.25, size: [2.6, 3.4], alpha: 0.7 },
      { p: T.SPARK_T, tint: true, rate: 46, cone: [0, 80], speed: [3, 13], life: [0.25, 0.7], size: [0.04, 0.06] },
      { p: T.SPARK, rate: 22, cone: [0, 70], speed: [2, 9], life: [0.4, 0.9], size: 0.045 },
      { p: T.WISP, rate: 6, cone: [0, 40], speed: [0.6, 1.8], life: [0.6, 1.1], size: [0.4, 0.8], alpha: 0.5 },
      { p: T.GROUND_GLOW_T, tint: true, rate: 8, life: 0.25, size: [2.4, 3.2], onGround: true, alpha: 0.5 },
      { p: T.HEAT, rate: 5, life: 0.5, size: 1.4 },
    ],
  },
  // ───────────────────────────── stasis
  stasis_field: {
    color: COL.stasis, radius: 8,
    emitters: [
      { p: T.GRING_T, tint: true, rate: 0.9, life: 2.2, size: 16.6, onGround: true, alpha: 0.26, rot: 0 },
      { p: T.MOTE_T, tint: true, rate: 34, shape: 'disc', rad: [1, 8], y: [0.2, 3.2], out: [-0.5, -0.1], up: [-0.05, 0.12], life: [1.6, 3.0], size: [0.06, 0.12] },
      { p: T.FLARE_T, tint: true, rate: 7, shape: 'disc', rad: [0.5, 7.5], y: [0.3, 3], life: [0.5, 1.0], size: [0.3, 0.6], alpha: 0.8 },
      { p: T.HAZE_T, tint: true, rate: 3.5, shape: 'disc', rad: [0, 6], y: [0.4, 1.4], life: [2.5, 4], size: [4, 6.5], alpha: 0.18 },
      { p: T.GROUND_GLOW_T, tint: true, rate: 1.2, life: 2.0, size: 15, onGround: true, alpha: 0.14, rot: 0 },
    ],
    lights: [{ color: 'tint', intensity: 50, radius: 12, life: 0, y: 2, flicker: 0.15 }],
  },
  // ───────────────────────────── quake
  quake_pulse: {
    color: COL.amber, radius: 8,
    emitters: [
      { p: T.SHOCK_T, tint: true, n: 1, life: 0.55, size: 17, onGround: true },
      { p: T.GRING_T, tint: true, n: 1, life: 0.45, size: 9, onGround: true, delay: 0.06 },
      { p: T.DUST, n: 30, shape: 'disc', rad: [0.6, 1.6], out: [9, 15], life: [0.8, 1.5], size: [1.1, 2.0], onGround: true, y: [0.2, 0.6] },
      { p: T.DUST, n: 16, shape: 'disc', rad: [2, 7.5], up: [0.5, 2], life: [1.0, 1.8], size: [1.0, 1.8], onGround: true, y: 0.3, delay: 0.1, alpha: 0.6 },
      { p: T.DIRT, n: 46, shape: 'disc', rad: [1, 7.5], up: [3, 8], cone: [0, 25], speed: [0, 1.5], life: [1.0, 1.8], size: [0.06, 0.16], onGround: true, spin: 12, delay: 0.05 },
      { p: T.SPARK, n: 16, shape: 'disc', rad: [0.5, 2], out: [4, 10], up: [2, 6], life: [0.4, 0.9], size: 0.05, onGround: true },
      { p: T.GROUND_GLOW_T, tint: true, n: 1, life: 0.5, size: 9, onGround: true },
    ],
    rings: [{ radius: 8, life: 0.5, color: 'tint', distortion: 1.2 }],
    lights: [{ color: 'tint', intensity: 240, radius: 14, life: 0.3, y: 1 }],
    shake: 0.14,
  },
  // ───────────────────────────── mortar
  mortar_launch: {
    color: COL.teal,
    emitters: [
      { p: T.FLASH_T, tint: true, n: 1, life: 0.14, size: 2.6 },
      { p: T.STAR_T, tint: true, n: 1, life: 0.12, size: 3.4 },
      { p: T.FIRE_T, tint: true, n: 6, cone: [0, 16], speed: [5, 13], life: [0.2, 0.4], size: [0.6, 1.0] },
      { p: T.SPARK_T, tint: true, n: 14, cone: [0, 30], speed: [6, 18], life: [0.25, 0.6], size: 0.05 },
      { p: T.SMOKE_GREY, n: 12, shape: 'disc', rad: [0.3, 0.8], out: [2.5, 5.5], up: [0.2, 1], life: [0.9, 1.6], size: [0.8, 1.4], onGround: true, y: 0.4 },
      { p: T.SMOKE_GREY, n: 4, cone: [0, 25], speed: [2, 5], life: [0.8, 1.4], size: [0.7, 1.2] },
      { p: T.HEAT, n: 2, life: 0.5, size: 2.4 },
    ],
    rings: [{ radius: 3.2, life: 0.3, color: 'tint', distortion: 0.6, alpha: 0.6 }],
    lights: [{ color: 'tint', intensity: 260, radius: 12, life: 0.18 }],
  },
  mortar_trail: {
    color: COL.teal,
    emitters: [
      { p: T.FLASH_T, tint: true, rate: 50, life: [0.06, 0.1], size: [0.9, 1.3] },
      { p: T.FIRE_T, tint: true, rate: 55, speed: [0, 0.8], life: [0.25, 0.45], size: [0.4, 0.7] },
      { p: T.MOTE_T, tint: true, rate: 30, cone: [0, 180], speed: [0.5, 2.5], life: [0.3, 0.7], size: [0.05, 0.09] },
      { p: T.WISP, rate: 16, speed: [0, 0.4], life: [0.7, 1.2], size: [0.4, 0.7], alpha: 0.35 },
    ],
    ribbon: { width: 0.75, life: 0.5, color: 'tint', intensity: 3.2, add: 1, step: 0.5 },
    lights: [{ color: 'tint', intensity: 40, radius: 9, life: 0, flicker: 0.25 }],
  },
  // ───────────────────────────── javelin
  missile_launch: {
    color: COL.amber,
    emitters: [
      // a salvo fires up to 12 of these within a second from one pod: each one is kept small so the pod does not white out
      { p: T.FLASH_T, tint: true, n: 1, life: 0.1, size: 1.3, alpha: 0.7 },
      { p: T.STAR_T, tint: true, n: 1, life: 0.09, size: 1.7, alpha: 0.7 },
      { p: T.FIRE, n: 5, cone: [150, 180], speed: [4, 10], life: [0.25, 0.45], size: [0.5, 0.9] },
      { p: T.SMOKE_GREY, n: 10, cone: [130, 180], speed: [2, 7], life: [0.9, 1.7], size: [0.6, 1.2] },
      { p: T.SPARK, n: 10, cone: [140, 180], speed: [5, 14], life: [0.3, 0.7], size: 0.045 },
    ],
    lights: [{ color: 'tint', intensity: 55, radius: 9, life: 0.12 }],
  },
  missile_trail: {
    color: COL.amber,
    emitters: [
      { p: T.FLASH_T, tint: true, rate: 60, life: [0.05, 0.08], size: [0.6, 0.9] },
      { p: T.FIRE_FAST, rate: 80, speed: [0, 1], life: [0.1, 0.18], size: [0.3, 0.45] },
      { p: T.SMOKE_GREY, rate: 60, speed: [0, 0.5], life: [1.0, 1.7], size: [0.35, 0.6], alpha: [0.5, 0.8], spin: 0.6 },
      { p: T.EMBER, rate: 12, cone: [0, 180], speed: [0.3, 1.5], life: [0.3, 0.7], size: [0.04, 0.06] },
    ],
    ribbon: { width: 0.5, life: 1.1, color: 0xd8d2ca, intensity: 1, alpha: 0.55, add: 0, step: 0.45 },
    lights: [{ color: 'tint', intensity: 32, radius: 8, life: 0, flicker: 0.3 }],
  },
  // ───────────────────────────── explosions
  explosion_small: explosion(1.3),
  explosion_medium: explosion(2.6, { carriers: 4, shake: 0.1, pulse: 0.15 }),
  explosion_large: explosion(5.2, { carriers: 9, crater: true, shake: 0.4, pulse: 0.5 }),
  // ───────────────────────────── arc
  arc_charge: {
    color: COL.electric,
    emitters: [
      { p: T.HALO_T, tint: true, rate: 7, life: [0.2, 0.3], size: [1.6, 2.4], alpha: 0.7 },
      { p: T.FLARE_T, tint: true, rate: 9, life: [0.08, 0.14], size: [0.7, 1.3] },
      { p: T.ARC_T, tint: true, rate: 13, shape: 'sphere', rad: [0.25, 0.7], life: [0.07, 0.15], size: [0.6, 1.2] },
      { p: T.SPARK_T, tint: true, rate: 9, cone: [0, 180], speed: [2, 7], life: [0.2, 0.5], size: 0.035 },
    ],
    bolts: [{ mode: 'orbit', every: 0.11, rad: [0.4, 0.8], len: [0.5, 1.1], color: 'tint', width: 0.028, life: 0.12 }],
    lights: [{ color: 'tint', intensity: 60, radius: 8, life: 0, flicker: 0.7 }],
  },
  arc_hit: {
    color: COL.electric,
    emitters: [
      { p: T.STAR_T, tint: true, n: 1, life: 0.12, size: 2.6 },
      { p: T.FLASH_T, tint: true, n: 1, life: 0.14, size: 1.9 },
      { p: T.HALO_T, tint: true, n: 1, life: 0.3, size: 3.4 },
      { p: T.RING_T, tint: true, n: 1, life: 0.25, size: 2.2 },
      { p: T.ARC_T, tint: true, n: 6, shape: 'sphere', rad: [0.2, 0.8], life: [0.08, 0.24], size: [0.8, 1.6] },
      { p: T.ARC_T, tint: true, n: 4, shape: 'sphere', rad: [0.3, 0.9], life: [0.1, 0.2], size: [0.7, 1.2], delay: 0.12 },
      { p: T.SPARK_T, tint: true, n: 18, cone: [0, 120], speed: [4, 15], life: [0.2, 0.6], size: 0.045 },
      { p: T.WISP, n: 2, up: [0.8, 1.6], life: [0.5, 0.9], size: [0.5, 0.8], alpha: 0.4 },
    ],
    bolts: [{ mode: 'radial', n: 3, len: [0.9, 1.8], cone: [20, 160], color: 'tint', width: 0.04, life: 0.18, branches: 1 }],
    lights: [{ color: 'tint', intensity: 150, radius: 10, life: 0.2 }],
  },
  // ───────────────────────────── beacon / drones
  beacon_pulse: {
    color: COL.gold, radius: 8,
    emitters: [
      { p: T.GRING_T, tint: true, n: 1, life: 0.9, size: 16.5, onGround: true, alpha: 0.2, rot: 0 },
      { p: T.GRING_T, tint: true, n: 1, life: 0.9, size: 16.5, onGround: true, delay: 0.16, alpha: 0.09, rot: 0 },
      { p: T.RING_T, tint: true, n: 1, life: 0.5, size: 3.2 },
      { p: T.FLARE_T, tint: true, n: 1, life: 0.3, size: 2.6 },
      { p: T.MOTE_RISE_T, tint: true, n: 26, shape: 'disc', rad: [0.5, 7], up: [0.6, 2.2], life: [0.8, 1.5], size: [0.06, 0.11], onGround: true, y: [0.1, 0.6], delay: 0.15 },
      { p: T.GROUND_GLOW_T, tint: true, n: 1, life: 0.8, size: 10, onGround: true, alpha: 0.2 },
    ],
    lights: [{ color: 'tint', intensity: 36, radius: 10, life: 0.4 }],
  },
  drone_thruster: {
    color: COL.green, dir: [0, -1, 0],
    emitters: [
      { p: T.FLASH_T, tint: true, rate: 36, cone: [0, 8], speed: [2.5, 5], life: [0.08, 0.16], size: [0.22, 0.36] },
      { p: T.MOTE_T, tint: true, rate: 14, cone: [0, 20], speed: [2, 5], life: [0.2, 0.4], size: [0.03, 0.05] },
      { p: T.HEAT, rate: 4, cone: [0, 10], speed: [1, 2], life: 0.4, size: 0.7 },
    ],
  },
  // ───────────────────────────── build / upgrade / sell
  build_start: {
    color: COL.cyan, radius: 2,
    emitters: [
      { p: T.GRING_IN_T, tint: true, n: 1, life: 0.6, size: 7, onGround: true, rot: 0 },
      { p: T.GROUND_GLOW_T, tint: true, n: 1, life: 1.0, size: 6, onGround: true, alpha: 0.6 },
      { p: T.RISER_T, tint: true, rate: 46, dur: 0.9, shape: 'disc', rad: [0.3, 1.8], up: [2.5, 6], life: [0.3, 0.6], size: [0.04, 0.07], onGround: true },
      { p: T.FLARE_T, tint: true, rate: 12, dur: 0.9, shape: 'disc', rad: [0.2, 1.6], y: [0.2, 2.2], life: [0.1, 0.2], size: [0.4, 0.9] },
      { p: T.SPARK, rate: 40, dur: 0.9, shape: 'disc', rad: [0.2, 1.4], y: [0.2, 1.8], cone: [0, 100], speed: [1.5, 6], life: [0.3, 0.7], size: 0.04 },
      { p: T.DUST, n: 8, shape: 'disc', rad: [0.8, 1.6], out: [1.5, 3], life: [0.7, 1.2], size: [0.7, 1.1], onGround: true, y: 0.3, alpha: 0.5 },
    ],
    decals: [{ id: 'glow_ring', size: 2.3, life: 2.4, color: 'tint' }],
    lights: [{ color: 'tint', intensity: 60, radius: 8, life: 0.9, y: 1.2 }],
  },
  build_complete: {
    color: COL.cyan, radius: 2,
    emitters: [
      { p: T.SHAFT_T, tint: true, n: 1, life: 0.6, size: 1.6, y: 5.5 },
      { p: T.FLASH_T, tint: true, n: 1, life: 0.25, size: 4, y: 1.2 },
      { p: T.STAR_T, tint: true, n: 1, life: 0.2, size: 4.5, y: 1.5 },
      { p: T.GRING_T, tint: true, n: 1, life: 0.55, size: 9.5, onGround: true, rot: 0 },
      { p: T.GRING_T, tint: true, n: 1, life: 0.7, size: 6, onGround: true, delay: 0.08, alpha: 0.6, rot: 0 },
      { p: T.SPARK_T, tint: true, n: 30, shape: 'disc', rad: [0.4, 1.6], cone: [0, 50], speed: [3, 9], life: [0.4, 0.9], size: 0.045, y: [0.2, 1.5] },
      { p: T.MOTE_RISE_T, tint: true, n: 22, shape: 'disc', rad: [0.3, 1.8], up: [1.5, 4.5], life: [0.6, 1.2], size: [0.06, 0.1], y: [0.1, 2] },
      { p: T.DUST, n: 10, shape: 'disc', rad: [1, 1.8], out: [2.5, 4.5], life: [0.7, 1.3], size: [0.8, 1.3], onGround: true, y: 0.3, alpha: 0.5 },
      { p: T.GROUND_GLOW_T, tint: true, n: 1, life: 0.8, size: 8, onGround: true },
    ],
    rings: [{ radius: 4.5, life: 0.45, color: 'tint', distortion: 0.5, alpha: 0.7 }],
    lights: [{ color: 'tint', intensity: 240, radius: 13, life: 0.5, y: 1.6 }],
  },
  upgrade_complete: {
    color: COL.amber, radius: 2,
    emitters: [
      { p: T.SHAFT_T, tint: true, n: 1, life: 0.8, size: 2.0, y: 6.5 },
      { p: T.STAR_T, tint: true, n: 1, life: 0.3, size: 5.5, y: 2.4 },
      { p: T.FLASH_T, tint: true, n: 1, life: 0.3, size: 4.4, y: 1.6 },
      { p: T.GRING_T, tint: true, n: 1, life: 0.6, size: 10, onGround: true, rot: 0 },
      { p: T.GRING_T, tint: true, n: 1, life: 0.6, size: 10, onGround: true, delay: 0.14, rot: 0 },
      { p: T.RISER_T, tint: true, rate: 70, dur: 0.7, shape: 'disc', rad: [1.3, 1.7], up: [5, 9], life: [0.4, 0.7], size: [0.05, 0.08], onGround: true },
      { p: T.FLARE_T, tint: true, rate: 26, dur: 0.8, shape: 'disc', rad: [0.6, 1.8], y: [0.4, 4], life: [0.15, 0.3], size: [0.5, 1.1] },
      { p: T.SPARK_T, tint: true, n: 36, cone: [0, 70], speed: [4, 11], life: [0.5, 1.1], size: 0.05, y: 2 },
      { p: T.GROUND_GLOW_T, tint: true, n: 1, life: 1.0, size: 9, onGround: true },
    ],
    rings: [{ radius: 5.5, life: 0.5, color: 'tint', distortion: 0.6, alpha: 0.8 }],
    lights: [{ color: 'tint', intensity: 320, radius: 14, life: 0.7, y: 2 }],
  },
  sell_poof: {
    color: COL.amber, radius: 2,
    emitters: [
      { p: T.SMOKE_GREY, n: 16, shape: 'disc', rad: [0.3, 1.2], out: [1.5, 4], up: [0.3, 2], life: [0.8, 1.5], size: [1.0, 1.7], y: [0.3, 1.6] },
      { p: T.DUST, n: 10, shape: 'disc', rad: [0.8, 1.5], out: [2.5, 4.5], life: [0.7, 1.2], size: [0.8, 1.3], onGround: true, y: 0.3 },
      { p: T.DEBRIS, n: 10, cone: [0, 60], speed: [2, 6], life: [0.9, 1.6], size: [0.06, 0.14], spin: 12, y: 1 },
      { p: T.MOTE_RISE_T, tint: true, n: 20, shape: 'disc', rad: [0.2, 1.4], up: [2, 5], life: [0.6, 1.2], size: [0.07, 0.12], y: [0.3, 1.8] },
      { p: T.FLARE_T, tint: true, n: 6, shape: 'disc', rad: [0.2, 1.2], y: [0.5, 2.2], life: [0.2, 0.4], size: [0.6, 1.1] },
      { p: T.GRING_T, tint: true, n: 1, life: 0.4, size: 6, onGround: true, alpha: 0.6, rot: 0 },
    ],
  },
};
