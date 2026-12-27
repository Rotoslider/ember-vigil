# src/game/app: the application shell

`startApp()` (called by `src/main.ts`) boots every service, owns the `UiBridge` and moves between menus, loading, missions
and debriefs. Missions are run by `src/game/mission`; the AI cast plugs in through `src/game/comms` when that module exists.

## Files
| File | Role |
|---|---|
| `app.ts` | boot order, the stage, navigation, launching, every `UiCommand`, `window.__app` |
| `campaign.ts` | core campaign from scripts: authored map + waves, else generated; unlock rules; briefing data |
| `skirmish.ts` | `SkirmishConfig` → `MissionLaunch`; `chorusScore` (cast, attack, rhythm of a seed), `forecast` (what the form shows), kept ATLAS maps (store `atlas-maps/…`) |
| `fog.ts` | the caldera fog rule, for campaign and expansions |
| `expansions.ts` | ATLAS outline → maps → waves → `CampaignDef`; store `expansions/<id>`, and `expansion-job` for the one being written |
| `progress.ts` | what a result does to the profile, tech purchases (pure) |
| `persist.ts` | profile and settings: defaults, sanitizing, migrations, debounced saving, in-memory store |
| `performance.ts` | slow frames (pure): the last ten seconds of battle, the one notice about them, the Quality a first start begins on, the performance report |
| `backdrop.ts`, `quiet.ts` | the menu vista: next mission's station with a real, silent, bot-played battle |
| `warmup.ts` | shader compilation behind the curtain, constant light count, geometry clean-up |
| `loading.ts`, `narrator.ts`, `curtain.ts` | loading screen feed, menu voices, curtain and last-resort notice |
| `rescue.ts` | the running battle in sessionStorage when the graphics context is lost; the reloaded page goes on with it |
| `saved.ts` | a battle saved and left (`savedBattle` in the store, one at a time): the launch, the snapshot, the Chorus's log, the comms log and what the modules carry over; `readSaved` trusts nothing and refuses a save of another format or simulation version in plain words. `saveAndLeave`, `resumeSaved` and `discardSaved` in `app.ts`: nothing is recorded for a battle that is only left, the save leaves the store once the battle stands again, and who holds the seats and who plays follows the setting at the time of resuming |
| `services.ts` | the desk behind the AI services screen: services client, sample playback, hearing test, the browser's own speech; asks for the status again after a change |
| `params.ts`, `rehearsal.ts` | URL parameters; a debrief without playing |

## Flow
- UI first: the boot screen is mounted before settings, renderer and audio exist. `ready` resolves when everything does.
- **The stage** (`onStage`): all building and tearing down of worlds is serialised, with the canvas covered and the render loop
  stopped. `flow` is a counter; slow work compares it before every step and throws its result away if the player went elsewhere.
- Launch: loading screen → resolve the launch (ATLAS may take 15 s) → `createMissionSession` → warm up → 8 frames → mission.
  An error, or 150 s without a result, shows "Deployment aborted" for 3 s and returns to the screen it came from.
- The result is saved the moment the battle is decided (`onVerdict`), before the ending plays; it is not applied again at the debrief.
- After victory or defeat the battlefield stays behind the debrief until the player leaves it.
- `settings`, `services`, `codex` and `credits` can be opened over a running mission; any other screen ends it.
- While a session is alive it updates vfx, the listener and `voiceLevel`; otherwise the shell does.

- **The graphics device** (`engine.device`) reaches the screens through `bridge.graphics`, not through `UiState`: mission modules see `UiState`, and
  the name of the device is not for the game server or a language model. `bridge.graphics.report()` is the text behind "Copy performance report".
- **A fitting start**: a saved document without a Quality starts on Low where the device is software or built-in graphics, else on Ultra
  (`startQuality`). A Quality is saved only when it differs from that, so it goes on following the device until the player chooses another.
  So a Quality equal to the device's own is never saved, picked by hand or not. A document of an earlier version names Ultra in any case
  and keeps it; Settings then says that Low is much faster (`qualityAdvice` in src/ui/screens/parts/graphics.ts).
- **What a battle says about the computer**: `engine.onFrameTime` feeds a `FrameWindow` while a battle runs unpaused on the mission screen
  in a visible tab. After ten such seconds without a break `slowNotice` may raise one alert per page load: 16 s by the page's clock, kept
  on the screen under newer alerts (`AlertHud.pushAlert` with a time of its own). Not while "Hold frame rate" is still lowering the
  resolution, and never while the recorder films (`beingFilmed`: tools/record marks its pages, and turns their clock by hand).
  - Software drawing and built-in graphics are named when frames are slow, and also when they are not but the Quality is the Low that
    the game chose for the device. "Slow" is under 27 frames a second, not 30: a display at 30 Hz and a browser that saves energy hand
    out 30, measured as 29.97 to 30.00. Not said again once the player has seen Settings with that device there
    (`bridge.graphics.noted()`): the note is kept in the browser's localStorage under the device's name, is never sent, and is dropped
    when the browser draws with a card again.
  - A Quality or a resolution is blamed (under 45, and under 27 on Low) only when the card limits the frame rate: where the browser can
    time the card, when it is busy for half of each frame; else when "Hold frame rate" is at its floor; with neither a timer nor
    "Hold frame rate", unless the rate is that 30.
  - Changing Quality, Resolution scale or Hold frame rate forgets what was measured. The listener runs every frame and makes no objects.
- **Leaving the page** (Back, reload) during a battle or while ATLAS writes a campaign: the browser asks first.
- **Lost graphics context**: the battle is kept, a notice explains, and the page reloads when the driver is back (or on the button).
- After the last core mission is won, `nextMission` leads to `credits`, which then plays the ending.

## Rules
- **Authored missions**: `src/content/missions/authored/<id>.ts` exporting `map` and `waves` is picked up by file name. An invalid
  map is logged and replaced by a generated one, together with its waves.
- **Difficulty** is applied by the sim. Every script here is generated for `warden`.
- **Skirmish arsenal**: Sentry, Scorch, Lance, Stasis, Mortar, Javelin and Recall Pulse, plus whatever the campaign unlocked. Shades
  and Burrowers stay away until Beacon and Quake are owned. Expansions bring their own lists and unlock nothing elsewhere.
- **Same seed, same battle**: a surveyed skirmish follows from its config and the Warden's arsenal. Challenge codes and the daily vigil
  (`src/data/challenge.ts`) rest on that: changing the map or wave generator changes what old codes mean, so raise `VERSION` there.
- **Generated ground is evened out** by `MissionLaunch.effects` (`groundEffects(map)`), in skirmishes and expansions, never in the campaign.
- Campaign replays keep the mission's own tower list.
- Leaving a mission records kills and time but no defeat. An endless run counts as a skirmish however it ends.
- Unlocks of won missions are applied again on every load, so campaign changes reach old profiles.

## URL parameters
`mission=c1m1` · `diff=recruit|warden|veteran|nightmare` · `speed=1|2|4|8` · `seed=n` · `autoplay=1` (bot) ·
`skirmish=1` with `biome size waves source=procedural|atlas director=adaptive|unbound mutators=a,b prompt` ·
`screen=title|campaign|skirmish|expansions|tech|codex|settings|services|credits|briefing|debrief` (`result=defeat`) · `nointro=1` ·
`save=0` (**use this in automation**: nothing is written to the real profile) · `unlock=all` (also unsaved) ·
`vista=battle|quiet|none` · `background=1` (no pause when hidden) · `shaderlog=1` (shader errors are silent without it).

`window.__ready` is set when the first screen, vista or mission is up. `window.__app` has `services`, `bridge`, `state`, `commands`,
`session`, `backdrop`, `battleFrames` (what the watch on slow frames has seen) and `rehearse(missionId, won)`.

## Check
`npx vitest run src/game/app`, and
`node tools/shot.mjs "/?save=0&mission=c1m1&speed=4&autoplay=1" out.png --timeout 90000`.

Not measured: frame rate on an idle machine. Not here: gamepad.
