/** Timed area effects (stratagem zones, Warden ability zones) and the three Warden abilities. */
import { ABILITY_KINDS, SIM_DT } from '../core/types';
import type { AbilityKind } from '../core/types';
import { ABILITIES } from '../data';
import { burnEnemy, damageEnemy, jamTower } from './combat';
import type { Ctx } from './ctx';
import { emit } from './ctx';
import { spawnEnemy } from './enemies';
import type { ZoneKind, ZoneState } from './types';

export interface ZoneInit {
  kind: ZoneKind;
  x: number;
  z: number;
  radius: number;
  warning: number;
  duration: number;
  dirX?: number; dirZ?: number; length?: number; width?: number;
  towerId?: number;
  power?: number;
  count?: number;
}

export function addZone(ctx: Ctx, o: ZoneInit): ZoneState {
  const z: ZoneState = {
    id: ctx.priv.nextZoneId++, kind: o.kind, x: o.x, y: ctx.grid.heightAt(o.x, o.z), z: o.z, radius: o.radius,
    warning: o.warning, timeLeft: o.duration, duration: o.duration,
    dirX: o.dirX ?? 0, dirZ: o.dirZ ?? 0, length: o.length ?? 0, width: o.width ?? 0, towerId: o.towerId ?? 0,
    power: o.power ?? 0, count: o.count ?? 0,
  };
  ctx.state.zones.push(z);
  return z;
}

function inStrip(z: ZoneState, x: number, zz: number, pad: number): boolean {
  const ox = x - z.x;
  const oz = zz - z.z;
  const along = ox * z.dirX + oz * z.dirZ;
  if (along > z.length * 0.5 + pad || along < -z.length * 0.5 - pad) return false;
  const perp = ox * z.dirZ - oz * z.dirX;
  return perp <= z.width * 0.5 + pad && perp >= -z.width * 0.5 - pad;
}

function trigger(ctx: Ctx, z: ZoneState): void {
  const s = ctx.state;
  switch (z.kind) {
    case 'emp': {
      const r2 = z.radius * z.radius;
      for (const t of s.towers) {
        const dx = t.x - z.x;
        const dz = t.z - z.z;
        if (dx * dx + dz * dz <= r2) jamTower(ctx, t, z.duration, 'emp');
      }
      emit(ctx, { type: 'stratagem', kind: 'emp_storm', phase: 'start', x: z.x, y: z.y, z: z.z, radius: z.radius, duration: z.duration });
      break;
    }
    case 'hex': {
      const t = ctx.towerById.get(z.towerId);
      if (t) {
        z.x = t.x;
        z.z = t.z;
        jamTower(ctx, t, z.duration, 'hex');
      }
      emit(ctx, { type: 'stratagem', kind: 'tower_hex', phase: 'start', x: z.x, y: z.y, z: z.z, radius: z.radius, duration: z.duration, towerId: z.towerId });
      break;
    }
    case 'burrow': {
      const wave = ctx.priv.wave;
      for (let i = 0; i < z.count; i++) {
        const a = (i / Math.max(1, z.count)) * Math.PI * 2;
        const e = spawnEnemy(ctx, 'burrower', ctx.grid.entrances[0]?.id ?? '', {
          wave: Math.max(0, s.wave.index), cause: 'stratagem', atX: z.x + Math.sin(a) * 1.2, atZ: z.z + Math.cos(a) * 1.2, surfaced: true,
        });
        emit(ctx, { type: 'burrowEmerge', id: e.id, x: e.x, y: e.y, z: e.z });
        wave.planned++;
        ctx.priv.cur.planned++;
      }
      wave.pendingSpawns = Math.max(0, wave.pendingSpawns - z.count);
      emit(ctx, { type: 'stratagem', kind: 'burrow_strike', phase: 'start', x: z.x, y: z.y, z: z.z, radius: z.radius, duration: z.duration });
      break;
    }
    case 'orbital': {
      const a = ABILITIES.orbital_lance.params;
      const power = ctx.fx.abilityPowerMult;
      const dmg = z.power;
      let hits = 0;
      const enemies = s.enemies;
      for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i];
        if (e.dead || e.burrowed || !inStrip(z, e.x, e.z, e.radius * 0.5)) continue;
        if (!e.flying) burnEnemy(e, a.burnDps * power * ctx.fx.damageMultByType.thermal, a.burnTime * power, 0);
        damageEnemy(ctx, e, dmg, 'energy', null);
        hits++;
      }
      emit(ctx, { type: 'orbitalStrike', x: z.x, y: z.y, z: z.z, dirX: z.dirX, dirZ: z.dirZ, length: z.length, width: z.width, hits });
      break;
    }
    default:
      break;
  }
}

export function updateZones(ctx: Ctx): void {
  const zones = ctx.state.zones;
  let ended = false;
  for (let i = 0; i < zones.length; i++) {
    const z = zones[i];
    if (z.warning > 0) {
      z.warning -= SIM_DT;
      if (z.warning > 1e-9) continue;
      z.warning = 0;
      trigger(ctx, z);
      continue;
    }
    z.timeLeft -= SIM_DT;
    if (z.kind === 'hex') {
      const t = ctx.towerById.get(z.towerId);
      if (!t) z.timeLeft = 0;
    } else if (z.kind === 'orbital') {
      // the strip keeps burning: ground units that walk into it catch fire
      const a = ABILITIES.orbital_lance.params;
      const power = ctx.fx.abilityPowerMult;
      const enemies = ctx.state.enemies;
      for (let k = 0; k < enemies.length; k++) {
        const e = enemies[k];
        if (e.dead || e.flying || e.burrowed || !inStrip(z, e.x, e.z, 0)) continue;
        burnEnemy(e, a.burnDps * power * ctx.fx.damageMultByType.thermal, a.burnTime * power, 0);
      }
    }
    if (z.timeLeft <= 1e-9) {
      z.timeLeft = 0;
      ended = true;
      const kind = z.kind === 'emp' ? 'emp_storm' : z.kind === 'fog' ? 'spore_fog' : z.kind === 'hex' ? 'tower_hex' : null;
      if (kind) emit(ctx, { type: 'stratagem', kind, phase: 'end', x: z.x, y: z.y, z: z.z, radius: z.radius, duration: 0, towerId: z.towerId || undefined });
    }
  }
  if (ended) {
    let w = 0;
    for (let i = 0; i < zones.length; i++) if (zones[i].warning > 0 || zones[i].timeLeft > 0) zones[w++] = zones[i];
    zones.length = w;
  }
}

// ───────────────────────────────────────────────────────────── Warden abilities
export function initAbilities(ctx: Ctx): void {
  ctx.state.abilities = ABILITY_KINDS.map((kind) => {
    const total = ABILITIES[kind].cooldown * ctx.fx.abilityCooldownMult;
    const unlocked = ctx.opts.allowedAbilities.includes(kind);
    return { kind, unlocked, cooldown: 0, cooldownTotal: total, ready: unlocked };
  });
}

export function updateAbilities(ctx: Ctx): void {
  const list = ctx.state.abilities;
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (a.cooldown > 0) {
      a.cooldown -= SIM_DT;
      if (a.cooldown < 1e-9) a.cooldown = 0;
    }
    a.ready = a.unlocked && a.cooldown <= 0;
  }
}

export function useAbility(ctx: Ctx, kind: AbilityKind, x: number, z: number, dirX = 1, dirZ = 0): boolean {
  const s = ctx.state;
  const a = s.abilities.find((v) => v.kind === kind);
  if (!a || !a.unlocked || a.cooldown > 0 || s.outcome !== 'playing') return false;
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  const p = ABILITIES[kind].params;
  const power = ctx.fx.abilityPowerMult;
  let radius = 0;
  let delay = 0;
  let duration = 0;
  let dx = 0;
  let dz = 0;
  if (kind === 'orbital_lance') {
    const len = Math.hypot(dirX, dirZ);
    dx = len > 1e-6 && Number.isFinite(len) ? dirX / len : 1;
    dz = len > 1e-6 && Number.isFinite(len) ? dirZ / len : 0;
    delay = p.delay;
    duration = p.burnTime * power;
    radius = p.length * 0.5;
    const dmg = (p.damage + p.damagePerWave * Math.max(0, s.wave.index)) * power * ctx.fx.damageMultByType.energy;
    addZone(ctx, { kind: 'orbital', x, z, radius, warning: delay, duration, dirX: dx, dirZ: dz, length: p.length, width: p.width, power: dmg });
  } else if (kind === 'overclock') {
    radius = p.radius;
    duration = p.duration * power;
    addZone(ctx, { kind: 'overclock', x, z, radius, warning: 0, duration, power: p.fireRateMult });
  } else {
    let any = false;
    duration = p.duration * power;
    for (const c of s.cores) {
      if (c.state !== 'dropped' && c.state !== 'returning' && c.state !== 'towed') continue;
      any = true;
      c.rush = duration;
      c.rushing = true;
      c.rushMult = p.speedMult;
      c.immune = p.immuneTime * power;
    }
    if (!any) return false;
    x = s.hearth.x;
    z = s.hearth.z;
  }
  a.cooldown = a.cooldownTotal;
  a.ready = false;
  emit(ctx, { type: 'abilityUsed', kind, x, y: ctx.grid.heightAt(x, z), z, dirX: dx, dirZ: dz, radius, delay, duration });
  return true;
}
