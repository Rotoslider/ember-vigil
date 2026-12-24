# mapgen — skirmish maps

Everything is exported from `src/mapgen/index.ts`; pure functions, no three.js, works in Node and browser.

```ts
const map = generateMap({ seed: 7, biome: 'glacier', size: 'large', archetype: 'ring', entrances: 2 }); // ~3 ms, up to ~50 ms
const v = validateMap(map);               // { ok, errors, warnings, stats }
const fixed = repairMap(brokenMap);       // new MapDef; does not mutate
const m2 = await atlasGenerateMap(aiClient, skirmishConfig, (line) => loadingScreen.say(line)); // 5–15 s, never throws
```

- **generateMap(opts)** deterministic per options object, always valid. `generateMapTraced` adds attempt count and issues.
  `params`: `pathLength` 0.7–1.4, `openField` 0–1 (−1 = seed decides), `padDensity`, `structure` 0–1,
  `elevation` flat/citadel/basin/shelf/mesa/auto, `elevationSteps`, `exitMode` through/return/gate/auto. `mood` pins a
  biome mood by name (`moodNames(biome)`); `env` overrides single fields.
- **Archetypes** serpentine, spiral, crossroads, twin_lanes, open_field, islands, gauntlet_loop, ring (`ARCHETYPE_INFO` has labels/blurbs for UI).
- **Sizes** small 22×16, medium 30×22, large 40×28. `minExit` is the run a thief should at least have (14 / 18 / 22 steps): no other number decides so much. `map.meta.tags` = [archetype, size, elevation, …].
- **analysis** `distanceToHearth`, `distanceToNearestExit`, `entrancePathLengths`, `routeUsage`, `coverageMap(map, { range })`
  (route cells in range per buildable cell; use for auto-build), `findChokes`, `findRamps`, `analyseMap`.
- **Rating** `rateGround(map)` → `{ label: Gentle|Fair|Harsh, score, reason, hull, facts }`, about 3 ms. `groundEffects(map)` is what goes into
  `MissionLaunch.effects` (an enemy hull factor) so that a difficulty setting means about the same on every generated map. The formula, what it was
  fitted to and what it does not see: `docs/SKIRMISH.md`. Refit it when `MAP_SIZES`, the builders or the wave generator change much.
- **ATLAS** `atlasDesignMap` also returns `source`: `sketch` (the LLM's own route, drawn as way-points on a coarse chart),
  `plan` (LLM-chosen archetype and knobs, our route), `procedural` (LLM unavailable; the wish is read by keywords, `readWish`).
  Counts spelled out in the wish ("two entrances") override the model.

## How it works
archetype builder draws a graph on a coarse lattice (`lattice.ts`, `archetypes.ts`) → `realise.ts` puts it on the grid with
irregular spacing (lattice lines are ≥ 2 cells apart, so roads never touch by accident) → `elevation.ts` plateaus and ramps →
`dressing.ts` pads/structure by coverage → `env.ts` mood and air lanes → validate → repair → next sub-seed (40 tries) →
`emergencyMap`. A sketch from ATLAS enters at the lattice step, so it goes through the same pipeline.

`o` cells between the two arms of a loop are *valves*: a tower there closes that arm and redirects the Chorus.

## Tools and tests
```
npx tsx tools/mapgen.ts --seed 1 --size medium --archetype spiral --count 5 [--levels] [--coverage]
npx tsx tools/mapgen.ts --sweep 2000
npx tsx tools/mapgen.ts --survey 6              # 720 maps: lengths, cover, rating by shape and size
npx tsx tools/mapgen.ts --expansion "a frozen moon" --json out.json   # a whole ATLAS campaign through the game server
npx tsx tools/mapgen.ts --atlas "two entrances, long spiral" --count 3 [--raw]
npx vitest run src/mapgen            # MAPGEN_SWEEP=2000 for the full sweep
```
Nothing is stubbed. The CLI's direct LLM client is for tests only; the game passes its own `AiClient`.
