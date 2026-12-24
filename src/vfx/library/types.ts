/**
 * Shared particle types (the "materials" of the effect library). Tinted types (suffix _T) carry a
 * white luminance ramp that is multiplied by the effect colour; the others have authored colours.
 * Sizes / speeds are set per emitter; curves here are relative.
 */
import type { ParticleTypeDef } from '../particles';

const W = 0xffffff;

// ───────────────────────────────────────────── palette
export const COL = {
  cyan: 0x38e0ff, amber: 0xffa822, gold: 0xffd060, magenta: 0xff2fd0, violet: 0x9a3cff, ichor: 0xc03cff,
  energy: 0xff2a6a, electric: 0x9fdcff, stasis: 0x6a7cff, rail: 0x4a9bff, teal: 0x3cffc8, yellow: 0xffe14a,
  green: 0x5cff9a, jam: 0xff3a8a, heal: 0xff7ae0, shield: 0xb070ff, fire: 0xff8a2a, spore: 0x9cff6a,
} as const;

// ───────────────────────────────────────────── fire
export const FIRE: ParticleTypeDef = {
  sprite: 'flame', layer: 'front',
  ramp: [[0, 0xffd890, 2.6, 0.95], [0.08, 0xffb450, 1.7, 1], [0.3, 0xff8c2a, 1.35, 0.97], [0.52, 0xf06a18, 1.15, 0.9], [0.72, 0x7a3014, 0.6, 0.72], [0.86, 0x2c1a12, 0.5, 0.45], [1, 0x16110f, 0.3, 0]],
  add: [[0, 0.4], [0.12, 0.18], [0.5, 0.14], [0.8, 0.05], [1, 0]],
  size: [[0, 0.4], [0.18, 0.95], [1, 1.55]],
  drag: 2.6, gravity: -2.6, turb: [0.5, 0.11, 0.6], hot: 0.5, detail: 0.95, body: 0.8, soft: 0.8, wind: 0.4,
};
/** Fast streamers thrown out of a blast. */
export const FIRE_FAST: ParticleTypeDef = {
  ...FIRE, ramp: [[0, 0xffe6b0, 4.2, 1], [0.2, 0xffbc54, 3, 1], [0.5, 0xff8a24, 2.1, 0.9], [0.8, 0xb04010, 0.9, 0.55], [1, 0x200c08, 0.3, 0]],
  add: [[0, 0.9], [0.4, 0.55], [1, 0.2]], drag: 4.5, gravity: -1, size: [[0, 0.5], [0.3, 1], [1, 1.25]],
};
/** Burning trail behind flying chunks (dimmer than FIRE_FAST: particles stack densely along the path). */
export const FIRE_TRAIL: ParticleTypeDef = {
  ...FIRE_FAST, ramp: [[0, 0xffe0a0, 3.4, 0.9], [0.2, 0xffb048, 2.2, 0.8], [0.55, 0xff7a1c, 1.2, 0.6], [0.8, 0x8a3410, 0.6, 0.35], [1, 0x200c08, 0.3, 0]],
  hot: 0.4, size: [[0, 0.8], [0.3, 1], [1, 0.9]],
};
/** Persistent small flames (burning ground / units), loops well. */
export const FLAME_LICK: ParticleTypeDef = {
  sprite: 'flame', layer: 'front',
  ramp: [[0, 0xfff0c8, 4, 0.0], [0.1, 0xffd070, 2.6, 0.95], [0.35, 0xff9628, 1.9, 0.9], [0.65, 0xe85c14, 1.2, 0.7], [1, 0x5a2410, 0.4, 0]],
  add: [[0, 0.8], [0.5, 0.6], [1, 0.4]], size: [[0, 0.5], [0.25, 1], [1, 0.9]], facing: 'upright', aspect: 1.75, start: 0.36,
  drag: 1.2, gravity: -5.5, turb: [0.25, 0.25, 1.2], hot: 1.3, detail: 0.9, body: 0.85, soft: 0.5, wind: 0.6,
};
/** Scorch tower plasma jet: blue-white at the nozzle → yellow → orange → red → soot. */
export const FLAME_JET: ParticleTypeDef = {
  sprite: 'flame', layer: 'front',
  ramp: [[0, 0xb8dcff, 4, 0.8], [0.06, 0xffe6b4, 2.8, 0.85], [0.2, 0xffbe58, 1.9, 0.9], [0.42, 0xff8c28, 1.4, 0.9], [0.66, 0xe25a14, 1.1, 0.8], [0.86, 0x40200f, 0.5, 0.5], [1, 0x14100e, 0.3, 0]],
  add: [[0, 0.6], [0.3, 0.25], [0.7, 0.15], [1, 0]],
  size: [[0, 0.22], [0.25, 0.75], [0.6, 1.25], [1, 1.7]],
  drag: 1.9, gravity: -2.2, turb: [0.55, 0.14, 0.9], start: 0.14, hot: 0.5, detail: 0.88, body: 0.75, soft: 0.6, wind: 0.3,
};
export const JET_CORE: ParticleTypeDef = {
  sprite: 'glow', layer: 'front',
  ramp: [[0, 0xd8ecff, 5, 0.8], [0.3, 0xffe6b0, 3.6, 0.6], [0.7, 0xffb040, 2, 0.4], [1, 0xff6010, 1, 0]],
  size: [[0, 0.5], [0.5, 1.3], [1, 1.8]], drag: 1.9, turb: [0.2, 0.2, 1],
};
/** Tinted plasma fire (mortar teal, Chorus violet…). */
export const FIRE_T: ParticleTypeDef = {
  sprite: 'flame', layer: 'front',
  ramp: [[0, W, 3.4, 0.95], [0.15, W, 2.1, 1], [0.45, W, 1.2, 0.9], [0.75, W, 0.8, 0.6], [1, W, 0.2, 0]],
  add: [[0, 0.9], [0.4, 0.6], [1, 0.4]], size: [[0, 0.4], [0.2, 0.95], [1, 1.4]],
  drag: 2.6, gravity: -2, turb: [0.5, 0.12, 0.7], hot: 0.8, start: 0.1, detail: 0.97, soft: 0.6, wind: 0.3,
};

// ───────────────────────────────────────────── smoke / dust
export const SMOKE_DARK: ParticleTypeDef = {
  sprite: 'smoke', layer: 'back', add: 0, lit: 1, soft: 1.4, wind: 1,
  ramp: [[0, 0x2e2722, 1, 0], [0.1, 0x332c27, 1, 0.52], [0.4, 0x4a443f, 1, 0.3], [1, 0x6b6661, 1, 0]],
  size: [[0, 0.45], [0.25, 0.95], [1, 1.9]], drag: 1.7, gravity: -1.5, turb: [1.1, 0.07, 0.22],
};
/** Blast smoke that starts glowing from within then cools. */
export const SMOKE_HOT: ParticleTypeDef = {
  ...SMOKE_DARK,
  ramp: [[0, 0xff7a20, 2.2, 0], [0.06, 0x9a3c12, 1.5, 0.8], [0.2, 0x3a2a22, 1, 0.56], [0.5, 0x4a443f, 1, 0.3], [1, 0x6b6661, 1, 0]],
  add: [[0, 0.7], [0.15, 0.1], [0.3, 0]], lit: 0.9,
};
export const SMOKE_GREY: ParticleTypeDef = {
  sprite: 'smoke', layer: 'back', add: 0, lit: 1, soft: 1.2, wind: 1,
  ramp: [[0, 0x8d8882, 1, 0], [0.12, 0x8d8882, 1, 0.42], [0.5, 0x9a958f, 1, 0.22], [1, 0xaaa59f, 1, 0]],
  size: [[0, 0.45], [0.3, 1], [1, 2.0]], drag: 1.6, gravity: -1.1, turb: [0.9, 0.08, 0.22],
};
export const STEAM: ParticleTypeDef = {
  sprite: 'smoke', layer: 'back', add: 0.12, lit: 1, soft: 1.2, wind: 1,
  ramp: [[0, 0xe8eef2, 1, 0], [0.12, 0xe8eef2, 1, 0.34], [0.5, 0xf2f5f7, 1, 0.2], [1, W, 1, 0]],
  size: [[0, 0.3], [0.3, 1], [1, 2.4]], drag: 1.1, gravity: -1.4, turb: [1.0, 0.09, 0.3],
};
export const WISP: ParticleTypeDef = {
  sprite: 'wisp', layer: 'back', add: 0, lit: 1, soft: 0.8, wind: 1,
  ramp: [[0, 0x6a655f, 1, 0], [0.15, 0x6a655f, 1, 0.5], [1, 0x8a857f, 1, 0]],
  size: [[0, 0.5], [1, 1.9]], drag: 1.3, gravity: -1.2, turb: [0.8, 0.12, 0.3],
};
export const DUST: ParticleTypeDef = {
  sprite: 'smoke', layer: 'back', add: 0, lit: 1, soft: 1.0, wind: 1,
  ramp: [[0, 0x8f7c64, 1, 0], [0.1, 0x8f8272, 1, 0.36], [0.5, 0x9c9080, 1, 0.18], [1, 0xa8977f, 1, 0]],
  size: [[0, 0.4], [0.3, 1], [1, 1.9]], drag: 2.4, gravity: -0.25, turb: [0.5, 0.1, 0.15],
};
/** Tinted lit haze (Chorus violet fog, spore fog…). */
export const HAZE_T: ParticleTypeDef = {
  sprite: 'smoke', layer: 'back', add: 0.25, lit: 0.7, soft: 1.5, wind: 0.6,
  ramp: [[0, W, 0.5, 0], [0.2, W, 0.45, 0.3], [0.7, W, 0.4, 0.2], [1, W, 0.35, 0]],
  size: [[0, 0.5], [0.4, 1], [1, 1.6]], drag: 1.2, gravity: -0.2, turb: [0.9, 0.06, 0.15],
};
export const HEAT: ParticleTypeDef = {
  sprite: 'smoke', layer: 'distort',
  ramp: [[0, 0xffffff, 0.02, 0], [0.2, 0xffffff, 0.02, 0.9], [1, 0xffffff, 0.02, 0]],
  size: [[0, 0.6], [1, 1.8]], drag: 1.5, gravity: -2.5, turb: [0.4, 0.12, 0.5],
};

// ───────────────────────────────────────────── sparks / debris
export const SPARK: ParticleTypeDef = {
  sprite: 'spark', layer: 'front', facing: 'stretch', stretch: 0.045, aspect: 2.2,
  ramp: [[0, 0xfff2c4, 9, 1], [0.2, 0xffbe50, 6, 1], [0.65, 0xff5e12, 3, 0.95], [1, 0x8a1404, 0.8, 0]],
  size: [[0, 1], [1, 0.45]], gravity: 15, bounce: 0.42, friction: 0.55,
};
/** Drifting embers that float and flicker out. */
export const EMBER: ParticleTypeDef = {
  sprite: 'dot', layer: 'front',
  ramp: [[0, 0xffd070, 6, 0], [0.08, 0xffb040, 6, 1], [0.6, 0xff5a10, 3.2, 0.9], [1, 0x7a1404, 0.6, 0]],
  size: [[0, 1], [1, 0.4]], drag: 1.0, gravity: -1.6, turb: [1.1, 0.16, 0.5], wind: 1,
};
export const SPARK_T: ParticleTypeDef = {
  sprite: 'spark', layer: 'front', facing: 'stretch', stretch: 0.04, aspect: 2.2,
  ramp: [[0, W, 9, 1], [0.3, W, 5, 1], [1, W, 1, 0]], hot: 0.6,
  size: [[0, 1], [1, 0.4]], gravity: 12, bounce: 0.4, friction: 0.55,
};
/** Weightless energy motes with drag (tinted). */
export const MOTE_T: ParticleTypeDef = {
  sprite: 'dot', layer: 'front',
  ramp: [[0, W, 6, 0], [0.1, W, 6, 1], [0.6, W, 3, 0.8], [1, W, 0.5, 0]],
  size: [[0, 1], [1, 0.3]], drag: 2.2, turb: [0.6, 0.2, 0.4],
};
export const MOTE_RISE_T: ParticleTypeDef = { ...MOTE_T, drag: 0.6, gravity: -1.2, turb: [0.5, 0.2, 0.4], size: [[0, 0.6], [0.3, 1], [1, 0.2]] };
export const DEBRIS: ParticleTypeDef = {
  sprite: 'chip', layer: 'back', add: 0, lit: 1, detail: 0.9,
  ramp: [[0, 0x4a4540, 1, 1], [0.85, 0x3a3632, 1, 1], [1, 0x3a3632, 1, 0]],
  gravity: 19, bounce: 0.34, friction: 0.5,
};
export const DIRT: ParticleTypeDef = { ...DEBRIS, ramp: [[0, 0x5a4a38, 1, 1], [0.85, 0x4e4032, 1, 1], [1, 0x4e4032, 1, 0]] };
/** Glowing-hot shrapnel. */
export const DEBRIS_HOT: ParticleTypeDef = {
  sprite: 'chip', layer: 'front', detail: 0.6,
  ramp: [[0, 0xffd27a, 6, 1], [0.3, 0xff7a1c, 3.5, 1], [0.7, 0x9a2208, 1.4, 1], [1, 0x2a1410, 0.4, 0]],
  add: [[0, 1], [0.6, 0.6], [1, 0]], gravity: 19, bounce: 0.36, friction: 0.5,
};
/** Chorus crystal shards (tinted, glowing facets). */
export const SHARD_T: ParticleTypeDef = {
  sprite: 'shard', layer: 'front', detail: 0.95, hot: 0.55, add: [[0, 0.6], [1, 0.25]],
  ramp: [[0, W, 3, 1], [0.15, W, 1.7, 1], [0.8, W, 0.95, 1], [1, W, 0.4, 0]],
  gravity: 15, bounce: 0.38, friction: 0.5,
};
/** Chorus ichor droplets (tinted, stretched). */
export const ICHOR_T: ParticleTypeDef = {
  sprite: 'drop', layer: 'front', facing: 'stretch', stretch: 0.03, aspect: 1.6, detail: 0.5, hot: 1.0,
  add: [[0, 0.55], [1, 0.3]],
  ramp: [[0, W, 1.7, 1], [0.7, W, 0.8, 1], [1, W, 0.4, 0]], gravity: 14, bounce: 0.12, friction: 0.2,
};
export const SPLAT_T: ParticleTypeDef = {
  sprite: 'splat', layer: 'back', facing: 'ground', detail: 0.95, hot: 0.5, add: 0.08,
  ramp: [[0, W, 1.2, 0], [0.04, W, 1.0, 0.95], [0.25, W, 0.3, 0.9], [0.7, W, 0.16, 0.85], [1, W, 0.1, 0]],
  size: [[0, 0.3], [0.08, 1], [1, 1.05]],
};
export const LAVA_DROP: ParticleTypeDef = {
  sprite: 'drop', layer: 'front', facing: 'stretch', stretch: 0.02, aspect: 1.4,
  ramp: [[0, 0xfff0b0, 8, 1], [0.3, 0xffa030, 5, 1], [0.8, 0xe04008, 2.2, 1], [1, 0x601004, 0.6, 0]], gravity: 13,
};

// ───────────────────────────────────────────── flashes / glows (tinted)
export const FLASH_T: ParticleTypeDef = {
  sprite: 'glow', layer: 'front', hot: 0, soft: -0.3,
  ramp: [[0, W, 5, 0.9], [0.25, W, 2.4, 0.7], [1, W, 0.5, 0]], size: [[0, 0.5], [0.2, 1], [1, 1.25]],
};
/** Soft halo that fakes bloom on the baseline renderer. */
export const HALO_T: ParticleTypeDef = {
  sprite: 'glow', layer: 'front',
  soft: -0.3,
  ramp: [[0, W, 1.1, 0], [0.12, W, 1.1, 0.45], [1, W, 0.5, 0]], size: [[0, 0.7], [1, 1.2]],
};
export const STAR_T: ParticleTypeDef = {
  sprite: 'star', layer: 'front', hot: 1.2, soft: -0.25,
  ramp: [[0, W, 5, 0.85], [0.35, W, 2.4, 0.7], [1, W, 0.5, 0]], size: [[0, 0.35], [0.12, 1], [1, 0.55]],
};
export const FLARE_T: ParticleTypeDef = {
  sprite: 'flare', layer: 'front', hot: 1.5,
  ramp: [[0, W, 9, 1], [0.4, W, 4, 0.9], [1, W, 0.5, 0]], size: [[0, 0.3], [0.15, 1], [1, 0.4]],
};
export const STREAK_T: ParticleTypeDef = {
  sprite: 'streak', layer: 'front', hot: 1,
  ramp: [[0, W, 9, 1], [0.4, W, 3.5, 0.8], [1, W, 0.5, 0]], size: [[0, 0.4], [0.15, 1], [1, 1.2]],
};
/** Camera-facing expanding ring. */
export const RING_T: ParticleTypeDef = {
  sprite: 'ring', layer: 'front',
  ramp: [[0, W, 3, 0.9], [0.4, W, 1.6, 0.6], [1, W, 0.5, 0]], size: [[0, 0.12], [0.35, 0.72], [1, 1]],
};
/** Ground-hugging expanding ring. */
export const GRING_T: ParticleTypeDef = { ...RING_T, facing: 'ground' };
/** Ground ring that contracts (targeting / implosion). */
export const GRING_IN_T: ParticleTypeDef = {
  sprite: 'ring', layer: 'front', facing: 'ground',
  ramp: [[0, W, 1, 0], [0.3, W, 1.8, 0.8], [0.9, W, 3.2, 1], [1, W, 3.2, 0]], size: [[0, 1], [1, 0.08]],
};
export const SHOCK_T: ParticleTypeDef = {
  sprite: 'shock', layer: 'front', facing: 'ground',
  ramp: [[0, W, 2.6, 0.9], [0.4, W, 1.3, 0.6], [1, W, 0.4, 0]], size: [[0, 0.1], [0.4, 0.75], [1, 1]],
};
/** Additive pool of light on the ground under hot things (fakes local illumination). */
export const GROUND_GLOW_T: ParticleTypeDef = {
  sprite: 'glow', layer: 'back', facing: 'ground', add: 1,
  // the deck is dark (about 0.1): more than this turns the pool into a flat disc of paint and hides what stands in it
  ramp: [[0, W, 0.9, 0], [0.06, W, 0.9, 0.9], [0.4, W, 0.42, 0.6], [1, W, 0.1, 0]], size: [[0, 0.6], [0.2, 1], [1, 1.15]],
};
export const ARC_T: ParticleTypeDef = {
  sprite: 'arc', layer: 'front', hot: 0.5,
  ramp: [[0, W, 3.4, 1], [0.5, W, 2.4, 1], [0.6, W, 0.8, 0.3], [0.75, W, 2.4, 0.9], [1, W, 1, 0]], size: [[0, 0.7], [1, 1.1]],
};
export const HEX_T: ParticleTypeDef = {
  sprite: 'hex', layer: 'front', detail: 0.4, hot: 0.7,
  ramp: [[0, W, 3.4, 0.9], [0.3, W, 1.9, 0.8], [1, W, 0.7, 0]], size: [[0, 0.75], [0.2, 1], [1, 1.12]],
};
/** Tall upright shaft of light. */
export const SHAFT_T: ParticleTypeDef = {
  sprite: 'glow', layer: 'front', facing: 'upright', aspect: 7, hot: 0.8,
  ramp: [[0, W, 6, 0], [0.12, W, 6, 0.9], [0.6, W, 2.5, 0.6], [1, W, 0.5, 0]], size: [[0, 0.7], [0.3, 1], [1, 1.1]],
};
/** Slowly rotating ground swirl (portals). */
export const SWIRL_T: ParticleTypeDef = {
  sprite: 'wisp', layer: 'front', facing: 'ground', add: 0.9,
  ramp: [[0, W, 1.2, 0], [0.25, W, 1.2, 0.42], [0.75, W, 0.9, 0.35], [1, W, 1, 0]], size: [[0, 1.1], [1, 0.55]],
};
/** Small upright streak rising (overclock, upgrade). */
export const RISER_T: ParticleTypeDef = {
  sprite: 'spark', layer: 'front', facing: 'stretch', stretch: 0.12, aspect: 3,
  ramp: [[0, W, 5, 0], [0.15, W, 6, 1], [0.7, W, 3, 0.8], [1, W, 1, 0]], drag: 0.4,
};

// ───────────────────────────────────────────── Chorus secondary hue (fixed violet, not tinted)
const violet = (d: ParticleTypeDef, hex: number, gain: number): ParticleTypeDef => ({ ...d, ramp: d.ramp.map(([t, , i, a]) => [t, hex, i * gain, a] as const) });
export const FIRE_V = violet(FIRE_T, 0x8420ff, 0.75);
export const HAZE_V = violet(HAZE_T, 0x6a2ad8, 1.0);
export const SPLAT_V = violet(SPLAT_T, 0x7a1cb8, 1.0);
export const SHARD_V = violet(SHARD_T, 0x9040ff, 1.2);
/** Tinted upright flame licks (elite aura). */
export const LICK_T: ParticleTypeDef = { ...FIRE_T, facing: 'upright', aspect: 1.9, start: 0.36, gravity: -4, hot: 0.4 };
