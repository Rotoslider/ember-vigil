# QA: the whole game, played by machine

`npm run e2e` builds the game, starts its own servers and plays from the first click to the ending in Chrome on the real
GPU, with a real mouse and keyboard. It asserts what a player would see after every step, collects console errors, page errors
and failed requests, and takes a screenshot per step.

```bash
npm run e2e                                # everything
npm run e2e -- --only by-hand,vesta        # some journeys; --list names them
npm run e2e -- --only all-missions --missions c2m3,c5m1 --no-build
npm run e2e -- --clone                     # as in a fresh clone
```

- Screenshots, stores and `report.json` go to `<temp>/ember-vigil-e2e` (`--out <dir>` changes it). Exit code 1 when a step failed.
- Every journey has its own game server on a free port with an **empty store**, and a fresh browser profile. A real profile in
  `data/store` is never read or written, nor is the rest of `data/`.
- The build under test is private to the run: editing code meanwhile changes nothing.
- No AI service is needed. Speech and hearing are a stand-in on 127.0.0.1 (`tools/e2e/providers.mjs`) in every journey that uses them, so the
  same is checked on every computer: that lines are requested and sound, and that what was understood reaches VESTA.
- **Skipped** steps are those that need a real language model: VESTA answering a question and building on an order (`vesta`), the campaign
  written by ATLAS (`expansions`), and the wish that ATLAS hands to the model (`skirmish`). They run when a model is configured in
  `config/ai.local.json` or `EV_LLM_URL` ([server/README.md](../server/README.md)); what was chosen on the AI services screen does not count.
  Otherwise the step is reported as skipped, with the reason, and listed again at the end. It has neither passed nor failed, and does not
  change the exit code.
- A model that is configured has to work. The game has an answer of its own when the model fails, so these steps look at what the model sent:
  no answer, an error, or a reply the game cannot use is a failure. One exception: a wish for a skirmish map may run out of time (25 s), and
  the step then says so. If `config/ai.local.json` is damaged or its `llm` section gives no address, the run stops at once with exit code 2.
- `--clone` runs every journey as in a fresh clone: nothing of this computer's `config/ai.local.json`, environment or voice cache is used.
  It shows what a stranger sees, so the steps above are skipped.
- The page gives the script eyes (`window.__app.state`, `window.__game.sim`), not hands. Where it cheats, it is one of these:
  the bot takes over a long battle (`__game.autoplay(true)`), towers are sold at once to let a core be stolen, `endless`
  and `arsenal` get flux for free (and `endless` its lost cores back).
- Code: `tools/e2e.mjs` (runner), `tools/e2e/harness.mjs` (server, browser, steps), `tools/e2e/journeys.mjs`.

## Unit tests and speed

`npm test` passes on a slow or busy computer: its time limits only end a test that hangs, and speeds are printed, not judged.
`EV_PERF=1 npm test` also asserts them (the simulation above 3000 ticks a second with 300 enemies and 60 towers, and four limits on how long
the game server may take). Use it on an idle computer; under load it may fail although nothing is wrong.

## Journeys

| Journey | What is played | Minutes* |
|---|---|---|
| `first-run` | boot, title, map with one open mission, a locked one explains itself, briefing with voice, loading, VESTA's first words | 0.5 |
| `impatient` | clicks through everything before it has loaded; restarts, abandons and leaves during loading | 0.6 |
| `by-hand` | c1m1 on Warden: build, refusal, select, upgrade, targeting, sell, pause, speed, wave, camera, tooltips, pause menu, settings, core pip; bot to victory; debrief; mission 2 open, Insight banked | 2.5 |
| `defeat` | no towers until the last core is gone, defeat screen, clean retry, abandon | 1.2 |
| `rewind` | a core is lost, `R` twice, everything as it was, battle goes on | 0.7 |
| `tech` | two perks, seen on the build card, still there after a reload | 0.8 |
| `skirmish` | three biomes, sizes and sets of mutators; one Unbound, one map drawn by ATLAS; three waves each | 2.9 |
| `arsenal` | all eleven towers by key, walls that may not seal the road, the three abilities | 1.5 |
| `endless` | past wave 24 at 8×, frame time every five waves | 3.0 |
| `expansions` | a campaign written live, its first mission, reload; the desk and ATLAS skirmishes without a model | 2.3 |
| `vesta` | question, build order, impossible order, push to talk; prepared lines without a model | 1.0 |
| `settings` | every option acts, survives a reload and is restored to its default | 1.1 |
| `services` | a fresh clone, a stand-in provider on localhost and a made-up key: lamps say "Not set up", wrong key, models, test, save; the key is in no page, field, storage, answer, console line or object that Preact keeps, before and after a reload; it is not sent before a button is pressed, and not lost by a look at another provider; leaving with something missing saves nothing; cast and sample, hearing, unsaved changes, switching off, removing the key; the browser's own voices and hearing (stand-ins) in c1m1 | 0.8 |
| `resilience` | 1280×720 to 3840×2160 to 1024×768, hidden tab for 30 s, game server gone and back, graphics context lost | 1.9 |
| `graphics` | Settings names the graphics device and the game starts on a Quality that suits it; the performance report on the clipboard; then a page that reports built-in Intel graphics on Windows: Low, what to do, a chosen Quality survives a reload and the device's own is not saved, one notice when frames stay slow and no second one, the report after the battle, and none of it in any request | 2.8† |
| `all-missions` | all 13 missions at 8× to victory or defeat in one sitting, then the ending | 36.7 |

\* 2026-12-24, all journeys in one command on an idle machine, on the final tree: 59 minutes, 171 checks. 167 passed in that run. The
other four were one check of `services` and three steps that depend on it: the check counted a list request that carried no key as "the key
was sent". It now counts only requests that carry a key, and `services` then passed five times in a row (21 of 21). The run under heavy load
earlier that day took 84 minutes.

† Added on 25 December and not part of that run. Alone it took 2.6 to 3.5 minutes, four times, while other jobs used the computer.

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

1. **No online AI provider was ever called.** There were no keys. What the game sends them follows their documentation and was tried
   against stand-ins; each provider needs one press of **Test** with a real key. The browser's own voices and recognition were tried with
   stand-ins only, because headless Chrome has neither.
2. **4K on ultra is not a steady 60 frames a second** on the one card that was measured (NVIDIA RTX PRO 6000 Max-Q, a very fast one): 49 to 59 in live play, against 39 to 43 before the performance pass, measured while
   other programs used the card. At 2560×1440 it holds 60 in a heavy battle. The graphics driver's adaptive power mode lowers the card's
   clock under partial load; "Prefer maximum performance" in the driver's settings should help. Tables: `src/render/NOTES.md`.
3. **ATLAS writes three to five missions.** Whoever asks for two gets three.
4. The `all-missions` page grows by about 150 MB of JavaScript heap from the first mission to the thirteenth (920 MB to at most 1,080 MB).
   Longer sittings were not tried.
5. A real microphone was not tried: push to talk was tested with Chrome's artificial one.
6. Voices, music and effects were checked by measurement and by a speech recogniser; there was no systematic listening test.
7. macOS and browsers other than Chrome were not tried. On Windows the game was installed and played on one computer (NVIDIA RTX 4000 Ada,
   3440×1440), by its owner and not by a scripted journey. At first it ran at 11 to 16 frames a second on Low: the browser was drawing with
   the processor's built-in Intel graphics. With Windows told to use the NVIDIA card for the browser (README, "If the game runs slowly") it
   gives 35 to 60 on Ultra, and 60 on High with "Hold frame rate" at 70 to 75% of the resolution. The game now says which graphics device
   it is drawing with and starts on Low with built-in graphics, but none of that has been seen on such a computer: see "The graphics device
   and slow frames" below. How the game runs on cards slower than these is not known.

Closed since the first run: lines and alerts no longer replay after a battle is rescued from a lost graphics context; colour-blind mode
changes the state colours in battle and menus and adds second cues; eight times speed shows in the speed selector.

In the final run the bot won all thirteen missions on Warden. Loading a mission took 3 to 5 s, the first boot 10 s, and battles at 8× ran
at 17 ms a frame (95th percentile 17 to 33 ms). Balance is measured by `tools/balance`.

## The graphics device and slow frames

Built on 25 December 2026 after the report in item 7. What the game does: Settings and `F3` name the graphics device; a first start on
built-in graphics or without a graphics card begins on Low; a battle that stays slow gets one notice per page load; Settings copies a
performance report. All of it was tried in headless Chrome 159 on the development computer (Linux, NVIDIA RTX PRO 6000), most of the time
while other jobs used that computer (load average 25 to 46 on 12 cores).

Tested, and what was seen
- **The names** (`src/render/device.test.ts`): 86 lines of the kind browsers give, each with the name, drawing interface and kind expected.
  Two were read from Chrome on this computer (the NVIDIA card, and SwiftShader when Chrome is started with `--disable-gpu`). The others
  are written the way ANGLE, Mesa and the drivers build them. What Firefox gives was taken from its source (`dom/canvas/SanitizeRenderer.cpp`),
  not from a running Firefox.
- **The real card**: named in Settings and under `F3`, starts on Ultra, no notice in a battle of 60 s at 36 to 48 frames a second (the
  other jobs took the rest). Under 45 the game could have blamed the Quality, and rightly did not: the browser's timer showed the card
  busy for a quarter to a third of each frame. An earlier form of the rule went by "Hold frame rate" alone, and once, at 18 frames a
  second with the resolution at its floor, it told this computer to lower its Quality; Low gave two frames a second more. Since then
  the timer is asked wherever there is one.
- **The notice about Quality**, staged: the timer hidden from the page (as in Firefox), "Hold frame rate" switched off, and every frame
  made to cost the processor 45 ms more. "Frames are slow on Ultra. A lower Quality in Settings, Graphics will help" came once after 13 s
  at 12 frames a second, stayed 16 s, and did not come again in the next 30 s.
- **No graphics card** (Chrome with `--disable-gpu`, 960×540): starts on Low, Settings says to switch on graphics acceleration, the notice
  came once. A frame took 3 to 9 s under load, and the notice stayed for 9 to 12 minutes: alerts count game time, which runs slow below
  10 frames a second. It did not come again in the 90 s after that.
- **Built-in graphics** (the page reports "ANGLE (Intel, Intel(R) UHD Graphics 770 (0x0000A780) Direct3D11 vs_5_0 ps_5_0, D3D11)" and a
  Windows user agent; the NVIDIA card still draws, so frames are slowed as above): starts on Low, Settings gives the way through the
  Settings of Windows, the notice came once after 13 s of battle at 16 frames a second, stayed 17 s, and did not come again in the next
  30 s. With frames left alone (49 frames a second on Low) there was no notice in 110 s.
- **Never while paused or hidden**: 35 s paused with slow frames, 25 s in the pause menu, 35 s in a tab that says it is hidden while the
  battle goes on (`background=1`), and a tab frozen for 20 s. No notice in any of them, and none sooner than 13 s after going on.
- **Never while the recorder films**: `tools/record` itself ran a battle on that pretended Intel chip. With its hand-turned clock the
  page saw exactly 20 frames a second for 26 s, then a clip was filmed; in its real-time mode it saw 23 to 25 for 28 s. No notice in
  either. A unit test runs the recorder's own page scripts and checks that the game recognises them.
- **Nothing is sent**: with a stand-in language model on 127.0.0.1, the notice on the screen, three messages to VESTA, a wave called, the
  report copied and a setting saved: the device, the notice and the report were in none of the browser's 143 requests and in none of the 11
  calls that reached the stand-in. The player's own question was in them, so the search looked at the right text.
- **The report** was read back from the clipboard in every case above. Where the browser hands out no clipboard the older way was used;
  where that fails too, the text is shown to be copied by hand.
- **A chosen Quality** survives a reload on the pretended Intel chip; the Quality that came with the device is not saved (journey `graphics`).
- **The top bar** keeps its place with `F3` on, at 1280×720, 1920×1080, 1024×768 and 3440×1440, with this computer's name (55 letters) and
  with one of 94 letters, which is cut short and whole in the tooltip.

Found on the way and fixed
- **`F3` could not show fewer than 10 frames a second.** It reckoned with the time the engine hands to the game, which is never more than a
  tenth of a second a frame. Without a graphics card it showed 16 while the browser drew one frame in five seconds. It now goes by the
  clock, with a decimal below ten: 2.3 where each frame was made to take 400 ms longer.

Not tested
- A real computer with built-in graphics, Intel or AMD, and a real Windows computer. Edge, Firefox, Safari and macOS. The advice in Settings
  for Windows repeats the README; nobody has followed it from the game.
- The notice about Quality on a card that is too slow for it, which is the RTX 4000 Ada on Ultra at 35 to 60 frames a second. This
  computer's card is never what limits, so the notice was only seen staged, without a timer. With a timer its rule (the card busy for
  half of each frame or more) is in `src/game/app/performance.test.ts`, and rests on how browsers hand out frames, not on a
  measurement of such a card. The same holds for a display that refreshes 30 times a second, where nothing should be said.
- What a browser extension that changes `WEBGL_debug_renderer_info` makes of the name.
- The newer HTML parser that `overrides` in `package.json` asks for was installed, built with and tested on Linux with Node 24 only. The
  check on GitHub runs Windows, macOS and Node 22.12 at the next push.

## Trying it by hand: a checklist

1. `npm run build`, `npm start`, open http://127.0.0.1:8787. If you use AI services, set them up first under **Settings, Minds, AI services** and test them there;
   the badges at the top right of the title then show them as ready.
2. Press a key, **Begin the vigil**. With voices: do you hear VESTA, and does the text keep pace with her?
3. In the battle follow the hints: `1`, click a lit pad, two or three more, `N`. Look around with `W A S D`, `Q E`, the wheel and a right-drag.
4. Point at a Skitter. Click a Sentry, press `U`, then `T`.
5. Let one core be carried off on purpose. Watch the lights and listen; click its pip; press `R` twice.
6. With a language model: `Enter`: "What should I build next?" Then: "Put a sentry near the gate." Then hold `V` and say it.
7. Win, read what the Chorus was thinking, go on to **The Long Grass**. Spend the Insight under Tech.
8. Skirmish: **Ask ATLAS** for something odd, **Chorus Unbound**, Night Raid.
9. Expansions: commission a campaign and play on; a notice says when it is ready (about one to two minutes).
10. `F3` shows the frame rate, the resolution when "Hold frame rate" has lowered it, and the graphics device. Note the number in a late wave
    along with anything that felt slow, or press **Copy performance report** under **Settings, Graphics and controls** and keep the text.
11. On a computer with two graphics chips: does **Graphics device** name the fast one? If it names the built-in one, does the game start on
    Low, does the text under the name lead to the right place in Windows, and is the fast card named after the browser has been restarted?

## What the full run did not cover

`skirmish`, `expansions` and `vesta` used a local language model; no journey calls an online provider by itself. Speech and hearing, and all
of `services`, run against a stand-in on localhost with a made-up key, so no real voice or recogniser is tried. Sound is never listened to: journeys check that a voice was requested and that the voice chain
carries a signal.
