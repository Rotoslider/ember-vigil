# QA: the whole game, played by machine

`npm run e2e` builds the game, starts its own servers and plays from the first click to the ending in Chrome on the real
GPU, with a real mouse and keyboard. It asserts what a player would see after every step, collects console errors, page errors
and failed requests, and takes a screenshot per step.

```bash
npm run e2e                                # everything
npm run e2e -- --only by-hand,vesta        # some journeys; --list names them
npm run e2e -- --only all-missions --missions c2m3,c5m1 --no-build
```

- Screenshots, stores and `report.json` go to `<temp>/ember-vigil-e2e` (`--out <dir>` changes it). Exit code 1 when a step failed.
- Every journey has its own game server on a free port with an **empty store**, and a fresh browser profile. A real profile in
  `data/store` is never read or written. Only the cache of spoken lines is shared.
- The build under test is private to the run: editing code meanwhile changes nothing.
- `skirmish`, `expansions` and `vesta` use the language model set in `config/ai.local.json` (the owner's own); the others run without one.
- The page gives the script eyes (`window.__app.state`, `window.__game.sim`), not hands. Where it cheats, it is one of these:
  the bot takes over a long battle (`__game.autoplay(true)`), towers are sold at once to let a core be stolen, `endless`
  and `arsenal` get flux for free (and `endless` its lost cores back).
- Code: `tools/e2e.mjs` (runner), `tools/e2e/harness.mjs` (server, browser, steps), `tools/e2e/journeys.mjs`.

## Journeys

| Journey | What is played | Minutes* |
|---|---|---|
| `first-run` | boot, title, map with one open mission, a locked one explains itself, briefing with voice, loading, VESTA's first words | 1.3 |
| `impatient` | clicks through everything before it has loaded; restarts, abandons and leaves during loading | 1.4 |
| `by-hand` | c1m1 on Warden: build, refusal, select, upgrade, targeting, sell, pause, speed, wave, camera, tooltips, pause menu, settings, core pip; bot to victory; debrief; mission 2 open, Insight banked | 3.6 |
| `defeat` | no towers until the last core is gone, defeat screen, clean retry, abandon | 1.9 |
| `rewind` | a core is lost, `R` twice, everything as it was, battle goes on | 1.3 |
| `tech` | two perks, seen on the build card, still there after a reload | 2.1 |
| `skirmish` | three biomes, sizes and sets of mutators; one Unbound, one map drawn by ATLAS; three waves each | 4.7 |
| `arsenal` | all eleven towers by key, walls that may not seal the road, the three abilities | 2.3 |
| `endless` | past wave 24 at 8×, frame time every five waves | 5.0 |
| `expansions` | a campaign written live, its first mission, reload; the desk and ATLAS skirmishes without a model | 3.9 |
| `vesta` | question, build order, impossible order, push to talk; the same without a model | 2.0 |
| `settings` | every option acts, survives a reload and is restored to its default | 2.5 |
| `services` | a fresh clone, a stand-in provider on localhost and a made-up key: lamps say "Not set up", wrong key, models, test, save; the key is in no page, field, storage, answer, console line or object that Preact keeps, before and after a reload; it is not sent before a button is pressed, and not lost by a look at another provider; leaving with something missing saves nothing; cast and sample, hearing, unsaved changes, switching off, removing the key; the browser's own voices and hearing (stand-ins) in c1m1 | 0.7 |
| `resilience` | 1280×720 to 3840×2160 to 1024×768, hidden tab for 30 s, game server gone and back, graphics context lost | 4.1 |
| `all-missions` | all 13 missions at 8× to victory or defeat in one sitting, then the ending | 47.9 |

\* 2026-12-24, all journeys in one command: 150 checks, none failed, 84 minutes on a machine that was six times oversubscribed (load 60 to 75 on 12 cores). Expect a good deal less on an idle one.

## Found and fixed

Crashes and dead ends
- **Winning the campaign led nowhere**: the last debrief offered only "Play again". It now leads "To the ending": the thirteen lamps come on, then the credits.
- **A lost graphics context threw the battle away.** The battle is now kept; the page reloads when the driver is back and the battle goes on, paused, exactly where it was.

Wrong state
- Opening Settings from the pause menu and clicking within 0.4 s hit the fading menu's backdrop: the menu closed unseen and the battle was running on return.
- After a rewind, alerts of the abandoned timeline ("Core lost, 9 left") stayed on the screen.
- Every world asked the server for about 230 models that do not exist (404 each, on every load). A build now knows which models there are; the dev server still asks.

What a new player would notice
- Nothing on the screen said how to place the first tower. The first battle now shows one hint at a time (choose a tower, click a lit pad, call the wave, upgrade, camera).
- Pointing at an enemy or tower showed nothing. There is now a small card with name, traits, health and whether it carries a core.
- The chosen option of every selector (quality, speed, size) was white on cyan while the pointer was on it, which is right after clicking it.
- The campaign card promised more Insight than most victories pay. It now shows the reward for gold on the chosen difficulty, and the smaller one for a repeat.
- "Sentrys" and "Scorchs" in the Chorus's memory; "along., joined by" in its intents.
- ATLAS ignored "Four missions on a frozen moon", the example in its own text field. It keeps to the number now, within 3 to 5.
- The top bar overlapped both sides in a 1024×768 window.
- Opening the campaign map in the first instant said that the mission archive had failed to load.

## Still open, by how much it would bother a player

1. **Speed of loading and frame rate were not judged.** During this work the machine ran at a load of 60 to 95 on 12 cores.
   First boot to a finished title took 13 to 28 s in the better moments, a mission 5 to 15 s; 8× battles ran at 80 to 130 ms a frame. Measure on an idle machine.
2. **After a battle was rescued from a lost graphics context, story lines and "New contact" alerts already heard play again.**
3. **Colour-blind mode changes one colour** (a refused building site), although its text promises more.
4. **ATLAS writes three to five missions.** Whoever asks for two gets three.
5. The `all-missions` page grew no faster than its maps: about 1 GB of JavaScript heap from the first mission to the thirteenth.
   Longer sittings were not tried.
6. Eight times speed exists only in the URL (`speed=8`); the speed selector then shows nothing selected.
7. A real microphone was not tried: push to talk was tested with Chrome's artificial one, whose beep the recognizer took for "you".

The bot lost these on Warden, which says more about the bot than about the missions: c2m2, c2m3, c3m2, c3m3, c4m1, c4m2, c4m3. Balance is measured by `tools/balance`.

## The first hour: a checklist for the owner

1. `npm run build`, `npm start`, open http://127.0.0.1:8787. The badges at the top right of the title should say Mind, Voices, Hearing: online.
2. Press a key, **Begin the vigil**. Do you hear VESTA, and does the text keep pace with her?
3. In the battle follow the hints: `1`, click a lit pad, two or three more, `N`. Look around with `W A S D`, `Q E`, the wheel and a right-drag.
4. Point at a Skitter. Click a Sentry, press `U`, then `T`.
5. Let one core be carried off on purpose. Watch the lights and listen; click its pip; press `R` twice.
6. `Enter`: "What should I build next?" Then: "Put a sentry near the gate." Then hold `V` and say it.
7. Win, read what the Chorus was thinking, go on to **The Long Grass**. Spend the Insight under Tech.
8. Skirmish: **Ask ATLAS** for something odd, **Chorus Unbound**, Night Raid.
9. Expansions: commission a campaign and play on; a notice says when it is ready (about one to two minutes).
10. `F3` shows the frame rate. Send the number at 4K in a late wave along with anything that felt slow.

## What the full run did not cover

The Insight figure on the campaign card and the way a build learns its model names changed while it was under way; `first-run`
and `resilience` were run again with them and passed. Other work on skirmish, map generation, the director, the simulation, the
AI client and input landed in the tree towards its end. On that state (02:20) only `first-run` and `by-hand` were run, and passed.
Run `npm run e2e` once more when the tree is quiet.
