# src/world: the place a mission happens in

`buildWorld(map, ctx, { applyEnv?, onProgress? }): Promise<World>` joins `terrain/` (nature) and `platform/` (colony) behind the
`WorldApi` contract. Each has its own README. `envForMap(map)` is the environment a map wants.

- **Quality**: the lower of `ctx.quality` and the engine's own tier is used. A tier is fixed at build time; rebuild to change it.
- **Lights**: every world of a tier has the same number of point lights (`WORLD_LIGHTS`), because lit shaders are compiled for an
  exact count. Portals, Hearth, beacons and glowing pools come first, lamp posts share the rest, dark lights fill up. If you add a
  point light to a world, it takes one from the lamp posts.
- **Shaders** are compiled before the world enters the scene (`compileForScene`), so a loading screen keeps moving.
- **Shadow slab**: `buildWorld` tells the engine which heights need close-up shadows (deck −9 m … +12 m).
- `staticMeshes.ts`: LOD, merging and shadow baking for scenery that never moves. A mesh handed to `ShadowBake` must stay put.
