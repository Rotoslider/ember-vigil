# src/game/mission: the mission session

`createMissionSession(services, launch, hooks?) → Promise<MissionSession>` (contracts in `src/game/types.ts`) turns a
`MissionLaunch` into a running battle and resolves `session.finished` with a `MissionOutcome`.

```ts
const session = await createMissionSession(services, launch, { onProgress, modules: [createDirectorModule, createCommsModule] });
ui.screen.value = 'mission';                 // the battle is frozen until this is the visible screen
const outcome = await session.finished;      // victory | defeat | quit; never rejects
session.dispose();                           // the battlefield keeps rendering behind the debrief until you call this
```

What the caller must know
- **Who updates what**: while a session is alive it calls `world.update` and `services.vfx.update` (with game time, so
  effects follow pause and speed). The app keeps updating `materials`, and must NOT call `vfx.update` itself during a mission.
- **Leaving**: `quit()` stops the battle, its sounds and the modules at once; `dispose()` may come seconds later, behind the curtain.
- **Frozen when not looking**: any screen other than `mission`, or an open pause menu, stops the sim.
- `session.commands` is mutated by `registerCommands`; look methods up when called (`session.commands.talk(true)`),
  do not copy them at start.
- `createMissionSession` rejects if the world or view cannot be built (everything is torn down first).
- The session computes `debrief.unlocked` (towers, abilities, insight) but never writes the profile.
- For an endless launch (`waveCount: 0`) the only endings are defeat and quit, so medal and insight are always none/0.

## Files
| File | Role |
|---|---|
| `session.ts` | boot, frame loop, commands, checkpoints, environment events, modules, ending |
| `hud.ts` | `HudState` at 10 Hz (plus right after commands), alerts, comms log, `HudController`; hotkey tables. `AlertHud.pushAlert(text, level, focus?, seconds?)`: with `seconds` an alert stays that long by the page's clock, through a crowd of others and a rewind, and is marked `held` so that the screen keeps it among the alerts it shows (the app's notice about the computer) |
| `input.ts` | canvas pointer input → `InteractionState`, fallback keyboard layer |
| `stats.ts`, `paths.ts`, `camera.ts`, `outcome.ts` | pure helpers: stat rows and refusal texts, route direction, framing, result + debrief |
| `autoplay.ts` | `createAutoplay(sim)`: simple bot used by `?autoplay=1` (any page) and the tests; `autoplayFor(sim, mode)` also takes `novice`, `competent`, `expert` and then plays with the balance harness's bot (`src/sim/bot`) |

## Behaviour
- **Frame order**: sim steps (30 Hz × speed, at most 16 per frame) → drain events → input hover → session reactions →
  `view.frame` → world → vfx → modules (`onEvents`, `update`) → HUD.
- **Input**: left click places (Shift keeps placing, Shift-drag paints), selects, or fires the aimed ability. Orbital Lance:
  press-drag sets the direction, otherwise it follows the nearest route. Recall Pulse needs no aim and is refused when no
  core is loose. Right click without a drag, or Esc, cancels.
- **Keys**: the HUD owns the hotkeys. Esc is taken in the capture phase only while there is something to cancel; every other
  key is handled here only if nobody called `preventDefault()`.
- **Checkpoints**: snapshot in the tick a wave starts, last 3 kept. Rewinding pauses the game so the player can rebuild.
  Rewinding again within 3 mission seconds goes one checkpoint further back.
- **Intel**: `setPreview`/`setIntent` hold until the next `waveStart`. The sim's own preview is shown when there are no modules,
  or if modules publish nothing for 6 s.
- **Alerts**: core taken/dropped/lost and boss alerts come from the comms module; the session raises them only without modules.
  Modules that know a target cast `rt.hud` to `AlertHud` and pass it as the third argument of `pushAlert`.
- **Environment**: `envEvents` are applied when their 0-based wave starts and recomputed on rewind. The Night Raid mutator is applied here.
- **Resuming**: `hooks.resume` (a `SimSnapshot`, with `resumeLog`) continues a battle from another page or from a save, paused. See
  `src/game/app/rescue.ts` and `saved.ts`. Modules see it as a `resync()` before their first `update()`. Whether the simulation takes
  the snapshot is tried first, on a simulation of its own that is restored and stepped once: one that does not fit rejects with
  `BattleDoesNotFit` before anything is built. The rewind then goes back to the moment of the snapshot until the next wave starts.
- **Saved and left**: `session.carried()` gathers what the modules want to find again (`MissionModule.carry`, plain data under a name
  of their own; it comes back as `launch.carried`), and `session.quit({ saved: true })` leaves without telling the modules that the
  battle was abandoned.
- **Hover**: `hud.hover` names the enemy or tower under the pointer; cloaked, burrowed and fogged units have no card.
- **Ending**: `hooks.onVerdict` gets the result at once, to be saved; then a 4.5 s slow-motion orbit of the Hearth, in parallel with the
  modules' `onEnd` (22 s limit; comms ends it as soon as the last words are spoken); then `finished` brings the same result with the complete debrief.

## Dev
`/dev/session.html?mission=sample&diff=warden&speed=4`: real UI, HUD and session on a sample map (params in `src/dev/session.ts`;
`mock=1` attaches a fake module, `autoplay=1` lets the simple bot play, `autoplay=competent` the harness's bot, which is the one to use for a look at late waves above Recruit). `window.__game = { session, sim, view, world, autoplay(on) }` (`autoplay(true | 'competent' | false)` hands a running battle to a bot).
Tests: `npx vitest run src/game/mission`.

Stubbed: `askAdvisor` and `talk` only say that the channel is offline until a module registers them.
