/** Enemy spawning, statuses, abilities and movement (ground flow-field steering, air lanes). */
import { CELL, SIM_DT } from '../core/types';
import type { EnemyKind } from '../core/types';
import { COMBAT_RULES, CORE_RULES, ELITE, ENEMIES, waveHpScale } from '../data';
import { damageEnemy, jamTower, resolveEnemyStats } from './combat';
import { grabAtHearth, loseCores } from './cores';
import type { Ctx } from './ctx';
import { emit, hyp2, perfOf, turnToward } from './ctx';
import type { LanePath, Portal } from './grid';
import { RULES } from './rules';
import type { EnemyState } from './types';

// local aliases: imported bindings are noticeably slower than locals in hot loops under some loaders
const DEFS = ENEMIES;
const DT = SIM_DT;
const CS = CELL;

const lp = [0, 0, 0, 0];
/** Own cell first, then the 8 neighbours. */
const SEP_DX = [0, 1, -1, 0, 0, 1, 1, -1, -1];
const SEP_DZ = [0, 0, 0, 1, -1, 1, -1, 1, -1];

export interface SpawnOpts {
  elite?: boolean;
  wave: number;
  cause: 'wave' | 'stratagem' | 'brood' | 'summon';
  /** Spawn at a world point instead of the portal (burrow strike, children). */
  atX?: number;
  atZ?: number;
  /** Burrowers: start surfaced. */
  surfaced?: boolean;
  mode?: 'advance' | 'flee';
  /** Add to the live array at the end of the tick instead of immediately. */
  deferred?: boolean;
}

function findPortal(ctx: Ctx, id: string): Portal {
  const g = ctx.grid;
  for (const p of g.entrances) if (p.id === id) return p;
  const lane = g.lanes.find((l) => l.id === id);
  if (lane && g.entrances.length) {
    let best = g.entrances[0];
    let bd = Infinity;
    for (const p of g.entrances) {
      const d = hyp2(p.x - lane.xs[0], p.z - lane.zs[0]);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  }
  return g.entrances[0];
}

function findLane(ctx: Ctx, id: string): number {
  const lanes = ctx.grid.lanes;
  let i = lanes.findIndex((l) => l.id === id);
  if (i >= 0) return i;
  i = lanes.findIndex((l) => l.id === `air_${id}`);
  if (i >= 0) return i;
  const p = ctx.grid.entrances.find((e) => e.id === id);
  if (p) {
    let best = 0;
    let bd = Infinity;
    lanes.forEach((l, k) => {
      const d = hyp2(p.x - l.xs[0], p.z - l.zs[0]);
      if (d < bd) {
        bd = d;
        best = k;
      }
    });
    return best;
  }
  return 0;
}

function flyAltitude(ctx: Ctx, e: EnemyState, lane: LanePath): number {
  const size = DEFS[e.kind].size;
  const alt = size === 'boss' ? RULES.flyAltBoss : size === 'large' || size === 'huge' ? RULES.flyAltLarge : RULES.flyAltSmall;
  // dip toward the Hearth so the snatch reads from the top-down camera
  const near = 1 - Math.min(1, Math.abs(e.laneS - lane.hearthS) / 12);
  return ctx.grid.hearthY + alt + e.lane * 0.8 - (alt - 3.2) * near * near;
}

export function spawnEnemy(ctx: Ctx, kind: EnemyKind, entranceId: string, o: SpawnOpts): EnemyState {
  const g = ctx.grid;
  const def = DEFS[kind];
  const fx = ctx.fx;
  const elite = !!o.elite && def.size !== 'boss';
  const hpScale = ctx.diff.enemyHp * waveHpScale(o.wave);
  const maxHp = def.hp * hpScale * fx.enemyHpMult * (elite ? ELITE.hpMult : 1);
  const shield = def.shield * hpScale * fx.enemyShieldMult * (elite ? ELITE.shieldMult : 1);
  const lane = ctx.rng.range(-1, 1);
  const speedBase =
    def.speed * ctx.diff.enemySpeed * fx.enemySpeedMult * (elite ? ELITE.speedMult : 1) *
    (1 + ctx.rng.range(-RULES.speedVariance, RULES.speedVariance));
  let abilityT = 0;
  let cloaked = false;
  let burrowed = false;
  for (const a of def.abilities) {
    if (a.type === 'jamPulse' || a.type === 'bombard') abilityT = a.interval * ctx.rng.range(0.4, 1);
    else if (a.type === 'cloak') cloaked = true;
    else if (a.type === 'burrow') burrowed = !o.surfaced;
  }
  const e: EnemyState = {
    id: ctx.priv.nextEnemyId++, kind, x: 0, y: 0, z: 0, px: 0, py: 0, pz: 0, heading: 0,
    hp: maxHp, maxHp, shield, maxShield: shield, speedFactor: 1, slow: 0, burn: 0, shock: 0, marked: 0,
    carrying: 0, cloaked, revealed: false, burrowed, elite, flying: def.flying, mode: o.mode ?? 'advance',
    visible: !ctx.state.fogOfWar, radius: def.radius * (elite ? ELITE.scale : 1), entrance: entranceId, wave: o.wave,
    progress: 0, hasted: false, enraged: ctx.priv.wave.enrageMult > 1, escort: 0, phase: 0,
    lane, speedBase, armor: def.armor + fx.enemyArmorAdd + (elite ? ELITE.armorAdd : 0), hpScale,
    nativeShield: shield, auraShield: 0, auraRegen: 0, auraPrimed: false, shieldDelay: 99, regen: fx.enemyRegenPct * maxHp,
    burnDps: 0, burnTower: 0, stunImmune: 0, haste: 0, hasteMult: 1, grabT: 0, abilityT, revealT: 0,
    laneIdx: -1, laneS: 0, goalDist: 0, cell: -1, stuckT: 0, bountyPct: 0, healRate: 0,
    hitAcc: 0, hitShieldAcc: 0, hitType: 'kinetic', startDist: 1, reachedHearth: false, sepX: 0, sepZ: 0,
    summoned: o.cause === 'brood' || o.cause === 'summon', dead: false,
  };
  if (def.flying) {
    e.laneIdx = findLane(ctx, entranceId);
    const lanePath = g.lanes[e.laneIdx];
    e.entrance = lanePath.id;
    g.lanePoint(lanePath, 0, lp);
    e.x = lp[0] - lp[3] * lane * RULES.flyLaneSpread;
    e.z = lp[1] + lp[2] * lane * RULES.flyLaneSpread;
    e.heading = Math.atan2(lp[2], lp[3]);
    e.y = flyAltitude(ctx, e, lanePath);
    e.startDist = Math.max(1, lanePath.hearthS);
    e.goalDist = lanePath.hearthS;
  } else {
    if (o.atX !== undefined && o.atZ !== undefined) {
      e.x = o.atX;
      e.z = o.atZ;
      let cell = g.cellAt(e.x, e.z);
      if (cell < 0 || !(g.toHearth.dist[cell] < Infinity || (burrowed && g.toHearthStatic.dist[cell] < Infinity))) {
        cell = g.nearestReachable(e.x, e.z, g.toHearth);
        if (cell >= 0) {
          e.x = g.centerX(cell);
          e.z = g.centerZ(cell);
        }
      }
      e.heading = Math.atan2(g.hearthX - e.x, g.hearthZ - e.z);
    } else {
      const p = findPortal(ctx, entranceId);
      e.entrance = p.id;
      e.x = p.x + p.dirX * 1.5 - p.dirZ * lane * 1.2;
      e.z = p.z + p.dirZ * 1.5 + p.dirX * lane * 1.2;
      e.heading = Math.atan2(-p.dirX, -p.dirZ);
    }
    e.cell = g.cellAt(e.x, e.z);
    e.y = g.heightAt(e.x, e.z);
    // the way ahead as this unit will walk it: around the towers, or under them
    const d = e.cell >= 0 ? (burrowed ? g.toHearthStatic : g.toHearth).dist[e.cell] : Infinity;
    e.startDist = d < Infinity ? Math.max(1, d * CS) : 1;
    e.goalDist = e.startDist;
  }
  e.px = e.x;
  e.py = e.y;
  e.pz = e.z;
  const s = ctx.state;
  s.stats.byEnemy[kind].spawned++;
  perfOf(ctx.priv.cur, kind).sent++;
  ctx.priv.wave.spawned++;
  ctx.enemyById.set(e.id, e);
  if (o.deferred) ctx.pending.push(e);
  else s.enemies.push(e);
  emit(ctx, { type: 'enemySpawn', id: e.id, kind, x: e.x, y: e.y, z: e.z, entrance: e.entrance, elite, wave: o.wave, cause: o.cause });
  if (burrowed) emit(ctx, { type: 'burrowDive', id: e.id, x: e.x, y: e.y, z: e.z });
  return e;
}

/** Brood burst / boss summons: `count` units appear around the parent and inherit its errand. */
export function spawnChildren(ctx: Ctx, parent: EnemyState, kind: EnemyKind, count: number, cause: 'brood' | 'summon'): void {
  const g = ctx.grid;
  const wave = ctx.priv.wave;
  for (let i = 0; i < count; i++) {
    if (ctx.state.enemies.length + ctx.pending.length >= RULES.maxEnemies) break;
    const a = (i / count) * Math.PI * 2 + parent.heading;
    const r = Math.min(1.4, parent.radius * 0.6);
    let x = parent.x + Math.sin(a) * r;
    let z = parent.z + Math.cos(a) * r;
    if (!g.passable(g.cellAt(x, z))) {
      x = parent.x;
      z = parent.z;
    }
    wave.planned++;
    ctx.priv.cur.planned++;
    const e = spawnEnemy(ctx, kind, parent.entrance, {
      wave: parent.wave, cause, atX: x, atZ: z, surfaced: true, deferred: true,
      mode: parent.mode === 'flee' ? 'flee' : 'advance',
    });
    e.entrance = parent.entrance;
    e.progress = parent.progress;
    e.startDist = parent.startDist;
    e.heading = a;
  }
}

/** Reset the per-tick aura inputs before towers and abilities write them (Beacon marks: see updateTowers). */
export function beginEnemyTick(ctx: Ctx): void {
  const enemies = ctx.state.enemies;
  // Warder domes and Mender heals are re-evaluated every RULES.auraTicks ticks and held in between
  const auraTick = ctx.state.tick % RULES.auraTicks === 0;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    e.px = e.x;
    e.py = e.y;
    e.pz = e.z;
    e.slow = 0;
    if (auraTick) {
      e.auraShield = 0;
      e.healRate = 0;
    }
  }
}

function enemyAbilities(ctx: Ctx): void {
  const enemies = ctx.state.enemies;
  const auraTick = ctx.state.tick % RULES.auraTicks === 0;
  const towers = ctx.state.towers;
  const shieldMult = ctx.fx.enemyShieldMult;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (e.dead) continue;
    const def = DEFS[e.kind];
    if (e.escort > 0) {
      e.escort -= DT;
      if (e.escort < 0) e.escort = 0;
    }
    if (def.abilities.length === 0 && e.escort <= 0) continue;
    // shield dome: Warder aura, or the bearer of a shield-escort stratagem (which covers itself too)
    let domeR = 0;
    let domeShield = 0;
    let domeRegen: number = RULES.auraShieldRegen;
    let domeSelf = false;
    if (e.escort > 0) {
      domeR = e.auraRegen < 0 ? 0 : ESCORT.radius;
      domeShield = ESCORT.shield * e.hpScale * shieldMult;
      domeRegen = ESCORT.regen;
      domeSelf = true;
    }
    for (let k = 0; k < def.abilities.length; k++) {
      const a = def.abilities[k];
      switch (a.type) {
        case 'shieldAura': {
          const v = a.shield * e.hpScale * shieldMult;
          if (v > domeShield) domeShield = v;
          if (a.radius > domeR) domeR = a.radius;
          break;
        }
        case 'heal': {
          if (e.burrowed || !auraTick) break;
          const r2 = a.radius * a.radius;
          const hps = a.hps * e.hpScale;
          for (let j = 0; j < enemies.length; j++) {
            const o = enemies[j];
            if (o === e || o.dead || o.kind === e.kind) continue;
            const dx = o.x - e.x;
            const dz = o.z - e.z;
            if (dx * dx + dz * dz <= r2 && hps > o.healRate) o.healRate = hps;
          }
          break;
        }
        case 'cloak': {
          let seen = e.carrying > 0 || e.revealT > COMBAT_RULES.recloakDelay; // above the delay: a Beacon lit it this tick
          if (!seen) {
            const r2 = a.revealRange * a.revealRange;
            for (let j = 0; j < towers.length; j++) {
              const t = towers[j];
              const dx = t.x - e.x;
              const dz = t.z - e.z;
              if (dx * dx + dz * dz <= r2) {
                seen = true;
                break;
              }
            }
          }
          if (seen) e.revealT = COMBAT_RULES.recloakDelay;
          else e.revealT -= DT;
          const hidden = e.revealT <= 0;
          if (hidden !== e.cloaked) {
            e.cloaked = hidden;
            emit(ctx, { type: 'cloakReveal', id: e.id, x: e.x, y: e.y, z: e.z, revealed: !hidden });
          }
          e.revealed = !hidden;
          break;
        }
        case 'jamPulse':
        case 'bombard': {
          if (e.burrowed) break;
          e.abilityT -= DT;
          if (e.abilityT > 0) break;
          e.abilityT = a.interval;
          const r2 = a.radius * a.radius;
          const ids: number[] = [];
          for (let j = 0; j < towers.length; j++) {
            const t = towers[j];
            const dx = t.x - e.x;
            const dz = t.z - e.z;
            if (dx * dx + dz * dz > r2) continue;
            if (jamTower(ctx, t, a.duration, a.type === 'bombard' ? 'seraph' : 'hexer')) ids.push(t.id);
          }
          emit(ctx, { type: 'jamPulse', id: e.id, kind: e.kind, x: e.x, y: e.y, z: e.z, radius: a.radius, duration: a.duration, towerIds: ids });
          break;
        }
        case 'burrow': {
          if (!e.burrowed) break;
          const g = ctx.grid;
          const cell = g.cellAt(e.x, e.z);
          const near = cell >= 0 && g.toHearthStatic.dist[cell] <= a.surfaceCells;
          if ((near || e.mode === 'flee') && g.passable(cell) && g.toHearth.dist[cell] < Infinity) {
            e.burrowed = false;
            emit(ctx, { type: 'burrowEmerge', id: e.id, x: e.x, y: e.y, z: e.z });
          }
          break;
        }
        default:
          break;
      }
    }
    if (auraTick && domeR > 0 && domeShield > 0 && !e.burrowed) {
      const r2 = domeR * domeR;
      for (let j = 0; j < enemies.length; j++) {
        const o = enemies[j];
        if (o.dead || (o === e && !domeSelf)) continue;
        const dx = o.x - e.x;
        const dz = o.z - e.z;
        if (dx * dx + dz * dz <= r2 && domeShield > o.auraShield) {
          o.auraShield = domeShield;
          o.auraRegen = domeRegen;
        }
      }
    }
  }
}

/** Shield-escort dome numbers; set by waves.ts from the stratagem table at module wiring. */
export const ESCORT = { radius: 8, shield: 70, regen: 10 };

function tryMove(ctx: Ctx, e: EnemyState, nx: number, nz: number, under: boolean): void {
  const g = ctx.grid;
  const m = e.radius < 2.3 ? e.radius * 0.6 : 1.4;
  const cur = g.cellAt(e.x, e.z);
  const dx = nx - e.x;
  const dz = nz - e.z;
  if (dx !== 0 && g.canStep(cur, g.cellAt(nx + (dx > 0 ? m : -m), e.z), under)) e.x = nx;
  if (dz !== 0 && g.canStep(cur, g.cellAt(e.x, nz + (dz > 0 ? m : -m)), under)) e.z = nz;
}

function exitEnemy(ctx: Ctx, e: EnemyState, exitId: string): void {
  const s = ctx.state;
  const withCore = e.carrying > 0;
  emit(ctx, { type: 'enemyExit', id: e.id, kind: e.kind, x: e.x, y: e.y, z: e.z, exitId, carrying: e.carrying });
  s.stats.escaped++;
  s.stats.byEnemy[e.kind].escaped++;
  if (withCore) {
    s.stats.escapedWithCore++;
    s.stats.byEnemy[e.kind].escapedWithCore++;
    loseCores(ctx, e, exitId);
  }
  resolveEnemyStats(ctx, e, false, withCore);
  e.dead = true;
}

function reachHearth(ctx: Ctx, e: EnemyState): void {
  if (!e.reachedHearth) {
    e.reachedHearth = true;
    e.progress = 1;
    ctx.state.stats.byEnemy[e.kind].reachedHearth++;
    perfOf(ctx.priv.cur, e.kind).reachedHearth++;
  }
  if (DEFS[e.kind].carry > e.carrying && ctx.state.coreCounts.home > 0) {
    e.mode = 'grab';
    e.grabT = CORE_RULES.hearthGrabTime;
  } else {
    e.mode = 'flee';
    e.grabT = 0;
  }
}

function moveFlyer(ctx: Ctx, e: EnemyState, speed: number): void {
  const g = ctx.grid;
  const lane = g.lanes[e.laneIdx];
  if (e.mode === 'grab') {
    e.grabT -= DT;
    if (e.grabT <= 0) {
      grabAtHearth(ctx, e);
      e.mode = 'flee';
    }
  } else {
    e.laneS += speed * DT;
    if (e.mode === 'advance' && e.laneS >= lane.hearthS) {
      e.laneS = lane.hearthS;
      reachHearth(ctx, e);
    }
    if (e.laneS >= lane.length) {
      exitEnemy(ctx, e, lane.id);
      return;
    }
  }
  g.lanePoint(lane, e.laneS, lp);
  e.x = lp[0] - lp[3] * e.lane * RULES.flyLaneSpread;
  e.z = lp[1] + lp[2] * e.lane * RULES.flyLaneSpread;
  e.y = flyAltitude(ctx, e, lane);
  e.heading = turnToward(e.heading, Math.atan2(lp[2], lp[3]), RULES.enemyTurnRate * 0.5 * DT);
  if (e.mode === 'flee') {
    e.goalDist = lane.length - e.laneS;
  } else {
    e.goalDist = lane.hearthS - e.laneS;
    const p = e.laneS / e.startDist;
    if (p > e.progress) e.progress = p > 1 ? 1 : p;
  }
}

function moveGround(ctx: Ctx, e: EnemyState, speed: number): void {
  const g = ctx.grid;
  const under = e.burrowed;
  if (e.mode === 'grab') {
    e.grabT -= DT;
    if (e.grabT <= 0) {
      grabAtHearth(ctx, e);
      e.mode = 'flee';
    }
    return;
  }
  const fleeing = e.mode === 'flee';
  let cell = g.cellAt(e.x, e.z);
  let field = fleeing ? (under ? g.toExitStatic : g.toExit) : under ? g.toHearthStatic : g.toHearth;
  if (cell < 0 || !(field.dist[cell] < Infinity)) {
    // Off the field (should not happen: canBuild refuses trapping). Walk straight to the nearest valid cell.
    const stat = fleeing ? g.toExitStatic : g.toHearthStatic;
    if (cell >= 0 && stat.dist[cell] < Infinity && !(g.blocked[cell] === 0 && !under)) field = stat;
    else {
      const near = g.nearestReachable(e.x, e.z, field);
      if (near < 0) return;
      const tx0 = g.centerX(near);
      const tz0 = g.centerZ(near);
      const d0 = hyp2(tx0 - e.x, tz0 - e.z) || 1;
      const st = Math.min(d0, speed * DT);
      e.x += ((tx0 - e.x) / d0) * st;
      e.z += ((tz0 - e.z) / d0) * st;
      e.y = g.heightAt(e.x, e.z);
      return;
    }
  }
  const nxt = field.next[cell];
  let tx: number;
  let tz: number;
  if (nxt < 0) {
    if (fleeing) {
      tx = g.centerX(cell);
      tz = g.centerZ(cell);
    } else {
      const a = e.id * 2.399963;
      tx = g.hearthX + Math.sin(a) * 0.9;
      tz = g.hearthZ + Math.cos(a) * 0.9;
    }
  } else {
    const cx = g.centerX(cell);
    const cz = g.centerZ(cell);
    const nx = g.centerX(nxt);
    const nz = g.centerZ(nxt);
    let dx = nx - cx;
    let dz = nz - cz;
    const len = dx !== 0 && dz !== 0 ? CS * Math.SQRT2 : CS;
    dx /= len;
    dz /= len;
    const margin = e.radius < 2.3 ? e.radius * 0.6 : 1.4;
    const off = e.lane * Math.max(0, CS * 0.5 - margin - 0.25);
    tx = nx - dz * off;
    tz = nz + dx * off;
  }
  let vx = tx - e.x;
  let vz = tz - e.z;
  const d = Math.sqrt(vx * vx + vz * vz);
  if (nxt < 0) {
    e.goalDist = d;
    if (!fleeing) {
      e.grabT += DT; // dwell on the Hearth deck
      if (d < 1.1 || e.grabT > 1.4) {
        reachHearth(ctx, e);
        return;
      }
    } else if (d < 1.1) {
      const ex = g.exits.find((p) => p.cell === cell);
      exitEnemy(ctx, e, ex ? ex.id : '');
      return;
    }
  } else {
    e.goalDist = field.dist[nxt] * CS + d;
    if (!fleeing) {
      const p = 1 - e.goalDist / e.startDist;
      if (p > e.progress) e.progress = p > 1 ? 1 : p;
    }
  }
  if (d > 1e-5) {
    vx /= d;
    vz /= d;
  }
  let mx = vx * speed;
  let mz = vz * speed;
  // light separation so crowds spread instead of stacking (re-evaluated every few ticks per unit)
  if (!under) {
    if ((ctx.state.tick + e.id) % RULES.separationTicks === 0) {
      const w = g.w;
      const h = g.h;
      const cxi = cell % w;
      const czi = (cell / w) | 0;
      const enemies = ctx.state.enemies;
      let pairs = 0;
      let seen = 0;
      let sx = 0;
      let sz = 0;
      const maxPairs = RULES.separationPairs;
      const maxSeen = RULES.separationScan;
      for (let k9 = 0; k9 < 9 && pairs < maxPairs && seen < maxSeen; k9++) {
        const zz = czi + SEP_DZ[k9];
        const xx = cxi + SEP_DX[k9];
        if (zz < 0 || zz >= h || xx < 0 || xx >= w) continue;
        const b = ctx.buckets[zz * w + xx];
        for (let k = 0; k < b.length && pairs < maxPairs && seen < maxSeen; k++) {
          const o = enemies[b[k]];
          if (o === e || o.dead) continue;
          seen++;
          const ddx = e.x - o.x;
          const ddz = e.z - o.z;
          const min = (e.radius + o.radius) * 0.9;
          const d2 = ddx * ddx + ddz * ddz;
          if (d2 >= min * min) continue;
          pairs++;
          const dd = Math.sqrt(d2);
          const wgt = (1 - dd / min) * (o.radius / (e.radius + o.radius)) * 2;
          if (dd > 1e-4) {
            sx += (ddx / dd) * wgt;
            sz += (ddz / dd) * wgt;
          } else {
            // perfectly stacked: split deterministically by id
            const a = e.id * 2.399963;
            sx += Math.sin(a) * wgt;
            sz += Math.cos(a) * wgt;
          }
        }
      }
      if (pairs > 0) {
        const sl = Math.sqrt(sx * sx + sz * sz);
        const cap = sl > 1 ? 1 / sl : 1;
        e.sepX = sx * cap;
        e.sepZ = sz * cap;
      } else {
        e.sepX = 0;
        e.sepZ = 0;
      }
    }
    if (e.sepX !== 0 || e.sepZ !== 0) {
      const push = RULES.separation * Math.max(speed, e.speedBase * 0.5);
      mx += e.sepX * push;
      mz += e.sepZ * push;
    }
  }
  const ox = e.x;
  const oz2 = e.z;
  tryMove(ctx, e, e.x + mx * DT, e.z + mz * DT, under);
  const ty = g.heightAt(e.x, e.z);
  e.y += Math.max(-8 * DT, Math.min(8 * DT, ty - e.y));
  const ax = e.x - ox;
  const az = e.z - oz2;
  if (ax * ax + az * az > 1e-8) e.heading = turnToward(e.heading, Math.atan2(vx, vz), RULES.enemyTurnRate * DT);
  // stuck guard
  const now = g.cellAt(e.x, e.z);
  if (now !== e.cell) {
    e.cell = now;
    e.stuckT = 0;
  } else if (nxt >= 0 && speed > 0) {
    e.stuckT += DT;
    if (e.stuckT > RULES.stuckTime) {
      e.x = g.centerX(nxt);
      e.z = g.centerZ(nxt);
      e.cell = nxt;
      e.stuckT = 0;
    }
  }
}

export function rebuildBuckets(ctx: Ctx): void {
  const { buckets, touched, grid } = ctx;
  for (let i = 0; i < touched.length; i++) buckets[touched[i]].length = 0;
  touched.length = 0;
  const enemies = ctx.state.enemies;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (e.dead || e.flying || e.burrowed) continue;
    const c = grid.cellAt(e.x, e.z);
    if (c < 0) continue;
    const b = buckets[c];
    if (b.length === 0) touched.push(c);
    b.push(i);
  }
}

/** Statuses, abilities and movement for every enemy. Call after towers wrote their auras. */
export function updateEnemies(ctx: Ctx): void {
  const enemies = ctx.state.enemies;
  enemyAbilities(ctx);
  rebuildBuckets(ctx);
  const regenDelay = COMBAT_RULES.shieldRegenDelay;
  const enrage = ctx.priv.wave.enrageMult;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (e.dead) continue;
    // burn
    if (e.burn > 0) {
      const t = e.burnTower ? ctx.towerById.get(e.burnTower) ?? null : null;
      damageEnemy(ctx, e, e.burnDps * DT, 'thermal', t);
      e.burn -= DT;
      if (e.burn <= 0) {
        e.burn = 0;
        e.burnDps = 0;
      }
      if (e.dead) continue;
    }
    // shields
    const maxShield = e.nativeShield > e.auraShield ? e.nativeShield : e.auraShield;
    if (e.auraShield > 0) {
      if (!e.auraPrimed) {
        if (e.shieldDelay >= regenDelay && e.shield < e.auraShield) e.shield = e.auraShield;
        e.auraPrimed = true;
      }
    } else e.auraPrimed = false;
    e.maxShield = maxShield;
    if (e.shield > maxShield) {
      e.shield = maxShield;
      if (maxShield <= 0) emit(ctx, { type: 'shieldBreak', id: e.id, x: e.x, y: e.y, z: e.z, cause: 'auraLost' });
    }
    e.shieldDelay += DT;
    if (e.shield < maxShield && e.shieldDelay >= regenDelay) {
      const rate = e.nativeShield > 0 ? DEFS[e.kind].shieldRegen * e.hpScale : e.auraRegen;
      e.shield = Math.min(maxShield, e.shield + rate * DT);
    }
    // heal + regen
    if (e.hp < e.maxHp && (e.healRate > 0 || e.regen > 0)) {
      e.hp = Math.min(e.maxHp, e.hp + (e.healRate + e.regen) * DT);
    }
    // stun
    let stunned = false;
    if (e.shock > 0) {
      stunned = true;
      e.shock -= DT;
      if (e.shock <= 0) {
        e.shock = 0;
        e.stunImmune = RULES.stunImmunity;
      }
    } else if (e.stunImmune > 0) e.stunImmune -= DT;
    if (e.haste > 0) {
      e.haste -= DT;
      e.hasted = e.haste > 0;
    }
    if (enrage > 1) e.enraged = true;
    let f = 1 - (e.slow > COMBAT_RULES.maxSlow ? COMBAT_RULES.maxSlow : e.slow);
    if (e.carrying > 0) {
      f *= COMBAT_RULES.carrierSpeedMult;
      if (DEFS[e.kind].size === 'boss') f *= Math.max(0.25, 1 - RULES.bossCarrySlow * e.carrying);
    }
    if (e.hasted) f *= e.hasteMult;
    if (e.enraged) f *= enrage > 1 ? enrage : 1;
    if (stunned) f = 0;
    e.speedFactor = e.mode === 'grab' ? 0 : f;
    if (stunned) continue;
    if (e.flying) moveFlyer(ctx, e, e.speedBase * f);
    else moveGround(ctx, e, e.speedBase * f);
  }
}
