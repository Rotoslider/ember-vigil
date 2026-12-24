# sim — working notes (resume log)

Second engineer picked this up after an outage. Brief: docs/briefs/sim.md.

## Found on disk (kept, all typechecked)
- types.ts (state/event/snapshot types), ctx.ts (shared context, hash, clone), rules.ts (sim-local tuning),
  grid.ts (grid + Dijkstra flow fields + air lanes), combat.ts (damage/kill/stun/burn/jam),
  cores.ts (core lifecycle), enemies.ts (spawn, abilities, movement).

## Done by me
- (see bottom, updated per milestone)

## Plan / order
1. towers.ts (commands, aim, 11 attacks) + projectiles.ts + drones.ts
2. zones.ts (timed zones + Warden abilities)
3. waves.ts (countdown, plans, fallback planner, 10 stratagems, wave clear, WaveContext)
4. sim.ts (createSim, step order, queries, snapshot/restore) + index.ts
5. tests (sim.test.ts), bench, README.md

## Status
- [x] 1 towers/projectiles/drones (written, typechecks, NOT yet exercised by tests)
- [x] 2 zones/abilities (same)
- [x] 3 waves (same)
- [x] 4 sim/index (same; `internalsOf(sim)` in sim.ts is the test hook)
- [ ] 5 tests/bench/README
