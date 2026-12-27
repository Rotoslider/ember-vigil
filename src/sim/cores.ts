/**
 * Ember cores (DESIGN.md §2): grabbed at the Hearth, carried to an exit, dropped when the carrier
 * dies, hang, then float home along the path; any enemy with free capacity in reach snatches a
 * loose core; a core that leaves through an exit is lost.
 */
import { SIM_DT } from '../core/types';
import { CORE_RULES, ENEMIES } from '../data';
import type { Ctx } from './ctx';
import { emit } from './ctx';
import { RULES } from './rules';
import type { CoreState, EnemyState } from './types';

// local aliases: imported bindings are noticeably slower than locals in hot loops under some loaders
const DEFS = ENEMIES;
const DT = SIM_DT;

export function initCores(ctx: Ctx, total: number): void {
  const g = ctx.grid;
  const cores: CoreState[] = [];
  for (let i = 0; i < total; i++) {
    const a = (i / total) * Math.PI * 2;
    const r = total > 1 ? RULES.coreSlotRadius : 0;
    const hx = g.hearthX + Math.sin(a) * r;
    const hz = g.hearthZ + Math.cos(a) * r;
    const hy = g.hearthY + RULES.coreSlotHeight;
    cores.push({
      id: i + 1, slot: i, state: 'home', x: hx, y: hy, z: hz, px: hx, py: hy, pz: hz,
      carrierId: 0, droneId: 0, rushing: false, hang: 0, rush: 0, immune: 0, carryIdx: 0, towMult: 1, rushMult: 1,
      homeX: hx, homeY: hy, homeZ: hz,
    });
  }
  ctx.state.cores = cores;
  countCores(ctx);
}

export function countCores(ctx: Ctx): void {
  const cc = ctx.state.coreCounts;
  cc.home = cc.loose = cc.carried = cc.lost = 0;
  const cores = ctx.state.cores;
  cc.total = cores.length;
  for (let i = 0; i < cores.length; i++) {
    const st = cores[i].state;
    if (st === 'home') cc.home++;
    else if (st === 'carried') cc.carried++;
    else if (st === 'lost') cc.lost++;
    else cc.loose++;
  }
}

function attach(ctx: Ctx, c: CoreState, e: EnemyState, from: 'hearth' | 'loose'): void {
  if (c.droneId) c.droneId = 0;
  c.state = 'carried';
  c.carrierId = e.id;
  c.carryIdx = e.carrying;
  c.hang = 0;
  c.rush = 0;
  c.rushing = false;
  e.carrying++;
  emit(ctx, { type: 'coreGrabbed', coreId: c.id, enemyId: e.id, from, x: c.x, y: c.y, z: c.z });
}

/** Take cores from the Hearth up to the enemy's free capacity. Returns how many were taken. */
export function grabAtHearth(ctx: Ctx, e: EnemyState): number {
  const cap = DEFS[e.kind].carry;
  let taken = 0;
  const cores = ctx.state.cores;
  for (let i = cores.length - 1; i >= 0 && e.carrying < cap; i--) {
    if (cores[i].state !== 'home') continue;
    attach(ctx, cores[i], e, 'hearth');
    taken++;
  }
  return taken;
}

/** A carrier died: its cores drop where it fell and hang before drifting home. */
export function dropCores(ctx: Ctx, e: EnemyState): void {
  const cores = ctx.state.cores;
  let k = 0;
  for (let i = 0; i < cores.length; i++) {
    const c = cores[i];
    if (c.state !== 'carried' || c.carrierId !== e.id) continue;
    c.state = 'dropped';
    c.carrierId = 0;
    c.hang = CORE_RULES.hangTime;
    // fan multiple cores out a little so they read as separate objects
    if (e.carrying > 1) {
      const a = (k / e.carrying) * Math.PI * 2 + e.heading;
      c.x = e.x + Math.sin(a) * 0.9;
      c.z = e.z + Math.cos(a) * 0.9;
    }
    k++;
    emit(ctx, { type: 'coreDropped', coreId: c.id, enemyId: e.id, x: c.x, y: c.y, z: c.z });
  }
  e.carrying = 0;
}

/** A carrier left through an exit: its cores are lost. */
export function loseCores(ctx: Ctx, e: EnemyState, exitId: string): void {
  const cores = ctx.state.cores;
  for (let i = 0; i < cores.length; i++) {
    const c = cores[i];
    if (c.state !== 'carried' || c.carrierId !== e.id) continue;
    c.state = 'lost';
    c.carrierId = 0;
    ctx.state.stats.coresLost++;
    ctx.state.stats.byEnemy[e.kind].coresTaken++;
    ctx.priv.wave.coresLost++;
    let remaining = 0;
    for (let j = 0; j < cores.length; j++) if (cores[j].state !== 'lost') remaining++;
    emit(ctx, { type: 'coreLost', coreId: c.id, exitId, x: c.x, y: c.y, z: c.z, remaining });
  }
  e.carrying = 0;
}

function moveHome(ctx: Ctx, c: CoreState, speed: number): void {
  const g = ctx.grid;
  const step = speed * DT;
  let cell = g.cellAt(c.x, c.z);
  let tx: number;
  let tz: number;
  let final = false;
  if (cell >= 0 && g.isHearth[cell]) {
    tx = c.homeX;
    tz = c.homeZ;
    final = true;
  } else {
    let field = g.toHearth;
    if (cell < 0 || !(field.dist[cell] < Infinity)) {
      if (cell >= 0 && g.toHearthStatic.dist[cell] < Infinity) field = g.toHearthStatic;
      else {
        cell = g.nearestReachable(c.x, c.z, g.toHearth);
        field = g.toHearth;
      }
    }
    if (cell < 0) {
      tx = c.homeX;
      tz = c.homeZ;
      final = true;
    } else {
      const here = g.cellAt(c.x, c.z);
      const nxt = here === cell ? field.next[cell] : cell;
      const to = nxt >= 0 ? nxt : cell;
      tx = g.centerX(to);
      tz = g.centerZ(to);
    }
  }
  const dx = tx - c.x;
  const dz = tz - c.z;
  const d = Math.sqrt(dx * dx + dz * dz);
  if (final && d <= step + 0.05) {
    c.x = c.homeX;
    c.z = c.homeZ;
    c.y = c.homeY;
    c.state = 'home';
    c.droneId = 0;
    c.rush = 0;
    c.rushing = false;
    c.immune = 0;
    let home = 0;
    for (const o of ctx.state.cores) if (o.state === 'home') home++;
    emit(ctx, { type: 'coreReturned', coreId: c.id, slot: c.slot, home });
    return;
  }
  if (d > 1e-6) {
    const m = Math.min(step, d) / d;
    c.x += dx * m;
    c.z += dz * m;
  }
  const ty = final ? c.homeY : g.heightAt(c.x, c.z) + RULES.coreFloat;
  c.y += Math.max(-8 * DT, Math.min(8 * DT, ty - c.y));
}

/** Nearest enemy with free capacity inside the grab radius of a loose core. */
function findGrabber(ctx: Ctx, c: CoreState): EnemyState | null {
  const enemies = ctx.state.enemies;
  let best: EnemyState | null = null;
  let bestD = Infinity;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (e.dead || e.burrowed) continue;
    const reach = CORE_RULES.grabRadius + e.radius * 0.5;
    const dx = e.x - c.x;
    const dz = e.z - c.z;
    if (dx > reach || dx < -reach || dz > reach || dz < -reach) continue;
    const d2 = dx * dx + dz * dz;
    if (d2 > reach * reach || d2 >= bestD) continue;
    if (e.carrying >= DEFS[e.kind].carry) continue;
    bestD = d2;
    best = e;
  }
  return best;
}

export function updateCores(ctx: Ctx): void {
  const cores = ctx.state.cores;
  const baseSpeed = CORE_RULES.returnSpeed * ctx.fx.coreReturnSpeedMult;
  for (let i = 0; i < cores.length; i++) {
    const c = cores[i];
    c.px = c.x; c.py = c.y; c.pz = c.z;
    const st = c.state;
    if (st === 'home' || st === 'lost') continue;
    if (st === 'carried') {
      const e = ctx.enemyById.get(c.carrierId);
      if (!e || e.dead) {
        // carrier vanished without a death (should not happen): treat as a drop
        c.state = 'dropped';
        c.carrierId = 0;
        c.hang = CORE_RULES.hangTime;
        continue;
      }
      const r = e.carrying > 1 ? e.radius * 0.45 : 0;
      const a = e.heading + (c.carryIdx / Math.max(1, e.carrying)) * Math.PI * 2;
      c.x = e.x + Math.sin(a) * r;
      c.z = e.z + Math.cos(a) * r;
      c.y = e.flying ? e.y - e.radius * 0.5 - 0.4 : e.y + e.radius * 1.5 + 0.6;
      continue;
    }
    if (c.immune > 0) c.immune -= DT;
    if (c.rush > 0) {
      c.rush -= DT;
      if (c.rush <= 0) c.rushing = false;
    }
    // snatch check first: a loose core within reach of a free pair of claws is taken
    if (c.immune <= 0) {
      const e = findGrabber(ctx, c);
      if (e) {
        attach(ctx, c, e, 'loose');
        if (!e.flying) {
          e.mode = 'flee';
          e.grabT = 0;
        }
        continue;
      }
    }
    if (st === 'dropped') {
      const ty = ctx.grid.heightAt(c.x, c.z) + RULES.coreFloat;
      c.y += Math.max(-8 * DT, Math.min(8 * DT, ty - c.y));
      c.hang -= DT;
      if (c.hang <= 0 || c.rush > 0) {
        c.state = 'returning';
        emit(ctx, { type: 'coreReturning', coreId: c.id, x: c.x, y: c.y, z: c.z });
      }
      continue;
    }
    let mult = 1;
    if (st === 'towed') mult = c.towMult;
    if (c.rush > 0) mult = Math.max(mult, c.rushMult);
    moveHome(ctx, c, baseSpeed * mult);
  }
  countCores(ctx);
}
