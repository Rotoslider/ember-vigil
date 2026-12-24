/** Towers: build/upgrade/sell commands, per-tick state, targeting, aiming and the attack behaviours. */
import { CELL, LEVEL_H, SIM_DT } from '../core/types';
import type { TargetingMode, TowerKind } from '../core/types';
import {
  ABILITIES, COMBAT_RULES, ENEMIES, STRATAGEMS, TOWERS, effectiveTowerCost, sellValue, towerCanTarget, towerDps, towerParam,
} from '../data';
import { addFlux, burnEnemy, damageEnemy, stunEnemy, towerDamageMult } from './combat';
import type { Ctx } from './ctx';
import { angleDelta, emit, hyp2, hyp3, turnToward } from './ctx';
import { removeDronesOf } from './drones';
import { aimY, spawnProjectile } from './projectiles';
import { RULES } from './rules';
import type { BuildCheck, BuildRefusal, EnemyState, TowerInfo, TowerNumbers, TowerPreview, TowerState } from './types';

// local aliases: imported bindings are noticeably slower than locals in hot loops under some loaders
const TDEFS = TOWERS;
const DT = SIM_DT;
const EDEFS = ENEMIES;

export const TARGETING_MODES: TargetingMode[] = ['first', 'last', 'strong', 'weak', 'carrier', 'near'];

const OC_RATE = ABILITIES.overclock.params.fireRateMult;
const OC_CLEANSE = ABILITIES.overclock.params.cleanse > 0;
const FOG_RANGE = STRATAGEMS.spore_fog.params.rangeMult;
const TWO_PI = Math.PI * 2;

const stats = (t: TowerState) => TDEFS[t.kind].levels[t.level];

/** Fire-rate multiplier right now (effects × Overclock). Continuous attacks multiply damage by it. */
function rateOf(ctx: Ctx, t: TowerState): number {
  return ctx.fx.towerFireRateMult * (t.overclocked ? OC_RATE : 1);
}

function baseRange(ctx: Ctx, t: TowerState): number {
  return stats(t).range * ctx.fx.towerRangeMult * (1 + t.rangeBuff) * (t.fogged ? FOG_RANGE : 1);
}

// ───────────────────────────────────────────────────────────── commands
export function towerCost(ctx: Ctx, kind: TowerKind, level: number, upgrading = false): number {
  return effectiveTowerCost(kind, level, ctx.fx, ctx.state.towers.length - (upgrading ? 1 : 0));
}

export function canBuild(ctx: Ctx, kind: TowerKind, cx: number, cz: number): BuildCheck {
  const s = ctx.state;
  const g = ctx.grid;
  const cost = TDEFS[kind] ? towerCost(ctx, kind, 0) : 0;
  const no = (reason: BuildRefusal): BuildCheck => ({ ok: false, reason, cost });
  if (s.outcome !== 'playing') return no('game over');
  if (!TDEFS[kind] || !ctx.opts.allowedTowers.includes(kind)) return no('tower locked');
  if (!Number.isInteger(cx) || !Number.isInteger(cz) || !g.inside(cx, cz)) return no('out of bounds');
  const cell = cz * g.w + cx;
  if (!g.buildable[cell]) return no('not buildable');
  if (g.towerAt[cell]) return no('occupied');
  if (s.towerLimit > 0 && s.towers.length >= s.towerLimit) return no('tower limit reached');
  if (g.walk[cell]) {
    const enemies = s.enemies;
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (e.dead || e.flying) continue;
      if (g.cellAt(e.x, e.z) === cell) return no('enemy in cell');
    }
    const f = g.testBlock(cell);
    if (!f) return no('would block the path');
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (e.dead || e.flying || e.burrowed) continue;
      const c = g.cellAt(e.x, e.z);
      if (c >= 0 && g.toHearth.dist[c] < Infinity && !(f.dist[c] < Infinity)) return no('would trap enemies');
    }
  }
  if (cost > s.flux) return no('insufficient flux');
  return { ok: true, cost };
}

export function build(ctx: Ctx, kind: TowerKind, cx: number, cz: number): number | null {
  const chk = canBuild(ctx, kind, cx, cz);
  if (!chk.ok) return null;
  const g = ctx.grid;
  const s = ctx.state;
  const cell = cz * g.w + cx;
  const lv = TDEFS[kind].levels[0];
  const buildTotal = Math.max(DT, lv.buildTime * ctx.fx.buildTimeMult);
  const t: TowerState = {
    id: ctx.priv.nextTowerId++, kind, level: 0, cx, cz,
    x: (cx + 0.5) * CELL, y: g.level[cell] * LEVEL_H, z: (cz + 0.5) * CELL,
    yaw: Math.atan2(g.hearthX - (cx + 0.5) * CELL, g.hearthZ - (cz + 0.5) * CELL) + Math.PI, pitch: 0,
    state: 'building', progress: 0, charge: 0, targetId: 0, kills: 0, damage: 0,
    targeting: kind === 'dronebay' ? 'carrier' : 'first',
    range: lv.range * ctx.fx.towerRangeMult, firing: false, overclocked: false, fogged: false,
    cooldown: 0, buildLeft: buildTotal, buildTotal, jamLeft: 0, jamTotal: 0, spent: chk.cost, muzzle: 0,
    rampT: 0, lockT: 0, retarget: 0, rangeBuff: 0, aimed: false, lastTarget: 0,
  };
  t.yaw = angleDelta(0, t.yaw);
  s.towers.push(t);
  ctx.towerById.set(t.id, t);
  g.towerAt[cell] = t.id;
  if (g.walk[cell]) {
    g.blocked[cell] = 1;
    g.recompute();
    s.pathVersion++;
  }
  ctx.towersDirty = true;
  s.stats.towersBuilt++;
  s.stats.byTower[kind].built++;
  addFlux(ctx, -chk.cost, 'build', t.x, t.y, t.z);
  emit(ctx, { type: 'towerBuilt', id: t.id, kind, cx, cz, x: t.x, y: t.y, z: t.z, cost: chk.cost, buildTime: buildTotal });
  return t.id;
}

export function canUpgrade(ctx: Ctx, t: TowerState): boolean {
  return ctx.state.outcome === 'playing' && t.level < 2 && (t.state === 'active' || t.state === 'jammed') &&
    towerCost(ctx, t.kind, t.level + 1, true) <= ctx.state.flux;
}

export function upgrade(ctx: Ctx, towerId: number): boolean {
  const t = ctx.towerById.get(towerId);
  if (!t || !canUpgrade(ctx, t)) return false;
  const cost = towerCost(ctx, t.kind, t.level + 1, true);
  const total = Math.max(DT, TDEFS[t.kind].levels[t.level + 1].buildTime * ctx.fx.buildTimeMult);
  stopFiring(ctx, t);
  t.state = 'upgrading';
  t.buildLeft = total;
  t.buildTotal = total;
  t.progress = 0;
  t.spent += cost;
  addFlux(ctx, -cost, 'upgrade', t.x, t.y, t.z);
  emit(ctx, { type: 'towerUpgraded', id: t.id, kind: t.kind, level: t.level + 1, cost, buildTime: total });
  return true;
}

export function sell(ctx: Ctx, towerId: number): boolean {
  const t = ctx.towerById.get(towerId);
  const s = ctx.state;
  if (!t || s.outcome !== 'playing' || ctx.fx.noSell) return false;
  const g = ctx.grid;
  stopFiring(ctx, t);
  removeDronesOf(ctx, t.id);
  const refund = sellValue(t.spent, ctx.fx);
  const i = s.towers.indexOf(t);
  if (i >= 0) s.towers.splice(i, 1);
  ctx.towerById.delete(t.id);
  const cell = t.cz * g.w + t.cx;
  g.towerAt[cell] = 0;
  if (g.blocked[cell]) {
    g.blocked[cell] = 0;
    g.recompute();
    s.pathVersion++;
  }
  ctx.towersDirty = true;
  s.stats.towersSold++;
  addFlux(ctx, refund, 'sell', t.x, t.y, t.z);
  emit(ctx, { type: 'towerSold', id: t.id, kind: t.kind, cx: t.cx, cz: t.cz, x: t.x, y: t.y, z: t.z, refund });
  return true;
}

/** What a mark really does in this mission: tech and mutators applied. */
function markNumbers(ctx: Ctx, kind: TowerKind, level: number, rangeBuff = 0): TowerNumbers {
  const lv = TDEFS[kind].levels[level];
  const mult = towerDamageMult(ctx, kind);
  const rate = ctx.fx.towerFireRateMult;
  return {
    range: lv.range * ctx.fx.towerRangeMult * (1 + rangeBuff),
    hitDamage: lv.damage * mult * (lv.fireInterval > 0 ? 1 : rate), // continuous attacks: damage per second
    fireInterval: lv.fireInterval / rate,
    dps: towerDps(kind, level) * mult * rate,
    damageMult: mult,
  };
}

/** The numbers a new tower of this kind would have (Mk I), for build cards. */
export function towerPreview(ctx: Ctx, kind: TowerKind): TowerPreview {
  return { kind, level: 0, minRange: TDEFS[kind].levels[0].minRange ?? 0, ...markNumbers(ctx, kind, 0), next: null };
}

export function towerInfo(ctx: Ctx, towerId: number): TowerInfo | null {
  const t = ctx.towerById.get(towerId);
  if (!t) return null;
  const def = TDEFS[t.kind];
  const at = (level: number): TowerNumbers => markNumbers(ctx, t.kind, level, t.rangeBuff);
  const cur = at(t.level);
  const upgradable = t.level < 2 && t.state !== 'upgrading';
  return {
    id: t.id, kind: t.kind, name: def.name, level: t.level, state: t.state, progress: t.progress,
    targeting: t.targeting, targetingModes: TARGETING_MODES.slice(), kills: t.kills, damage: t.damage,
    range: cur.range, minRange: def.levels[t.level].minRange ?? 0, hitDamage: cur.hitDamage,
    fireInterval: cur.fireInterval, dps: cur.dps, damageMult: cur.damageMult,
    next: t.level < 2 ? at(t.level + 1) : null,
    upgradeCost: upgradable ? towerCost(ctx, t.kind, t.level + 1, true) : null,
    canUpgrade: canUpgrade(ctx, t),
    sellValue: sellValue(t.spent, ctx.fx),
    canSell: !ctx.fx.noSell && ctx.state.outcome === 'playing',
    spent: t.spent,
  };
}

// ───────────────────────────────────────────────────────────── targeting / aiming
/** Per-kind/level targeting capability [ground, air], cached (towerCanTarget is too slow for inner loops). */
const CAN: Partial<Record<TowerKind, boolean[]>> = {};
function canHit(t: TowerState, flying: boolean): boolean {
  let c = CAN[t.kind];
  if (!c) {
    c = [];
    for (let l = 0; l < 3; l++) c.push(towerCanTarget(t.kind, l, false), towerCanTarget(t.kind, l, true));
    CAN[t.kind] = c;
  }
  return c[t.level * 2 + (flying ? 1 : 0)];
}

function valid(t: TowerState, e: EnemyState, range2: number, min2: number): boolean {
  if (e.dead || e.cloaked || e.burrowed || !canHit(t, e.flying)) return false;
  const dx = e.x - t.x;
  const dz = e.z - t.z;
  const d2 = dx * dx + dz * dz;
  return d2 <= range2 && d2 >= min2;
}

function score(mode: TargetingMode, t: TowerState, e: EnemyState): number {
  switch (mode) {
    case 'first': return e.goalDist;
    case 'last': return -e.goalDist;
    case 'strong': return -(e.hp + e.shield);
    case 'weak': return e.hp + e.shield;
    case 'carrier': return (e.carrying > 0 ? -1e6 : 0) + e.goalDist;
    default: {
      const dx = e.x - t.x;
      const dz = e.z - t.z;
      return dx * dx + dz * dz;
    }
  }
}

const excl: number[] = [];

function pick(ctx: Ctx, t: TowerState, range: number, minRange: number, exclude: number[] | null): EnemyState | null {
  const enemies = ctx.state.enemies;
  const r2 = range * range;
  const m2 = minRange * minRange;
  let best: EnemyState | null = null;
  let bs = Infinity;
  const ground = canHit(t, false);
  const air = canHit(t, true);
  const tx = t.x;
  const tz = t.z;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (e.dead || e.cloaked || e.burrowed || !(e.flying ? air : ground)) continue;
    const dx = e.x - tx;
    const dz = e.z - tz;
    const d2 = dx * dx + dz * dz;
    if (d2 > r2 || d2 < m2) continue;
    if (exclude !== null && exclude.includes(e.id)) continue;
    const sc = score(t.targeting, t, e);
    if (sc < bs) {
      bs = sc;
      best = e;
    }
  }
  return best;
}

/** Keep or re-evaluate the tower's target. Re-evaluation is staggered (RULES.retargetTicks). */
function acquire(ctx: Ctx, t: TowerState, minRange: number, sticky: boolean): EnemyState | null {
  let cur = t.targetId ? ctx.enemyById.get(t.targetId) : undefined;
  if (cur && !valid(t, cur, t.range * t.range, minRange * minRange)) cur = undefined;
  const due = (ctx.state.tick + t.id) % RULES.retargetTicks === 0;
  if (cur && (sticky || !due)) return cur;
  if (!due) {
    t.targetId = 0;
    return null;
  }
  const e = pick(ctx, t, t.range, minRange, null);
  t.targetId = e ? e.id : 0;
  return e;
}

function aimAt(t: TowerState, x: number, y: number, z: number, fixedPitch?: number): boolean {
  const dx = x - t.x;
  const dz = z - t.z;
  const yaw = Math.atan2(dx, dz);
  const turn = TDEFS[t.kind].turnRate;
  if (turn <= 0) return true;
  const rawPitch = fixedPitch ?? Math.atan2(y - (t.y + RULES.muzzleHeight), Math.sqrt(dx * dx + dz * dz));
  const pitch = rawPitch > RULES.maxPitch ? RULES.maxPitch : rawPitch < -0.6 ? -0.6 : rawPitch;
  const step = turn * DT;
  let ny = turnToward(t.yaw, yaw, step);
  if (ny > Math.PI) ny -= TWO_PI;
  else if (ny < -Math.PI) ny += TWO_PI;
  t.yaw = ny;
  t.pitch = turnToward(t.pitch, pitch, step);
  const d = angleDelta(t.yaw, yaw);
  return d <= RULES.aimTolerance && d >= -RULES.aimTolerance;
}

function stopFiring(ctx: Ctx, t: TowerState): void {
  if (t.firing) {
    t.firing = false;
    emit(ctx, { type: 'beamStop', id: t.id, kind: t.kind });
  }
  t.rampT = 0;
  t.lockT = 0;
  t.lastTarget = 0;
  if (t.kind === 'lance' || t.kind === 'javelin') t.charge = 0;
}

function fireEvent(ctx: Ctx, t: TowerState, tx: number, ty: number, tz: number, targetId: number, hits: number): void {
  emit(ctx, {
    type: 'towerFire', id: t.id, kind: t.kind, level: t.level, muzzle: t.muzzle, x: t.x, y: t.y + RULES.muzzleHeight, z: t.z,
    tx, ty, tz, targetId, hits,
  });
}

// ───────────────────────────────────────────────────────────── attacks
function attackBullet(ctx: Ctx, t: TowerState): void {
  const lv = stats(t);
  const e = acquire(ctx, t, 0, false);
  if (t.cooldown > 0) t.cooldown -= DT;
  if (!e) return;
  if (!aimAt(t, e.x, aimY(e), e.z)) return;
  const interval = lv.fireInterval / rateOf(ctx, t);
  const speed = towerParam(t.kind, t.level, 'projectileSpeed', 150);
  const barrels = towerParam(t.kind, t.level, 'barrels', 2);
  const dmg = lv.damage * towerDamageMult(ctx, t.kind);
  for (let n = 0; n < 3 && t.cooldown <= 0; n++) {
    t.cooldown += interval;
    t.muzzle = (t.muzzle + 1) % barrels;
    const sy = t.y + RULES.muzzleHeight;
    const ty = aimY(e);
    const d = hyp3(e.x - t.x, ty - sy, e.z - t.z) || 1;
    spawnProjectile(ctx, t, {
      kind: 'bullet', sx: t.x, sy, sz: t.z, tx: e.x, ty, tz: e.z,
      vx: ((e.x - t.x) / d) * speed, vy: ((ty - sy) / d) * speed, vz: ((e.z - t.z) / d) * speed,
      targetId: e.id, damage: dmg, splash: 0, speed, flight: d / speed,
    });
    fireEvent(ctx, t, e.x, ty, e.z, e.id, 1);
  }
  if (t.cooldown < 0) t.cooldown = 0;
}

function attackCone(ctx: Ctx, t: TowerState): void {
  const lv = stats(t);
  const e = acquire(ctx, t, 0, false);
  if (!e) {
    if (t.firing) stopFiring(ctx, t);
    return;
  }
  aimAt(t, e.x, aimY(e), e.z);
  const half = (towerParam(t.kind, t.level, 'coneDeg', 50) * Math.PI) / 360;
  const off = angleDelta(t.yaw, Math.atan2(e.x - t.x, e.z - t.z));
  if (off > half || off < -half) {
    if (t.firing) stopFiring(ctx, t);
    return;
  }
  if (!t.firing) {
    t.firing = true;
    emit(ctx, { type: 'beamStart', id: t.id, kind: t.kind, targetId: e.id });
  }
  const mult = towerDamageMult(ctx, t.kind) * rateOf(ctx, t);
  const dmg = lv.damage * mult * DT;
  const burnDps = towerParam(t.kind, t.level, 'burnDps') * towerDamageMult(ctx, t.kind);
  const burnTime = towerParam(t.kind, t.level, 'burnTime');
  const type = TDEFS[t.kind].damageType ?? 'thermal';
  const r2 = t.range * t.range;
  const enemies = ctx.state.enemies;
  for (let i = 0; i < enemies.length; i++) {
    const o = enemies[i];
    if (o.dead || o.flying || o.burrowed) continue;
    const dx = o.x - t.x;
    const dz = o.z - t.z;
    const d2 = dx * dx + dz * dz;
    if (d2 > r2) continue;
    if (d2 > 2.5) {
      const a = angleDelta(t.yaw, Math.atan2(dx, dz));
      if (a > half || a < -half) continue;
    }
    burnEnemy(o, burnDps, burnTime, t.id);
    damageEnemy(ctx, o, dmg, type, t);
  }
}

function attackBeam(ctx: Ctx, t: TowerState): void {
  const lv = stats(t);
  const e = acquire(ctx, t, 0, true);
  if (!e || !aimAt(t, e.x, aimY(e), e.z)) {
    if (t.firing) stopFiring(ctx, t);
    else if (!e) t.charge = 0;
    return;
  }
  if (!t.firing || t.lastTarget !== e.id) {
    if (t.firing) emit(ctx, { type: 'beamStop', id: t.id, kind: t.kind });
    t.firing = true;
    t.rampT = 0;
    t.lastTarget = e.id;
    emit(ctx, { type: 'beamStart', id: t.id, kind: t.kind, targetId: e.id });
  }
  const rampMax = towerParam(t.kind, t.level, 'rampMax', 1);
  const rampTime = towerParam(t.kind, t.level, 'rampTime', 1);
  const k = t.rampT >= rampTime ? 1 : t.rampT / rampTime;
  t.charge = k;
  t.rampT += DT;
  const dmg = lv.damage * (1 + (rampMax - 1) * k) * towerDamageMult(ctx, t.kind) * rateOf(ctx, t) * DT;
  damageEnemy(ctx, e, dmg, TDEFS[t.kind].damageType ?? 'energy', t);
}

function auraStasis(ctx: Ctx, t: TowerState): void {
  const slow = towerParam(t.kind, t.level, 'slowPct');
  const bossSlow = slow * towerParam(t.kind, t.level, 'bossSlowMult', 1);
  const r2 = t.range * t.range;
  const enemies = ctx.state.enemies;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (e.burrowed) continue;
    const dx = e.x - t.x;
    const dz = e.z - t.z;
    if (dx * dx + dz * dz > r2) continue;
    const s = EDEFS[e.kind].size === 'boss' ? bossSlow : slow;
    if (s > e.slow) e.slow = s;
  }
}

function auraBeacon(ctx: Ctx, t: TowerState): void {
  const mark = towerParam(t.kind, t.level, 'markPct');
  const bounty = towerParam(t.kind, t.level, 'bountyPct');
  const r2 = t.range * t.range;
  const enemies = ctx.state.enemies;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (e.burrowed) continue;
    const dx = e.x - t.x;
    const dz = e.z - t.z;
    if (dx * dx + dz * dz > r2) continue;
    if (mark > e.marked) e.marked = mark;
    if (bounty > e.bountyPct) e.bountyPct = bounty;
    e.revealT = COMBAT_RULES.recloakDelay + DT; // above the delay = lit this tick (see 'cloak' in enemies.ts)
  }
}

interface LineHit { e: EnemyState; along: number }
const lineHits: LineHit[] = [];

function attackPierce(ctx: Ctx, t: TowerState): void {
  const lv = stats(t);
  if (t.cooldown > 0) t.cooldown -= DT;
  const e = acquire(ctx, t, 0, false);
  if (!e) return;
  if (!aimAt(t, e.x, aimY(e), e.z) || t.cooldown > 0) return;
  t.cooldown = lv.fireInterval / rateOf(ctx, t);
  const dx = e.x - t.x;
  const dz = e.z - t.z;
  const d = Math.sqrt(dx * dx + dz * dz) || 1;
  const ux = dx / d;
  const uz = dz / d;
  const maxPierce = towerParam(t.kind, t.level, 'pierce', 1);
  const ap = towerParam(t.kind, t.level, 'armorPierce');
  const dmg = lv.damage * towerDamageMult(ctx, t.kind);
  const type = TDEFS[t.kind].damageType ?? 'kinetic';
  const enemies = ctx.state.enemies;
  lineHits.length = 0;
  for (let i = 0; i < enemies.length; i++) {
    const o = enemies[i];
    if (o.dead || o.cloaked || o.burrowed) continue;
    const ox = o.x - t.x;
    const oz = o.z - t.z;
    const along = ox * ux + oz * uz;
    if (along < 0 || along > t.range) continue;
    const perp = ox * uz - oz * ux;
    const w = RULES.railWidth + o.radius;
    if (perp > w || perp < -w) continue;
    lineHits.push({ e: o, along });
  }
  lineHits.sort((a, b) => a.along - b.along || a.e.id - b.e.id);
  // the locked target is always struck, then the nearest others along the line
  let hits = 0;
  let struckTarget = false;
  for (let i = 0; i < lineHits.length && hits < maxPierce; i++) {
    const o = lineHits[i].e;
    if (hits === maxPierce - 1 && !struckTarget && o !== e) continue;
    if (o === e) struckTarget = true;
    damageEnemy(ctx, o, dmg, type, t, ap);
    hits++;
  }
  lineHits.length = 0;
  fireEvent(ctx, t, t.x + ux * t.range, aimY(e), t.z + uz * t.range, e.id, hits);
}

function attackPulse(ctx: Ctx, t: TowerState): void {
  const lv = stats(t);
  if (t.cooldown > 0) {
    t.cooldown -= DT;
    return;
  }
  if ((ctx.state.tick + t.id) % RULES.retargetTicks !== 0) return;
  const enemies = ctx.state.enemies;
  const r2 = t.range * t.range;
  let any = false;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (e.dead || e.flying) continue;
    const dx = e.x - t.x;
    const dz = e.z - t.z;
    if (dx * dx + dz * dz <= r2) {
      any = true;
      break;
    }
  }
  if (!any) return;
  t.cooldown = lv.fireInterval / rateOf(ctx, t);
  const dmg = lv.damage * towerDamageMult(ctx, t.kind);
  const stagger = towerParam(t.kind, t.level, 'stagger');
  const burrowedMult = towerParam(t.kind, t.level, 'burrowedMult', 1);
  const type = TDEFS[t.kind].damageType ?? 'seismic';
  let hits = 0;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (e.dead || e.flying) continue;
    const dx = e.x - t.x;
    const dz = e.z - t.z;
    if (dx * dx + dz * dz > r2) continue;
    stunEnemy(e, stagger);
    damageEnemy(ctx, e, e.burrowed ? dmg * burrowedMult : dmg, type, t);
    hits++;
  }
  emit(ctx, { type: 'pulse', id: t.id, level: t.level, x: t.x, y: t.y, z: t.z, radius: t.range, hits });
}

function attackLob(ctx: Ctx, t: TowerState): void {
  const lv = stats(t);
  if (t.cooldown > 0) t.cooldown -= DT;
  const minRange = lv.minRange ?? 0;
  const e = acquire(ctx, t, minRange, false);
  if (!e) return;
  if (!aimAt(t, e.x, e.y, e.z, 0.95) || t.cooldown > 0) return;
  t.cooldown = lv.fireInterval / rateOf(ctx, t);
  const speed = towerParam(t.kind, t.level, 'shellSpeed', 24);
  // lead the target a little (it follows a winding path, so only partially)
  const d0 = hyp2(e.x - t.x, e.z - t.z);
  const lead = e.shock > 0 ? 0 : (d0 / speed) * 0.7 * e.speedBase * e.speedFactor; // metres (px = x until enemies move)
  let tx = e.x + Math.sin(e.heading) * lead;
  let tz = e.z + Math.cos(e.heading) * lead;
  if (!ctx.grid.passable(ctx.grid.cellAt(tx, tz))) {
    tx = e.x;
    tz = e.z;
  }
  const dist = hyp2(tx - t.x, tz - t.z);
  const ty = ctx.grid.heightAt(tx, tz);
  const sy = t.y + RULES.muzzleHeight;
  const flight = Math.max(0.3, dist / speed);
  spawnProjectile(ctx, t, {
    kind: 'shell', sx: t.x, sy, sz: t.z, tx, ty, tz, vx: 0, vy: 0, vz: 0, targetId: 0,
    damage: lv.damage * towerDamageMult(ctx, t.kind), splash: lv.splash ?? 4, speed, flight,
  });
  fireEvent(ctx, t, tx, ty, tz, e.id, 1);
}

/** Launch cells of the Javelin pod per mark (the `muzzle<n>` nodes of tower_javelin_mk1–3.glb): volleys walk through all of them. */
const JAVELIN_CELLS = [6, 6, 12] as const;

function attackMissile(ctx: Ctx, t: TowerState): void {
  const lv = stats(t);
  if (t.cooldown > 0) t.cooldown -= DT;
  const e = acquire(ctx, t, 0, false);
  const lockTime = towerParam(t.kind, t.level, 'lockTime', 0.3);
  if (!e) {
    t.lockT = 0;
    t.charge = 0;
    return;
  }
  const aimed = aimAt(t, e.x, aimY(e), e.z);
  t.lockT += DT;
  t.charge = t.lockT >= lockTime ? 1 : t.lockT / lockTime;
  if (!aimed || t.cooldown > 0 || t.lockT < lockTime) return;
  t.cooldown = lv.fireInterval / rateOf(ctx, t);
  t.lockT = 0;
  const salvo = towerParam(t.kind, t.level, 'salvo', 1);
  const cells = JAVELIN_CELLS[t.level] ?? JAVELIN_CELLS[0];
  const speed = towerParam(t.kind, t.level, 'missileSpeed', 32);
  const dmg = lv.damage * towerDamageMult(ctx, t.kind);
  excl.length = 0;
  const targets: EnemyState[] = [e];
  excl.push(e.id);
  for (let n = 1; n < salvo; n++) {
    const o = pick(ctx, t, t.range, 0, excl);
    if (!o) break;
    targets.push(o);
    excl.push(o.id);
  }
  const sy = t.y + RULES.muzzleHeight + 0.4;
  for (let n = 0; n < salvo; n++) {
    const tg = targets[n % targets.length];
    t.muzzle = (t.muzzle + 1) % cells;
    // launch up and outward, fanned per missile, then home
    const a = t.yaw + (n - (salvo - 1) / 2) * 0.35;
    const vx = Math.sin(a) * 0.55;
    const vz = Math.cos(a) * 0.55;
    const vy = 0.84;
    const l = Math.sqrt(vx * vx + vy * vy + vz * vz);
    spawnProjectile(ctx, t, {
      kind: 'missile', sx: t.x, sy, sz: t.z, tx: tg.x, ty: aimY(tg), tz: tg.z,
      vx: (vx / l) * speed, vy: (vy / l) * speed, vz: (vz / l) * speed,
      targetId: tg.id, damage: dmg, splash: lv.splash ?? 2.5, speed,
      flight: hyp2(tg.x - t.x, tg.z - t.z) / speed,
    });
    fireEvent(ctx, t, tg.x, aimY(tg), tg.z, tg.id, 1);
  }
}

function attackChain(ctx: Ctx, t: TowerState): void {
  const lv = stats(t);
  const rate = rateOf(ctx, t);
  const maxCharges = towerParam(t.kind, t.level, 'maxCharges', 1);
  if (t.charge < maxCharges) {
    t.charge += (DT / towerParam(t.kind, t.level, 'chargeTime', 1)) * rate;
    if (t.charge > maxCharges) t.charge = maxCharges;
  }
  if (t.cooldown > 0) t.cooldown -= DT;
  const e = acquire(ctx, t, 0, false);
  if (!e || t.cooldown > 0 || t.charge < 1) return;
  t.charge -= 1;
  t.cooldown = lv.fireInterval / rate;
  const chains = towerParam(t.kind, t.level, 'chains');
  const chainRange = towerParam(t.kind, t.level, 'chainRange', 6);
  const falloff = towerParam(t.kind, t.level, 'falloff', 0.75);
  const type = TDEFS[t.kind].damageType ?? 'electric';
  let dmg = lv.damage * towerDamageMult(ctx, t.kind);
  const points = [{ x: t.x, y: t.y + RULES.muzzleHeight + 1.2, z: t.z }];
  const ids: number[] = [];
  const enemies = ctx.state.enemies;
  let cur: EnemyState | null = e;
  stunEnemy(e, towerParam(t.kind, t.level, 'shockTime'));
  const cr2 = chainRange * chainRange;
  for (let n = 0; n <= chains && cur; n++) {
    const hitE: EnemyState = cur;
    points.push({ x: hitE.x, y: aimY(hitE), z: hitE.z });
    ids.push(hitE.id);
    damageEnemy(ctx, hitE, dmg, type, t);
    dmg *= falloff;
    let next: EnemyState | null = null;
    let bd = cr2;
    for (let i = 0; i < enemies.length; i++) {
      const o = enemies[i];
      if (o.dead || o.cloaked || o.burrowed || ids.includes(o.id)) continue;
      const dx = o.x - hitE.x;
      const dz = o.z - hitE.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bd) {
        bd = d2;
        next = o;
      }
    }
    cur = next;
  }
  emit(ctx, { type: 'chainLightning', id: t.id, level: t.level, points, targetIds: ids });
}

// ───────────────────────────────────────────────────────────── per tick
export function updateTowers(ctx: Ctx): void {
  const s = ctx.state;
  const towers = s.towers;
  const zones = s.zones;
  // pass 1: timers and flags
  for (let i = 0; i < towers.length; i++) {
    const t = towers[i];
    t.rangeBuff = 0;
    t.overclocked = false;
    t.fogged = false;
    for (let k = 0; k < zones.length; k++) {
      const z = zones[k];
      if (z.warning > 0 || (z.kind !== 'overclock' && z.kind !== 'fog')) continue;
      const dx = t.x - z.x;
      const dz = t.z - z.z;
      if (dx * dx + dz * dz > z.radius * z.radius) continue;
      if (z.kind === 'overclock') t.overclocked = true;
      else t.fogged = true;
    }
    if (t.state === 'building' || t.state === 'upgrading') {
      t.buildLeft -= DT;
      if (t.jamLeft > 0) t.jamLeft = Math.max(0, t.jamLeft - DT);
      if (t.buildLeft <= 1e-9) {
        if (t.state === 'upgrading') t.level++;
        t.state = 'active';
        t.progress = 1;
        t.buildLeft = 0;
        t.cooldown = 0;
        ctx.towersDirty = true;
        emit(ctx, { type: 'towerReady', id: t.id, kind: t.kind, level: t.level });
      } else t.progress = 1 - t.buildLeft / t.buildTotal;
      continue;
    }
    if (t.overclocked && OC_CLEANSE) t.jamLeft = 0;
    if (t.jamLeft > 0) {
      t.jamLeft -= DT;
      if (t.state !== 'jammed') {
        t.state = 'jammed';
        stopFiring(ctx, t);
        t.targetId = 0;
      }
      t.progress = t.jamLeft > 0 ? t.jamLeft / (t.jamTotal || 1) : 0;
    }
    if (t.jamLeft <= 0 && t.state === 'jammed') {
      t.jamLeft = 0;
      t.state = 'active';
      t.progress = 1;
    }
  }
  // Beacons, before any tower acts, so build order does not decide who profits: marks, bounty and reveal, then the
  // range buff (strongest wins, Beacons do not buff Beacons). The marks are cleared here and not at the start of the
  // tick, so what strikes earlier in it (the Orbital Lance, in updateZones) still finds last tick's.
  const enemies = s.enemies;
  for (let i = 0; i < enemies.length; i++) {
    enemies[i].marked = 0;
    enemies[i].bountyPct = 0;
  }
  for (let i = 0; i < towers.length; i++) {
    const b = towers[i];
    if (b.kind !== 'beacon' || b.state !== 'active') continue;
    b.range = baseRange(ctx, b);
    auraBeacon(ctx, b);
    const pct = towerParam(b.kind, b.level, 'rangeBuffPct');
    const r = towerParam(b.kind, b.level, 'buffRadius');
    for (let k = 0; k < towers.length; k++) {
      const t = towers[k];
      if (t.kind === 'beacon') continue;
      const dx = t.x - b.x;
      const dz = t.z - b.z;
      if (dx * dx + dz * dz <= r * r && pct > t.rangeBuff) t.rangeBuff = pct;
    }
  }
  // pass 2: act
  for (let i = 0; i < towers.length; i++) {
    const t = towers[i];
    t.range = baseRange(ctx, t);
    if (t.state !== 'active') continue;
    switch (TDEFS[t.kind].attack) {
      case 'bullet': attackBullet(ctx, t); break;
      case 'cone': attackCone(ctx, t); break;
      case 'beam': attackBeam(ctx, t); break;
      case 'aura': auraStasis(ctx, t); break;
      case 'pierce': attackPierce(ctx, t); break;
      case 'pulse': attackPulse(ctx, t); break;
      case 'lob': attackLob(ctx, t); break;
      case 'missile': attackMissile(ctx, t); break;
      case 'chain': attackChain(ctx, t); break;
      default: break; // support (Beacon): above; drones: see drones.ts
    }
  }
}
