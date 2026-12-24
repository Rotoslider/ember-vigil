# sim — working notes (resume log)

Brief: docs/briefs/sim.md. Status: **all must-haves done, 50 tests green, README written.**

## History
- Engineer 1 (cut off): types.ts, ctx.ts, rules.ts, grid.ts, combat.ts, cores.ts, enemies.ts — all kept.
- Engineer 2 (this log): towers.ts, projectiles.ts, drones.ts, zones.ts, waves.ts, sim.ts, index.ts,
  testkit.ts, bench.ts, sim.test.ts, combat.test.ts, README.md. Small edits to the inherited files:
  `WaveRuntime.pendingSpawns`, `EnemyState.sepX/sepZ`, `hyp2/hyp3` helpers, staggered separation and
  enemy auras (perf), local aliases for imported tables.

## Done
- [x] 1 grid + flow fields + steering (inherited) — tested: maze refusal, trap refusal, recompute, ramps, lanes
- [x] 2 cores (inherited) — tested: full lifecycle, snatch, lost, defeat, no-core-leave, Recall Pulse
- [x] 3 towers: build/upgrade/sell, targeting modes, turn rates, all 11 attacks, projectiles, drones
- [x] 4 damage model, statuses, elites, all 8 enemy abilities, flyers
- [x] 5 waves: countdown, early call, groups, all 10 stratagems, clear, victory/defeat, fallback planner, WaveContext
- [x] 6 economy, score, all effect keys, three Warden abilities
- [x] 7 snapshot/restore + determinism hash
- [x] tests (sim.test.ts 19, combat.test.ts 31), bench (`npx tsx src/sim/bench.ts`, ≈5500–8700 ticks/s), README

## Verify
    npx tsc --noEmit -p tsconfig.json 2>&1 | grep src/sim     # nothing
    npx vitest run src/sim --silent=false

## If you continue from here (nice-to-have, none started)
- Split towers.ts (attacks vs commands) and enemies.ts (abilities vs movement) to get under 600 lines.
- Emit the declared `heal` event (throttled) if the view wants a heal VFX trigger.
- Balance pass with a real bot: the naive auto-builder wins Warden without losing a core.
- A director integration test (HeuristicDirector → setWavePlan) was run by hand and works; not committed
  because it would make the sim suite depend on src/director.
