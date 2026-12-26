# In-mission HUD

`Hud` (exported from `Hud.tsx` / `index.ts`) is the `mission` screen. It renders `bridge.state.hud` and calls
`bridge.commands`. Tooltip text comes from the bridge (`HudTowerOption.description/stats`, `preview[].name/description`);
`intel.ts`, the only file that reads `src/data`, fills in what is absent.

| File | What |
|---|---|
| `Hud.tsx` | layout, the single key listener |
| `TopBar.tsx` | flux (ticker, floating gains/costs, interest), core pips, score/time; speed controls, rewind, FPS with the graphics device under it (`bridge.graphics`; the name takes the width of the controls and is cut short beyond it) |
| `Wave.tsx` | wave tracker + timeline, next-wave panel (countdown, composition, intel, call early), boss bar |
| `BuildBar.tsx` | tower cards, abilities, placing/aiming ribbon |
| `Selection.tsx`, `place.ts` | tower panel beside its tower; placement is a pure function |
| `Comms.tsx` | portrait, typed subtitle, log, message to VESTA, push-to-talk |
| `Hover.tsx` | card beside the pointer: name, traits and health of an enemy, name and mark of a tower |
| `Coach.tsx` | first steps, one hint at a time, until the first battle is over |
| `Overlays.tsx` | alerts (two at most plus a "+n" chip, `visibleAlerts`: the newest, the latest danger, and an alert marked `held` for as long as it lasts; those about a core are clickable), danger glow, paused banner, pause menu with confirmations |
| `keys.ts` | `resolveKey` (pure) → `HudAction` → `runAction(bridge, action)`, shared by keys and buttons |
| `local.ts` | `useHud(selector)`, two-step confirms, log size |
| `dev/variants.ts` | extra states on the mock bridge |

## Keys
`1–9 0 -` towers and ability letters come from the hotkeys in HudState. `Esc` cancel → deselect → pause menu ·
`Space` pause · `+` `=` `]` faster · `[` `Shift+-` `Numpad -` slower · `U` upgrade · `X` or `Del` sell (twice for Mk III) · `T` targeting ·
`N` call wave · `R` rewind (twice) · `H` Hearth · `Enter` message VESTA · hold `V` talk · `F3` FPS and graphics device (`Settings.showFps`).
`Enter` and `Space` press a HUD button instead when the player tabbed to it.

- The speed selector offers 1, 2 and 4×. A mission started with `speed=8` also shows 8× until another speed is chosen (`speedChoices`).
- Plain `-` belongs to the eleventh tower; it only slows time when no tower claims it.
- `W A S D Q E` are the camera's: do not give abilities those keys.
- **The HUD owns these keys.** It listens in the capture phase and stops what it handles, so the game's input layer must
  not bind them again (Esc in particular). Nothing fires while typing or while a modal is open.

## For the game layer
- **Core pips** call `focusCore(index)` once, with the index in HUD order (home, loose, carried, lost); the session finds the core.
- **Alerts**: `HudAlert.focus` decides where a click leads: `'core'` → `focusCore` of the first carried (else loose) pip, a point → `focusPoint`.
  Only alerts without `focus` fall back to looking for the word "core" (`alertAction` in `Overlays.tsx`).
- Bars use `wave.waveSize` and `wave.countdownTotal` when present, else the largest value seen so far.
- `hud` may be replaced as often as you like; components re-render only when their slice changes in content.
- `selection.screen` is CSS px relative to the UI root. The panel follows it every frame; `null` docks it at the right.
- A tower that cannot be afforded is refused here (error sound + shake); `selectBuild` is not called.
- Pressing an aimed ability again calls `aimAbility(null)`.
- `restartMission` / `quitToMenu` are called with the pause menu open; close it yourself.
- `comms` ids must increase: lines newer than the HUD's mount are typed out, older ones appear complete.

## Limits
Fits 16:9 up to UI scale 1.2 and 16:10 up to 1.05; larger scales overlap at the top. Below 1200 px wide (4:3 windows) score, time and interest
leave the top bar; checked down to 1024 × 768.

## Dev
`/dev/ui.html?screen=mission&state=…` plus, for extra states (`aim poor max building offscreen endless talk busy long`):
`--eval "(await import('/src/ui/hud/dev/variants.ts')).applyVariant('aim')"`. Tests: `npx vitest run src/ui/hud`.
