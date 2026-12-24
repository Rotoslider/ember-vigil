/** Chorus units (spawn, deaths, shields, support pulses, burrowing) and Ember cores. */
import type { EffectDef } from '../defs';
import * as T from './types';
import { COL } from './types';

/** Chorus death: ichor burst + crystal shards + violet flash + dark haze + creep splat. */
function death(R: number, opts: { ring?: boolean; carriers?: number; shake?: number } = {}): EffectDef {
  const n = (v: number): number => Math.max(1, Math.round(v)), soft = R > 2 ? 0.55 : 0.85;
  return {
    color: COL.magenta, radius: R,
    emitters: [
      { p: T.FLASH_T, tint: true, n: 1, life: 0.12, size: R * 2.2, alpha: soft },
      { p: T.STAR_T, tint: true, n: 1, life: 0.12, size: R * 3.4, alpha: soft },
      { p: T.HALO_T, tint: true, n: 1, life: 0.4, size: R * 4.2, alpha: soft },
      { p: T.RING_T, tint: true, n: 1, life: 0.3, size: R * 3 },
      { p: T.FIRE_T, tint: true, n: n(3 + R * 3), shape: 'sphere', rad: [0, R * 0.3], cone: [0, 100], speed: [R * 0.8, R * 3], life: [0.35, 0.65], size: [R * 0.6, R * 1.0] },
      { p: T.FIRE_V, n: n(3 + R * 3), delay: 0.04, shape: 'sphere', rad: [0, R * 0.4], cone: [0, 100], speed: [R * 1.2, R * 3.8], life: [0.4, 0.75], size: [R * 0.6, R * 1.05] },
      { p: T.SHARD_V, n: n(4 + R * 5), cone: [0, 80], speed: [R * 2, R * 6], up: [1, 3], life: [1.0, 2.0], size: [0.12, 0.3], spin: 13 },
      { p: T.ICHOR_T, tint: true, n: n(10 + R * 14), cone: [0, 95], speed: [R * 2, R * 6.5], up: [0.5, 2.5], life: [0.5, 1.1], size: [0.07, 0.16] },
      { p: T.SHARD_T, tint: true, n: n(3 + R * 5), cone: [0, 80], speed: [R * 2, R * 6], up: [1, 3], life: [1.0, 2.0], size: [0.12, 0.3], spin: 13 },
      { p: T.MOTE_T, tint: true, n: n(8 + R * 6), cone: [0, 180], speed: [R * 1, R * 4], life: [0.5, 1.1], size: [0.05, 0.1] },
      { p: T.HAZE_V, n: n(3 + R * 2), shape: 'sphere', rad: [0, R * 0.4], cone: [0, 90], speed: [0.4, 1.6], life: [1.0, 1.9], size: [R * 1.2, R * 2.0], alpha: 0.6 },
      { p: T.SMOKE_DARK, n: n(2 + R * 2), shape: 'sphere', rad: [0, R * 0.4], cone: [0, 70], speed: [0.4, 1.4], life: [1.1, 2.0], size: [R * 0.8, R * 1.3], alpha: 0.55 },
      { p: T.SPLAT_V, n: n(1 + R * 1.5), shape: 'disc', rad: [0, R * 0.8], life: [5, 8], size: [R * 0.9, R * 1.7], onGround: true, alpha: 0.85 },
      { p: T.GROUND_GLOW_T, tint: true, n: 1, life: 0.6, size: R * 5, onGround: true },
    ],
    carriers: opts.carriers ? [{
      n: opts.carriers, cone: [10, 70], speed: [R * 2.2, R * 4.5], up: [1, 3], life: [0.8, 1.5], gravity: 13, y: R * 0.3,
      trail: [
        { p: T.FIRE_T, tint: true, rate: 55, life: [0.2, 0.4], size: [R * 0.1, R * 0.17], speed: [0, 0.5], alpha: 0.7 },
        { p: T.MOTE_T, tint: true, rate: 30, life: [0.3, 0.6], size: [0.04, 0.07], cone: [0, 180], speed: [0.2, 1.2] },
      ],
      ribbon: { width: 0.22 * R, life: 0.45, color: 'tint', intensity: 1.5, add: 1, step: 0.3 },
      death: '_shard_pop',
    }] : undefined,
    rings: opts.ring ? [{ radius: R * 3, life: 0.4, color: 'tint', distortion: 0.8, alpha: 0.8 }] : undefined,
    lights: [{ color: 'tint', intensity: 90 * Math.pow(R, 1.5), radius: 5 + R * 6, life: 0.4, y: R * 0.5 }],
    shake: opts.shake,
  };
}

const bossDeath: EffectDef = (() => {
  const d = death(4.2, { ring: true, carriers: 12, shake: 0.6 });
  const R = 4.2;
  d.emitters!.push(
    // build-up: crystals overloading before the final rupture
    { p: T.ARC_T, tint: true, rate: 30, dur: 1.1, shape: 'sphere', rad: [0.8, 3.2], life: [0.08, 0.2], size: [1.4, 3], y: 2 },
    { p: T.FLARE_T, tint: true, rate: 18, dur: 1.1, shape: 'sphere', rad: [0.5, 3], life: [0.12, 0.25], size: [1.2, 2.6], y: 2 },
    { p: T.SHARD_T, tint: true, rate: 40, dur: 1.1, shape: 'sphere', rad: [0.5, 2.5], cone: [0, 80], speed: [4, 12], life: [0.9, 1.8], size: [0.14, 0.34], spin: 13, y: 2 },
    // rupture at 1.15 s
    { p: T.SHAFT_T, tint: true, n: 1, delay: 1.15, life: 1.1, size: 5, y: 17 },
    { p: T.FLASH_T, tint: true, n: 1, delay: 1.15, life: 0.16, size: R * 2.8, y: 2, alpha: 0.7 },
    { p: T.STAR_T, tint: true, n: 1, delay: 1.15, life: 0.18, size: R * 4.4, y: 2, alpha: 0.7 },
    { p: T.FIRE_T, tint: true, n: 16, delay: 1.15, shape: 'sphere', rad: [0, 1.6], cone: [0, 95], speed: [4, 15], life: [0.6, 1.1], size: [2.4, 4.2], y: 2 },
    { p: T.FIRE_V, n: 24, delay: 1.2, shape: 'sphere', rad: [0, 1.6], cone: [0, 95], speed: [5, 17], life: [0.6, 1.2], size: [2.4, 4.4], y: 2 },
    { p: T.SHARD_V, n: 60, delay: 1.15, cone: [0, 85], speed: [8, 26], up: [2, 6], life: [1.2, 2.4], size: [0.16, 0.42], spin: 14, y: 2 },
    { p: T.SHARD_T, tint: true, n: 50, delay: 1.15, cone: [0, 85], speed: [8, 26], up: [2, 6], life: [1.2, 2.4], size: [0.16, 0.42], spin: 14, y: 2 },
    { p: T.ICHOR_T, tint: true, n: 80, delay: 1.15, cone: [0, 90], speed: [7, 22], up: [1, 5], life: [0.7, 1.4], size: [0.1, 0.22], y: 2 },
    { p: T.SMOKE_DARK, n: 16, delay: 1.25, shape: 'sphere', rad: [0, 2.5], cone: [0, 80], speed: [1, 4], up: [1, 3], life: [2.4, 4], size: [3, 5], y: 2 },
    { p: T.HAZE_V, n: 12, delay: 1.2, shape: 'sphere', rad: [0, 3], cone: [0, 90], speed: [1, 4], life: [2, 3.4], size: [5, 8], y: 1.5 },
    { p: T.GROUND_GLOW_T, tint: true, n: 1, delay: 1.15, life: 1.2, size: 24, alpha: 0.5, onGround: true },
  );
  d.bolts = [
    { mode: 'radial', every: 0.09, dur: 1.1, len: [3, 7], cone: [10, 120], y: 2, color: 'tint', width: 0.07, life: 0.2, branches: 2 },
    { mode: 'radial', n: 9, delay: 1.15, len: [7, 14], cone: [30, 100], y: 2, color: 'tint', width: 0.1, life: 0.4, branches: 3 },
  ];
  d.rings = [
    { radius: 9, life: 0.5, color: 'tint', distortion: 1, alpha: 0.8 },
    { radius: 22, life: 0.8, color: 'tint', distortion: 2, delay: 1.15 },
    { radius: 13, life: 0.6, color: 0xffffff, distortion: 1, delay: 1.25, alpha: 0.6 },
  ];
  d.decals = [{ id: 'creep', size: 9, life: 60, delay: 1.2, color: 'tint' }, { id: 'crater', size: 6, life: 60, delay: 1.2 }];
  d.lights = [
    { color: 'tint', intensity: 900, radius: 26, life: 1.2, y: 3 },
    { color: 'tint', intensity: 1900, radius: 60, life: 0.8, y: 4, delay: 1.15 },
  ];
  d.flash = ['#ff60e0', 0.14, 0.4];
  d.pulse = 0.8;
  d.duration = 1.4;
  return d;
})();

export const UNITS: Record<string, EffectDef> = {
  enemy_spawn: {
    color: COL.magenta, radius: 2,
    emitters: [
      { p: T.GRING_IN_T, tint: true, n: 1, life: 0.45, size: 7, onGround: true, rot: 0 },
      { p: T.MOTE_T, tint: true, n: 26, shape: 'sphere', rad: [1.6, 2.6], out: [-7, -4], life: [0.3, 0.5], size: [0.06, 0.12], y: 1 },
      { p: T.FLASH_T, tint: true, n: 1, delay: 0.3, life: 0.22, size: 3.2, y: 1 },
      { p: T.STAR_T, tint: true, n: 1, delay: 0.3, life: 0.16, size: 3.6, y: 1 },
      { p: T.RING_T, tint: true, n: 1, delay: 0.3, life: 0.35, size: 4, y: 1 },
      { p: T.SHARD_T, tint: true, n: 7, delay: 0.3, cone: [0, 80], speed: [3, 8], life: [0.8, 1.4], size: [0.1, 0.2], spin: 12, y: 1 },
      { p: T.HAZE_T, tint: true, n: 5, delay: 0.25, shape: 'disc', rad: [0, 1.2], out: [0.5, 2], life: [1.0, 1.8], size: [1.8, 2.8], y: 0.6, alpha: 0.6 },
      { p: T.GROUND_GLOW_T, tint: true, n: 1, delay: 0.25, life: 0.7, size: 7, onGround: true },
    ],
    lights: [{ color: 'tint', intensity: 180, radius: 10, life: 0.4, delay: 0.3, y: 1 }],
    duration: 0.35,
  },
  enemy_death_small: death(0.7),
  enemy_death_medium: death(1.3, { ring: true }),
  enemy_death_large: death(2.4, { ring: true, carriers: 5, shake: 0.12 }),
  enemy_death_boss: bossDeath,
  _shard_pop: {
    color: COL.magenta,
    emitters: [
      { p: T.FLASH_T, tint: true, n: 1, life: 0.14, size: 1.1 },
      { p: T.SHARD_T, tint: true, n: 3, cone: [0, 70], speed: [2, 5], life: [0.6, 1.1], size: [0.07, 0.14], spin: 12 },
      { p: T.MOTE_T, tint: true, n: 5, cone: [0, 90], speed: [1, 4], life: [0.3, 0.6], size: 0.05 },
    ],
  },
  // ───────────────────────────── shields / support
  shield_hit: {
    color: COL.shield,
    emitters: [
      { p: T.HEX_T, tint: true, n: 1, life: 0.32, size: [2.2, 2.8], rot: 0 },
      { p: T.RING_T, tint: true, n: 1, life: 0.28, size: 2.2 },
      { p: T.FLASH_T, tint: true, n: 1, life: 0.12, size: 1.2 },
      { p: T.MOTE_T, tint: true, n: 6, cone: [0, 90], speed: [2, 6], life: [0.25, 0.5], size: 0.06 },
    ],
    lights: [{ color: 'tint', intensity: 30, radius: 6, life: 0.12 }],
  },
  shield_break: {
    color: COL.shield, radius: 2.5,
    emitters: [
      { p: T.FLASH_T, tint: true, n: 1, life: 0.12, size: 3.6, alpha: 0.7 },
      { p: T.STAR_T, tint: true, n: 1, life: 0.14, size: 5, alpha: 0.7 },
      { p: T.HEX_T, tint: true, n: 1, life: 0.45, size: 6.5, rot: 0 },
      { p: T.HEX_T, tint: true, n: 16, shape: 'sphere', rad: [1.4, 2.4], out: [3, 8], life: [0.4, 0.8], size: [0.9, 1.7], spin: 3 },
      { p: T.RING_T, tint: true, n: 1, life: 0.4, size: 7 },
      { p: T.SHARD_T, tint: true, n: 18, shape: 'sphere', rad: [1.2, 2.2], out: [4, 10], life: [0.8, 1.5], size: [0.1, 0.22], spin: 13 },
      { p: T.SPARK_T, tint: true, n: 30, shape: 'sphere', rad: [1.2, 2.2], out: [5, 14], life: [0.3, 0.7], size: 0.045 },
      { p: T.HALO_T, tint: true, n: 1, life: 0.5, size: 8 },
    ],
    bolts: [{ mode: 'radial', n: 4, len: [1.5, 3], rad: [0.5, 1.5], color: 'tint', width: 0.045, life: 0.2, branches: 1 }],
    rings: [{ radius: 5, life: 0.4, color: 'tint', distortion: 0.8, alpha: 0.7 }],
    lights: [{ color: 'tint', intensity: 300, radius: 13, life: 0.3 }],
  },
  heal_pulse: {
    color: COL.heal, radius: 5,
    emitters: [
      { p: T.GRING_T, tint: true, n: 1, life: 0.8, size: 12.5, onGround: true, alpha: 0.45, rot: 0 },
      { p: T.RING_T, tint: true, n: 1, life: 0.5, size: 3 },
      { p: T.HALO_T, tint: true, n: 1, life: 0.6, size: 5 },
      { p: T.MOTE_RISE_T, tint: true, n: 36, shape: 'disc', rad: [0.3, 4.6], up: [1.0, 3.0], life: [0.8, 1.5], size: [0.07, 0.13], y: [0, 1.2] },
      { p: T.FLARE_T, tint: true, n: 10, shape: 'disc', rad: [0.3, 4.2], up: [0.8, 2], life: [0.5, 0.9], size: [0.5, 0.9], y: [0.2, 1.6] },
      { p: T.GROUND_GLOW_T, tint: true, n: 1, life: 0.9, size: 9, onGround: true, alpha: 0.6 },
    ],
    lights: [{ color: 'tint', intensity: 90, radius: 9, life: 0.5, y: 1 }],
  },
  jam_pulse: {
    color: COL.jam, radius: 7,
    emitters: [
      { p: T.SHOCK_T, tint: true, n: 1, life: 0.6, size: 17.5, onGround: true },
      { p: T.RING_T, tint: true, n: 1, life: 0.4, size: 6 },
      { p: T.FLASH_T, tint: true, n: 1, life: 0.2, size: 3.4 },
      { p: T.ARC_T, tint: true, n: 22, shape: 'disc', rad: [0.5, 6.5], y: [0.3, 2.5], life: [0.1, 0.35], size: [1.0, 2.2] },
      { p: T.ARC_T, tint: true, n: 14, shape: 'disc', rad: [1, 6.8], y: [0.3, 2.5], life: [0.1, 0.3], size: [0.9, 1.8], delay: 0.18 },
      { p: T.MOTE_T, tint: true, n: 30, shape: 'disc', rad: [0.3, 1.2], out: [6, 16], y: [0.3, 1.5], life: [0.3, 0.7], size: [0.06, 0.1] },
      { p: T.HAZE_T, tint: true, n: 8, shape: 'disc', rad: [0, 5], life: [0.9, 1.6], size: [3.5, 5.5], y: 0.8, alpha: 0.4 },
    ],
    bolts: [{ mode: 'orbit', n: 6, rad: [2, 6], len: [1, 2.5], y: 1, color: 'tint', width: 0.04, life: 0.22 }],
    rings: [{ radius: 7, life: 0.5, color: 'tint', distortion: 1.3, alpha: 0.8 }],
    lights: [{ color: 'tint', intensity: 220, radius: 14, life: 0.35, y: 1.5 }],
  },
  cloak_shimmer: {
    color: COL.violet,
    emitters: [
      { p: T.HEAT, n: 5, shape: 'sphere', rad: [0, 0.8], speed: [0.2, 0.8], life: [0.5, 0.9], size: [1.6, 2.6] },
      { p: T.HAZE_T, tint: true, n: 4, shape: 'sphere', rad: [0, 0.6], speed: [0.2, 0.8], life: [0.5, 0.9], size: [1.2, 2], alpha: 0.35 },
      { p: T.FLARE_T, tint: true, n: 9, shape: 'sphere', rad: [0.3, 1.1], life: [0.15, 0.4], size: [0.3, 0.7], alpha: 0.8 },
      { p: T.MOTE_T, tint: true, n: 14, shape: 'sphere', rad: [0.6, 1.2], out: [-2.5, -1], life: [0.3, 0.6], size: [0.04, 0.07] },
      { p: T.RING_T, tint: true, n: 1, life: 0.35, size: 2.6, alpha: 0.5 },
    ],
  },
  burrow_dust: {
    color: 0x8f7c64,
    emitters: [
      { p: T.DUST, rate: 20, shape: 'disc', rad: [0, 1.1], up: [0.4, 1.8], out: [0.3, 1.5], life: [0.7, 1.4], size: [0.9, 1.6], onGround: true, y: 0.3 },
      { p: T.DIRT, rate: 30, shape: 'disc', rad: [0, 0.9], cone: [0, 40], speed: [1.5, 5], life: [0.6, 1.1], size: [0.05, 0.14], onGround: true, spin: 12 },
    ],
  },
  burrow_emerge: {
    color: COL.violet, radius: 3,
    emitters: [
      { p: T.DUST, n: 26, cone: [0, 28], speed: [4, 13], life: [1.0, 1.9], size: [1.2, 2.2], onGround: true, y: 0.4 },
      { p: T.DUST, n: 18, shape: 'disc', rad: [0.5, 1.4], out: [4, 8], life: [0.9, 1.6], size: [1.2, 1.9], onGround: true, y: 0.4 },
      { p: T.DIRT, n: 60, cone: [0, 45], speed: [5, 15], life: [1.1, 2.1], size: [0.07, 0.2], onGround: true, spin: 13 },
      { p: T.SMOKE_DARK, n: 6, cone: [0, 30], speed: [1, 4], life: [1.4, 2.4], size: [1.3, 2.0], onGround: true, y: 0.8, alpha: 0.6 },
      { p: T.SHARD_T, tint: true, n: 8, cone: [0, 50], speed: [4, 10], life: [0.9, 1.6], size: [0.1, 0.22], onGround: true, spin: 12 },
      { p: T.FLASH_T, tint: true, n: 1, life: 0.2, size: 3, y: 0.6 },
    ],
    rings: [{ radius: 5, life: 0.45, color: 0xc8b090, distortion: 0.8, alpha: 0.6 }],
    decals: [{ id: 'crater', size: 2.6, life: 30 }],
    lights: [{ color: 'tint', intensity: 90, radius: 9, life: 0.3, y: 1 }],
    shake: 0.14,
  },
  elite_aura: {
    color: COL.magenta, radius: 1.5,
    emitters: [
      { p: T.LICK_T, tint: true, rate: 20, shape: 'disc', rad: [0.6, 1.3], up: [0.4, 1.2], life: [0.45, 0.8], size: [0.5, 0.9], onGround: true, y: 0.3 },
      { p: T.MOTE_RISE_T, tint: true, rate: 12, shape: 'disc', rad: [0.3, 1.4], up: [1, 2.4], life: [0.6, 1.1], size: [0.05, 0.09], onGround: true, y: 0.2 },
      { p: T.GRING_T, tint: true, rate: 1.4, life: 0.9, size: 4.4, onGround: true, alpha: 0.6, rot: 0 },
      { p: T.GROUND_GLOW_T, tint: true, rate: 2, life: 0.9, size: 4.5, onGround: true, alpha: 0.4 },
      { p: T.FLARE_T, tint: true, rate: 3, shape: 'sphere', rad: [0.5, 1.2], y: 1.2, life: [0.2, 0.4], size: [0.4, 0.8] },
    ],
  },
  // ───────────────────────────── ember cores
  core_idle: {
    color: COL.amber,
    emitters: [
      { p: T.HALO_T, tint: true, rate: 6, life: [0.5, 0.8], size: [2.0, 2.8], alpha: 0.8 },
      { p: T.FLASH_T, tint: true, rate: 12, life: [0.15, 0.25], size: [0.7, 1.0], alpha: 0.9 },
      { p: T.STAR_T, tint: true, rate: 5, life: [0.25, 0.5], size: [1.4, 2.4], alpha: 0.7, spin: 0.5 },
      { p: T.FLAME_LICK, rate: 12, shape: 'sphere', rad: [0.1, 0.3], cone: [0, 180], speed: [0.2, 0.8], life: [0.35, 0.6], size: [0.4, 0.7] },
      { p: T.EMBER, rate: 12, shape: 'sphere', rad: [0.2, 0.4], cone: [0, 180], speed: [0.3, 1.4], life: [0.7, 1.5], size: [0.035, 0.06] },
      { p: T.HEAT, rate: 2, life: 0.8, size: 1.4 },
    ],
    lights: [{ color: 'tint', intensity: 110, radius: 10, life: 0, flicker: 0.25 }],
  },
  core_grab: {
    color: COL.magenta, radius: 1.5,
    emitters: [
      { p: T.RING_T, tint: true, n: 1, life: 0.35, size: 3.4 },
      { p: T.FLASH_T, tint: true, n: 1, life: 0.2, size: 2.4 },
      { p: T.STAR_T, n: 1, life: 0.18, size: 3, bright: 1 },
      { p: T.EMBER, n: 20, shape: 'sphere', rad: [1.2, 2], out: [-6, -3], life: [0.3, 0.5], size: [0.05, 0.09] },
      { p: T.ARC_T, tint: true, n: 5, shape: 'sphere', rad: [0.3, 0.9], life: [0.1, 0.25], size: [0.8, 1.5] },
      { p: T.MOTE_T, tint: true, n: 14, cone: [0, 180], speed: [2, 6], life: [0.3, 0.7], size: 0.06 },
    ],
    lights: [{ color: 'tint', intensity: 140, radius: 9, life: 0.3 }],
  },
  core_drop: {
    color: COL.amber, radius: 1.5,
    emitters: [
      { p: T.STAR_T, tint: true, n: 1, life: 0.25, size: 4.2 },
      { p: T.FLASH_T, tint: true, n: 1, life: 0.25, size: 2.8 },
      { p: T.RING_T, tint: true, n: 1, life: 0.45, size: 4.6 },
      { p: T.HALO_T, tint: true, n: 1, life: 0.6, size: 5 },
      { p: T.EMBER, n: 26, cone: [0, 180], speed: [1.5, 6], life: [0.6, 1.3], size: [0.05, 0.09] },
      { p: T.SPARK, n: 16, cone: [0, 100], speed: [3, 9], life: [0.4, 0.9], size: 0.045 },
    ],
    lights: [{ color: 'tint', intensity: 220, radius: 11, life: 0.4 }],
  },
  core_trail: {
    color: COL.amber,
    emitters: [
      { p: T.EMBER, rate: 24, shape: 'sphere', rad: [0, 0.25], cone: [0, 180], speed: [0.2, 1.2], life: [0.6, 1.3], size: [0.04, 0.075] },
      { p: T.FLASH_T, tint: true, rate: 20, life: [0.2, 0.35], size: [0.5, 0.8], alpha: 0.5 },
      { p: T.FLARE_T, tint: true, rate: 5, shape: 'sphere', rad: [0, 0.3], life: [0.2, 0.4], size: [0.4, 0.8] },
    ],
    ribbon: { width: 0.55, life: 0.8, color: 'tint', intensity: 1.5, add: 1, step: 0.3 },
  },
  core_return: {
    color: COL.amber, radius: 3,
    emitters: [
      { p: T.SHAFT_T, tint: true, n: 1, life: 0.9, size: 2.2, y: 7 },
      { p: T.STAR_T, tint: true, n: 1, life: 0.35, size: 6 },
      { p: T.FLASH_T, tint: true, n: 1, life: 0.3, size: 4.5 },
      { p: T.RING_T, tint: true, n: 1, life: 0.5, size: 6 },
      { p: T.GRING_T, n: 1, life: 0.7, size: 13, onGround: true, bright: 1, rot: 0 },
      { p: T.GRING_T, tint: true, n: 1, life: 0.8, size: 9, onGround: true, delay: 0.1, rot: 0 },
      { p: T.EMBER, n: 40, cone: [0, 70], speed: [2, 8], life: [0.8, 1.6], size: [0.05, 0.1] },
      { p: T.MOTE_RISE_T, tint: true, n: 30, shape: 'disc', rad: [0.3, 2.6], up: [2, 6], life: [0.7, 1.3], size: [0.06, 0.11] },
      { p: T.GROUND_GLOW_T, tint: true, n: 1, life: 1.0, size: 11, onGround: true },
    ],
    rings: [{ radius: 6, life: 0.5, color: COL.cyan, distortion: 0.6, alpha: 0.7 }],
    lights: [{ color: 'tint', intensity: 420, radius: 16, life: 0.7, y: 1 }],
  },
  core_lost: {
    color: 0xff2848, radius: 4,
    emitters: [
      { p: T.EMBER, n: 40, shape: 'sphere', rad: [2, 3.6], out: [-9, -4], life: [0.35, 0.6], size: [0.05, 0.1] },
      { p: T.GRING_IN_T, tint: true, n: 1, life: 0.5, size: 12, onGround: true, rot: 0 },
      { p: T.FLASH_T, tint: true, n: 1, delay: 0.4, life: 0.35, size: 6 },
      { p: T.STAR_T, tint: true, n: 1, delay: 0.4, life: 0.25, size: 8 },
      { p: T.RING_T, tint: true, n: 1, delay: 0.4, life: 0.6, size: 10 },
      { p: T.SMOKE_DARK, n: 12, delay: 0.45, shape: 'sphere', rad: [0, 1], cone: [0, 100], speed: [1, 4], life: [1.6, 2.8], size: [1.6, 2.8] },
      { p: T.HAZE_T, tint: true, n: 8, delay: 0.45, shape: 'sphere', rad: [0, 1.2], cone: [0, 100], speed: [1, 3], life: [1.4, 2.4], size: [2.5, 4] },
      { p: T.SPARK_T, tint: true, n: 40, delay: 0.4, cone: [0, 120], speed: [5, 16], life: [0.4, 1.0], size: 0.05 },
      { p: T.GROUND_GLOW_T, tint: true, n: 1, delay: 0.4, life: 1.0, size: 14, onGround: true },
    ],
    rings: [{ radius: 12, life: 0.7, color: 'tint', distortion: 1.5, delay: 0.4 }],
    lights: [{ color: 'tint', intensity: 700, radius: 22, life: 0.6, delay: 0.4, y: 1 }],
    flash: ['#ff2040', 0.3, 0.5], shake: 0.3, duration: 0.5,
  },
};
