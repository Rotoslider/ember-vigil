# src/render — render engine

`createEngine(canvas, { quality?, resolutionScale?, stats? }): RenderEngine` implements `EngineApi` (src/core/engine.ts)
on three.js `WebGLRenderer`. Import from `src/render`.

## Frame graph (`PostPipeline.ts`)
shadows + opaque scene (half-float, MSAA) -> depth copy -> GTAO + bilateral blur -> AO combine -> FX/DEBUG layers ->
distortion buffer -> light shafts (half res, depth-aware upsample) -> DoF -> bloom pyramid -> composite (refraction,
fringe, shafts, bloom, exposure, white balance, AgX/ACES, lift/gamma/gain, vignettes, flash) -> SMAA/FXAA ->
sharpen, grain, dither.

## Rules for other modules
- **Materials need no setup.** Shadows, fog and cloud shadows are injected by patching `THREE.ShaderChunk`
  (`globals.ts`), so standard/physical materials, `onBeforeCompile` materials and `InstancedMesh` all get them.
  Create the engine before the first material compiles. A raw `ShaderMaterial` only gets fog if it includes three's fog chunks.
- **Do not replace `scene.fog`** or add your own sun; use `setEnvironment`. `engine.sun` is cascade 0 (direction, colour).
- Distance fog starts behind the focus point (`FOG_CLEAR` × camera distance, in `Engine.ts`), so the playfield stays clear at every zoom; `FOG_SOFT` in
  `atmosphere.ts` caps how dense authored `fogDensity` values can get.
- `LAYERS.FX` (via `layers.set`): no shadows, no AO, not in the depth texture. Lit normally. Use for particles and beams.
- `LAYERS.SHADOW_ONLY`: drawn into the shadow cascades and nowhere else (merged or simplified casters).
- `LAYERS.DISTORTION`: output `rg` = screen-UV offset (additive blending). The pass is skipped when nothing visible uses it.
- Soft particles: `getDepthTexture()` has raw 0-1 depth in `r`; `depthParams.value` = near, far, 1/width, 1/height
  (use `gl_FragCoord.xy * zw` as UV). The current frame's depth is ready when the FX layer draws.
  `setQuality`/`resize` may change its size; read `depthParams` by reference.
- `setEnvironment(env, sec)` blends from what is on screen, so it can be interrupted. The IBL refreshes every 0.1 s
  while blending, otherwise every 2-6 s.
- aurora, dusk and night pull the sun to their own elevation; `timeOfDay` has little effect on them.
  Key light elevation is clamped to at least 14 degrees so low suns still light the deck.

## Extras beyond the contract (`RenderEngine`)
`rig` (edge pan, state), `stats`, `atmosphere`, `envTransition`, `setTonemap('agx'|'aces')`,
`setDebugView('none'|'ao'|'shafts'|'bloom'|'distortion')`, `showStats(on)`, `lightning(strength)`,
`setShadowBounds(minY, maxY)`, `profileGpu(on)` + `gpuPasses` (GPU ms per pass), `tune` (post constants).

## Level of detail (`lod/`)
```ts
const lods = requestLods(geometry, [0.01, 0.03, 0.08], { groupAttribute: 'aBone', vanish: true }, 'optional-cache-key');
mesh.geometry.index = lods.pick(viewDistance(x, y, z));      // coarsest level that is off by less than a pixel
castWithLod(shadowMesh, shadowLods, () => nearestDistance);  // each cascade picks its own
```
Levels are index buffers over the original vertices, made by meshoptimizer's simplifier (vendored in `lod/`, MIT) in two workers;
until they arrive the full mesh is drawn. Errors are metres. `lodView` holds camera, pixel size and tier bias (`lodPixels`).
Give each mesh its own geometry wrapper (`shareGeometry`) before swapping its index.

## Compiling ahead (`warm.ts`)
`compileForScene(engine, object)` compiles in parallel for the engine's HDR target, depth materials included. A plain
`renderer.compileAsync()` builds variants for the canvas colour space that are never used. Every lit program depends on the number
of point lights, so compile with the final light count.

## Point lights
All lights that are on travel in one uniform array (`evPoint`, at most 48) and shaders loop over them (`globals.ts`); lights that
are off cost nothing, and range is checked before any shading. Point lights cannot cast shadows.

## Where to tune
- `atmosphere.ts` `SKY_LOOKS`: all per-preset art direction (light, fog, clouds, shafts, grade). Plain numbers, lerped.
- `quality.ts`: everything a tier changes. `PostPipeline.tune`: AO, bloom, grain, shaft constants.
- `shaders/sky.glsl.ts`: clouds, aurora, nebula, planet. `CameraRig.ts`: input and shake. `Csm.ts`: cascades.

## Dev page
`/dev/render.html?sky=space&view=hero&stats=1` — all parameters are listed at the top of `src/dev/render.ts`.
`view=sky` looks up at the dome; `to=storm&dur=6` runs a transition; `__dev.bench(60)` times GPU-synced frames.
Tests: `npx vitest run src/render`.

@@PERF@@

Measured at 3840x2160, ultra, showcase scene (~1450 draws, RTX PRO 6000 Max-Q, GPU shared with other jobs):
clear 12.2 ms, storm 11.1 ms, aurora 11.4 ms, space 13.7 ms.

## Known limits
- MSAA + SMAA, no temporal AA: very fine alpha-tested detail can shimmer in motion.
- Transparent objects on the default layer are drawn before AO and write no depth, so AO of what is behind shows through.
- Lights are given the FX/DEBUG layer bits automatically every frame.
