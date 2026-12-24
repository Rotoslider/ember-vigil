/** Warden abilities, Chorus stratagems, map ambience, and internal helper effects. */
import type { EffectDef, FxScript } from '../defs';
import * as T from './types';
import { COL } from './types';

/**
 * Orbital Lance: a targeting beam snaps down, then a white-hot pillar slams in and (when a
 * horizontal `dir` is given) sweeps along the strike line, leaving a burning trench.
 * state: 0 beam id, 1 centre x, 2 centre z, 3 line dx, 4 line dz, 5 half length, 6 distance of last burn, 7 phase flag
 */
const SKY = 150;
const T_LOCK = 0.38, T_SWEEP = 1.0, T_FADE = 0.3;
const orbitalScript: FxScript = (rt, I, phase, dt) => {
  const s = I.state;
  if (phase === 0) {
    s[0] = rt.beamAcquire('orbital', 0x9fe6ff, 0.1, 1.6);
    s[1] = I.x; s[2] = I.z;
    const hl = Math.hypot(I.dx, I.dz);
    const sweeping = I.hasDir && hl > 0.3;
    s[3] = sweeping ? I.dx / hl : 0; s[4] = sweeping ? I.dz / hl : 0;
    s[5] = sweeping ? 13 * I.scale : 0;
    s[6] = -1e9; s[7] = 0;
    I.x = s[1] - s[3] * s[5]; I.z = s[2] - s[4] * s[5];
    // emitters should aim up, not along the sweep line
    rt.aim(I, 0, 1, 0);
    return;
  }
  if (phase === 2) { rt.beamRelease(s[0]); return; }
  const t = I.age;
  let k = Math.min(1, Math.max(0, (t - T_LOCK) / T_SWEEP));
  k = k * k * (3 - 2 * k);
  const off = (k * 2 - 1) * s[5];
  I.x = s[1] + s[3] * off; I.z = s[2] + s[4] * off;
  const gy = I.groundY;
  I.y = gy + 0.2;
  let width: number, inten: number;
  if (t < T_LOCK) { width = 0.07 * I.scale; inten = 0.5 + 0.5 * Math.sin(t * 90); }
  else if (t < T_LOCK + T_SWEEP) { const a = Math.min(1, (t - T_LOCK) / 0.07); width = (0.3 + 1.1 * a) * I.scale; inten = 1.7 + 0.25 * Math.sin(t * 50); }
  else { const f = Math.max(0, 1 - (t - T_LOCK - T_SWEEP) / T_FADE); width = 1.4 * I.scale * f * f; inten = 1.7 * f; }
  rt.beamSet(s[0], I.x + s[3] * 6, gy + SKY, I.z + s[4] * 6, I.x, gy, I.z, inten, Math.max(0.01, width));
  if (t >= T_LOCK && s[7] < 1) {
    s[7] = 1;
    rt.screenFlash('#cfeaff', 0.45, 0.25);
    rt.shake(0.45);
    rt.screenPulse(0.6);
    rt.ring(I.x, gy, I.z, 16 * I.scale, 0.6, 0xbfe9ff, 1, 2);
    rt.flashLight(I.x, gy + 3, I.z, 0xcfeaff, 9000, 70, 0.5);
  }
  if (t >= T_LOCK && t < T_LOCK + T_SWEEP + 0.05) {
    rt.flashLight(I.x, gy + 2, I.z, 0xffc070, 1500 * dt * 30, 34, 0.22);
    const travelled = (k * 2) * s[5];
    if (travelled - s[6] > 2.4 * I.scale || s[6] < -1e8) {
      s[6] = travelled;
      rt.burstXYZ('_lance_burn', I.x, gy, I.z, 0, 1, 0, I.scale);
    }
  }
  if (t >= T_LOCK + T_SWEEP && s[7] < 2) {
    s[7] = 2;
    rt.ring(I.x, gy, I.z, 20 * I.scale, 0.8, 0xffd0a0, 1, 2.5);
    rt.burstXYZ('explosion_large', I.x, gy, I.z, 0, 1, 0, 0.8 * I.scale);
  }
};

export const WORLD: Record<string, EffectDef> = {
  // ───────────────────────────── abilities
  orbital_lance: {
    color: 0x9fe6ff, radius: 13,
    emitters: [
      // lock-on
      { p: T.GRING_IN_T, tint: true, n: 1, life: T_LOCK, size: 12, onGround: true, rot: 0 },
      { p: T.GRING_IN_T, tint: true, n: 1, life: T_LOCK, size: 7, onGround: true, delay: 0.1, rot: 0 },
      { p: T.FLARE_T, tint: true, rate: 30, dur: T_LOCK, life: [0.06, 0.12], size: [1.5, 3], y: 0.3 },
      // impact point (follows the sweep)
      { p: T.STAR_T, tint: true, rate: 40, delay: T_LOCK, dur: T_SWEEP, life: [0.08, 0.14], size: [9, 15], y: 0.6 },
      { p: T.FLASH_T, rate: 40, delay: T_LOCK, dur: T_SWEEP, life: [0.1, 0.16], size: [5, 8], y: 0.8, bright: 1.6 },
      { p: T.HALO_T, tint: true, rate: 16, delay: T_LOCK, dur: T_SWEEP, life: 0.35, size: [16, 22], y: 1.5, alpha: 0.8 },
      { p: T.GROUND_GLOW_T, rate: 24, delay: T_LOCK, dur: T_SWEEP, life: 0.45, size: [14, 20], onGround: true, bright: 1.4 },
      { p: T.FIRE, rate: 110, delay: T_LOCK, dur: T_SWEEP, shape: 'sphere', rad: [0, 1.2], cone: [0, 80], speed: [4, 15], up: [2, 7], life: [0.6, 1.1], size: [1.8, 3.4], y: 0.6 },
      { p: T.FIRE_FAST, rate: 70, delay: T_LOCK, dur: T_SWEEP, cone: [0, 75], speed: [14, 34], life: [0.3, 0.55], size: [0.8, 1.6], y: 0.5 },
      { p: T.SPARK, rate: 520, delay: T_LOCK, dur: T_SWEEP, cone: [0, 82], speed: [8, 36], life: [0.6, 1.7], size: [0.05, 0.12], y: 0.3 },
      { p: T.SPARK_T, tint: true, rate: 160, delay: T_LOCK, dur: T_SWEEP, cone: [0, 60], speed: [14, 40], life: [0.3, 0.8], size: [0.05, 0.09], y: 0.3 },
      { p: T.DEBRIS_HOT, rate: 70, delay: T_LOCK, dur: T_SWEEP, cone: [0, 65], speed: [8, 22], life: [1, 2], size: [0.1, 0.26], spin: 15, y: 0.3 },
      { p: T.SMOKE_HOT, rate: 26, delay: T_LOCK + 0.1, dur: T_SWEEP, shape: 'sphere', rad: [0, 1.5], cone: [0, 70], speed: [1, 5], up: [2, 5], life: [2.2, 3.6], size: [2.4, 4.2], y: 1 },
      { p: T.DUST, rate: 50, delay: T_LOCK, dur: T_SWEEP, shape: 'disc', rad: [0.5, 1.5], out: [8, 16], life: [0.9, 1.6], size: [1.6, 2.8], onGround: true, y: 0.4 },
      { p: T.RING_T, tint: true, rate: 9, delay: T_LOCK, dur: T_SWEEP, life: 0.35, size: [5, 8], y: [3, 26] },
      { p: T.HEAT, rate: 14, delay: T_LOCK, dur: T_SWEEP + 0.4, shape: 'sphere', rad: [0, 2], up: [2, 5], life: [0.6, 1.1], size: [5, 8], y: 2 },
    ],
    duration: T_LOCK + T_SWEEP + T_FADE + 0.05,
    script: orbitalScript,
  },
  /** Burning trench segment left behind by the orbital lance. */
  _lance_burn: {
    color: 0xffb060,
    emitters: [
      { p: T.FLAME_LICK, rate: 26, dur: 2.2, shape: 'disc', rad: [0, 2.2], up: [0.5, 2.5], life: [0.5, 0.9], size: [1.1, 2.2], onGround: true, y: 0.5 },
      { p: T.EMBER, rate: 14, dur: 2.6, shape: 'disc', rad: [0, 2.4], up: [0.8, 3], cone: [0, 60], speed: [0.3, 1.5], life: [0.8, 1.6], size: [0.05, 0.09], onGround: true, y: 0.3 },
      { p: T.SMOKE_DARK, rate: 5, dur: 2.6, delay: 0.3, shape: 'disc', rad: [0, 1.6], up: [1.5, 3.5], life: [2, 3.2], size: [1.8, 3], onGround: true, y: 1, alpha: [0.4, 0.7] },
      { p: T.GROUND_GLOW_T, tint: true, rate: 3, dur: 2.4, life: 0.8, size: [7, 9], onGround: true, alpha: 0.5 },
    ],
    decals: [{ id: 'crater', size: 3.4, life: 50 }],
  },
  overclock_field: {
    color: COL.amber, radius: 8,
    emitters: [
      { p: T.GRING_T, tint: true, rate: 2.2, life: 0.9, size: 20, onGround: true, alpha: 0.7, rot: 0 },
      { p: T.RISER_T, tint: true, rate: 80, shape: 'disc', rad: [0.5, 7.8], up: [5, 11], life: [0.35, 0.7], size: [0.05, 0.08], onGround: true, y: [0, 0.5] },
      { p: T.FLARE_T, tint: true, rate: 12, shape: 'disc', rad: [0.5, 7.5], y: [0.3, 3.5], life: [0.12, 0.25], size: [0.5, 1.1] },
      { p: T.ARC_T, tint: true, rate: 9, shape: 'disc', rad: [1, 7.5], y: [0.2, 2.5], life: [0.08, 0.2], size: [0.9, 1.8] },
      { p: T.GROUND_GLOW_T, tint: true, rate: 1.5, life: 1.4, size: 19, onGround: true, alpha: 0.3, rot: 0 },
    ],
    lights: [{ color: 'tint', intensity: 110, radius: 16, life: 0, y: 2.5, flicker: 0.4 }],
  },
  recall_pulse: {
    color: COL.cyan, radius: 40,
    emitters: [
      { p: T.SHAFT_T, tint: true, n: 1, life: 0.9, size: 3, y: 10 },
      { p: T.STAR_T, tint: true, n: 1, life: 0.3, size: 9, y: 1.5 },
      { p: T.FLASH_T, tint: true, n: 1, life: 0.35, size: 7, y: 1.5 },
      { p: T.GRING_T, tint: true, n: 1, life: 1.1, size: 100, onGround: true, rot: 0 },
      { p: T.GRING_T, tint: true, n: 1, life: 1.2, size: 70, onGround: true, delay: 0.15, alpha: 0.6, rot: 0 },
      { p: T.GRING_IN_T, tint: true, n: 1, life: 0.9, size: 44, onGround: true, delay: 0.5, alpha: 0.6, rot: 0 },
      { p: T.MOTE_T, tint: true, n: 90, shape: 'disc', rad: [8, 22], out: [-22, -10], y: [0.3, 2.5], life: [0.6, 1.0], size: [0.08, 0.14], delay: 0.35 },
      { p: T.MOTE_RISE_T, tint: true, n: 40, shape: 'disc', rad: [0.3, 3], up: [3, 8], life: [0.6, 1.2], size: [0.07, 0.12] },
      { p: T.GROUND_GLOW_T, tint: true, n: 1, life: 1.0, size: 22, onGround: true },
    ],
    rings: [{ radius: 40, life: 1.0, color: 'tint', distortion: 1.2 }, { radius: 26, life: 1.0, color: 'tint', distortion: 0.6, delay: 0.15, alpha: 0.5 }],
    lights: [{ color: 'tint', intensity: 700, radius: 30, life: 0.7, y: 2 }],
    pulse: 0.3, duration: 0.6,
  },
  // ───────────────────────────── Chorus stratagems
  emp_storm: {
    color: COL.violet, radius: 10,
    emitters: [
      { p: T.SHOCK_T, tint: true, rate: 3.5, dur: 1.8, life: 0.6, size: [18, 25], onGround: true },
      { p: T.ARC_T, tint: true, rate: 60, dur: 1.9, shape: 'disc', rad: [0.5, 10], y: [0.2, 4], life: [0.08, 0.3], size: [1.2, 3] },
      { p: T.HAZE_T, tint: true, rate: 10, dur: 1.8, shape: 'disc', rad: [0, 8], y: [0.5, 2], life: [1.2, 2.2], size: [5, 8], alpha: 0.4 },
      { p: T.SPARK_T, tint: true, rate: 120, dur: 1.9, shape: 'disc', rad: [0.5, 9.5], cone: [0, 80], speed: [3, 12], life: [0.3, 0.8], size: 0.05, onGround: true },
      { p: T.GROUND_GLOW_T, tint: true, rate: 5, dur: 1.8, life: 0.6, size: [18, 24], onGround: true, alpha: 0.4 },
    ],
    bolts: [
      { mode: 'sky', every: 0.11, dur: 1.9, rad: [0, 10], len: [70, 100], color: 'tint', width: 0.16, life: 0.34, branches: 3, hit: true },
      { mode: 'orbit', every: 0.06, dur: 1.9, rad: [2, 9], len: [1.5, 4], y: 1.2, color: 'tint', width: 0.05, life: 0.18 },
    ],
    rings: [{ radius: 10, life: 0.5, color: 'tint', distortion: 1.5 }, { radius: 12, life: 0.7, color: 'tint', distortion: 1.5, delay: 1.7 }],
    shake: 0.25, duration: 2.0,
  },
  spore_fog: {
    color: COL.spore, radius: 8,
    emitters: [
      { p: T.HAZE_T, tint: true, rate: 7, shape: 'disc', rad: [0, 7.5], y: [0.4, 1.8], out: [0.1, 0.6], life: [4, 6.5], size: [5, 8.5], alpha: [0.45, 0.7] },
      { p: T.MOTE_T, tint: true, rate: 46, shape: 'disc', rad: [0, 8], y: [0.2, 3.5], cone: [0, 180], speed: [0.1, 0.6], life: [2, 4], size: [0.05, 0.1] },
      { p: T.FLARE_T, rate: 4, shape: 'disc', rad: [0, 7], y: [0.4, 3], life: [0.5, 1.0], size: [0.3, 0.6], alpha: 0.6 },
    ],
  },
  // ───────────────────────────── map ambience
  portal_idle: {
    color: COL.magenta, radius: 3,
    emitters: [
      { p: T.SWIRL_T, tint: true, rate: 5, life: [1.6, 2.4], size: [6, 8], onGround: true, spin: 1.6, y: 0.05 },
      { p: T.GROUND_GLOW_T, tint: true, rate: 2, life: 1.4, size: [7, 8.5], onGround: true, alpha: 0.6 },
      { p: T.MOTE_RISE_T, tint: true, rate: 20, shape: 'disc', rad: [0.3, 2.8], up: [0.8, 3], life: [0.9, 1.8], size: [0.06, 0.12], onGround: true, y: [0, 0.5] },
      { p: T.SHARD_T, tint: true, rate: 2.5, shape: 'disc', rad: [0.5, 2.4], up: [3, 6], cone: [0, 20], speed: [0, 1], life: [0.9, 1.4], size: [0.1, 0.2], onGround: true, spin: 6 },
      { p: T.HAZE_T, tint: true, rate: 3, shape: 'disc', rad: [0, 2.5], y: [0.3, 1], life: [1.8, 2.8], size: [3, 4.5], alpha: 0.5 },
      { p: T.FLARE_T, tint: true, rate: 4, shape: 'disc', rad: [0.3, 2.6], y: [0.3, 2.5], life: [0.15, 0.35], size: [0.5, 1.2] },
    ],
    bolts: [{ mode: 'orbit', every: 0.5, rad: [1, 2.6], len: [1, 2.4], y: 0.8, color: 'tint', width: 0.035, life: 0.16 }],
    lights: [{ color: 'tint', intensity: 90, radius: 11, life: 0, y: 1.5, flicker: 0.35 }],
  },
  hearth_idle: {
    color: COL.amber, radius: 3,
    emitters: [
      { p: T.SHAFT_T, tint: true, rate: 1.6, life: [1.4, 2], size: [1.6, 2.2], y: 6.5, alpha: 0.35 },
      { p: T.EMBER, rate: 16, shape: 'disc', rad: [0.2, 2.2], up: [0.8, 2.6], life: [1.2, 2.4], size: [0.04, 0.08], y: [0.2, 1] },
      { p: T.MOTE_RISE_T, tint: true, rate: 10, shape: 'disc', rad: [0.2, 2.4], up: [0.8, 2.2], life: [1, 1.8], size: [0.05, 0.09], y: [0.1, 0.8] },
      { p: T.GRING_T, rate: 0.7, life: 2.2, size: 10, onGround: true, alpha: 0.45, bright: 1, rot: 0 },
      { p: T.GROUND_GLOW_T, tint: true, rate: 1.2, life: 1.8, size: [8, 9.5], onGround: true, alpha: 0.45 },
      { p: T.HEAT, rate: 2, up: [1, 2], life: 1.2, size: 2.5, y: 2 },
    ],
    lights: [{ color: 'tint', intensity: 130, radius: 14, life: 0, y: 2.5, flicker: 0.2 }],
  },
  steam_vent: {
    color: 0xffffff, radius: 1,
    emitters: [
      { p: T.STEAM, rate: 26, cone: [0, 9], speed: [6, 11], life: [1.2, 2.2], size: [0.6, 1.1], spin: 0.6 },
      { p: T.STEAM, rate: 8, shape: 'disc', rad: [0, 0.4], out: [0.8, 2], life: [0.8, 1.4], size: [0.6, 1.0], onGround: true, y: 0.3, alpha: 0.6 },
      { p: T.MOTE_T, rate: 10, cone: [0, 14], speed: [5, 10], life: [0.3, 0.6], size: [0.03, 0.05], alpha: 0.6 },
      { p: T.HEAT, rate: 5, cone: [0, 10], speed: [3, 6], life: [0.6, 1], size: [1.2, 2] },
    ],
  },
  lava_bubble: {
    color: 0xff9030, radius: 1,
    emitters: [
      { p: T.FLASH_T, tint: true, n: 1, life: 0.25, size: 2.2 },
      { p: T.GRING_T, tint: true, n: 1, life: 0.7, size: 3.4, onGround: true, rot: 0 },
      { p: T.LAVA_DROP, n: [7, 11], cone: [0, 50], speed: [2.5, 7], life: [0.5, 1.0], size: [0.1, 0.24] },
      { p: T.EMBER, n: 8, cone: [0, 70], speed: [1, 4], life: [0.6, 1.3], size: [0.04, 0.08] },
      { p: T.WISP, n: 2, up: [0.8, 1.6], life: [0.8, 1.3], size: [0.6, 1.0], alpha: 0.5 },
      { p: T.GROUND_GLOW_T, tint: true, n: 1, life: 0.6, size: 4, onGround: true },
    ],
    lights: [{ color: 'tint', intensity: 90, radius: 8, life: 0.35, y: 0.5 }],
  },
  lightning_strike: {
    color: 0xbfdcff, radius: 5,
    emitters: [
      { p: T.STAR_T, tint: true, n: 1, life: 0.2, size: 16, y: 0.5 },
      { p: T.FLASH_T, n: 1, life: 0.22, size: 9, y: 0.8, bright: 1.5 },
      { p: T.HALO_T, tint: true, n: 1, life: 0.5, size: 22, y: 1.5 },
      { p: T.GROUND_GLOW_T, tint: true, n: 1, life: 0.6, size: 24, onGround: true },
      { p: T.SPARK, n: 60, cone: [0, 80], speed: [5, 20], life: [0.5, 1.4], size: [0.05, 0.1], y: 0.2 },
      { p: T.SPARK_T, tint: true, n: 40, cone: [0, 85], speed: [8, 26], life: [0.3, 0.8], size: 0.05, y: 0.2 },
      { p: T.DEBRIS, n: 14, cone: [0, 65], speed: [4, 11], life: [1.2, 2.1], size: [0.07, 0.18], spin: 14, y: 0.2 },
      { p: T.ARC_T, tint: true, n: 10, shape: 'disc', rad: [0.5, 4], y: [0.1, 1.2], life: [0.1, 0.35], size: [1.2, 2.6], delay: 0.05 },
      { p: T.SMOKE_GREY, n: 8, delay: 0.1, shape: 'sphere', rad: [0, 0.8], cone: [0, 70], speed: [0.5, 2.5], up: [0.5, 2], life: [1.4, 2.4], size: [1.2, 2.2], y: 0.5 },
      { p: T.DUST, n: 14, shape: 'disc', rad: [0.5, 1.2], out: [5, 9], life: [0.8, 1.4], size: [1.0, 1.7], onGround: true, y: 0.3 },
      { p: T.HEAT, n: 3, life: 0.7, size: 5, y: 1 },
    ],
    bolts: [
      { mode: 'sky', n: 1, len: [90, 110], rad: 0, color: 'tint', width: 0.3, life: 0.5, branches: 6 },
      { mode: 'radial', n: 5, delay: 0.06, len: [2, 5], cone: [75, 92], y: 0.15, color: 'tint', width: 0.05, life: 0.22, branches: 1 },
    ],
    rings: [{ radius: 7, life: 0.4, color: 'tint', distortion: 1.2 }],
    decals: [{ id: 'scorch', size: 2.8, life: 45 }],
    lights: [{ color: 'tint', intensity: 6000, radius: 60, life: 0.45, y: 3 }, { color: 'tint', intensity: 1500, radius: 40, life: 0.25, y: 8, delay: 0.09 }],
    flash: ['#dfeaff', 0.3, 0.18], shake: 0.25, duration: 0.12,
  },
  ember_spark: {
    color: COL.fire,
    emitters: [
      { p: T.FLASH_T, tint: true, n: 1, life: 0.12, size: [0.5, 0.8] },
      { p: T.SPARK, n: [4, 7], cone: [0, 80], speed: [2, 7], life: [0.3, 0.8], size: [0.035, 0.055] },
      { p: T.EMBER, n: [1, 3], cone: [0, 60], speed: [0.5, 2], life: [0.5, 1.1], size: [0.04, 0.06] },
    ],
  },
  // ───────────────────────────── internal
  _bolt_hit: {
    color: COL.electric,
    emitters: [
      { p: T.STAR_T, tint: true, n: 1, life: 0.16, size: 3.6 },
      { p: T.FLASH_T, tint: true, n: 1, life: 0.18, size: 2.2 },
      { p: T.HALO_T, tint: true, n: 1, life: 0.35, size: 5 },
      { p: T.SPARK_T, tint: true, n: 12, cone: [0, 100], speed: [4, 14], life: [0.2, 0.6], size: 0.045 },
      { p: T.ARC_T, tint: true, n: 3, shape: 'sphere', rad: [0.2, 0.7], life: [0.08, 0.2], size: [0.8, 1.5] },
      { p: T.GROUND_GLOW_T, tint: true, n: 1, life: 0.3, size: 5, onGround: true, alpha: 0.6 },
    ],
  },
  _bolt_src: {
    color: COL.electric,
    emitters: [
      { p: T.FLARE_T, tint: true, n: 1, life: 0.14, size: 2.4 },
      { p: T.FLASH_T, tint: true, n: 1, life: 0.16, size: 1.5 },
    ],
  },
};
