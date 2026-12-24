# view/towers: towers and their weapons

`createTowerSystem(ctx): ViewSystem & { query: TowerQuery }`. Views are reconciled against `sim.state.towers` every frame;
events only trigger one-shots, so `resync()` and dropped events are safe.

| File | Role |
| --- | --- |
| `index.ts` | System: loads 33 models, reconcile, event routing, construction scaffold, `TowerQuery`, resync / dispose |
| `rig.ts` | Parses a GLB once into a `RigModel` (bones, parts, roles) plus a merged rest pose for the hologram |
| `batch.ts` | `ModelBatch`: parts merged per material (paint, metal, lamps and screens as one FX composite) and posed on the GPU (`../shared/rigTexture.ts`: matrix + glow per part), one merged shadow caster, LODs by the nearest tower; a batch without towers frees its buffers after 30 s. `warmupGroup` compiles all tower shaders during loading |
| `view.ts` | `TowerView`: aim, idle scan, recoil, spins, `anim_*`, glow, jam droop, build / sell animation |
| `weapons.ts` | Muzzle flashes, tracers, beams, cones, fields, lightning, markers and their audio |
| `holo.ts` | Construction hologram (complete while the battle is paused), pad / scan rings, arc charge orbs (immediate mode, FX layer) |
| `casings.ts` | Sentry brass |
| `standin.ts` | Contract-shaped procedural rigs, used only while a GLB is missing |

## Model conventions this code relies on
- `spin*` {axis, speed}; `anim_*` {motion, axis, dist | angle}; axes are Blender-local. 0 = as modelled, 1 = fully displaced.
- Quake hammer: `dist < 0` = modelled raised, slams down; `dist > 0` = modelled on the anvil, held raised. Lance `anim_*`
  follows the ramp, mortar cycles after a shot, dronebay opens for 2.6 s on `droneLaunch`, javelin / rail open while engaged.
- `glow*` names: `warn|status` blink; `heat|throat|pilot|barrel` follow weapon heat; everything else follows the tower's energy.
- `fx_eject*` ejects brass on the side of the firing barrel. `fx_charge` is the Rail's crackle point.
- `query.anchor(id, 'fx_pad2')` also finds `fx_pad`, `fx_pad001`, ... by order; unknown names fall back to fx_main, then the top.

## Ownership notes
- This system plays build_place / build_done / upgrade_done / sell and every weapon sound except `drone_launch` (view/actors).
- Quake calls `world.impulse`; shell and missile impacts belong to view/actors.
- Reads `TowerState.cooldown` (sim-internal, read-only) for the Rail charge-up and readiness glow.
- After editing or adding a GLB, reload: models are parsed in `init()`.
