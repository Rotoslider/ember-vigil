# view-feedback — battle feedback and interaction holograms

```ts
const fb = createFeedbackSystem(ctx);   // ViewSystem & FeedbackApi (the view facade does this)
fb.setInteraction(view.interaction);    // same object every frame is fine; the game layer mutates it
```

The system reads `sim.state` and sim events and only calls contract APIs (vfx, audio, world, postfx, cameraRig).

## Files
- `index.ts` wires the parts. `shared.ts`: `ViewCull` (frustum test), `shakeAt` (distance falloff), `Schedule` (delayed beats, paused with the game; `gameLater` runs in game time for beats that belong to a vfx effect).
- `budget.ts`: token buckets and per-id cooldowns refilled in REAL time, so 4× speed never means 4× the particles.
- `enemyFx.ts`: spawns, impacts by damage type, shields, deaths (vfx, splat, scorch, impulse, shake), pulses, burrowing,
  boss phases, footsteps (from `query.enemies.onFootfall` when present, else by stride), movement sound loops.
- `enemyGlow.ts`: ground light pools in one instanced draw: magenta under every enemy (violet for flyers, amber for elites) and a ring in the
  signature colour under every tower. A light field on a coarse grid measures crowding: a packed group shares its light (`CROWD_CAP`).
- `worldFx.ts`: portal / Hearth / vent loops, creep per wave, storm strikes, gust fronts, ambience. Also gives vfx its ground sampler.
- `stakes.ts`: power level, danger vignette, alarm and red ping, core lost / returned, victory / defeat, music, listener, game speed.
- `stateMarks.ts`: small plates over cores that are not home, jammed / hexed / overclocked towers and the exit a core was lost through; one instanced
  draw. Every state has its own shape (table in `src/ui/README.md`, "Colour and second cues").
- `economy.ts`: merged `+flux` texts, wave start / clear, interest, ability-ready cue.
- `interaction.ts`: turns `InteractionState` into holograms, using
  - `tactical.ts`: one full-screen pass that projects rings, reticles, strips, brackets and lit cells through scene depth
    (drapes over steps; a deck height map keeps it off towers and units; hidden when nothing is shown),
  - `routes.ts`: chevron ribbons along `sim.pathPreview` (full while placing, dim between waves) and the exit route; a changed
    route wipes in from its entrance while the old one fades,
  - `ghost.ts`: the real Mk I model as a hologram, `marks.ts`: refusal label, target line and lock bracket.

## Who plays what (to avoid doubles)
Towers own weapon, build, upgrade and sell effects. Actors own core bursts and sounds, projectile blasts (with scorch and
impulse), ability and stratagem zones. This system owns everything listed above. On `coreLost` / `coreReturned` it adds only the
base-wide reaction. The game layer must not drive `audio.music`, `setListener`, `setGameSpeed`, `setPower` or `setDanger` itself.

## Notes
- Shake is not multiplied by `Settings.cameraShake`; the camera rig's own `shakeScale` must be set by the app.
- `Settings.colorblind` switches the state colours in `../shared/palette.ts` (cores, bars, building, marks, alarm waves) at once; `Settings.showDamageNumbers` turns on damage numbers.
- `world.setCreep` lays permanent decals, so creep grows in steps of at least 9 % at wave start.
- Optional extras used when present: `vfx.setGroundSampler`, `engine.lightning`, `world.platform.fxAnchors`,
  `world.terrain.heightAt`, `audio.music.setThreat`.

Verify: `npx vitest run src/view/feedback`; `/dev/mission.html`, then set fields on `__dev.view.interaction` from the console.
