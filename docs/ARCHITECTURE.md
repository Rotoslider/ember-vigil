# Architecture & working rules

Stack: TypeScript (strict, TS 7), Vite 8, three.js r188 (WebGL2 `WebGLRenderer`), Preact +
@preact/signals for UI, Node (tsx) for the local game server, Blender 4.5 (headless Python) for
models, vitest for tests, Playwright + system Chrome for GPU screenshots.

Read first: `docs/DESIGN.md` (what the game is), `docs/ASSET_SPEC.md` (model contract),
`src/core/*.ts` (code contracts).

## Layout and ownership

| Path | What | Depends on |
|------|------|-----------|
| `src/core/` | **Contracts**: `types.ts` (data), `engine.ts` (render-side APIs), `ui.ts` (UI bridge), `ai.ts`, `util.ts`. Frozen — do not edit; report change requests. | — |
| `src/data/` | Static tables: `towers.ts` (TOWERS: Record<TowerKind,TowerDef>), `enemies.ts`, `difficulty.ts`, `stratagems.ts`. | core |
| `src/sim/` | Deterministic headless simulation (no three.js/DOM). Grid, flow-field pathing, enemies, cores, towers, combat, statuses, abilities, economy, waves, checkpoints, events. | core, data |
| `src/director/` | Wave budgets, plan validation/repair, heuristic adaptive director, scripted director. Pure functions. | core, data |
| `src/render/` | `createEngine()` → EngineApi: renderer, HDR post chain, shadows, sky/atmosphere, camera rig, quality tiers. | core |
| `src/materials/` | `createMaterialLibrary()` → procedural PBR materials by palette name. | core |
| `src/assets/` | `createAssetStore()` → GLB loading/caching/placeholders. | core, materials |
| `src/vfx/` | `createVfx(engine)` → VfxApi: GPU particles, beams, lightning, decals, shockwaves, weather. | core |
| `src/world/` | `buildWorld(map, ctx)` → WorldApi: terrain, platform kit, dressing, water/lava, reactive field, power level. | core, assets, materials |
| `src/audio/` | `createAudio()` → AudioApi: synthesized SFX, generative adaptive music, voice FX chains. | core |
| `server/` | Local game server (port 8787): LLM/TTS/STT proxy, disk cache, JSON store. | config |
| `src/ai/` | `createAiClient()` → AiClient; Chorus LLM director, VESTA/ROOK advisor, nemesis memory, ATLAS prompts. | core, director |
| `src/mapgen/` | Procedural map generator, validator/repair, ATLAS (LLM) map authoring. | core |
| `src/ui/` | Preact UI: design system, menus, HUD. Talks only to `UiBridge`. | core |
| `src/content/` | Campaign: missions (maps, waves, dialogue), codex, tech tree, mutators. | core, data |
| `src/view/` | Sim → visuals: tower/enemy/core/projectile views, procedural animation, instancing, placement ghost. | everything render-side |
| `src/game/` | App state machine, mission runner, input, UiBridge implementation, persistence, AI orchestration. | everything |
| `src/dev/`, `dev/*.html` | Dev/preview pages per module (`dev/<module>.html` + `src/dev/<module>.ts`). | — |
| `assets/blender/` | Blender Python sources; `public/models/*.glb` outputs; `assets/previews/*.png`. | — |
| `tools/` | `shot.mjs` (GPU screenshots), build scripts, balance bot. | — |

**Each task owns specific paths. Only write inside the paths you were given.** Other modules are
being built at the same time by other engineers: their files may appear, change or be
temporarily broken. Never "fix" or reformat files outside your ownership — report problems
instead. If you need something from another module that does not exist yet, code against the
contract in `src/core` and keep a tiny local stub in your dev page.

## Conventions

- World: +Y up, meters. Grid cell (cx, cz) center = ((cx+0.5)·CELL, (cz+0.5)·CELL), CELL = 4.
  Models face +Z in three.js. Map row index = z, column = x.
- **Elevation & ramps**: `MapDef.levels` gives a level per cell (world height = level × LEVEL_H).
  A walkable cell whose walkable 4-neighbour is exactly one level higher is a **ramp cell**: its
  surface rises linearly from its own level at the far edge to the neighbour's level at the shared
  edge. Ramp cells are never buildable (they must be `=`). Adjacent walkable cells differing by
  more than one level are not connected. Non-walkable cells are flat at their own level; height
  differences between neighbours are closed with vertical skirts/walls.
- Fixture maps for dev pages/tests: `src/dev/sampleMaps.ts` (`SAMPLE_MAP_A`, `sampleMapForBiome`).
- The sim is deterministic and fixed-step (`SIM_DT` = 1/30 s), seeded `Rng` only (no
  `Math.random`/`Date.now` inside `src/sim` or `src/director`). The view interpolates.
- The game must never block or break on AI: every LLM/TTS/STT call has a timeout and a
  deterministic fallback.
- No downloaded art/audio/sample assets. Geometry from our Blender scripts, textures procedural
  (shader/canvas), audio synthesized. npm libraries are fine (list any you add in your report).
- three.js is **r188** — newer than most examples you remember. When an API misbehaves, read
  `node_modules/three/src` / `examples/jsm` rather than guessing (e.g. `PCFSoftShadowMap` is
  gone; colour management and `outputColorSpace` are the modern defaults).
- TypeScript strict. No `any` in public APIs. ES modules, named exports, an `index.ts` per module
  exporting its public surface. Keep files focused (< ~600 lines).
- Performance budget: 60 fps at 4K on a high-end GPU with ~300 enemies, 60 towers, thousands of
  particles. Instance anything repeated; no per-frame allocations in hot loops.

## Verifying your work

```bash
npx tsc --noEmit -p tsconfig.json 2>&1 | grep "src/<your-module>"     # your files must be clean
npx vitest run src/<your-module>                                        # if you have tests
node tools/shot.mjs "/dev/<page>.html?<params>" /path/out.png --wait 1500   # GPU screenshot → LOOK at it (Read the png)
```

- A Vite dev server is normally running on http://127.0.0.1:5173 (shot.mjs starts a temporary
  one if not). Do not start long-lived servers yourself; never kill processes you did not start.
- Dev pages call `createHarness()` from `src/dev/harness.ts` and set `window.__ready = true`.
  `shot.mjs --eval "<js>"` can drive the page through `window.__dev`.
- Write screenshots/scratch files to your scratch dir (given in your task), not the repo.
- Visual work is not done until you have looked at real screenshots and judged them against
  the bar: *would this pass as a 2026 PC game?* Iterate.
- Do not run `git` commands that change state (no commit/checkout/stash/reset). The lead commits.
