/**
 * Throughput bench: 300 enemies + 60 towers, must exceed 3000 ticks/s.
 *   npx tsx src/sim/bench.ts            (prints ticks/s; exit code 1 below the bar)
 * Runs as plain ESM on purpose: inside vitest every cross-module binding goes through the test
 * runner's export getters, which makes the hot loops ~4× slower than in the shipped build.
 */
import { CELL, TOWER_KINDS } from '../core/types';
import { mkSandbox, place, run, spawn } from './testkit';

export interface BenchResult { ticksPerSecond: number; enemies: number; towers: number }

export function runBench(rounds = 20, ticksPerRound = 100): BenchResult {
  const sim = mkSandbox({ startFlux: 1e7 });
  const map = sim.options.map;
  let n = 0;
  for (let z = 0; z < map.height && n < 60; z++) {
    for (let x = 0; x < map.width && n < 60; x++) {
      if (map.cells[z][x] === 'B' && sim.build(TOWER_KINDS[n % TOWER_KINDS.length], x, z) !== null) n++;
    }
  }
  run(sim, 8);
  const mix = [
    'thrall', 'skitter', 'husk', 'thrall', 'skitter', 'dart', 'warder', 'thrall', 'skitter', 'manta',
    'thrall', 'husk', 'mender', 'skitter', 'thrall', 'crusher', 'skitter', 'shade', 'hexer', 'brood',
  ] as const;
  for (let i = 0; i < 300; i++) {
    const e = spawn(sim, mix[i % mix.length], i % 2 ? 'A' : 'B');
    e.hp = e.maxHp = 1e12; // nobody dies ...
    e.speedBase *= 0.1; // ... and nobody gets to leave during the measurement: a constant 300 on the field
    if (!e.flying) {
      const route = sim.pathPreview(i % 2 ? 'A' : 'B');
      const p = route[Math.floor((i / 300) * (route.length - 22))];
      place(sim, e, Math.floor(p.x / CELL), Math.floor(p.z / CELL));
    } else e.laneS = (i / 300) * 20;
  }
  run(sim, 10); // spread out + JIT warm-up
  let best = 0;
  for (let round = 0; round < rounds; round++) {
    const t0 = performance.now();
    for (let i = 0; i < ticksPerRound; i++) {
      sim.step();
      sim.drainEvents();
    }
    if (sim.state.outcome !== 'playing') break; // a finished sim steps for free: do not count it
    best = Math.max(best, ticksPerRound / ((performance.now() - t0) / 1000));
  }
  return { ticksPerSecond: Math.round(best), enemies: sim.state.enemies.length, towers: sim.state.towers.length };
}

const isMain = typeof process !== 'undefined' && !!process.argv[1] && /bench\.ts$/.test(process.argv[1]);
if (isMain) {
  const r = runBench();
  console.log(JSON.stringify(r));
  if (r.ticksPerSecond < 3000 || r.enemies < 295 || r.towers !== 60) process.exit(1);
}
