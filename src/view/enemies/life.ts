/** Life-cycle transitions: status flags → FX channels, hits → flinches, death → tumbling, dissolving corpses. */
import type { DamageType } from '../../core/types';
import { ENEMIES } from '../../data';
import { packTint } from '../../materials';
import { clamp, clamp01, damp, smoothstep } from '../../core/util';
import { SIZE_WEIGHT } from './tuning';
import { LIFE, type Unit } from './unit';

const TAU = Math.PI * 2;
/** Tint slots in packTint order; −1 = none. */
const NONE = -1;

/** Per-frame FX channels of a live unit. */
export function updateStatus(u: Unit, dt: number, realDt: number): void {
  const e = u.sim;
  u.flash *= Math.exp(-11 * realDt);
  if (u.flash < 0.004) u.flash = 0;
  u.shieldHit *= Math.exp(-3.2 * dt);
  if (!e) return;

  // spawn: materialise out of the rift
  let appear = 1;
  if (u.spawnT < u.spawnDur) {
    u.spawnT = Math.min(u.spawnDur, u.spawnT + dt);
    appear = u.spawnT / u.spawnDur;
  }
  const back = appear - 1;
  const pop = appear >= 1 ? 1 : 1 + 2.2 * back * back * back + 1.2 * back * back; // ease out, small overshoot
  u.scale = u.baseScale * (0.15 + 0.85 * Math.max(0, pop));

  // cloak: fully hidden units are not drawn at all; revealed ones stay glassy
  const want = !e.visible ? 1 : e.cloaked && !e.revealed ? 1 : e.revealed ? 0.4 : 0;
  u.cloak = damp(u.cloak, want, want > u.cloak ? 4 : 7, dt);
  if (want === 0 && u.cloak < 0.01) u.cloak = 0;
  u.hidden = want === 1 && u.cloak > 0.965;

  // one tint slot: the most important status wins; fade out before switching
  let slot = NONE, amount = 0;
  if (e.shock > 0) { slot = 3; amount = 0.85; }
  else if (e.burn > 0) { slot = 2; amount = 0.55 + 0.2 * Math.sin(u.clock * 17 + u.seed * 40); }
  else if (e.slow > 0.02) { slot = 1; amount = 0.5 + e.slow * 0.7; }
  else if (e.marked > 0) { slot = 4; amount = 0.38 + 0.14 * Math.sin(u.clock * 5); }
  else if (e.enraged || e.hasted) { slot = 5; amount = 0.32; }
  else if (e.elite) { slot = 0; amount = 0.34; }
  const cur = Math.floor(u.tint);
  if (slot === cur || u.tintAmount < 0.06) {
    u.tintAmount = damp(u.tintAmount, slot === NONE ? 0 : amount, 9, dt);
    if (slot !== NONE) u.tint = packTint(slot, u.tintAmount);
    else u.tint = u.tintAmount < 0.01 ? 0 : packTint(cur, u.tintAmount);
  } else {
    u.tintAmount = damp(u.tintAmount, 0, 16, dt);
    u.tint = packTint(cur, u.tintAmount);
  }

  // crystals breathe with a per-unit phase; organs flare when hit, spawning or frenzied
  const T = u.tune;
  const p = Math.sin(TAU * (u.clock * T.pulse + u.seed));
  let glow = 1 + T.pulseDepth * p;
  if (e.shock > 0) glow *= 0.35 + 0.9 * Math.abs(Math.sin(u.clock * 190 + u.lifeT * 50));
  if (e.enraged || e.hasted) glow *= 1.35;
  glow += (1 - appear) * 2.2 + u.flash * 0.8 + Math.min(1.5, u.shieldHit * 0.5);
  u.glow = glow * (0.45 + 0.55 * clamp01(0.3 + e.hp / (e.maxHp || 1)));
  const angry = e.enraged || e.hasted;
  u.eyeGlow = damp(u.eyeGlow, angry ? 2.6 : 1, 6, dt);
  u.eyeTint = angry ? packTint(5, 0.95) : u.tint;

  // bar easing
  const hp = clamp01(e.hp / (e.maxHp || 1));
  u.hpLag = u.hpLag > hp ? Math.max(hp, u.hpLag - dt * Math.max(0.15, (u.hpLag - hp) * 2.2)) : hp;
  const damaged = hp < 0.999 || (e.maxShield > 0 && e.shield < e.maxShield - 0.5);
  const show = damaged && !u.hidden && !e.burrowed && u.cloak < 0.8;
  u.barAlpha = damp(u.barAlpha, show ? 1 : 0, show ? 14 : 5, realDt);
}

/** Aggregated damage: flash, shove the springs away from the blow. */
export function hitUnit(u: Unit, hull: number, shield: number): void {
  const e = u.sim;
  if (!e) return;
  const k = clamp(hull / (e.maxHp || 1), 0, 1);
  if (hull > 0) {
    // sustained fire arrives every 0.2 s: keep the flash readable, not a strobe
    u.flash = Math.max(u.flash, clamp(0.1 + k * 2.4, 0, 0.75));
    const kick = clamp(0.25 + k * 9, 0, 2.4) / Math.max(0.7, u.radius);
    const s = Math.sin(u.clock * 77 + hull * 13);
    u.leanVX -= kick * (0.6 + 0.4 * s);
    u.leanVZ += kick * s;
  }
  if (shield > 0) u.shieldHit = Math.min(1.6, u.shieldHit + 0.35 + (1.2 * shield) / (e.maxShield || shield));
}

export function beginDeath(u: Unit, type: DamageType, groundY: number): void {
  const w = SIZE_WEIGHT[ENEMIES[u.kind].size];
  u.life = LIFE.DYING;
  u.lifeT = 0;
  u.deathDur = u.tune.death;
  u.sim = null;
  u.flash = 0.8;
  const blast = type === 'explosive' ? 1.5 : type === 'seismic' ? 1.25 : type === 'kinetic' ? 1 : 0.65;
  const r = Math.sin(u.seed * 1000), q = Math.sin(u.seed * 1734.3 + 1);
  const air = u.y - groundY > 1.5;
  const light = 1 / (0.5 + w);
  u.dvx = u.vx * 0.55 + r * 1.6 * blast * light;
  u.dvz = u.vz * 0.55 + q * 1.6 * blast * light;
  u.dvy = air ? 1.2 * light : (2.2 + 2.4 * blast) * light;
  u.tumbleVX = (air ? 1.6 : 0.9) * q * blast * light * 1.7;
  u.tumbleVZ = (r > 0 ? 1 : -1) * (2.2 + 2 * Math.abs(q)) * blast * light;
  u.dropY = 0;
  u.landed = false;
}

/** Advance a corpse; returns true when it is gone. `groundY` = deck height under it. */
export function updateCorpse(u: Unit, dt: number, realDt: number, groundY: number): boolean {
  u.lifeT += dt;
  const k = u.lifeT / u.deathDur;
  if (k >= 1) return true;
  const size = ENEMIES[u.kind].size;
  const heavy = size === 'large' || size === 'huge' || size === 'boss';
  const g = size === 'boss' ? 9 : heavy ? 12 : 15;
  u.x += u.dvx * dt;
  u.z += u.dvz * dt;
  u.dvy -= g * dt;
  u.dropY += (u.dvy * dt) / u.scale;
  // lowest point the body's centre may sink to: resting on its shell
  const body = u.rig.nodes[u.rig.body];
  const rest = Math.max(0.12, Math.min(u.rig.height, u.rig.width) * (u.worm ? 0.42 : 0.24));
  const floor = (groundY - u.y) / u.scale + rest - (body?.py ?? 0);
  if (u.dropY < floor) {
    u.dropY = floor;
    if (!u.landed) { u.landed = true; u.dvy = Math.min(3, -u.dvy * 0.28); } else u.dvy = 0;
    const f = Math.exp(-7 * dt);
    u.dvx *= f; u.dvz *= f; u.tumbleVX *= f; u.tumbleVZ *= f;
  }
  u.tumbleX = clamp(u.tumbleX + u.tumbleVX * dt, -1.4, 1.4);
  u.tumbleZ += u.tumbleVZ * dt;
  const maxRoll = heavy ? 0.42 : 2.7;
  u.tumbleZ = clamp(u.tumbleZ, -maxRoll, maxRoll);
  u.flash *= Math.exp(-9 * realDt);
  const air = floor < -1.5;
  // the library's erosion noise is centred: almost everything happens between 0.2 and 0.6
  const from = air ? 0.5 : 0.28;
  u.dissolve = k < from ? 0 : 0.17 + 0.46 * ((k - from) / (1 - from));
  // organs gutter out
  u.glow = Math.max(0, (1 - k * 1.5) * (1.2 + 0.8 * Math.sin(u.lifeT * 34 + u.seed * 9))) + u.dissolve * 0.5;
  u.eyeGlow = Math.max(0, 1 - k * 4);
  u.tintAmount *= Math.exp(-3 * dt);
  u.tint = Math.floor(u.tint) + Math.min(0.99, u.tintAmount);
  u.eyeTint = 0;
  u.cloak = damp(u.cloak, 0, 9, dt);
  u.barAlpha = 0;
  return false;
}

export function beginExit(u: Unit): void {
  u.life = LIFE.EXITING;
  u.lifeT = 0;
  u.deathDur = u.boss ? 1.6 : 0.7;
}

/** Slip into the rift: keep walking, turn glassy, shrink a little. Returns true when gone. */
export function updateExit(u: Unit, dt: number): boolean {
  u.lifeT += dt;
  const k = u.lifeT / u.deathDur;
  if (k >= 1) return true;
  const sp = Math.max(u.speed, 1.5);
  u.x += Math.sin(u.yaw) * sp * dt;
  u.z += Math.cos(u.yaw) * sp * dt;
  u.cloak = Math.max(u.cloak, smoothstep(0, 1, k));
  u.scale = u.baseScale * (1 - 0.55 * k * k);
  u.glow = 1 + k * 2.5;
  u.barAlpha = 0;
  u.sim = null;
  return false;
}
