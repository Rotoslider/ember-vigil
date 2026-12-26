# src/render — render engine

`createEngine(canvas, { quality?, resolutionScale?, stats? }): RenderEngine` implements `EngineApi` (src/core/engine.ts)
on three.js `WebGLRenderer`. Import from `src/render`. `quality` may be a function of the graphics device, which is known only once the
context exists: the app starts on Low where the device is slow by its kind.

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
`setShadowBounds(minY, maxY)`, `setFrameRateHold(on)`, `freezeFrameRateHold(frozen)`, `frameRateHold` (on, scale, spent, busy; the same object at every call, so it can be asked every frame), `profileGpu(on)` + `gpuPasses` (GPU ms per pass), `tune` (post constants),
`device` (below), `onFrameTime(fn)`: the interval of every frame of the engine's own loop in ms, as the browser gives it; frames stepped by hand are not reported.

## The graphics device (`device.ts`)
`engine.device` is `{ name, api, kind }` (`GraphicsDevice` in src/core/types.ts): what `WEBGL_debug_renderer_info` (or `gl.RENDERER`, in Firefox) says, as a
short name ("Intel UHD Graphics 770"), the drawing interface where the text tells it, and `software | integrated | separate | unknown`.
`describeDevice(text)` is text handling only; every form it reads is a row in `device.test.ts`. Intel under Mesa (Linux) is told by Mesa's code name in
brackets, not by the name: Mesa calls cards and chips alike "Intel(R) Graphics" (`(BMG G21)` is a card, `(RPL-P)` a processor), and the built-in graphics of
2026 "Arc B390" (`(PTL)`). **When the name does not settle the kind, it is
`unknown`**: the kind decides whether the player is told that the browser draws with the wrong chip, and a wrong warning is worse than none.
The name is for the screen and the performance report. It is not in `UiState` and must not go to the game server or a language model.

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
All lights that are on (at most 48) sit in one uniform buffer, and once a frame `binPointLights` sorts them into 40x22 screen tiles
(a small integer texture). A lit fragment reads the list of its tile, about five lights, and skips those out of range or behind the
surface before any shading (`globals.ts`). Lights that are off cost nothing. Point lights cannot cast shadows. Uniform-buffer
binding point 0 belongs to this buffer: do not use three's `uniformsGroups`.

## Holding the frame rate (`governor.ts`)
`setFrameRateHold(true)` lets the engine draw the opaque scene at 70-100% of the chosen resolution, in steps of 4%, when the GPU
cannot keep up; `freezeFrameRateHold(paused)` keeps the current value; `renderScaleNow()` (import it from `render/governor`, which
pulls in nothing) is the factor in use. `busy` says that it is still lowering the resolution, `spent` that it is at 70% or that frames are too long
to measure; a rest after four steps that bought nothing is neither. The app turns it on with `Settings.holdFrameRate` (default on); it is never active in frames stepped by hand. Targets keep
their size and a corner of the scene target is used, because new targets cost a third of a second. The depth copy and the AO
combine enlarge the scene again; effects, bloom, the interface and level of detail stay at the full resolution.

## Draw order (`drawOrder.ts`)
Opaque: units and view, platform, plants and props, ground, sky; inside a group three's order (material, then front to back).

## Where to tune
- `atmosphere.ts` `SKY_LOOKS`: all per-preset art direction (light, fog, clouds, shafts, grade). Plain numbers, lerped.
- `quality.ts`: everything a tier changes, plus `finePixels`: fewer shadow filter taps above 1800 lines. `PostPipeline.tune`: AO, bloom, grain, shaft constants.
- `shaders/sky.glsl.ts`: clouds, aurora, nebula, planet. `CameraRig.ts`: input and shake. `Csm.ts`: cascades.

## Dev page
`/dev/render.html?sky=space&view=hero&stats=1` — all parameters are listed at the top of `src/dev/render.ts`.
`view=sky` looks up at the dome; `to=storm&dur=6` runs a transition; `__dev.bench(60)` times GPU-synced frames.
Tests: `npx vitest run src/render`.

## What a frame costs
`node tools/perf.mjs` (options at the top of the file: `--biomes --quality --size --cam --draws --passes --cpu --soak --leaks --root`) steps a
real battle by hand (about 135 enemies, 31 towers) from a private Vite server. Triangles include every shadow cascade.

| ultra, 2560x1440, gameplay camera | before: M tris / calls | after: M tris / calls |
| --- | --- | --- |
| verdant | 62.3 / 1791 | 6.1 / 794 |
| glacier | 44.8 / 1784 | 4.1 / 716 |
| dunes | 47.1 / 1782 | 4.6 / 696 |
| caldera | 54.4 / 1779 | 4.5 / 716 |
| orbital | 31.1 / 1749 | 3.5 / 586 |

"Before" was measured without the biome props and kit GLBs, which landed while this was done; with the same art verdant was at
5.4 M / 713. The low `hero` camera cost 11.4 M / 835 in verdant (was 62.1 M / 1768), measured before that art: near enemies and towers keep full detail there.

| other tiers | verdant | caldera | target |
| --- | --- | --- | --- |
| high, 3840x2160 | 3.8 M / 782 | 3.1 M / 713 | 3 M |
| medium, 2560x1440 | 2.0 M / 649 | 1.8 M / 593 | 1.5 M |
| low, 1920x1080 (renders 1536x864) | 1.7 M / 578 | 1.4 M / 543 | |

GPU times from an idle machine, 4K included, are in NOTES.md ("4K pass"). Older ones follow.

Times come from a machine shared with many other jobs, so only the few runs that hit a quieter moment mean anything (load average 12-19 on
12 cores, before the last art landed): caldera ultra 60 fps, GPU 9.1 ms, JS 10.9 ms (views 2.1, world 0.3, vfx 0.1, sim 0.1, the rest is
three submitting about 660 draws); high at 4K 48-51 fps, GPU 12-13 ms, JS 13-19 ms. GPU timers count the gaps while the CPU is late
with commands, so on a loaded machine "GPU ms" is mostly CPU time: compare triangles and calls, not milliseconds. There is no "before"
run from a quiet moment.


Measured at 3840x2160, ultra, showcase scene (~1450 draws, NVIDIA RTX PRO 6000 Max-Q, shared with other jobs):
clear 12.2 ms, storm 11.1 ms, aurora 11.4 ms, space 13.7 ms.

## Known limits
- MSAA + SMAA, no temporal AA: very fine alpha-tested detail can shimmer in motion.
- Transparent objects on the default layer are drawn before AO and write no depth, so AO of what is behind shows through.
- Lights are given the FX/DEBUG layer bits automatically every frame.
