/** Projectiles: Sentry rounds (homing tracers), Mortar shells (ballistic, splash), Javelin missiles (homing, splash). */
import { SIM_DT } from '../core/types';
import { TOWERS, towerCanTarget, towerParam } from '../data';
import { damageEnemy } from './combat';
import type { Ctx } from './ctx';
import { emit, hyp2 } from './ctx';
import { RULES } from './rules';
import type { EnemyState, ProjectileKind, ProjectileState, TowerState } from './types';

/** Point on an enemy that weapons aim at. */
export function aimY(e: EnemyState): number {
  return e.flying ? e.y : e.y + e.radius * 0.6;
}

export interface ProjectileInit {
  kind: ProjectileKind;
  sx: number; sy: number; sz: number;
  tx: number; ty: number; tz: number;
  vx: number; vy: number; vz: number;
  targetId: number;
  damage: number;
  splash: number;
  speed: number;
  flight: number;
}

export function spawnProjectile(ctx: Ctx, t: TowerState, o: ProjectileInit): ProjectileState {
  const p: ProjectileState = {
    id: ctx.priv.nextProjectileId++, kind: o.kind, towerId: t.id, towerKind: t.kind,
    x: o.sx, y: o.sy, z: o.sz, px: o.sx, py: o.sy, pz: o.sz, vx: o.vx, vy: o.vy, vz: o.vz,
    targetId: o.targetId, tx: o.tx, ty: o.ty, tz: o.tz,
    sx: o.sx, sy: o.sy, sz: o.sz, age: 0, flight: o.flight, damage: o.damage, splash: o.splash,
    level: t.level, speed: o.speed, dead: false,
  };
  ctx.state.projectiles.push(p);
  if (o.kind !== 'bullet') {
    emit(ctx, {
      type: 'projectileSpawn', id: p.id, kind: p.kind, towerId: t.id, x: p.x, y: p.y, z: p.z,
      tx: p.tx, ty: p.ty, tz: p.tz, targetId: p.targetId, flight: p.flight,
    });
  }
  return p;
}

function explodeShell(ctx: Ctx, p: ProjectileState): void {
  const tower = ctx.towerById.get(p.towerId) ?? null;
  const type = TOWERS[p.towerKind].damageType ?? 'explosive';
  const falloff = towerParam(p.towerKind, p.level, 'edgeFalloff', 0.5);
  const enemies = ctx.state.enemies;
  let hits = 0;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (e.dead || e.flying || e.burrowed) continue;
    const dx = e.x - p.tx;
    const dz = e.z - p.tz;
    const r = p.splash + e.radius * 0.5;
    const d2 = dx * dx + dz * dz;
    if (d2 > r * r) continue;
    const k = Math.min(1, Math.sqrt(d2) / p.splash);
    damageEnemy(ctx, e, p.damage * (1 - (1 - falloff) * k), type, tower);
    hits++;
  }
  emit(ctx, { type: 'projectileHit', id: p.id, kind: p.kind, towerId: p.towerId, x: p.tx, y: p.ty, z: p.tz, radius: p.splash, targetId: 0, hits });
}

function explodeMissile(ctx: Ctx, p: ProjectileState, direct: EnemyState | null): void {
  const tower = ctx.towerById.get(p.towerId) ?? null;
  const type = TOWERS[p.towerKind].damageType ?? 'explosive';
  const groundMult = towerParam(p.towerKind, p.level, 'groundDamageMult', 0);
  const enemies = ctx.state.enemies;
  let hits = 0;
  const r2 = p.splash * p.splash;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (e.dead || e.burrowed || e.cloaked) continue;
    const mult = e.flying ? 1 : groundMult;
    if (mult <= 0) continue;
    if (e === direct) {
      damageEnemy(ctx, e, p.damage * mult, type, tower);
      hits++;
      continue;
    }
    const dx = e.x - p.x;
    const dy = aimY(e) - p.y;
    const dz = e.z - p.z;
    if (dx * dx + dy * dy + dz * dz > r2) continue;
    damageEnemy(ctx, e, p.damage * mult * RULES.missileSplashMult, type, tower);
    hits++;
  }
  emit(ctx, {
    type: 'projectileHit', id: p.id, kind: p.kind, towerId: p.towerId, x: p.x, y: p.y, z: p.z, radius: p.splash,
    targetId: direct ? direct.id : 0, hits,
  });
}

function retargetMissile(ctx: Ctx, p: ProjectileState): EnemyState | null {
  const enemies = ctx.state.enemies;
  let best: EnemyState | null = null;
  let bd = 14 * 14;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (e.dead || e.burrowed || e.cloaked || !towerCanTarget(p.towerKind, p.level, e.flying)) continue;
    const dx = e.x - p.x;
    const dy = aimY(e) - p.y;
    const dz = e.z - p.z;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 < bd) {
      bd = d2;
      best = e;
    }
  }
  return best;
}

export function updateProjectiles(ctx: Ctx): void {
  const list = ctx.state.projectiles;
  let anyDead = false;
  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    p.px = p.x;
    p.py = p.y;
    p.pz = p.z;
    p.age += SIM_DT;
    if (p.kind === 'shell') {
      const u = p.flight > 0 ? p.age / p.flight : 1;
      if (u >= 1) {
        p.x = p.tx;
        p.y = p.ty;
        p.z = p.tz;
        explodeShell(ctx, p);
        p.dead = true;
      } else {
        const dist = hyp2(p.tx - p.sx, p.tz - p.sz);
        const apex = Math.min(16, Math.max(4, dist * RULES.shellArc));
        const nx = p.sx + (p.tx - p.sx) * u;
        const ny = p.sy + (p.ty - p.sy) * u + apex * 4 * u * (1 - u);
        const nz = p.sz + (p.tz - p.sz) * u;
        p.vx = (nx - p.x) / SIM_DT;
        p.vy = (ny - p.y) / SIM_DT;
        p.vz = (nz - p.z) / SIM_DT;
        p.x = nx;
        p.y = ny;
        p.z = nz;
      }
    } else {
      let e: EnemyState | null = p.targetId ? ctx.enemyById.get(p.targetId) ?? null : null;
      if (e && (e.dead || e.burrowed)) e = null;
      if (!e && p.targetId && p.kind === 'missile') {
        e = retargetMissile(ctx, p);
        p.targetId = e ? e.id : 0;
      } else if (!e) p.targetId = 0;
      if (e) {
        p.tx = e.x;
        p.ty = aimY(e);
        p.tz = e.z;
      }
      const dx = p.tx - p.x;
      const dy = p.ty - p.y;
      const dz = p.tz - p.z;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const step = p.speed * SIM_DT;
      if (p.kind === 'bullet') {
        if (d <= step + (e ? e.radius * 0.5 : 0)) {
          p.x = p.tx;
          p.y = p.ty;
          p.z = p.tz;
          if (e) damageEnemy(ctx, e, p.damage, TOWERS[p.towerKind].damageType ?? 'kinetic', ctx.towerById.get(p.towerId) ?? null);
          p.dead = true;
        } else {
          const m = step / d;
          p.vx = (dx / d) * p.speed;
          p.vy = (dy / d) * p.speed;
          p.vz = (dz / d) * p.speed;
          p.x += dx * m;
          p.y += dy * m;
          p.z += dz * m;
        }
      } else {
        // homing missile: steer the velocity toward the target with a turn rate that grows in flight
        if (d <= step + (e ? e.radius * 0.6 : 0) + 0.4) {
          p.x = p.tx;
          p.y = p.ty;
          p.z = p.tz;
          explodeMissile(ctx, p, e);
          p.dead = true;
        } else if (p.age > RULES.missileLife) {
          p.dead = true;
          emit(ctx, { type: 'projectileHit', id: p.id, kind: p.kind, towerId: p.towerId, x: p.x, y: p.y, z: p.z, radius: 0, targetId: 0, hits: 0 });
        } else {
          let cx = p.vx / p.speed;
          let cy = p.vy / p.speed;
          let cz = p.vz / p.speed;
          const wx = dx / d;
          const wy = dy / d;
          const wz = dz / d;
          const dot = Math.min(1, Math.max(-1, cx * wx + cy * wy + cz * wz));
          const ang = Math.acos(dot);
          const maxStep = (RULES.missileTurn + RULES.missileTurnGrowth * p.age) * SIM_DT;
          if (ang <= maxStep) {
            cx = wx;
            cy = wy;
            cz = wz;
          } else {
            const f = maxStep / ang;
            cx += (wx - cx) * f;
            cy += (wy - cy) * f + (dot < -0.98 ? 0.2 : 0);
            cz += (wz - cz) * f;
            const l = Math.sqrt(cx * cx + cy * cy + cz * cz) || 1;
            cx /= l;
            cy /= l;
            cz /= l;
          }
          p.vx = cx * p.speed;
          p.vy = cy * p.speed;
          p.vz = cz * p.speed;
          p.x += p.vx * SIM_DT;
          p.y += p.vy * SIM_DT;
          p.z += p.vz * SIM_DT;
        }
      }
    }
    if (p.dead) anyDead = true;
  }
  if (anyDead) {
    let w = 0;
    for (let i = 0; i < list.length; i++) if (!list[i].dead) list[w++] = list[i];
    list.length = w;
  }
}
