/**
 * Waves: countdown and early call, spawn groups, the ten Chorus stratagems, wave clear, the built-in
 * fallback planner and the WaveContext battlefield report.
 */
import { CELL, DAMAGE_TYPES, ENEMY_KINDS, SIM_DT, STRATAGEM_KINDS } from '../core/types';
import type { EnemyKind, SpawnGroup, StratagemKind, StratagemUse, WaveContext, WavePlan } from '../core/types';
import { Rng } from '../core/util';
import {
  ELITE, ENEMIES, STRATAGEMS, availableEnemies, earlyCallBonus, eliteChance, isEndless, stratagemBudget, tierForWave,
  waveBudget, waveClearBonus,
} from '../data';
import { authoredWave } from '../data/authored';
import { addFlux } from './combat';
import type { Ctx, StratRuntime, WaveRuntime } from './ctx';
import { deepClone, emit, newWaveStats } from './ctx';
import { ESCORT, spawnEnemy } from './enemies';
import { RULES } from './rules';
import type { EnemyState, SimWaveContext, TowerState, WavePreviewEntry } from './types';
import { addZone } from './zones';

Object.assign(ESCORT, {
  radius: STRATAGEMS.shield_escort.params.radius,
  shield: STRATAGEMS.shield_escort.params.shield,
  regen: STRATAGEMS.shield_escort.params.regen,
});

const MAX_GROUP = 200;
const UNIT_BRINGERS: Partial<Record<StratagemKind, boolean>> = { decoy_feint: true, air_raid: true, burrow_strike: true };

export function emptyWaveRuntime(): WaveRuntime {
  return {
    plan: null, groups: [], extras: [], strats: [], planned: 0, spawned: 0, coresLost: 0, enrageMult: 1,
    lastCountdown: -1, pendingSpawns: 0,
  };
}

function interWave(ctx: Ctx): number {
  return Math.max(0, ctx.opts.interWaveTime * ctx.fx.interWaveTimeMult);
}

function hasNextWave(ctx: Ctx): boolean {
  const w = ctx.state.wave;
  return isEndless(ctx.opts.waveCount) || w.index + 1 < w.total;
}

export function initWaves(ctx: Ctx): void {
  const total = isEndless(ctx.opts.waveCount) ? 0 : Math.floor(ctx.opts.waveCount);
  const cd = interWave(ctx);
  ctx.state.wave = {
    index: -1, total, inProgress: false, countdown: cd, countdownTotal: cd, alive: 0, remaining: 0, total_units: 0, time: 0,
    canCallEarly: true, earlyBonus: earlyCallBonus(cd, 0, ctx.fx.waveBonusMult),
  };
}

// ───────────────────────────────────────────────────────────── plans
function eliteP(ctx: Ctx, index: number): number {
  if (index < ELITE.firstWave && ctx.fx.eliteChanceAdd <= 0) return 0;
  return Math.min(0.6, Math.max(0, eliteChance(index, ctx.diff) + ctx.fx.eliteChanceAdd));
}

function planSeed(ctx: Ctx, index: number): number {
  return (Math.imul(ctx.opts.seed | 0, 0x9e3779b1) ^ Math.imul(index + 1, 0x85ebca6b)) >>> 0;
}

function groundEntrances(ctx: Ctx): string[] {
  return ctx.grid.entrances.map((e) => e.id);
}

/** Scripted mission wave → what actually runs: gates, difficulty/mutator count scaling and elite rolls, decided here and not at spawn. */
function fromScript(ctx: Ctx, src: WavePlan, index: number): WavePlan {
  const plan = authoredWave(src, {
    difficulty: ctx.diff, countMult: ctx.fx.waveBudgetMult, eliteChance: eliteP(ctx, index), seed: planSeed(ctx, index),
  });
  plan.index = index;
  return plan;
}

/** Built-in simple planner used when neither a director plan nor a scripted wave exists. */
export function fallbackPlan(ctx: Ctx, index: number): WavePlan {
  const o = ctx.opts;
  const rng = new Rng(planSeed(ctx, index));
  let left = waveBudget(index, o.waveCount, ctx.diff) * ctx.fx.waveBudgetMult;
  const all = availableEnemies(index, o.waveCount, o.allowedEnemies);
  const bosses = all.filter((k) => ENEMIES[k].size === 'boss');
  let kinds = all.filter((k) => ENEMIES[k].size !== 'boss');
  if (!kinds.length) kinds = [o.allowedEnemies?.find((k) => ENEMIES[k].size !== 'boss') ?? 'skitter'];
  const ground = groundEntrances(ctx);
  const lanes = ctx.grid.lanes.map((l) => l.id);
  const groups: SpawnGroup[] = [];
  const final = !isEndless(o.waveCount) && index === Math.floor(o.waveCount) - 1;
  if (final || (isEndless(o.waveCount) && index > 0 && index % 10 === 9)) {
    const boss = bosses.filter((k) => ENEMIES[k].threat <= left * 0.85).sort((a, b) => ENEMIES[b].threat - ENEMIES[a].threat)[0];
    if (boss) {
      groups.push({ kind: boss, count: 1, interval: 1, delay: 8, entrance: ENEMIES[boss].flying ? lanes[0] : ground[index % ground.length] });
      left -= ENEMIES[boss].threat;
    }
  }
  const p = eliteP(ctx, index);
  const n = Math.min(6, 2 + Math.floor(index / 3));
  let delay = 0;
  for (let i = 0; i < n && left > 0; i++) {
    const share = left / (n - i);
    const affordable = kinds.filter((k) => ENEMIES[k].threat <= share);
    const pool = affordable.length ? affordable : [kinds.reduce((a, b) => (ENEMIES[a].threat <= ENEMIES[b].threat ? a : b))];
    // bias toward the newer half of the roster so waves evolve
    const kind = pool[Math.min(pool.length - 1, Math.floor(Math.max(rng.next(), rng.next() * 0.9) * pool.length))];
    const def = ENEMIES[kind];
    const elite = p > 0 && rng.chance(p);
    const unit = def.threat * (elite ? ELITE.threatMult : 1);
    const count = Math.max(1, Math.min(40, Math.floor(share / unit)));
    groups.push({
      kind, count, elite,
      interval: Math.round(Math.min(1.5, Math.max(0.3, 1.9 - def.speed * 0.2)) * 100) / 100,
      delay: Math.round(delay * 10) / 10,
      entrance: def.flying ? lanes[(i + index) % lanes.length] : ground[(i + index) % ground.length],
    });
    left -= count * unit;
    delay += 2.5 + rng.range(0, 3.5);
  }
  // one cheap stratagem when the stratagem budget allows
  const stratagems: StratagemUse[] = [];
  let sb = stratagemBudget(index, o.waveCount, ctx.diff) * ctx.fx.stratagemBudgetMult;
  const usable = allowedStratagems(ctx, index).filter((k) => k === 'blitz' || k === 'decoy_feint' || k === 'air_raid' || k === 'enrage' || k === 'shield_escort');
  for (let tries = 0; tries < 2 && usable.length; tries++) {
    const k = usable[Math.floor(rng.next() * usable.length)];
    if (STRATAGEMS[k].cost > sb || stratagems.some((s) => s.kind === k)) continue;
    sb -= STRATAGEMS[k].cost;
    stratagems.push({ kind: k, time: Math.round(rng.range(4, 14)), entrance: k === 'air_raid' ? lanes[0] : ground[(index + tries) % ground.length] });
  }
  return { index, groups, stratagems, source: 'heuristic', intent: 'Standard assault' };
}

export function scriptedFor(ctx: Ctx, index: number): WavePlan | undefined {
  const list = ctx.opts.scriptedWaves;
  if (!list) return undefined;
  return list.find((p) => p.index === index) ?? (list[index]?.index === undefined ? list[index] : undefined);
}

/** The plan that will run (or ran) for a wave: explicit > scripted (scaled) > fallback. */
export function resolvePlan(ctx: Ctx, index: number): WavePlan {
  const priv = ctx.priv;
  const explicit = priv.plans[index];
  if (explicit) return explicit;
  const done = priv.resolved[index];
  if (done) return done;
  const scripted = scriptedFor(ctx, index);
  const plan = scripted ? fromScript(ctx, scripted, index) : fallbackPlan(ctx, index);
  priv.resolved[index] = plan;
  return plan;
}

export function setWavePlan(ctx: Ctx, plan: WavePlan): void {
  const w = ctx.state.wave;
  if (!plan || !Number.isInteger(plan.index) || plan.index < 0 || plan.index <= w.index) return;
  ctx.priv.plans[plan.index] = deepClone(plan);
}

export function wavePreview(ctx: Ctx, index: number): WavePreviewEntry[] | null {
  if (ctx.state.fogOfWar || index < 0) return null;
  if (!isEndless(ctx.opts.waveCount) && index >= ctx.state.wave.total) return null;
  const plan = resolvePlan(ctx, index);
  const out: WavePreviewEntry[] = [];
  for (const g of plan.groups) {
    const hit = out.find((e) => e.kind === g.kind && e.elite === !!g.elite && e.entrance === g.entrance);
    if (hit) hit.count += g.count;
    else out.push({ kind: g.kind, count: g.count, elite: !!g.elite, entrance: g.entrance });
  }
  return out;
}

// ───────────────────────────────────────────────────────────── start / call
export function startWave(ctx: Ctx, early: boolean): void {
  const s = ctx.state;
  const w = s.wave;
  w.held = false;
  const index = w.index + 1;
  const plan = deepClone(resolvePlan(ctx, index));
  plan.index = index;
  plan.groups = (plan.groups ?? []).filter((g) => ENEMIES[g.kind] && g.count >= 1);
  plan.stratagems = (plan.stratagems ?? []).filter((u) => STRATAGEMS[u.kind]);
  for (const g of plan.groups) g.count = Math.min(MAX_GROUP, Math.floor(g.count));
  ctx.priv.resolved[index] = plan;
  delete ctx.priv.plans[index];
  let planned = 0;
  for (const g of plan.groups) planned += g.count;
  const rt: WaveRuntime = {
    plan,
    groups: plan.groups.map((g) => ({ next: Math.max(0, g.delay || 0), left: g.count })),
    extras: [],
    strats: plan.stratagems.map((use): StratRuntime => ({ use, stage: 0, at: -1 })),
    planned, spawned: 0, coresLost: 0, enrageMult: 1, lastCountdown: -1, pendingSpawns: 0,
  };
  ctx.priv.wave = rt;
  if (ctx.priv.cur.wave !== index) ctx.priv.cur = newWaveStats(index);
  ctx.priv.cur.planned = planned;
  w.index = index;
  w.inProgress = true;
  w.countdown = 0;
  w.time = 0;
  w.canCallEarly = false;
  w.earlyBonus = 0;
  w.total_units = planned;
  w.remaining = planned;
  emit(ctx, { type: 'checkpoint', wave: index });
  emit(ctx, { type: 'waveStart', wave: index, source: plan.source, taunt: plan.taunt, intent: plan.intent, units: planned, early });
}

export function callNextWave(ctx: Ctx): boolean {
  const s = ctx.state;
  const w = s.wave;
  if (s.outcome !== 'playing' || w.inProgress || !hasNextWave(ctx)) return false;
  const secs = Math.max(0, w.countdown);
  const bonus = earlyCallBonus(secs, w.index + 1, ctx.fx.waveBonusMult);
  s.stats.earlySeconds += secs;
  if (bonus > 0) addFlux(ctx, bonus, 'earlyCall');
  startWave(ctx, true);
  return true;
}

// ───────────────────────────────────────────────────────────── stratagems
function topTower(ctx: Ctx): TowerState | null {
  let best: TowerState | null = null;
  for (const t of ctx.state.towers) if (!best || t.damage > best.damage) best = t;
  return best;
}

function fromEntrance(e: EnemyState, id: string | undefined): boolean {
  return !id || e.entrance === id;
}

function queueExtra(ctx: Ctx, kind: EnemyKind, count: number, interval: number, entrance: string): void {
  const rt = ctx.priv.wave;
  rt.extras.push({ kind, left: count, interval, next: ctx.state.wave.time, entrance, elite: false, atX: 0, atZ: 0, surfaced: false });
  rt.planned += count;
  ctx.priv.cur.planned += count;
}

function burrowCell(ctx: Ctx, use: StratagemUse, maxCells: number): number {
  const g = ctx.grid;
  if (use.cell && g.inside(Math.floor(use.cell.x), Math.floor(use.cell.z))) {
    const c = Math.floor(use.cell.z) * g.w + Math.floor(use.cell.x);
    if (g.passable(c) && g.toHearth.dist[c] <= maxCells + 2) return c;
  }
  const options: number[] = [];
  for (let c = 0; c < g.n; c++) {
    if (g.passable(c) && !g.isHearth[c] && g.toHearth.dist[c] >= 1.4 && g.toHearth.dist[c] <= maxCells) options.push(c);
  }
  return options.length ? options[Math.floor(ctx.rng.next() * options.length)] : g.hearthCells[0];
}

function runStratagem(ctx: Ctx, st: StratRuntime): void {
  const s = ctx.state;
  const g = ctx.grid;
  const w = s.wave;
  const rt = ctx.priv.wave;
  const u = st.use;
  const P = STRATAGEMS[u.kind].params;
  const time = w.time;
  const ground = g.entrances;
  const portal = ground.find((p) => p.id === u.entrance) ?? ground[0];
  switch (u.kind) {
    case 'decoy_feint': {
      if (time < Math.max(0, u.time - P.lead)) return;
      queueExtra(ctx, 'skitter', P.count, P.interval, portal.id);
      emit(ctx, { type: 'stratagem', kind: u.kind, phase: 'start', x: portal.x, y: g.heightAt(portal.x, portal.z), z: portal.z, radius: 0, duration: P.count * P.interval, entrance: portal.id });
      break;
    }
    case 'air_raid': {
      if (time < u.time) return;
      const lane = g.lanes.find((l) => l.id === u.entrance) ?? g.lanes[0];
      queueExtra(ctx, 'wisp', P.wisps, P.interval, lane.id);
      if (tierForWave(w.index, ctx.opts.waveCount) >= P.mantaMinWave && P.mantas > 0) queueExtra(ctx, 'manta', P.mantas, P.interval * 2, lane.id);
      emit(ctx, { type: 'stratagem', kind: u.kind, phase: 'start', x: lane.xs[0], y: g.hearthY, z: lane.zs[0], radius: 0, duration: P.wisps * P.interval, entrance: lane.id });
      break;
    }
    case 'burrow_strike': {
      if (time < u.time) return;
      const c = burrowCell(ctx, u, P.surfaceCells);
      const z = addZone(ctx, { kind: 'burrow', x: g.centerX(c), z: g.centerZ(c), radius: 3, warning: P.warning, duration: 1.5, count: P.count });
      rt.pendingSpawns += P.count;
      emit(ctx, { type: 'stratagem', kind: u.kind, phase: 'warn', x: z.x, y: z.y, z: z.z, radius: z.radius, duration: P.warning });
      break;
    }
    case 'emp_storm':
    case 'spore_fog': {
      if (time < u.time) return;
      const t = topTower(ctx);
      let x = t ? t.x : g.hearthX;
      let zz = t ? t.z : g.hearthZ;
      if (u.cell && Number.isFinite(u.cell.x) && Number.isFinite(u.cell.z)) {
        x = (u.cell.x + 0.5) * CELL;
        zz = (u.cell.z + 0.5) * CELL;
      }
      if (u.kind === 'emp_storm') {
        const z = addZone(ctx, { kind: 'emp', x, z: zz, radius: P.radius, warning: P.warning, duration: P.duration });
        emit(ctx, { type: 'stratagem', kind: u.kind, phase: 'warn', x, y: z.y, z: zz, radius: P.radius, duration: P.warning });
      } else {
        const z = addZone(ctx, { kind: 'fog', x, z: zz, radius: P.radius, warning: 0, duration: P.duration, power: P.rangeMult });
        emit(ctx, { type: 'stratagem', kind: u.kind, phase: 'start', x, y: z.y, z: zz, radius: P.radius, duration: P.duration });
      }
      break;
    }
    case 'tower_hex': {
      if (time < u.time) return;
      const t = (u.towerId ? ctx.towerById.get(u.towerId) : undefined) ?? topTower(ctx);
      if (t) {
        addZone(ctx, { kind: 'hex', x: t.x, z: t.z, radius: 2.5, warning: P.warning, duration: P.duration, towerId: t.id });
        emit(ctx, { type: 'stratagem', kind: u.kind, phase: 'warn', x: t.x, y: t.y, z: t.z, radius: 2.5, duration: P.warning, towerId: t.id });
      }
      break;
    }
    case 'blitz': {
      if (time < u.time) return;
      let n = 0;
      const any = s.enemies.some((e) => !e.dead && e.entrance === u.entrance);
      for (const e of s.enemies) {
        if (e.dead || !fromEntrance(e, any ? u.entrance : undefined)) continue;
        e.haste = P.duration;
        e.hasteMult = P.speedMult;
        e.hasted = true;
        n++;
      }
      if (n === 0 && time < u.time + 15) return;
      if (n > 0) emit(ctx, { type: 'stratagem', kind: u.kind, phase: 'start', x: portal.x, y: g.heightAt(portal.x, portal.z), z: portal.z, radius: 0, duration: P.duration, entrance: u.entrance });
      break;
    }
    case 'shield_escort': {
      if (time < u.time) return;
      let lead: EnemyState | null = null;
      const any = s.enemies.some((e) => !e.dead && e.entrance === u.entrance && e.mode === 'advance');
      for (const e of s.enemies) {
        if (e.dead || e.burrowed || e.mode !== 'advance' || e.escort > 0 || !fromEntrance(e, any ? u.entrance : undefined)) continue;
        if (!lead || e.goalDist < lead.goalDist) lead = e;
      }
      if (!lead) {
        if (time < u.time + 20) return;
        break;
      }
      lead.escort = P.duration;
      emit(ctx, { type: 'stratagem', kind: u.kind, phase: 'start', x: lead.x, y: lead.y, z: lead.z, radius: P.radius, duration: P.duration, enemyId: lead.id, entrance: lead.entrance });
      break;
    }
    case 'relay_runners': {
      if (st.stage === 0) {
        if (time < u.time) return;
        st.stage = 1;
      }
      if (st.at < 0) {
        if (s.coreCounts.loose >= P.looseCores) st.at = time + P.delay;
        else if (time >= u.time + P.timeout) st.at = time;
      }
      if (st.at < 0 || time < st.at) return;
      let p = ground.find((q) => q.id === u.entrance);
      if (!p) {
        p = ground[0];
        for (const q of ground) if (g.toHearth.dist[q.cell] < g.toHearth.dist[p.cell]) p = q;
      }
      queueExtra(ctx, 'dart', P.count, 0.3, p.id);
      emit(ctx, { type: 'stratagem', kind: u.kind, phase: 'start', x: p.x, y: g.heightAt(p.x, p.z), z: p.z, radius: 0, duration: 0, entrance: p.id });
      break;
    }
    case 'enrage': {
      if (st.stage === 0) {
        if (time < u.time) return;
        st.stage = 1;
      }
      if (rt.spawned === 0 || w.remaining <= 0 || w.remaining > P.threshold * rt.planned) return;
      rt.enrageMult = P.speedMult;
      for (const e of s.enemies) if (!e.dead) e.enraged = true;
      emit(ctx, { type: 'stratagem', kind: u.kind, phase: 'start', x: g.hearthX, y: g.hearthY, z: g.hearthZ, radius: 0, duration: 0 });
      break;
    }
    default:
      break;
  }
  st.stage = 2;
}

// ───────────────────────────────────────────────────────────── per tick
/** Start of tick: countdown, spawns, stratagem timers. */
export function updateWaves(ctx: Ctx): void {
  const s = ctx.state;
  const w = s.wave;
  const rt = ctx.priv.wave;
  if (!w.inProgress) {
    if (!hasNextWave(ctx)) return;
    if (w.held) return; // the next wave waits for whoever is deciding; the countdown and the bonus for calling it stand
    w.countdown -= SIM_DT;
    const sec = Math.ceil(w.countdown - 1e-6);
    if (sec !== rt.lastCountdown) {
      rt.lastCountdown = sec;
      if (sec > 0 && (RULES.countdownMarks as readonly number[]).includes(sec)) emit(ctx, { type: 'waveCountdown', wave: w.index + 1, seconds: sec });
    }
    if (w.countdown <= 1e-9) {
      startWave(ctx, false);
      return;
    }
    w.canCallEarly = true;
    w.earlyBonus = earlyCallBonus(w.countdown, w.index + 1, ctx.fx.waveBonusMult);
    return;
  }
  w.time += SIM_DT;
  const plan = rt.plan;
  if (!plan) return;
  const cap = RULES.maxEnemies;
  for (let i = 0; i < rt.groups.length; i++) {
    const r = rt.groups[i];
    const g = plan.groups[i];
    for (let n = 0; n < 4 && r.left > 0 && w.time >= r.next && s.enemies.length < cap; n++) {
      spawnEnemy(ctx, g.kind, g.entrance, { elite: g.elite, wave: w.index, cause: 'wave' });
      r.left--;
      r.next += Math.max(0.05, g.interval || 0);
    }
  }
  for (let i = 0; i < rt.extras.length; i++) {
    const x = rt.extras[i];
    for (let n = 0; n < 4 && x.left > 0 && w.time >= x.next && s.enemies.length < cap; n++) {
      spawnEnemy(ctx, x.kind, x.entrance, { elite: x.elite, wave: w.index, cause: 'stratagem' });
      x.left--;
      x.next += Math.max(0.05, x.interval);
    }
  }
  for (let i = 0; i < rt.strats.length; i++) if (rt.strats[i].stage < 2) runStratagem(ctx, rt.strats[i]);
}

/**
 * End of tick (after dead enemies were removed): counters, wave clear. Returns true when the wave was just cleared.
 * `defeated`: the last core is gone, so only the counters are brought up to date.
 */
export function finishWaveTick(ctx: Ctx, defeated = false): boolean {
  const s = ctx.state;
  const w = s.wave;
  const rt = ctx.priv.wave;
  w.alive = s.enemies.length;
  if (!w.inProgress) {
    w.remaining = w.alive;
    return false;
  }
  let unspawned = rt.pendingSpawns;
  for (let i = 0; i < rt.groups.length; i++) unspawned += rt.groups[i].left;
  for (let i = 0; i < rt.extras.length; i++) unspawned += rt.extras[i].left;
  w.remaining = w.alive + unspawned;
  w.total_units = rt.planned;
  if (w.remaining > 0 || defeated) return false;
  // nothing left on the field: bring forward stratagems that still add units, drop the rest
  let more = false;
  for (const st of rt.strats) {
    if (st.stage >= 2) continue;
    if (st.stage === 0 && UNIT_BRINGERS[st.use.kind]) {
      st.use.time = Math.min(st.use.time, w.time);
      more = true;
    } else if (st.use.kind === 'relay_runners' && st.stage === 1 && (st.at >= 0 || s.coreCounts.loose >= STRATAGEMS.relay_runners.params.looseCores)) {
      more = true; // the last carrier just fell and its cores lie loose: exactly what the runners wait for
    } else st.stage = 2;
  }
  if (more) return false;
  const flawless = rt.coresLost === 0 && s.coreCounts.carried === 0;
  const bonus = waveClearBonus(w.index, ctx.diff, flawless, ctx.fx.waveBonusMult);
  s.stats.wavesCleared++;
  if (flawless) s.stats.flawlessWaves++;
  addFlux(ctx, bonus, 'waveClear');
  emit(ctx, { type: 'waveClear', wave: w.index, bonus, flawless });
  ctx.priv.last = ctx.priv.cur;
  ctx.priv.cur = newWaveStats(w.index + 1);
  w.inProgress = false;
  w.time = 0;
  rt.enrageMult = 1;
  rt.lastCountdown = -1;
  if (hasNextWave(ctx)) {
    w.countdown = interWave(ctx);
    w.countdownTotal = w.countdown;
    w.canCallEarly = true;
    w.earlyBonus = earlyCallBonus(w.countdown, w.index + 1, ctx.fx.waveBonusMult);
  }
  return true;
}

// ───────────────────────────────────────────────────────────── director report
export function allowedStratagems(ctx: Ctx, index: number): StratagemKind[] {
  const tier = tierForWave(index, ctx.opts.waveCount) + 1e-6;
  const allow = ctx.opts.allowedStratagems;
  return STRATAGEM_KINDS.filter((k) => STRATAGEMS[k].minWave <= tier && (!allow || allow.includes(k)));
}

/** Flyers of the mission so far: those that spawned and those the running wave still owes. */
function flyersSent(ctx: Ctx): number {
  let n = 0;
  const by = ctx.state.stats.byEnemy;
  for (const k of ENEMY_KINDS) if (ENEMIES[k].flying) n += by[k].spawned;
  const rt = ctx.priv.wave;
  if (!ctx.state.wave.inProgress) return n;
  rt.groups.forEach((g, i) => { const kind = rt.plan?.groups[i]?.kind; if (kind && ENEMIES[kind].flying) n += g.left; });
  for (const e of rt.extras) if (ENEMIES[e.kind].flying) n += e.left;
  return n;
}

export function waveContext(ctx: Ctx, waveIndex: number): SimWaveContext {
  const s = ctx.state;
  const g = ctx.grid;
  const o = ctx.opts;
  const priv = ctx.priv;
  // the freshest wave with resolved units: the running one if it has results, else the last cleared one
  const acc = priv.cur.resolved > 0 || !priv.last ? priv.cur : priv.last;
  let dmgTotal = 0;
  for (const t of DAMAGE_TYPES) dmgTotal += acc.damageByType[t];
  const damageByType: WaveContext['damageByType'] = {};
  if (dmgTotal > 0) for (const t of DAMAGE_TYPES) if (acc.damageByType[t] > 0) damageByType[t] = acc.damageByType[t] / dmgTotal;
  const enemyPerformance: WaveContext['enemyPerformance'] = {};
  for (const k of Object.keys(acc.perf) as EnemyKind[]) {
    const p = acc.perf[k];
    if (!p) continue;
    enemyPerformance[k] = {
      sent: p.sent, killed: p.killed, reachedHearth: p.reachedHearth, escapedWithCore: p.escapedWithCore,
      avgProgress: p.resolved > 0 ? p.progressSum / p.resolved : 0,
    };
  }
  const lanePressure: Record<string, number> = {};
  for (const e of g.entrances) lanePressure[e.id] = 0;
  for (const id of Object.keys(acc.lanes)) lanePressure[id] = acc.lanes[id].n > 0 ? acc.lanes[id].sum / acc.lanes[id].n : 0;
  // kill zones: 2×2-cell blocks, top six
  const blocks = new Map<number, number>();
  for (const key of Object.keys(acc.killCells)) {
    const c = Number(key);
    const bx = (c % g.w) >> 1;
    const bz = ((c / g.w) | 0) >> 1;
    const b = bz * 4096 + bx;
    blocks.set(b, (blocks.get(b) ?? 0) + acc.killCells[c]);
  }
  const killZones = [...blocks.entries()]
    .map(([b, kills]) => ({ x: (b % 4096) * 2 + 1, z: Math.floor(b / 4096) * 2 + 1, kills }))
    .sort((a, b) => b.kills - a.kills || a.z - b.z || a.x - b.x)
    .slice(0, 6);
  const scripted = scriptedFor(ctx, waveIndex);
  const out: SimWaveContext = {
    missionId: o.missionId ?? o.map.id,
    mapName: o.map.name,
    biome: o.map.biome,
    difficulty: o.difficulty,
    waveIndex,
    waveCount: isEndless(o.waveCount) ? Infinity : Math.floor(o.waveCount),
    budget: Math.round(waveBudget(waveIndex, o.waveCount, ctx.diff) * ctx.fx.waveBudgetMult),
    stratagemBudget: Math.round(stratagemBudget(waveIndex, o.waveCount, ctx.diff) * ctx.fx.stratagemBudgetMult),
    allowedEnemies: availableEnemies(waveIndex, o.waveCount, o.allowedEnemies),
    allowedStratagems: allowedStratagems(ctx, waveIndex),
    entrances: g.entrances.map((e) => ({ id: e.id, pathLength: g.toHearth.dist[e.cell] < Infinity ? Math.round(g.toHearth.dist[e.cell] * 10) / 10 : 0, x: e.cx, z: e.cz })),
    airLanes: g.lanes.map((l) => l.id),
    hearth: { x: Math.floor(g.hearthX / CELL), z: Math.floor(g.hearthZ / CELL) },
    towers: s.towers.map((t) => ({ id: t.id, kind: t.kind, level: t.level, x: t.cx, z: t.cz, kills: t.kills, damage: Math.round(t.damage) })),
    damageByType,
    killsByTower: { ...acc.killsByTower },
    enemyPerformance,
    flyersSent: flyersSent(ctx),
    lanePressure,
    cores: { ...s.coreCounts },
    playerFlux: Math.floor(s.flux),
    killZones,
    memory: [],
    seed: (Math.imul(o.seed | 0, 0x9e3779b1) ^ Math.imul(waveIndex + 7, 0xc2b2ae35)) >>> 0,
  };
  if (ctx.fx.eliteChanceAdd > 0) out.eliteChanceAdd = ctx.fx.eliteChanceAdd;
  if (scripted) out.scripted = fromScript(ctx, scripted, waveIndex);
  return out;
}
