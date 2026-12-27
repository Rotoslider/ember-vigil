# src/sim — deterministic headless simulation

The rules of EMBER VIGIL as a fixed-step (`SIM_DT` = 1/30 s) state machine. No three.js, no DOM, no
`Math.random` / `Date.now`; the only randomness is the seeded `Rng`. Reads every number from
`src/data`; sim-only tuning lives in `rules.ts`.

```ts
import { createSim } from '../sim';
import type { Sim, SimEvent, SimState } from '../sim';

const sim = createSim({
  map, difficulty: 'warden', seed: 1234, startFlux: mission.startFlux, waveCount: mission.waves.length,
  interWaveTime: mission.interWaveTime, allowedTowers, allowedAbilities, mutators: [], tech: profile.tech,
  scriptedWaves: mission.waves,            // optional; raw mission waves (the sim scales counts by difficulty)
});
sim.build('sentry', 16, 12);
// fixed-step loop (run 1/2/4 steps per 1/30 s for game speed; none while paused)
sim.step();
for (const ev of sim.drainEvents()) handle(ev);
render(sim.state, alpha);                  // interpolate p* → current with the frame alpha
```

Verify:

```bash
npx tsc --noEmit -p tsconfig.json 2>&1 | grep src/sim     # prints nothing
npx vitest run src/sim                                     # 50 tests (add --silent=false to see the bench line)
npx tsx src/sim/bench.ts                                   # 300 enemies + 60 towers → ticks/s (bar: 3000)
```

## Files

| File | What |
|---|---|
| `index.ts` | Public surface (everything below) |
| `sim.ts` | `createSim`, the tick order, queries, snapshot/restore; `internalsOf(sim)` test hook |
| `types.ts` | `SimOptions`, `SimState` and its entities, the `SimEvent` union, `SimSnapshot`, query results |
| `grid.ts` | Grid, elevation/ramps, Dijkstra flow fields, air lanes |
| `enemies.ts` | Spawning, statuses, enemy abilities, ground steering, flyers |
| `cores.ts` | Ember core lifecycle |
| `towers.ts` | build / upgrade / sell, targeting, aiming, the attack behaviours |
| `projectiles.ts`, `drones.ts` | Sentry rounds, Mortar shells, Javelin missiles; Drone Bay drones |
| `zones.ts` | Timed areas (EMP, fog, hex, burrow telegraph, orbital strip, overclock) + the Warden abilities |
| `waves.ts` | Countdown, spawn groups, the 10 stratagems, wave clear, fallback planner, `WaveContext` |
| `combat.ts` | Damage resolution (calls `resolveHit` from data), kills, bounty, stun/burn/jam |
| `rules.ts` | Sim-local tuning (`SIM_RULES`) |
| `testkit.ts`, `bench.ts` | Test helpers, a naive auto-builder (`autoPlay`), the throughput bench |

## Public API

```ts
createSim(opts: SimOptions): Sim

interface Sim {
  readonly state: SimState;                 // identity is stable; arrays inside are replaced by restore()
  readonly options: Readonly<SimOptions>;
  step(): void;                             // exactly SIM_DT; no-op once outcome !== 'playing'
  drainEvents(): SimEvent[];

  canBuild(kind, cx, cz): BuildCheck;       // { ok, reason?, cost }
  build(kind, cx, cz): number | null;       // tower id
  upgrade(towerId): boolean;
  sell(towerId): boolean;
  setTargeting(towerId, mode: TargetingMode): void;
  useAbility(kind, x, z, dirX?, dirZ?): boolean;   // world metres; dir only for orbital_lance
  callNextWave(): boolean;                  // only during a countdown; pays the early bonus
  holdNextWave(on: boolean): void;          // the countdown stands, the world runs, no interest is paid; ends when a wave starts

  getWaveContext(waveIndex): SimWaveContext; // WaveContext + flyersSent (whole mission; enemyPerformance is one wave)
  setWavePlan(plan: WavePlan): void;        // future waves only; used verbatim (no scaling)
  getWavePlan(waveIndex): WavePlan | null;  // what will run / ran
  wavePreview(waveIndex): WavePreviewEntry[] | null;   // null under Fog of War

  pathPreview(entranceId): Vec2[];          // entrance → Hearth, cell centres in world units
  exitPreview(): Vec2[];                    // Hearth → nearest exit
  towerStats(towerId): TowerInfo | null;    // effective range/damage/dps, next mark, costs, sell value
  towerPreview(kind): TowerPreview;         // the same numbers for a tower not built yet (Mk I)
  towerAt(cx, cz): number;                  // tower id on a cell, 0 = none
  heightAt(x, z): number;                   // deck height incl. ramps
  summary(): SimSummary;                    // for MissionResult

  snapshot(): SimSnapshot;                  // plain data, structuredClone-safe
  restore(s: SimSnapshot): void;            // then drop transient visuals and rebuild from sim.state
  hash(): number;                           // full-state hash (determinism checks)
}
```

Also exported: `TARGETING_MODES`, `SIM_RULES`, `hashData`, and every type named in this file.

`BuildRefusal`: `'game over' | 'tower locked' | 'out of bounds' | 'not buildable' | 'occupied' |
'tower limit reached' | 'enemy in cell' | 'would block the path' | 'would trap enemies' | 'insufficient flux'`
(checked in that order, so a red ghost explains the placement before the price).

### Commands and time

Commands act immediately between steps (their events are queued for the next `drainEvents`).
Determinism: same options + the same commands on the same ticks ⇒ identical `hash()`. A snapshot
taken after a `checkpoint` event (emitted on the tick a wave starts) rewinds to that wave start.

### Tick order

`waves (countdown, spawns, stratagems) → ability cooldowns → zones → towers (Beacon auras, then targeting and fire) →
projectiles → drones → enemies (abilities, statuses, movement) → cores → sweep dead / flush hits →
interest → defeat / wave clear / victory → score`.

## State shape (`sim.state`)

Positions are world metres, +Y up. `px/py/pz` = position at the previous tick. `heading`/`yaw` =
`atan2(dx, dz)` (0 faces +Z, like the models). Fields listed under "internal" in `types.ts` are
bookkeeping: readable, not a contract.

| Field | Contents |
|---|---|
| `tick`, `time`, `outcome` | `'playing' \| 'victory' \| 'defeat'` |
| `flux`, `score`, `interestRate`, `interestIn` | economy HUD |
| `enemies: EnemyState[]` | `id, kind, x y z, px py pz, heading, hp/maxHp, shield/maxShield, speedFactor, slow (0–0.7), burn (s left), shock (s left), marked (extra dmg fraction), carrying, cloaked, revealed, burrowed, elite, flying, mode ('advance' \| 'grab' \| 'flee'), visible (Fog of War), radius, entrance, wave, progress (0–1), hasted, enraged, escort (s left as shield-escort bearer), phase (boss)` |
| `towers: TowerState[]` | `id, kind, level (0–2), cx cz, x y z, yaw, pitch, state ('building' \| 'upgrading' \| 'active' \| 'jammed'), progress, charge (arc: stored charges; lance: ramp 0–1; javelin: lock 0–1), targetId, kills, damage, targeting, range (effective now), firing (scorch/lance/drones), overclocked, fogged` |
| `cores: CoreState[]` | `id, slot, state ('home' \| 'carried' \| 'dropped' \| 'returning' \| 'towed' \| 'lost'), x y z, px py pz, carrierId, droneId (claimed or towing), rushing (Recall Pulse)` |
| `projectiles: ProjectileState[]` | `id, kind ('bullet' \| 'shell' \| 'missile'), towerId, towerKind, x y z, px py pz, vx vy vz, targetId, tx ty tz` |
| `drones: DroneState[]` | `id, towerId, slot, x y z, px py pz, heading, state ('docked' \| 'hunting' \| 'attacking' \| 'towing' \| 'returning'), targetId, coreId, firing` |
| `zones: ZoneState[]` | `id, kind ('emp' \| 'fog' \| 'overclock' \| 'orbital' \| 'burrow' \| 'hex'), x y z, radius, warning (telegraph s left), timeLeft, duration, dirX dirZ length width (orbital strip), towerId (hex)` |
| `abilities: AbilityState[]` | `kind, unlocked, cooldown, cooldownTotal, ready` |
| `wave: WaveStatus` | `index (−1 before the first), total (0 = endless), inProgress, countdown, countdownTotal, alive, remaining, total_units, time, canCallEarly, earlyBonus` |
| `coreCounts` | `total, home, loose, carried, lost` |
| `stats: SimStats` | totals, `damageByType`, `byTower[kind] {built, kills, damage}`, `byEnemy[kind] {spawned, killed, escaped, escapedWithCore, reachedHearth}` |
| `hearth`, `fogOfWar`, `night`, `towerLimit`, `pathVersion` | `pathVersion` bumps when the walkable grid changes — refresh path previews |

Stasis is a tower aura, not a zone: draw it from the Stasis tower's `range`. Flyers: `y` is their
altitude (they dip over the Hearth). Burrowed units keep moving in `enemies` with `burrowed: true`.

## Events (`SimEvent`, discriminated by `type`)

| Group | Events |
|---|---|
| Enemies | `enemySpawn {id, kind, x y z, entrance, elite, wave, cause: 'wave' \| 'stratagem' \| 'brood' \| 'summon'}` · `enemyHit {hits: HitRecord[]}` — aggregated, at most one record per enemy every 6 ticks: `{id, x y z, amount (hull), shield, damageType}` · `enemyDeath {id, kind, x y z, heading, towerId, towerKind, damageType, bounty, elite, carrying, flying}` · `enemyExit {id, kind, x y z, exitId, carrying}` · `shieldBreak {id, x y z, cause: 'damage' \| 'auraLost'}` · `cloakReveal {id, x y z, revealed}` · `burrowDive` / `burrowEmerge {id, x y z}` · `bossPhase {id, kind, phase, phases, x y z}` · `jamPulse {id, kind, x y z, radius, duration, towerIds}` (Hexer pulse, Seraph bombard) · `heal` (declared, not emitted — read `hp`) |
| Towers | `towerBuilt {id, kind, cx cz, x y z, cost, buildTime}` · `towerReady {id, kind, level}` (build or upgrade finished) · `towerUpgraded {id, kind, level (target), cost, buildTime}` (upgrade started) · `towerSold {id, kind, cx cz, x y z, refund}` · `towerJammed {id, duration, source: 'hexer' \| 'seraph' \| 'emp' \| 'hex'}` · `towerFire {id, kind, level, muzzle, x y z, tx ty tz, targetId, hits}` (sentry round, rail slug, mortar/javelin launch) · `beamStart {id, kind, targetId}` / `beamStop {id, kind}` (lance beam, scorch cone) · `chainLightning {id, level, points: Vec3[], targetIds}` · `pulse {id, level, x y z, radius, hits}` · `projectileSpawn {id, kind, towerId, x y z, tx ty tz, targetId, flight}` and `projectileHit {id, kind, towerId, x y z, radius, targetId, hits}` (shells and missiles only; sentry rounds are in `state.projectiles` and announced by `towerFire`) · `droneLaunch {id, towerId, x y z, task: 'hunt' \| 'tow'}` |
| Cores | `coreGrabbed {coreId, enemyId, from: 'hearth' \| 'loose', x y z}` · `coreDropped {coreId, enemyId, x y z}` · `coreReturning {coreId, x y z}` · `coreTowed {coreId, droneId, x y z}` · `coreReturned {coreId, slot, home}` · `coreLost {coreId, exitId, x y z, remaining}` |
| Waves | `waveCountdown {wave, seconds}` (at 30/20/10/5/4/3/2/1) · `checkpoint {wave}` · `waveStart {wave, source, taunt?, intent?, units, early}` · `waveClear {wave, bonus, flawless}` · `stratagem {kind, phase: 'warn' \| 'start' \| 'end', x y z, radius, duration, towerId?, enemyId?, entrance?}` |
| Economy / abilities | `fluxChanged {flux, delta, reason: 'bounty' \| 'interest' \| 'waveClear' \| 'earlyCall' \| 'build' \| 'upgrade' \| 'sell', x? y? z?}` · `interest {amount, rate}` · `abilityUsed {kind, x y z, dirX dirZ, radius, delay, duration}` · `orbitalStrike {x y z, dirX dirZ, length, width, hits}` (the impact, `delay` after `abilityUsed`) · `gameOver {outcome, coresKept, coresTotal, score, wave}` |

Stratagem phases: `emp_storm` warn → start → end; `tower_hex` warn → start → end; `spore_fog`
start → end; `burrow_strike` warn → start; the rest emit `start` only (`shield_escort` with the
bearer's `enemyId`, `enrage` when the threshold is crossed, `relay_runners` when the darts are released).

## Rules as implemented

- **Grid**: 8-neighbour Dijkstra fields to the Hearth and to the nearest exit, recomputed on
  build/sell; no corner cutting; orthogonal steps need |Δlevel| ≤ 1, diagonals need all four cells
  level. Ramp cells are never buildable. Static (tower-blind) copies serve burrowers.
- **Movement**: continuous steering toward the next field cell with a per-unit lane offset, light
  separation (re-evaluated every 3 ticks per unit), wall sliding; y from deck height and ramps. A unit
  stuck 12 s in one cell is nudged on. Flyers follow air lanes (synthesised entrance → Hearth → exit
  when the map has none) with lateral spread.
- **Cores**: exactly DESIGN §2. Units with no free core at the Hearth leave. Cores keep an immunity
  window only during Recall Pulse.
- **Towers**: offline while building and while upgrading (the old mark shows until done). Targeting
  re-evaluates every 4 ticks (Lance holds its target to keep its ramp). `first`/`last` rank by distance
  to the unit's current goal (Hearth, or exit when fleeing). Rail always strikes its locked target plus
  the nearest others on the line. Mortar leads its target partially. Javelin locks, then fires a salvo
  at distinct targets when it can. Drones: one drone per loose core (tow), others hunt carriers first.
- **Jam**: Overclocked towers shake jams off. Jammed Stasis/Beacon auras are down.
- **Waves**: a wave clears when nothing is alive or pending; loose cores may still be drifting home
  (they cannot be taken with no enemy on the field). `flawless` = no core lost in the wave.
  Unit-bringing stratagems scheduled after the field is empty fire at once; the others are dropped.
- **Plans**: explicit `setWavePlan` (verbatim) > `scriptedWaves` > built-in fallback planner. Authored waves go through
  `authoredWave()` of `src/data` once, when they are resolved: difficulty gates, counts × `difficulty.enemyCount` ×
  `waveBudgetMult` to the nearest unit, elite rolls for groups without an `elite` field. So `wavePreview`,
  `WaveContext.scripted` and the spawn agree, and nothing is rolled at the spawn. Never scale `WaveContext.scripted` again.
- **Bosses with cores** walk 20% slower for each one (`SIM_RULES.bossCarrySlow`), on top of the carrier speed. Towers do
  not prefer carriers by default; a test with that changed nothing (tools/balance/CAMPAIGN.md).
  `entrances[].pathLength` is in cells.
- **Effects**: every key of `src/data/effects.ts` is read (see `sim.ts`, `towers.ts`, `enemies.ts`,
  `waves.ts`, `zones.ts`); `night` and `fogOfWar` are surfaced as `state.night` / `state.fogOfWar`
  (+ `enemy.visible`) for the view.

## Stubbed / not done / worth knowing

- `heal` exists in the event union but is never emitted (healing is visible as rising `hp`).
- `WaveContext.memory` is always `[]` — the game layer fills nemesis memory in.
- Calling the next wave while one is still running is refused (no wave stacking).
- Fog of War hides nothing from towers; it only sets `enemy.visible` (towers define visibility).
- Enemies do not attack towers; the only tower-side harm is jamming.
- `towers.ts` (≈720 lines) and `enemies.ts` (≈670) are over the 600-line guideline.
- Balance has only been exercised by the naive auto-builder (`testkit.autoPlay`): it wins 8- and
  12-wave Warden games on `SAMPLE_MAP_A` without losing a core, so the early game is probably generous.
- The bench runs in a child Node process because vitest's module runner makes cross-module bindings
  ~4× slower than the shipped build (≈8000 ticks/s standalone vs ≈2700 inside vitest on the dev box).
