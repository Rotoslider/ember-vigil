/** createSim(): wires the modules into the fixed-step loop, the command surface and checkpoints. */
import { SIM_DT } from '../core/types';
import type { AbilityKind, TargetingMode, TowerKind, Vec2, WavePlan } from '../core/types';
import { Rng } from '../core/util';
import {
  DIFFICULTY, INTEREST, computeScore, interestGain, interestRate, mutatorEffects, mutatorScoreMult, resolveEffects,
  startFlux, techEffects,
} from '../data';
import { addFlux } from './combat';
import { countCores, initCores, updateCores } from './cores';
import type { Ctx, SimPrivate } from './ctx';
import { deepClone, emit, hashData, newStats, newWaveStats } from './ctx';
import { syncDrones, updateDrones } from './drones';
import { beginEnemyTick, rebuildBuckets, updateEnemies } from './enemies';
import { Grid } from './grid';
import { updateProjectiles } from './projectiles';
import { RULES } from './rules';
import { TARGETING_MODES, build, canBuild, sell, towerInfo, towerPreview, updateTowers, upgrade } from './towers';
import type {
  BuildCheck, HitRecord, SimEvent, SimOptions, SimSnapshot, SimState, SimSummary, SimWaveContext, TowerInfo, TowerPreview, WavePreviewEntry,
} from './types';
import {
  callNextWave, emptyWaveRuntime, finishWaveTick, initWaves, resolvePlan, setWavePlan, updateWaves, waveContext, wavePreview,
} from './waves';
import { initAbilities, updateAbilities, updateZones, useAbility } from './zones';

export interface Sim {
  /** Plain data the renderer reads every frame. Object identity is stable for the life of the sim. */
  readonly state: SimState;
  readonly options: Readonly<SimOptions>;
  /** Advance exactly SIM_DT (no-op once the outcome is decided). */
  step(): void;
  /** Events since the last drain, in emission order. */
  drainEvents(): SimEvent[];

  canBuild(kind: TowerKind, cx: number, cz: number): BuildCheck;
  /** Returns the new tower id, or null when canBuild refuses. */
  build(kind: TowerKind, cx: number, cz: number): number | null;
  upgrade(towerId: number): boolean;
  sell(towerId: number): boolean;
  setTargeting(towerId: number, mode: TargetingMode): void;
  /** x/z world metres. dirX/dirZ only matter for orbital_lance (strip direction). */
  useAbility(kind: AbilityKind, x: number, z: number, dirX?: number, dirZ?: number): boolean;
  callNextWave(): boolean;
  /**
   * Hold the countdown to the next wave, or let it run again. For a player that decides between waves without stopping the
   * world (the council, src/game/comms/council.ts). No effect while a wave is running; a wave that starts ends the hold.
   */
  holdNextWave(on: boolean): void;

  getWaveContext(waveIndex: number): SimWaveContext;
  /** Supply/replace the plan of a future wave (ignored for waves that already started). Used verbatim. */
  setWavePlan(plan: WavePlan): void;
  /** The plan that will run / ran for a wave (explicit, scripted-scaled or fallback), or null out of range. */
  getWavePlan(waveIndex: number): WavePlan | null;
  /** Aggregated unit list of a wave for the HUD; null under Fog of War or out of range. */
  wavePreview(waveIndex: number): WavePreviewEntry[] | null;

  /** Current ground route entrance → Hearth as cell centres (world x/z). Empty for unknown ids. */
  pathPreview(entranceId: string): Vec2[];
  /** Route Hearth → nearest exit (what a carrier will walk). */
  exitPreview(): Vec2[];
  towerStats(towerId: number): TowerInfo | null;
  /** What a new tower of this kind would do (Mk I, tech and mutators applied). */
  towerPreview(kind: TowerKind): TowerPreview;
  /** Tower id standing on a cell (0 = none). */
  towerAt(cx: number, cz: number): number;
  /** Surface height (m) at a world position, ramps included. */
  heightAt(x: number, z: number): number;
  summary(): SimSummary;

  snapshot(): SimSnapshot;
  restore(s: SimSnapshot): void;
  /** Hash of the complete simulation state (determinism checks). */
  hash(): number;
}

const INTERNALS = new WeakMap<Sim, Ctx>();
/** Test/bench hook: the internal context of a sim. Not part of the public surface (not exported from index). */
export function internalsOf(sim: Sim): Ctx {
  const ctx = INTERNALS.get(sim);
  if (!ctx) throw new Error('not a sim created by createSim');
  return ctx;
}

function freshPrivate(): SimPrivate {
  return {
    nextEnemyId: 1, nextTowerId: 1, nextProjectileId: 1, nextDroneId: 1, nextZoneId: 1,
    plans: {}, resolved: {}, wave: emptyWaveRuntime(), cur: newWaveStats(0), last: null,
    interestT: INTEREST.tick, hitFlush: 0,
  };
}

export function createSim(opts: SimOptions): Sim {
  const options: SimOptions = deepClone(opts);
  const map = options.map;
  const grid = new Grid(map);
  const diff = DIFFICULTY[options.difficulty] ?? DIFFICULTY.warden;
  const fx = resolveEffects([...mutatorEffects(options.mutators ?? []), ...techEffects(options.tech ?? []), options.effects ?? {}]);
  const coreTotal = fx.coreCountSet || Math.max(1, map.coreCount + diff.coreDelta + fx.coreCountAdd);

  const state: SimState = {
    tick: 0, time: 0, outcome: 'playing',
    flux: startFlux(options.startFlux, diff, fx.startFluxAdd), score: 0, interestRate: 0, interestIn: INTEREST.tick,
    enemies: [], towers: [], cores: [], projectiles: [], drones: [], zones: [], abilities: [],
    wave: { index: -1, total: 0, inProgress: false, countdown: 0, countdownTotal: 0, alive: 0, remaining: 0, total_units: 0, time: 0, canCallEarly: false, earlyBonus: 0 },
    coreCounts: { total: 0, home: 0, loose: 0, carried: 0, lost: 0 },
    stats: newStats(),
    hearth: { x: grid.hearthX, y: grid.hearthY, z: grid.hearthZ },
    fogOfWar: fx.fogOfWar > 0, night: fx.night > 0, towerLimit: fx.towerLimit, pathVersion: 0,
  };
  const ctx: Ctx = {
    opts: options, map, grid, fx, diff, mutatorScoreMult: mutatorScoreMult(options.mutators ?? []),
    state, priv: freshPrivate(), rng: new Rng(options.seed), events: [],
    enemyById: new Map(), towerById: new Map(), coreById: new Map(),
    buckets: Array.from({ length: grid.n }, () => []), touched: [], pending: [], towersDirty: false,
  };
  initCores(ctx, coreTotal);
  for (const c of state.cores) ctx.coreById.set(c.id, c);
  initAbilities(ctx);
  initWaves(ctx);
  state.interestRate = interestRate(diff, state.coreCounts.home, state.coreCounts.total, fx.interestMult);

  function updateScore(): void {
    const st = state.stats;
    state.score = computeScore({
      threatKilled: st.threatKilled, wavesCleared: st.wavesCleared, flawlessWaves: st.flawlessWaves,
      coresKept: state.coreCounts.total - state.coreCounts.lost, victory: state.outcome === 'victory',
      earlySeconds: st.earlySeconds, difficulty: diff, mutatorMult: ctx.mutatorScoreMult,
    });
  }

  function endGame(outcome: 'victory' | 'defeat'): void {
    state.outcome = outcome;
    updateScore();
    emit(ctx, {
      type: 'gameOver', outcome, coresKept: state.coreCounts.total - state.coreCounts.lost,
      coresTotal: state.coreCounts.total, score: state.score, wave: state.wave.index,
    });
  }

  /** Remove the dead, add units born this tick, flush aggregated hit events. */
  function sweep(): void {
    const enemies = state.enemies;
    let w = 0;
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (e.dead) ctx.enemyById.delete(e.id);
      else enemies[w++] = e;
    }
    enemies.length = w;
    if (ctx.pending.length) {
      for (const e of ctx.pending) if (!e.dead) enemies.push(e);
      ctx.pending.length = 0;
    }
    if (++ctx.priv.hitFlush >= RULES.hitFlushTicks) {
      ctx.priv.hitFlush = 0;
      let hits: HitRecord[] | null = null;
      for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i];
        if (e.hitAcc <= 0 && e.hitShieldAcc <= 0) continue;
        (hits ??= []).push({ id: e.id, x: e.x, y: e.y, z: e.z, amount: e.hitAcc, shield: e.hitShieldAcc, damageType: e.hitType });
        e.hitAcc = 0;
        e.hitShieldAcc = 0;
      }
      if (hits) emit(ctx, { type: 'enemyHit', hits });
    }
  }

  function fogVisibility(): void {
    if (!state.fogOfWar || state.tick % RULES.fogTicks !== 0) return;
    const towers = state.towers;
    for (const e of state.enemies) {
      let seen = false;
      for (let k = 0; k < towers.length && !seen; k++) {
        const t = towers[k];
        if (t.state === 'building') continue;
        const dx = e.x - t.x;
        const dz = e.z - t.z;
        seen = dx * dx + dz * dz <= t.range * t.range;
      }
      e.visible = seen;
    }
  }

  function step(): void {
    if (state.outcome !== 'playing') return;
    state.tick++;
    state.time = state.tick * SIM_DT;
    beginEnemyTick(ctx);
    updateWaves(ctx);
    updateAbilities(ctx);
    updateZones(ctx);
    updateTowers(ctx);
    updateProjectiles(ctx);
    updateDrones(ctx);
    ctx.towersDirty = false;
    updateEnemies(ctx);
    updateCores(ctx);
    sweep();
    fogVisibility();
    // economy
    const priv = ctx.priv;
    const cc = state.coreCounts;
    // No interest while the next wave is held back: a long council must not pay.
    if (!state.wave.held) priv.interestT -= SIM_DT;
    if (priv.interestT <= 1e-9) {
      priv.interestT += INTEREST.tick;
      const rate = interestRate(diff, cc.home, cc.total, fx.interestMult);
      const gain = interestGain(state.flux, diff, cc.home, cc.total, fx.interestMult);
      if (gain > 0) addFlux(ctx, gain, 'interest');
      emit(ctx, { type: 'interest', amount: gain, rate });
    }
    state.interestIn = priv.interestT;
    state.interestRate = interestRate(diff, cc.home, cc.total, fx.interestMult);
    // outcome
    if (cc.lost >= cc.total) {
      finishWaveTick(ctx, true);
      endGame('defeat');
      return;
    }
    const cleared = finishWaveTick(ctx);
    if (cleared && state.wave.total > 0 && state.wave.index + 1 >= state.wave.total) {
      endGame('victory');
      return;
    }
    updateScore();
  }

  function rebuildIndexes(): void {
    ctx.enemyById.clear();
    for (const e of state.enemies) ctx.enemyById.set(e.id, e);
    ctx.towerById.clear();
    grid.blocked.fill(0);
    grid.towerAt.fill(0);
    for (const t of state.towers) {
      ctx.towerById.set(t.id, t);
      const cell = t.cz * grid.w + t.cx;
      grid.towerAt[cell] = t.id;
      if (grid.walk[cell]) grid.blocked[cell] = 1;
    }
    grid.recompute();
    ctx.coreById.clear();
    for (const c of state.cores) ctx.coreById.set(c.id, c);
    ctx.pending.length = 0;
    rebuildBuckets(ctx);
  }

  const sim: Sim = {
    state,
    options,
    step,
    drainEvents(): SimEvent[] {
      const out = ctx.events;
      ctx.events = [];
      return out;
    },
    canBuild: (kind, cx, cz) => canBuild(ctx, kind, cx, cz),
    build(kind, cx, cz) {
      const id = build(ctx, kind, cx, cz);
      if (id !== null) syncDrones(ctx);
      return id;
    },
    upgrade: (towerId) => upgrade(ctx, towerId),
    sell: (towerId) => sell(ctx, towerId),
    setTargeting(towerId, mode) {
      const t = ctx.towerById.get(towerId);
      if (!t || !TARGETING_MODES.includes(mode)) return;
      t.targeting = mode;
      if (t.kind !== 'lance') t.targetId = 0;
    },
    useAbility: (kind, x, z, dirX, dirZ) => useAbility(ctx, kind, x, z, dirX, dirZ),
    callNextWave: () => callNextWave(ctx),
    holdNextWave(on) {
      if (!state.wave.inProgress) state.wave.held = on;
    },
    getWaveContext: (waveIndex) => waveContext(ctx, Math.max(0, Math.floor(waveIndex))),
    setWavePlan: (plan) => setWavePlan(ctx, plan),
    getWavePlan(waveIndex) {
      if (!Number.isInteger(waveIndex) || waveIndex < 0) return null;
      if (state.wave.total > 0 && waveIndex >= state.wave.total) return null;
      return deepClone(resolvePlan(ctx, waveIndex));
    },
    wavePreview: (waveIndex) => wavePreview(ctx, waveIndex),
    pathPreview(entranceId) {
      const p = grid.entrances.find((e) => e.id === entranceId);
      return p ? grid.trace(p.cell, grid.toHearth) : [];
    },
    exitPreview: () => grid.trace(grid.hearthCells[0], grid.toExit),
    towerStats: (towerId) => towerInfo(ctx, towerId),
    towerPreview: (kind) => towerPreview(ctx, kind),
    towerAt: (cx, cz) => (grid.inside(cx, cz) ? grid.towerAt[cz * grid.w + cx] : 0),
    heightAt: (x, z) => grid.heightAt(x, z),
    summary(): SimSummary {
      const st = state.stats;
      return {
        victory: state.outcome === 'victory', outcome: state.outcome,
        coresKept: state.coreCounts.total - state.coreCounts.lost, coresTotal: state.coreCounts.total,
        score: state.score, timeSec: state.time, kills: st.kills, fluxEarned: st.fluxEarned,
        towersBuilt: st.towersBuilt, wavesCleared: st.wavesCleared,
      };
    },
    snapshot(): SimSnapshot {
      return { version: 1, seed: options.seed, mapId: map.id, rng: ctx.rng.state, state: deepClone(state), priv: deepClone(ctx.priv) };
    },
    restore(snap: SimSnapshot): void {
      if (!snap || snap.version !== 1 || snap.mapId !== map.id) throw new Error('sim.restore: snapshot does not belong to this mission');
      const st = deepClone(snap.state);
      for (const k of Object.keys(state) as (keyof SimState)[]) delete (state as unknown as Record<string, unknown>)[k];
      Object.assign(state, st);
      // A snapshot from before the Embers were counted by the kind that took them: counted from nothing, never from "not a number".
      for (const k of Object.keys(state.stats.byEnemy) as (keyof typeof state.stats.byEnemy)[]) state.stats.byEnemy[k].coresTaken ??= 0;
      ctx.priv = deepClone(snap.priv) as SimPrivate;
      ctx.rng.state = snap.rng >>> 0;
      ctx.events = [];
      ctx.towersDirty = true;
      rebuildIndexes();
      countCores(ctx);
    },
    hash: () => hashData(ctx.priv, hashData(state, ctx.rng.state)),
  };
  INTERNALS.set(sim, ctx);
  return sim;
}
