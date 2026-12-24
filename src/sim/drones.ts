/**
 * Drone Bay drones: autonomous, leashed to their bay. Priority: tow a loose core home (one drone per
 * core), else hunt core carriers, else engage whatever is closest to its goal inside the leash.
 */
import { SIM_DT } from '../core/types';
import { ABILITIES, TOWERS, towerParam } from '../data';
import { damageEnemy, towerDamageMult } from './combat';
import type { Ctx } from './ctx';
import { emit, turnToward } from './ctx';
import { RULES } from './rules';
import type { CoreState, DroneState, EnemyState, TowerState } from './types';

const OC_RATE = ABILITIES.overclock.params.fireRateMult;

function dockX(t: TowerState, slot: number, n: number): number {
  return t.x + Math.sin((slot / Math.max(1, n)) * Math.PI * 2 + Math.PI / 4) * 1.1;
}
function dockZ(t: TowerState, slot: number, n: number): number {
  return t.z + Math.cos((slot / Math.max(1, n)) * Math.PI * 2 + Math.PI / 4) * 1.1;
}

function releaseCore(ctx: Ctx, d: DroneState): void {
  if (!d.coreId) return;
  const c = ctx.coreById.get(d.coreId);
  if (c && c.droneId === d.id) {
    c.droneId = 0;
    if (c.state === 'towed') {
      c.state = 'returning';
      emit(ctx, { type: 'coreReturning', coreId: c.id, x: c.x, y: c.y, z: c.z });
    }
  }
  d.coreId = 0;
}

export function removeDronesOf(ctx: Ctx, towerId: number): void {
  const list = ctx.state.drones;
  let w = 0;
  for (let i = 0; i < list.length; i++) {
    const d = list[i];
    if (d.towerId === towerId) releaseCore(ctx, d);
    else list[w++] = d;
  }
  list.length = w;
}

/** Create the drones a bay is entitled to at its current mark (idempotent). */
export function syncDrones(ctx: Ctx): void {
  const towers = ctx.state.towers;
  const drones = ctx.state.drones;
  for (let i = 0; i < towers.length; i++) {
    const t = towers[i];
    if (TOWERS[t.kind].attack !== 'drones' || t.state === 'building') continue;
    const want = towerParam(t.kind, t.level, 'drones', 2);
    let have = 0;
    for (let k = 0; k < drones.length; k++) if (drones[k].towerId === t.id) have++;
    for (; have < want; have++) {
      const x = dockX(t, have, want);
      const z = dockZ(t, have, want);
      const y = t.y + 1;
      drones.push({
        id: ctx.priv.nextDroneId++, towerId: t.id, slot: have, x, y, z, px: x, py: y, pz: z,
        heading: t.yaw, state: 'docked', targetId: 0, coreId: 0, firing: false,
      });
    }
  }
}

function findCore(ctx: Ctx, d: DroneState, bay: TowerState): CoreState | null {
  const cores = ctx.state.cores;
  const r2 = bay.range * bay.range;
  let best: CoreState | null = null;
  let bd = Infinity;
  for (let i = 0; i < cores.length; i++) {
    const c = cores[i];
    if ((c.state !== 'dropped' && c.state !== 'returning') || c.droneId !== 0) continue;
    const bx = c.x - bay.x;
    const bz = c.z - bay.z;
    if (bx * bx + bz * bz > r2) continue;
    const dx = c.x - d.x;
    const dz = c.z - d.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bd) {
      bd = d2;
      best = c;
    }
  }
  return best;
}

function huntable(e: EnemyState, bay: TowerState, r2: number): boolean {
  if (e.dead || e.cloaked || e.burrowed) return false;
  const dx = e.x - bay.x;
  const dz = e.z - bay.z;
  return dx * dx + dz * dz <= r2;
}

function findPrey(ctx: Ctx, bay: TowerState): EnemyState | null {
  const enemies = ctx.state.enemies;
  const r2 = bay.range * bay.range;
  let best: EnemyState | null = null;
  let bs = Infinity;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (!huntable(e, bay, r2)) continue;
    const sc = (e.carrying > 0 ? -1e6 : 0) + e.goalDist;
    if (sc < bs) {
      bs = sc;
      best = e;
    }
  }
  return best;
}

/** Move toward a point at `speed`; returns the remaining distance. */
function fly(d: DroneState, x: number, y: number, z: number, speed: number): number {
  const dx = x - d.x;
  const dy = y - d.y;
  const dz = z - d.z;
  const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
  const step = speed * SIM_DT;
  if (dist <= step) {
    d.x = x;
    d.y = y;
    d.z = z;
    return 0;
  }
  const m = step / dist;
  d.x += dx * m;
  d.y += dy * m;
  d.z += dz * m;
  if (dx * dx + dz * dz > 1e-4) d.heading = turnToward(d.heading, Math.atan2(dx, dz), 8 * SIM_DT);
  return dist - step;
}

export function updateDrones(ctx: Ctx): void {
  if (ctx.towersDirty) syncDrones(ctx);
  const drones = ctx.state.drones;
  if (!drones.length) return;
  const g = ctx.grid;
  const tick = ctx.state.tick;
  for (let i = 0; i < drones.length; i++) {
    const d = drones[i];
    const bay = ctx.towerById.get(d.towerId);
    d.px = d.x;
    d.py = d.y;
    d.pz = d.z;
    d.firing = false;
    if (!bay) continue;
    const speed = towerParam(bay.kind, bay.level, 'droneSpeed', 14);
    const count = towerParam(bay.kind, bay.level, 'drones', 2);
    const online = bay.state === 'active';
    const r2 = bay.range * bay.range;
    if (d.slot === 0) {
      bay.targetId = 0;
      bay.firing = false;
    }

    let core: CoreState | null = d.coreId ? ctx.coreById.get(d.coreId) ?? null : null;
    if (core && (core.droneId !== d.id || (core.state !== 'dropped' && core.state !== 'returning' && core.state !== 'towed'))) {
      core = null;
      d.coreId = 0;
    }
    let prey: EnemyState | null = d.targetId ? ctx.enemyById.get(d.targetId) ?? null : null;
    if (prey && !huntable(prey, bay, r2)) prey = null;

    if (!online) {
      releaseCore(ctx, d);
      core = null;
      prey = null;
    } else {
      const due = (tick + d.id) % RULES.retargetTicks === 0;
      if (!core && due) {
        core = findCore(ctx, d, bay);
        if (core) {
          core.droneId = d.id;
          d.coreId = core.id;
          if (d.state === 'docked') emit(ctx, { type: 'droneLaunch', id: d.id, towerId: bay.id, x: d.x, y: d.y, z: d.z, task: 'tow' });
        }
      }
      if (!core && due) {
        const was = prey;
        prey = findPrey(ctx, bay);
        if (prey && !was && d.state === 'docked') {
          emit(ctx, { type: 'droneLaunch', id: d.id, towerId: bay.id, x: d.x, y: d.y, z: d.z, task: 'hunt' });
        }
      }
    }
    d.targetId = core ? 0 : prey ? prey.id : 0;

    if (core) {
      const cy = core.y + 1.3;
      if (core.state === 'towed') {
        d.state = 'towing';
        fly(d, core.x, cy, core.z, speed * 1.5);
      } else {
        d.state = 'hunting';
        const left = fly(d, core.x, cy, core.z, speed);
        if (left < 0.8) {
          core.state = 'towed';
          core.hang = 0;
          core.towMult = towerParam(bay.kind, bay.level, 'towSpeedMult', 2);
          d.state = 'towing';
          emit(ctx, { type: 'coreTowed', coreId: core.id, droneId: d.id, x: core.x, y: core.y, z: core.z });
        }
      }
    } else if (prey) {
      const reach = towerParam(bay.kind, bay.level, 'droneRange', 5);
      const alt = prey.flying ? prey.y + 1.6 : g.heightAt(prey.x, prey.z) + RULES.droneAlt;
      const dx = prey.x - d.x;
      const dz = prey.z - d.z;
      const hd = Math.sqrt(dx * dx + dz * dz);
      if (hd > reach * 0.7) {
        // approach to a per-drone offset so a flight of drones does not stack on one point
        const a = d.id * 2.399963;
        fly(d, prey.x + Math.sin(a) * reach * 0.45, alt, prey.z + Math.cos(a) * reach * 0.45, speed);
      } else {
        d.y += Math.max(-speed * SIM_DT, Math.min(speed * SIM_DT, alt - d.y));
        if (hd > 1e-3) d.heading = turnToward(d.heading, Math.atan2(dx, dz), 8 * SIM_DT);
      }
      if (hd <= reach + prey.radius) {
        d.state = 'attacking';
        d.firing = true;
        bay.firing = true;
        const rate = ctx.fx.towerFireRateMult * (bay.overclocked ? OC_RATE : 1);
        const dps = towerParam(bay.kind, bay.level, 'droneDps', TOWERS[bay.kind].levels[bay.level].damage);
        damageEnemy(ctx, prey, dps * towerDamageMult(ctx, bay.kind) * rate * SIM_DT, TOWERS[bay.kind].damageType ?? 'energy', bay);
      } else d.state = 'hunting';
      if (bay.targetId === 0) bay.targetId = prey.id;
    } else if (d.state !== 'docked') {
      d.state = 'returning';
      const left = fly(d, dockX(bay, d.slot, count), bay.y + 1, dockZ(bay, d.slot, count), speed);
      if (left <= 0) {
        d.state = 'docked';
        d.heading = bay.yaw;
      }
    }
  }
}
