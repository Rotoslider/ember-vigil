# view/actors: Ember cores, drones, projectiles, zones

`createActorSystem(ctx): ViewSystem & { query: ActorQuery }`. Reads `sim.state` and sim events, never mutates the sim.
`query.corePosition` / `query.dronePosition` return the *drawn* position (smoothed), falling back to sim state.

| File | Role |
| --- | --- |
| `index.ts` | loads models, precompiles shaders, updates in order drones → cores → projectiles → zones |
| `rig.ts` | `RigBatch`: one InstancedMesh per material, posed on the GPU, plus one rest-pose shadow caster, LODs; immediate mode `begin/push/end`; nested `spin*` nodes |
| `models.ts` | GLB if present, else a procedural model built from library materials |
| `fxGlow.ts` | `GlowSprites` (halos with a minimum pixel size, optional see-through) and `GroundMarks` (depth-projected markings) |
| `fxVolume.ts` | `CloudVolume`: raymarched, depth-clipped cloud (spore fog, EMP storm cell) |
| `fxShells.ts` | `Shell` (EMP dome, hex cage, overclock wall) and `Pillar` (orbital beam) |
| `cores.ts`, `drones.ts`, `projectiles.ts`, `zones.ts` | one class per actor family |

## Worth knowing
- Cores: a state change keeps drawing from the old position and eases into the new pose (`off` decays), so slot →
  claws → deck → slot never pops. Home slots come from `world.anchors.coreSlots`, not the sim's own ring.
- The sim never updates `CoreState.px/py/pz`; `CoreActors.sample` derives the previous tick itself. Do not switch back to
  `lerpPos` for cores unless the sim is fixed.
- Core lights are the `core_idle` loop lights, so they share the vfx pool of 8 real lights (strongest win).
- `coreLost`: 1.15 s spiral into the portal; the `core_lost` burst is timed so its flash meets the core.
- Drones follow the sim through a critically damped spring and dock on `fx_pad<slot>`; without that anchor they use the
  sim's dock position. A towing drone is drawn 1.1 m higher than the sim says so the tether reads.
- Sentry `bullet` projectiles are not drawn: the tower system draws those shots as tracers.
- Orbital Lance: the vfx effect starts 0.6 s before the damage tick. `LOCK`, `SWEEP` and `NOMINAL_LEN` in `zones.ts`
  mirror `src/vfx/library/world.ts`; change both together.
- `GroundMarks` paint everything inside a vertical box (deck, props, tower tops). Add a kind in `MARK` and one shader branch.
- Zone pools: 5 clouds, 3 domes, 4 cages, 2 walls, 2 pillars. Beyond that a zone keeps its marks and particles only.
- Audio here: core events and hum, drones, impacts, mortar whistle, abilities, zones. The core alarm loop, screen
  danger and music belong to view/feedback.

## Stubbed
`drone_warden` uses the procedural model until its GLB lands (expected nodes: `spin*`, `tow_anchor`, optionally
`muzzle1` / `muzzle2`).
