# game-mission: running log
Done: everything in the brief; see README.md. Verified by synthetic pointer/key events (place, shift-place, refuse, select,
cancel, aim-drag, pause, rewind), bot victory → debrief, defeat, settings freeze, dispose.
Not measured: 4K / 300 enemies frame time (the machine was shared with heavy jobs).

## Integration fixes
- **Build cards**: `hud.ts` fills `description` and `stats` from `sim.towerPreview(kind)` (new: Mk I numbers of a tower not built yet, tech and
  mutators applied), once per mission. `statRows` takes a preview or a `TowerInfo`. Burn damage now follows the damage multiplier too.
- **Wave header**: `waveSize` = `wave.total_units` (grows when a stratagem adds units), `countdownTotal` straight from the sim, so both survive a rewind.
- **Core pips**: `focusCore(index)` is in HUD order; `coreAtPip` in `stats.ts` maps it. Carried cores run from the closest to escaping, so
  "the first carried pip" (what a core alert opens) is the most urgent one.
- **Alert targets**: `hud.pushAlert(text, level, focus?)`. `HudController` in `src/game/types.ts` is frozen without the third argument, hence the
  `AlertHud` type the comms module casts to. Points go through `UiCommands.focusPoint(x, z)`, implemented in `app.ts` with `runtime.focusCamera`.
  New alerts: "Core dropped", "<tower> jammed" (Hexer/Seraph only, one per 10 s). Towers are never destroyed in this game: there is no such alert.
- **First flyers of a mission** are capped by the directors (src/director/README.md). `ctx.enemyPerformance` covers one wave only, so the sim
  adds `flyersSent` for the whole mission. The script director and the sim's own fallback plan are not capped.
- **Ground sampler**: owned by `view/feedback/worldFx.ts`; the session no longer sets one. Decals (src/vfx/ground.ts) fade where the
  surface under them drops away, so burns stop at the deck edge.
- **Expansion commission**: `expansion-job` in the store holds the prompt while ATLAS writes and after a failure; a reload turns it into 'failed'.
- Seen in the running game: c1m2 (cards, header, pips, alerts, rewind), c2m1 and c5m1 with the LLM (3 and 4 Wisps in the first flying wave), an orbital lance on
  the deck edge of c5m1, skirmishes on glacier/dunes/caldera, zoo carriers.
- Driving the page while others edit: Vite reloads it under you. Swallow the HMR socket (`page.routeWebSocket`) or run your own server.
