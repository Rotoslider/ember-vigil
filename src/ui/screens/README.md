# Menu screens

Every screen outside a mission, on top of the VIGIL OS library (`../README.md`). `index.ts` exports `SCREENS` (screen id → component) and the components; `App.tsx` routes to them.

| Screen | Notes |
|---|---|
| `Boot` | Self-test with AI status, logo ignition. Any key or click goes to the title (the gesture unlocks audio). |
| `Title` | Logotype, continue card (first unwon mission), menu, profile, rotating nemesis memories. |
| `Campaign` | Sector map: chapters are placed automatically for any count, stations along a route. Click a station, pick a difficulty, Enter opens the briefing. |
| `Briefing` | One speaker at a time, voiced through `useNarration`. Space or click: finish the text, then cut the voice and go to the next line. |
| `Skirmish` | Builds a `SkirmishConfig`, kept while the page lives. `R` rolls a seed. `prompt` is sent only for ATLAS maps. |
| `Expansions` | Commission desk and `origin: 'atlas'` campaigns. Follows `state.expansion`: progress and log while writing, reason and Try again after a failure, opens the new campaign when done. |
| `Tech` | Tree laid out from `requires` (`parts/techLayout.ts`), four branches. Select, then Enter researches: with the keyboard the focus selects, so Enter on a node buys it. |
| `Codex` | Text from `src/content`, numbers from `src/data`, unlocks from `profile.codex` + `unlockedTowers`. Q/E switch tabs. |
| `Settings` | Every `Settings` field including `showFps`, live AI status, defaults, profile reset behind a confirm. Back returns to a running mission. |
| `Loading` | Contours revealed by `progress`, tinted by `LoadingState.biome`. ATLAS narrates when `log` has lines. |
| `Debrief` | Medal ceremony, score, voiced lines (first one after 1.5 s; click past the last to hear them again), tower table, chorus log, nemesis note, unlocks. |
| `Credits` | |

## parts/
- `Logo` (`width` rem, `ignite`), `EmberCore`, `EmberField` (sparks, optional `burst`), `Planet` (CPU-painted once per biome, cached), `MapPreview` (schematic of any `MapDef`; "Survey pending" when it has no cells).
- `meta.ts`: biome and difficulty presentation, mission status, medals. `menuMemory` keeps the mission selected on the map (an opened briefing sets it, a win clears it); `currentDifficulty` / `chooseDifficulty` remember the difficulty across reloads; `openingOf` is what a mission starts with, research and mutators included.
- `narration.ts`: `useNarration({ screen, id, lines, delay?, loop? })` reads lines aloud and keeps text, portrait and voice together. It calls
  `speakLine` / `stopVoice` and follows `menuSpeaking`; the pure `pace()` holds the timing. The text is held for the voice, under "Incoming transmission" (`Incoming.tsx`), for up to 8 s (3 s after a miss). After that the voice is
  called off with `stopVoice` before the text types, so it never joins a line half-way; the next line is voiced again.
  It stops when `state.screen` changes, **not** on unmount: the outgoing screen outlives the change by 0.4 s and would cut off the next screen's first line.
- `nav.ts`: `useSpatialNav()` moves focus with the arrows. `usePrimaryKey(fn)` binds Enter to the main action unless the focus was placed by keyboard (`focusByKeyboard` in `../lib/nav.ts`) or another control has used the key. Do not use `:focus-visible` for that: Chrome turns it on for a mouse-focused button as soon as a key goes down.

## Rules learned
- The second half of a double click that changes the screen is dropped by the router (`isStrayPress`, `../lib/nav.ts`): the next screen's main button often sits under the same pixels.
- A `ScrollArea` directly inside a Panel is bounded by a rule in `screens.css`. Test lists with the real tables (`src/data`), the mock ones are short.
- Data imports are limited to pure modules: `src/data`, `src/content`. No sim, three.js or audio.
- State changes from `onFrame` must fire once: frames keep coming until the re-render lands.

## Check
`npx vitest run src/ui` and `/dev/ui.html?screen=<name>[&state=fresh|offline|defeat|mission][&bg=world]`.
