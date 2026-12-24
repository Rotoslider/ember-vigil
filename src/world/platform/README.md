# Colony platform (playfield)

```ts
const p = await buildPlatform(map, ctx, { groundHeightAt: (x, z) => terrain.heightAt(x, z) });
scene.add(p.root);            // each frame: p.update(dt, elapsed);  at the end: p.dispose()
```

`PlatformHandle` (types.ts) carries the WorldApi members (`cellToWorld`, `heightAt`, `pickCell`, `anchors`,
`setPower`, `showBuildGrid`, `setCellOccupied`) plus `footprint` (for the terrain), `grid` (PlatformGrid: ramps,
routes, walkable/buildable masks), `portals`, `fxAnchors` (vents, lamps, hearthFx), `stats`, `power`,
`isOnPlatform` and `settle()` (skip transitions, for screenshots/tests).
Options: `pillarDepth`, `groundHeightAt`, `forceProcedural`, `seed`.

## Files
- `grid.ts` pure grid maths: ramp rule, heights, exact ray picking, route fields (tested)
- `kit.ts` piece table: GLB when present, else procedural (`procDeck/procEdge/procBlocks/procLandmarks`, built with `geo.ts`)
- `assemble.ts` layout, then one InstancedMesh per piece and material
- `materials.ts`, `power.ts` power-driven emissives; the same maths in GLSL and JS keeps lenses and real lights in step
- `../staticMeshes.ts` LODs for kit pieces, Hearth and gates; merges the Hearth's and gates' static parts per material; replaces all
  static casters by one baked shadow mesh once the simplifier is done (gyro rings keep their own, they turn)
- `lights.ts` fixed pool of real lamp lights that follows the camera target, plus halos and light-pool decals
- `procLow.ts` low dressing for structure cells beside a path (at most `LOW_MAX`), partly built from the shared crates
- `centreline.ts` one line per lane for the chevrons; `guides.ts` draws them (cyan in, amber out, bright while the build grid shows); `overlays.ts` socket lights, bollards, build grid

## Behaviour worth knowing
- Nothing tall stands beside a path: low pieces next to walkable cells, blocks under 4 m in the second row, `path_light` instead of posts.
- Pads are raised: `cellToWorld` returns the pad top (0.25 m, or measured from `kit_pad_build.glb`).
- `showBuildGrid` `occupied` is a set of `cz * width + cx`, merged with cells set by `setCellOccupied`.
- Off the platform `heightAt` returns the lowest deck level; use `isOnPlatform` first.
- `light_strip` parts of GLBs are swapped for the platform's power-driven strip material. Other emissive palette
  materials follow `ctx.materials.uniforms.powerLevel`, which `update()` writes every frame.
- Retaining walls, path kerbs and thresholds, the Hearth court and bollards are always procedural (no art equivalent).

## Verify
`/dev/platform.html?map=sample|big&biome=…&view=game|top|low|hearth|gate|field|ramp|pad&power=0..1&grid=1&hover=cx,cz&towers=N&night=1&proc=1&hud=1`
and `npx vitest run src/world/platform`. The GLB path is tested with fake models only until the kit art lands.
