# src/world/terrain — the natural world below the platform

```ts
const terrain = await buildTerrain(map, ctx, footprint?);  // footprint defaults to every non-'.' cell
scene.add(terrain.root);
engine.onUpdate((dt, t) => terrain.update(dt, t));         // required: drives field, wind, liquids, life
```

`TerrainHandle`: `root`, `heightAt(x,z)` (matches the mesh), `setPower(0–1)`, `scorch`, `trail`, `impulse`,
`setCreep(entranceId, 0–1)`, `field`, `preset`, `liquidLevel` (null = none), `size`, `dispose()` (idempotent).
`BIOME_PRESETS[biome]` holds the default `EnvSettings`, palette, liquid, prop/cover rules and ambient life.
The caller applies the environment (`{ ...BIOME_PRESETS[b].env, ...map.env }`); terrain never does.

## Sampling the ReactiveField elsewhere
Inject `REACTIVE_GLSL` (also `field.glsl`), spread `field.uniforms` into the material's uniforms, then
`reactiveSample(world.xz)` = x scorch, y trail, z creep, w heat; `reactiveWind(world.xz)` = xy push, z magnitude.
Textures ping-pong: keep the uniform *objects*, do not copy `.value`.

## Files
`heightfield` (seeded shape, basin, channels) · `terrainMesh` · `terrainMaterial` (layers + shared reactive response) ·
`liquid` (water/ice/lava) · `reactiveField` · `props` + `proceduralProps` + `propMaterial` · `groundCover` ·
`life` (motes, fog banks, devils, lightning, lava glow + shimmer) · `orbital` (station + asteroids) · `biomes` (art direction).

## What is drawn, and how much of it
- Surface: 128-cell tiles over one vertex buffer; a tile drops to every 2nd / 4th / 8th vertex when height error and cell size stay
  small on screen (`ERROR_PIXELS`, `CELL_PIXELS`); skirts close the cracks. Shadows come from separate half-resolution tiles.
- Ground cover (`scatter.ts` `CoverField`): square chunks, three blade meshes by distance, density falling beyond `FALLOFF.full`
  metres (groundCover.ts). The vertex shader shrinks instances before the cut and widens the rest; change both formulas together.
  Cover never casts shadows.
- Props (`PropField`): culled one by one whenever the camera moves, three levels of detail, coarser casters within `SHADOW_DISTANCE`.
- Creep crystals are not drawn before the first creep.

## Props
A rule lists candidate GLB names, tried with suffixes (`_a`, `_1`, `_01`, …). Existing GLBs replace the procedural
stand-ins automatically. Shared landmarks (dropship, dish, crates, barrels) appear only once their GLB exists.

## Good to know
- Fog reads very differently per sky. `ashfall` multiplies density by 2.5: keep caldera `fogDensity` near 0.0006;
  0.004 washes the lava out.
- Karst towers / cones start about 60 m from the footprint, so cinematic cameras beyond that should check `heightAt`.
- Orbital has no ground: `heightAt` returns the keel underside (constant), so pillars end inside the station lattice.

Dev page: `/dev/terrain.html?biome=<id>&seed=&cam=gameplay|hero|top|wide&demo=1` (all params in `src/dev/terrain.ts`).
Tests: `npx vitest run src/world/terrain`.
