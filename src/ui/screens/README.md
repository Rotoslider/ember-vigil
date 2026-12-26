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
| `Settings` | Every `Settings` field including `showFps`, live AI status, defaults, profile reset behind a confirm. Back returns to a running mission. "Graphics and controls" begins with the graphics device (`bridge.graphics`, `parts/graphics.ts`): its name, and under software or built-in graphics what that means and what to do (by system and browser, from the user agent), that Low is much faster while the Quality is above it, and where the README says more. Showing that tells the app that the player has seen it (`bridge.graphics.noted()`), and the battle then does not repeat it at later visits. "Copy performance report" copies `bridge.graphics.report()`; if the browser refuses, the text is shown to be copied by hand. "Restore defaults" restores the Quality the device starts on. |
| `services/Services` | AI services, opened from Settings. See below. |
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

## services/
One service at a time (Q/E): where it comes from, its fields, a test, what is sent. `model.ts` is pure and holds the rules: `changeOf` (only what differs from what is
saved goes to the server), `keyState`, `whereIs` (same answers as `server/net.ts`, pinned by a test) and the sentences. Settings, Boot, Title, Comms, Expansions, Skirmish and
Credits take `isUnset`, `lampOf` and `whereSummary` from it: a service nobody chose is "not set up", never a fault.
- Drafts of all three services live in the component until Save, one per provider that was looked at (`shelf`). A typed key is **not** in a draft, a prop or a closure, because Preact keeps old
  trees: `TypedKeys` in `model.ts` has the text, drafts have a number that stands for it, `SecretInput` shows it, and all of it is wiped after a save, an undo and on leaving. The server never sends a key back.
- A typed key goes to an address that the player entered only after a press (Ask, Test, Hear, Save): `mayAsk()`. What is missing before a save is decided by `lackOf()`, for the button and for the dialog.
- Lists of models and voices are asked for again when the provider, the key or the address changes, 0.9 s after the last key press and never while the address is being typed: the key
  must not travel to half a name.
- `/dev/ui.html?screen=services&state=unset|online|locked|refused|elsewhere|old` shows every state without a server (`src/ui/dev/mockServices.ts`).

## Rules learned
- The second half of a double click that changes the screen is dropped by the router (`isStrayPress`, `../lib/nav.ts`): the next screen's main button often sits under the same pixels.
- A `ScrollArea` directly inside a Panel is bounded by a rule in `screens.css`. Test lists with the real tables (`src/data`), the mock ones are short.
- Data imports are limited to pure modules: `src/data`, `src/content`. No sim, three.js or audio.
- State changes from `onFrame` must fire once: frames keep coming until the re-render lands.

## Check
`npx vitest run src/ui` and `/dev/ui.html?screen=<name>[&state=fresh|offline|defeat|mission][&bg=world]`.
