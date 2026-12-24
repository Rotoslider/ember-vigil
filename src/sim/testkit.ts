/**
 * Helpers shared by the sim tests, the bench and balance tooling: a default mission, a naive
 * auto-builder and direct (internal) unit spawning. Not exported from index.ts.
 */
import { ABILITY_KINDS, CELL, TOWER_KINDS } from '../core/types';
import type { EnemyKind, SpawnGroup, StratagemUse, TowerKind, WavePlan } from '../core/types';
import { TOWERS } from '../data';
import { SAMPLE_MAP_A } from '../dev/sampleMaps';
import { spawnEnemy } from './enemies';
import type { SpawnOpts } from './enemies';
import { createSim, internalsOf } from './sim';
import type { Sim } from './sim';
import type { EnemyState, SimEvent, SimOptions } from './types';

export function mkSim(over: Partial<SimOptions> = {}): Sim {
  return createSim({
    map: SAMPLE_MAP_A, difficulty: 'warden', seed: 7, startFlux: 450, waveCount: 8, interWaveTime: 12,
    allowedTowers: [...TOWER_KINDS], allowedAbilities: [...ABILITY_KINDS], mutators: [], tech: [], ...over,
  });
}

/** A sandbox: rich, and the first wave never starts on its own. */
export function mkSandbox(over: Partial<SimOptions> = {}): Sim {
  return mkSim({ startFlux: 100000, interWaveTime: 1e6, ...over });
}

export function plan(index: number, groups: SpawnGroup[], stratagems: StratagemUse[] = []): WavePlan {
  return { index, groups, stratagems, source: 'script' };
}

export function group(kind: EnemyKind, count: number, entrance = 'A', interval = 0.6, delay = 0): SpawnGroup {
  return { kind, count, interval, delay, entrance };
}

/** Step `seconds` of sim time; returns every event raised. */
export function run(sim: Sim, seconds: number): SimEvent[] {
  const out: SimEvent[] = [];
  const n = Math.round(seconds * 30);
  for (let i = 0; i < n; i++) {
    sim.step();
    const ev = sim.drainEvents();
    for (let k = 0; k < ev.length; k++) out.push(ev[k]);
  }
  return out;
}

/** Step until `pred` holds (checked after every tick) or `maxSeconds` pass. Returns the events. */
export function runUntil(sim: Sim, pred: (events: SimEvent[]) => boolean, maxSeconds = 300): SimEvent[] {
  const out: SimEvent[] = [];
  const n = Math.round(maxSeconds * 30);
  for (let i = 0; i < n; i++) {
    sim.step();
    const ev = sim.drainEvents();
    for (let k = 0; k < ev.length; k++) out.push(ev[k]);
    if (pred(out)) break;
  }
  return out;
}

export const has = (events: SimEvent[], type: SimEvent['type']): boolean => events.some((e) => e.type === type);

/** Spawn a unit directly (outside any wave plan). */
export function spawn(sim: Sim, kind: EnemyKind, entrance = 'A', opts: Partial<SpawnOpts> = {}): EnemyState {
  return spawnEnemy(internalsOf(sim), kind, entrance, { wave: Math.max(0, sim.state.wave.index), cause: 'wave', ...opts });
}

/** Teleport a ground unit to a cell centre. */
export function place(sim: Sim, e: EnemyState, cx: number, cz: number): void {
  e.x = e.px = (cx + 0.5) * CELL;
  e.z = e.pz = (cz + 0.5) * CELL;
  e.y = e.py = sim.heightAt(e.x, e.z);
  e.cell = cz * sim.options.map.width + cx;
}

/** Build a tower and run until it is active. */
export function buildReady(sim: Sim, kind: TowerKind, cx: number, cz: number, level = 0): number {
  const id = sim.build(kind, cx, cz);
  if (id === null) throw new Error(`cannot build ${kind} at ${cx},${cz}: ${sim.canBuild(kind, cx, cz).reason}`);
  run(sim, 8);
  for (let l = 0; l < level; l++) {
    if (!sim.upgrade(id)) throw new Error(`cannot upgrade ${kind}`);
    run(sim, 8);
  }
  return id;
}

/** Build pads ordered by how close they sit to the entrance → Hearth routes. */
export function buildSpots(sim: Sim): { x: number; z: number }[] {
  const map = sim.options.map;
  const route: { x: number; z: number }[] = [];
  for (const e of map.entrances) route.push(...sim.pathPreview(e.id));
  const spots: { x: number; z: number; d: number }[] = [];
  for (let z = 0; z < map.height; z++) {
    for (let x = 0; x < map.width; x++) {
      if (map.cells[z][x] !== 'B') continue;
      let best = Infinity;
      for (const p of route) best = Math.min(best, Math.hypot(p.x - (x + 0.5) * CELL, p.z - (z + 0.5) * CELL));
      spots.push({ x, z, d: best + Math.hypot(x - map.hearth.x, z - map.hearth.z) * 0.15 });
    }
  }
  return spots.sort((a, b) => a.d - b.d || a.z - b.z || a.x - b.x);
}

const ORDER: TowerKind[] = ['sentry', 'scorch', 'sentry', 'lance', 'stasis', 'arc', 'rail', 'javelin', 'quake', 'mortar', 'beacon', 'dronebay'];

/** One decision of the naive auto-builder (call every ~20 ticks). `n` = towers it has built so far; returns the new n. */
export function autoBuildStep(sim: Sim, spots: { x: number; z: number }[], n: number): number {
  const s = sim.state;
  const kind = ORDER[n % ORDER.length];
  const spot = spots.find((p) => sim.towerAt(p.x, p.z) === 0);
  if (spot && s.flux >= TOWERS[kind].levels[0].cost + 60 && sim.build(kind, spot.x, spot.z) !== null) n++;
  else if (s.flux > 900) {
    const t = s.towers.find((v) => v.level < 2 && v.state === 'active');
    if (t) sim.upgrade(t.id);
  }
  if (s.coreCounts.loose > 1) sim.useAbility('recall_pulse', 0, 0);
  const carrier = s.enemies.find((e) => e.carrying > 0);
  if (carrier) sim.useAbility('orbital_lance', carrier.x, carrier.z, Math.sin(carrier.heading), Math.cos(carrier.heading));
  if (s.towers.length && s.wave.inProgress) sim.useAbility('overclock', s.towers[0].x, s.towers[0].z);
  return n;
}

/** Play with the naive auto-builder until the mission ends or `maxTicks` pass. Deterministic. */
export function autoPlay(sim: Sim, maxTicks: number, startN = 0, onEvents?: (events: SimEvent[]) => void): number {
  const spots = buildSpots(sim);
  let n = startN;
  for (let i = 0; i < maxTicks && sim.state.outcome === 'playing'; i++) {
    if (sim.state.tick % 20 === 0) n = autoBuildStep(sim, spots, n);
    sim.step();
    const ev = sim.drainEvents();
    if (onEvents) onEvents(ev);
  }
  return n;
}
