# QA: the whole game, played by machine

`npm run e2e` builds the game, starts its own servers and plays from the first click to the ending in Chrome on the real
GPU (in Edge where Chrome is not installed), with a real mouse and keyboard. It asserts what a player would see after every step, collects console errors, page errors
and failed requests, and takes a screenshot per step.

```bash
npm run e2e                                # everything
npm run e2e by-hand vesta                  # some of the journeys, by name
npm run e2e list                           # the names of the journeys
npm run e2e clone                          # everything, as in a fresh clone
npm run e2e first-run services clone       # two journeys, as in a fresh clone
npm run e2e all-missions -- --missions c2m3,c5m1 --no-build
```

The names of journeys and the options without a value (`list`, `clone`, `no-build`, `headed`, `verbose`) need nothing: they are plain
words, which every shell and npm pass on. With dashes they are still read (`npm run e2e -- --clone`). Only an option with a value
needs ` -- `, and in PowerShell such a line needs `npm.cmd` in place of `npm`: `npm.cmd run e2e all-missions -- --missions c2m3,c5m1`.
In the Command Prompt type a line only up to its `#` (README, "For developers"). A word or an option that the tool does not know
stops it before anything is built.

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

The tests were written and run on Linux. A check on GitHub (`.github/workflows/tests.yml`) runs the types, the tests, the build and the
README comparison on Linux, Windows and macOS at every push, with Node 22.12 and 24. Its first run was on the game as it was before the
repairs of item 8 below. Linux passed. Windows had 867 tests passed and 5 failed, the same five as on the owner's PC. macOS had 871 passed
and 1 failed: a test that used a file which macOS does not have. Its run on the repairs passed on all three systems, with both
versions of Node: 950 tests on Linux and on macOS, and on Windows 943 with 7 skipped, each of which says in its title why it cannot
run there. All of that runs in bash. On its Windows computers the check also types a few of the documented lines in PowerShell 7, in
Windows PowerShell 5.1 and in the Command Prompt; those steps passed as well. The check's computers had npm 10 and npm 11, not npm 12.

Where a system cannot show what a test is about, the test says so in its title, or asserts there what does hold. File modes are the main
case: Linux and macOS have them, Windows does not. There the same tests assert that the file with the keys is written, can be written
again, leaves no temporary file behind, and cannot be reached by the store or by a page. What Windows does differently is stood in for,
so that it is tested on every system: its path rules, a rename that is refused while a file is busy or for good, a drive that has no
modes. A stand-in shows what the game does when Windows answers in that way. It does not show that Windows answers in that way.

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
| `crew` | the example crew (docs/CREW.md) in a skirmish: the line to its lead, an order to a member by name, an order by voice that the recogniser got wrong is mended, carried out and confirmed by the announcer after the reply, a line sent to the voices as the crew's; the campaign after it names and voices its own cast; set to "My crew plays, I watch" in Settings, the launch says so, the watcher cannot build and, without a model, the station's own routines do | 0.8 |
| `saved` | a skirmish three waves in: Save and leave, the strip on the title with mission, wave, Embers and time, nothing in the profile; after a reload it is offered on the title and the Skirmish screen but not the Campaign screen; Resume brings back the same battle, paused, and takes the save out of the store; saved again and discarded; a save of another version is refused in plain words | 1.0 |
| `lessons` | needs a language model: the example crew in a skirmish, two waves, the Warden ends it; each of the four writes one or two lessons on the model of her seat (the one opposite about the others), Settings shows them, and the next battle's requests carry the lead's own words after her character | 2 to 4 |
| `settings` | every option acts, survives a reload and is restored to its default | 1.1 |
| `services` | a fresh clone, a stand-in provider on localhost and a made-up key: lamps say "Not set up", wrong key, models, test, save; the key is in no page, field, storage, answer, console line or object that Preact keeps, before and after a reload; it is not sent before a button is pressed, and not lost by a look at another provider; leaving with something missing saves nothing; cast and sample, hearing, unsaved changes, switching off, removing the key; the browser's own voices and hearing (stand-ins) in c1m1 | 0.8 |
| `resilience` | 1280×720 to 3840×2160 to 1024×768, hidden tab for 30 s, game server gone and back, graphics context lost | 1.9 |
| `graphics` | Settings names the graphics device and the game starts on a Quality that suits it; the performance report on the clipboard; then a page that reports built-in Intel graphics on Windows: Low, one notice when frames stay slow, which newer alerts do not push off the screen, and no second one; what Settings says, and the report after the battle; a chosen Quality survives a reload and the device's own is not saved; no notice at the next visit; with frames that are fine, the notice that the game chose Low; none of it in any request | 5.1† |
| `all-missions` | all 13 missions at 8× to victory or defeat in one sitting, then the ending | 36.7 |

\* 2026-12-24, all journeys in one command on an idle machine, on the final tree: 59 minutes, 171 checks. 167 passed in that run. The
other four were one check of `services` and three steps that depend on it: the check counted a list request that carried no key as "the key
was sent". It now counts only requests that carry a key, and `services` then passed five times in a row (21 of 21). The run under heavy load
earlier that day took 84 minutes.

† Added on 25 December, made longer on the 26th, and not part of that run. Alone it took 5.1 minutes while other jobs used the computer.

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

Talking to the characters
- **An order in plain words could do something else than it said.** With a language model answering, "Make the Sentry shoot the strongest
  first" could buy a second Sentry, "Build a Scorch near the Sentry" could build a Sentry, "upgrade that one by the northwest gate" could
  upgrade the selected tower, "Sell one of the Sentries" could sell both, "Build a Quake by the northeast gate" could put it by the
  Hearth, and a reply could say "Done" where nothing was done. Now the Warden's own words decide. An order the game can read by itself is
  carried out as it reads, or refused with the reason, whatever the model sent; the model only fills in what the words leave open. A sale
  needs the word for it, a question, thanks or a remark changes nothing, the view moves only for words about looking, and a reply that
  does not fit what was done gives way to the game's own words. The rules, with their examples: `src/ai/README.md`.
  Measured on 26 December in the real page with a local language model: 103 battles of scripted talk, 1,505 messages, of them 745 plain
  orders and 188 questions and remarks; and 51 battles more (840 messages) without the page. No question or remark changed the field,
  nothing was built, upgraded or sold that the words did not order, and no reply confirmed what did not happen. The messages were written
  by testers and are kept out of the repository with the recordings; a second, independent reading of the final code was not made.

Sound that dropped out (27 December)
- **In a long, heavy battle the whole sound was gone for a moment, voices and music with it, more than once.** It is not the mix. The
  heaviest recorded battle, replayed through the real mixer with the battle stood still and let go four times and voices over it, has
  no silence, no value that is not a number, and the compressors never go further than 6 dB (glue) and 2 dB (limiter). A battle
  played live in a headless browser with a monitor on the master output (20 readings a second: level, the context's state, its clock
  against the wall clock, both compressors) was clean for 7.5 minutes up to 29 towers at 4×. Then a build and a second browser were
  started beside it, and within 45 seconds the audio clock fell behind the wall clock 14 times, for 0.3 to 1.4 seconds each, down
  to 17% of real time, while the context said "running" throughout. That is the drop-out: the output is not fed in time and
  everything is silent until the audio thread catches up. On the computer where it was heard, the audio threads of the Chromium
  browsers run with ordinary priority (the sound server's and Firefox's have realtime priority), the game asked for the browser's
  smallest buffer (10.7 ms), and test runs were working on the same computer while the battles were played.
  Done about it: the buffer is now about 43 ms (`OUTPUT_BUFFER_S`), so a wait of that length is no longer heard, and the game reads
  the browser's own count of lost sound and says so once in a battle ("The sound dropped out for a moment: this computer was too
  busy to keep it fed...") with the amount in the console. Not shown: that the drop-outs which were heard had this cause and no
  other. Nobody listened; the notice is there so that the next one says which it was. If it comes without the notice, the sound was
  lost after the browser: the sound server or the device.

What a crew learns from (27 December)
- **The first lessons made the crew play worse.** Measured with the example crew and a local model, crew-played skirmishes at 8× to
  the end of wave 10: three seeds from an empty store, the lessons of those three battles merged as the game merges them, the same
  three seeds again with them, and the first seed once more without, to see how much two runs differ by themselves. Three runs of
  that, one for each state of the facts a member is given to learn from. Embers lost, of eight:

  | The facts named | without lessons (seeds 11, 12, 13, and 11 again) | with lessons (seeds 11, 12, 13) |
  |---|---|---|
  | the bank after the last wave had paid out, and the kills of each kind of tower | 0, 0, 0, 2 | 8 (fell after wave 8), 3, 0 |
  | the bank when the last wave began, and the kills of each kind of tower | 0, 0, 0, 3 | 8 (fell after wave 7), 2, 0 |
  | which enemy took the Embers and what answers it; no kills | 0, 8 (fell after wave 7), 0, 1 | 0, 0, 1 |

  In the first two runs the crew wrote "the bank sat unspent" (it was the last wave's payout) and "Sentry did the heavy lifting at
  283 kills; Lance and Javelin barely fired", then did what it had told itself: more towers, mostly Sentries (10 of 11 and 16 of 21
  in two battles), fewer upgrades, and two defeats in six battles where the twelve battles without lessons have one. A kill goes to
  whichever tower fires last, and the cheap ones fire most: the figure says little about what a defence needs, and a model that is
  asked for a lesson from a battle that lost nothing invents one from it.
  Now the facts say which kinds of enemy came, which kind took the Embers in which wave, and what the game's own book says answers
  that kind; a battle that lost nothing gives one lesson at most, or none; no lesson may tell to build one kind of tower and little
  else; after a battle that lost Embers a member may strike an earlier lesson that the facts speak against; and what was written
  from the old facts is not brought along (the store's document has a new name). In the third run the two clean battles gave no
  lesson at all, the lost one gave "Eight Sentries and one Lance couldn't dent a single Husk; they need Rail or Quake" and "one
  Arc tower would have broken the dome", and with those the seed that had fallen was held with all eight Embers.
  What the numbers cannot show: that the lessons help. The twelve battles without lessons lost between none and all eight Embers by
  themselves, so three battles with the new lessons prove no gain; they show that the harm of the first two runs did not come
  again, and that what the crew now writes down is about the enemy and its answer. Only the example crew and one local model were
  measured, to wave 10 on Warden.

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
7. The owner has played the game in Chrome, Brave and Firefox on Windows, macOS and Linux. Safari and Edge were not tried, and no
   journey has run on a Mac. On Windows the game was installed and played on one computer (NVIDIA RTX 4000 Ada,
   3440×1440), by its owner and not by a scripted journey. At first it ran at 11 to 16 frames a second on Low: the browser was drawing with
   the processor's built-in Intel graphics. With Windows told to use the NVIDIA card for the browser (README, "If the game runs slowly") it
   gives 35 to 60 on Ultra, and 60 on High with "Hold frame rate" at 70 to 75% of the resolution. The game now says which graphics device
   it is drawing with and starts on Low with built-in graphics, but none of that has been seen on such a computer: see "The graphics device
   and slow frames" below. How the game runs on cards slower than these is not known.

   On a Mac (Apple M3 Ultra, macOS 15, Node 24) its owner installed the game from the README's lines and played a skirmish of 15 waves
   in Firefox and again in Chrome, on 28 December 2026. In Chrome, in a window of 3440×1352 on High, the last wave ran at 48 frames
   a second with "Hold frame rate" at its floor of 70%: the performance report gave 23.1 ms of graphics time and 2.8 ms of processor time a frame, 393
   draw calls and 3.2 million triangles. So the chip is the limit there, at least a fifth behind the RTX 4000 Ada, which held 60 at the same settings.
   That Mac was also running the language model and both voice engines for the game, on the same chip; how much of the frame time
   that takes was not measured. In Firefox the report cannot give the graphics time and names every Apple chip "Apple M1 or
   similar". The game calls an Apple chip "kind not known" and so starts on Ultra there, which this one does not hold.

   One thing showed on the Mac that every fresh copy with a slow voice engine has: the expressive voice engine needed a little over five seconds for
   a new line, and an ordinary remark waits five seconds for its sound before it goes out as text. ROOK's remarks were therefore read
   and not heard, while VESTA's answers (sixteen seconds) and the Cantor's taunts (twelve, and fetched a wave ahead) were spoken. A
   line that came too late is kept, so it is spoken the next time; `npm run voices` prepares them all beforehand.
8. **On Windows and macOS the tests pass in the check on GitHub; of the journeys, two have run on Windows and none on macOS.** On the owner's Windows PC
   (PowerShell, Node 24, npm 12) the game runs. `npm test` gave 867 passed and 5 failed there, and the same on GitHub's Windows; on
   macOS one test failed. `npm run e2e -- --clone` stopped on the PC with "Unknown cli flag: --clone". Everything below was repaired on
   Linux, with Node's own path rules for Windows and with stand-ins for what Windows does. The tests have since passed on GitHub's
   Windows and macOS computers, and on that PC (944 passed, 7 skipped). On 26 December its owner also played the journeys
   `first-run` and `services` there as in a fresh clone, and both passed: started without npm, and then with the plain words
   (`npm run e2e first-run services clone`). Still untried at a Windows PC: the other journeys, and `Ctrl-C` and a closed window.
   - *The five tests.* The paths of static files are tested under the rules of both systems on every computer. File modes are asserted
     where files have them. A drive without modes is stood in for by a chmod that is refused, which needs no file of the system and no
     right to make links. A save that fails is provoked by a folder in the way of the file, which fails on every system.
   - *Tried on Linux and macOS only.* Two cases have tests of their own that say so in their titles and are skipped on Windows: a
     `services.json` that its owner may not read, and a data folder that may not be written. What the game says when Windows itself
     closes a file or a folder, through its access rights or a read-only mark, is shown by stand-ins only: a folder in the place of
     the file, and a rename that is refused. Neither case has been tried with a file that Windows really closes. That the counts
     reach the disk at `Ctrl-C` and at a closed window is tested with signals, which a test cannot send on Windows. There the tests
     only show it for the way `npm start` asks: the closed channel.
   - *Faults found on the way, and mended.* The static server refused every file when its folder was written with a separator at the
     end, or on Windows with forward slashes. It now also refuses, on every system, a path with a backslash or a colon: on Windows
     those lead to another file than the one they spell. A save is tried again for up to two seconds when Windows says that the file
     is busy. A file that is marked read-only, or a folder in its place, is not waited for. A temporary file that a failed save could
     not remove is tried again for half a second, and named in the log if it stays. At `Ctrl-C`, `npm start` ended the game server on
     Windows at once, so that what it had counted in its last seconds could be lost; it now asks the server to stop. The server also
     writes its counts and leaves when its window is closed; before, it was gone at once on every system. The journeys linked the
     models with a symbolic link, which Windows allows to administrators, and to others once Developer Mode is switched on; there
     they now use hard links, and Edge where there is no Chrome.
   - *A precaution, not a fault.* The static server also refuses the name of a Windows device (`nul`, `con.txt`) and a name that ends
     in a dot or a space, and the store gives no file the name of a device. Programs that go by the name rules of Windows take such a
     name for the device, or cut it short. Node does not: by its source it hands every path to Windows in the form that switches
     those rules off, so the game server would have written an ordinary file `nul.json`. Other Windows programs could then not copy
     or delete that file, which is why such names are kept out. Nothing went wrong here, and none of it was seen on Windows.
   - *Tests that passed on Windows without proving anything.* A test of the dev server asked for the folder in a form that Windows
     does not have, so nothing could be found and nothing was. It now also asks with backslashes, which only Windows reads as
     separators. Vite looks for a plain file that is asked for through `/@fs/` on the drive of the working folder only. On GitHub's
     Windows computers the temporary folder is on another drive than the project, so those requests found nothing there whatever
     the rules were. The test now makes its folder on the drive of the project, and first asks for a plain file that must be
     found. The test of the links in the README could not see a wrong letter case where the file system does not tell cases apart.
   - *Command lines.* Where `npm` is a PowerShell script that loses the ` -- `, npm takes the options that follow for its own. One
     that it does not know stops npm 12. npm 11 warns and starts the tool without it. One that npm has itself, `--only` and
     `--verbose` among them, is kept by both, and the tool runs without it: asked for one journey with `--only`, it played all.
     So whatever narrows a run down is a plain word now, which every shell and npm pass on: `npm start 8900`, `npm start dev`,
     `npm run e2e by-hand`, `npm run voices rook`. Since 26 December an option without a value is a plain word as well
     (`npm run e2e first-run services clone`, `npm run e2e list`, `npm run readme check`): on the owner's PC `--clone` was refused
     once more after the first repair. On GitHub's Windows computers npm 12.2.3 kept the two dashes in both PowerShells, also
     when the line was typed with `npm`: which launcher a PC runs decides it, and the words do not depend on that. An option with
     a value keeps ` -- ` and needs `npm.cmd` in PowerShell. `npm run e2e`,
     `npm run voices` and `npm run readme` stop at a word or an option they do not know, and when npm 11 has kept one of their
     options. A test reads every such line of the documents the way each shell and npm hand it on, and fails if one of them starts
     another run than it says. The Command Prompt has no notes after a `#` and passes them on as words. These tools and `npm start`
     leave them out. A test keeps options, and signs that the Command Prompt acts on, out of the notes in the README, in `docs/`
     and in `server/README.md`, so that a line typed with its note does not do something else (README, "For developers").
   - *Waiting to be tried.* The check on GitHub has passed (see "Unit tests and speed"), and on the owner's PC `npm test` has
     given 944 passed and 7 skipped, as on GitHub's Windows computers, and `npm run e2e first-run services clone` has passed.
     What is left waits for a Windows PC, in PowerShell: which `npm` it is that runs (`Get-Command npm -All`), and
     `npm start 8900`, also in the Command Prompt.
     `Ctrl-C` in the window of the game, and closing that window: a free port afterwards shows nothing, because the server was gone
     after both before the repairs as well. What shows the repair is that the calls of its last two seconds are in
     `data/usage.json`. No AI service is needed for that: with `EV_LLM_URL` set to `http://127.0.0.1:9/v1` and `EV_LLM_MODEL` to
     any name, every question to `/api/chat` fails at once and is counted, as a call and as a failure. What Windows answers when
     a file is renamed over one that is marked read-only, over a folder, and over one that another program holds open: the two
     seconds of trying again, and the cases that are not waited for, rest on reading Node's source, not on a try, and Microsoft's
     page on the call does not say. In the game's folder,
     `node -e "const fs=require('fs');console.log(fs.existsSync('package.json'),fs.existsSync('package.json.'),fs.existsSync('nul'))"`
     prints `true false false` if Node goes round the name rules of Windows, as its source says. A `true` in the second or third
     place means that it does not. `icacls` with the game's folder, with the user folder and with a second drive shows who may read
     them. On Windows two journeys have run, on one PC: `first-run` and `services` passed there, started without npm
     (`node tools/e2e.mjs first-run services --clone`) and with the words (`npm run e2e first-run services clone`), so the build
     with hard links, a browser without a window and the stand-in services work there. The other journeys have not run on Windows, and none has run on macOS.
   - *Not built.* Nothing changes who may read `data\services.json` on Windows. Where to keep the game's folder there is in
     [AI_SERVICES.md](AI_SERVICES.md), "Where your key is kept".
   - The recorder (`tools/record`), `tools/perf.mjs`, `tools/audio-report.mjs` and `npm run models` are developers' tools made for Linux
     (ffmpeg, a bash script, nvidia-smi, Blender). They were not looked at for Windows.

Closed since the first run: lines and alerts no longer replay after a battle is rescued from a lost graphics context; colour-blind mode
changes the state colours in battle and menus and adds second cues; eight times speed shows in the speed selector.

In the final run the bot won all thirteen missions on Warden. Loading a mission took 3 to 5 s, the first boot 10 s, and battles at 8× ran
at 17 ms a frame (95th percentile 17 to 33 ms). Balance is measured by `tools/balance`.

9. **What a language model may still get wrong when you talk to it.** The game holds its commands to your words, not its talk. It may
   promise what the game cannot do: "upgrade the Lance when the wave is over" was once answered "Will do", and there are no orders for
   later; "Tell me where you want it and I will move it", and a tower cannot be moved. An order that names two places which are not the
   same ("Javelin close to the Hearth, near the Mortar", with the Mortar by a gate) is built at one of them, and the reply says which.
   How well orders are understood was measured with one local model only, run in LM Studio; a smaller model will ask back or decline
   more often, but it cannot build, upgrade or sell what you did not order.
   Whether a reply claims a deed is decided by a list of wordings, and a wording that is not on it gets through: after the measurement,
   "Sell everything" was once answered "Both Scorch towers sold" with nothing sold (1 of 12 tries; that wording is on the list now).

## The graphics device and slow frames

Built on 25 December 2026 after the report in item 7, then looked at by two people who had not written it, and mended on 26 December.
What the game does: Settings and `F3` name the graphics device; a first start on built-in graphics or without a graphics card begins on
Low; a battle gets one notice per page load when the game is slow, or when it has chosen Low because of the device; Settings copies a
performance report. All of it was tried in headless Chrome 159 on the development computer (Linux, NVIDIA RTX PRO 6000), all of the
time while other jobs used that computer (load average 21 to 46 on 12 cores, the graphics card at 100% for another program).

Tested, and what was seen
- **The names** (`src/render/device.test.ts`): 120 lines of the kind browsers give, each with the name, drawing interface and kind
  expected, and the 75 code names by which Mesa knows Intel's chips and cards, each in the OpenGL and the Vulkan form. Two lines were
  read from Chrome on this computer (the NVIDIA card, and SwiftShader when Chrome is started with `--disable-gpu`). The others are
  written the way ANGLE, Mesa and the drivers build them. Mesa's names and code names were read in its source
  (`include/pci_ids/iris_pci_ids.h` and `crocus_pci_ids.h`), what Firefox gives in Firefox's (`dom/canvas/SanitizeRenderer.cpp`).
  Neither a running Firefox nor an Intel card was at hand.
- **The real card**: named in Settings and under `F3`, starts on Ultra, no notice in a battle of 60 s at 36 to 48 frames a second (the
  other jobs took the rest). Under 45 the game could have blamed the Quality, and rightly did not: the browser's timer showed the card
  busy for a quarter to a third of each frame. An earlier form of the rule went by "Hold frame rate" alone, and once, at 18 frames a
  second with the resolution at its floor, it told this computer to lower its Quality; Low gave two frames a second more. Since then
  the timer is asked wherever there is one.
- **The notice about Quality**, staged: the timer hidden from the page (as in Firefox), "Hold frame rate" switched off, and the page
  told that frames come 50 ms apart. "The game is running slowly on Ultra. A lower Quality will help: press Esc, then Settings,
  Graphics" came. One of the two who looked on 26 December saw it with the timer as well, on this card while another program held
  it: with the picture made four times as large as the window (6880×2880) it came after 82 s at 7 to 8 frames a second, the card busy
  for 42 to 48% of each frame until then; at 7680×4320 it came after 12 s. With frames slowed by the processor alone it did not come.
- **No graphics card** (Chrome with `--disable-gpu`, 800×450): starts on Low, the notice came once at 0.2 frames a second and left 33 s
  later, none in the 90 s after that. Before 26 December it stayed for 9 to 12 minutes: alerts count a tenth of a second for a frame
  at most, so this one now goes by the clock. The report says "SwiftShader (software, no graphics card)", once.
- **Built-in graphics, slow** (the page reports "ANGLE (Intel, Intel(R) UHD Graphics 770 (0x0000A780) Direct3D11 vs_5_0 ps_5_0, D3D11)"
  and a Windows user agent; the NVIDIA card still draws, so every frame is made to cost the processor 45 ms more): starts on Low, the
  notice that names the chip came once at 11 frames a second, stayed on the screen while two newer alerts arrived, left after some
  16 s and did not come again in the next 18 s (journey `graphics`). Settings, reached with Esc as the notice says, gives the way
  through the Settings of Windows.
- **Built-in graphics that keep up** (the same page, told that frames come 20 ms apart): "The game is on Low because the browser is
  drawing with Intel UHD Graphics 770, the graphics built into the processor. If this computer has a separate graphics card, press
  Esc, then Settings: Graphics says what to do", at 50 frames a second as the page saw them. It is four lines at 1024×768, 1920×1080
  and 3440×1440, under the top bar, and covers none of the panels.
- **Not again once Settings has been seen**: after Settings had been open, a new page load in the same browser brought no notice about
  the device, with frames that the page was told were fine (45 s of battle) and with slow ones (25 s and 40 s). The note is kept in the
  browser and was in no request.
- **A display at 30 Hz**, staged (the page told that frames come 33.37 ms apart; the game measured 29.97): with a Low that the player
  had saved, built-in graphics got no notice in 60 s, with the timer and without it. A separate card on Ultra with "Hold frame rate"
  off and no timer got none in 60 s either. Before 26 December the game's own rules, fed such frames, said after 13 s that both were
  slow. No such display was at hand.
- **Never while paused or hidden**: 35 s paused with slow frames, 25 s in the pause menu, 35 s in a tab that says it is hidden while the
  battle goes on (`background=1`), and a tab frozen for 20 s. No notice in any of them, and none sooner than 13 s after going on.
  (25 December. On the 26th: 20 s paused and 15 s in the pause menu, no notice; it came after the battle went on. The hidden and the
  frozen tab were not tried again.)
- **Never while the recorder films**: `tools/record` itself ran a battle on that pretended Intel chip. With its hand-turned clock the
  page saw exactly 20 frames a second for 26 s, then a clip was filmed; in its real-time mode it saw 23 to 25 for 28 s. No notice in
  either. A unit test runs the recorder's own page scripts and checks that the game recognises them. (25 December, and again by one of
  the two who looked. After the changes of the 26th the recorder itself was not run again: a page with the mark that the recorder puts
  on its pages got no notice in 30 s at 12 frames a second.)
- **Nothing is sent**: with a stand-in language model on 127.0.0.1, the notice on the screen, three messages to VESTA, a wave called, the
  report copied and a setting saved: the device, the notice and the report were in none of the browser's 143 requests and in none of the 11
  calls that reached the stand-in. The player's own question was in them, so the search looked at the right text. (25 December. On the
  26th the journey `graphics` looked through its own 76 requests to the game server again, without a language model.)
- **The report** was read back from the clipboard in every case above. Where the browser hands out no clipboard the older way was used;
  where that fails too, the text is shown to be copied by hand.
- **A chosen Quality** survives a reload on the pretended Intel chip, and Settings then says that Low is much faster; the Quality that
  came with the device is not saved (journey `graphics`). A document as the version before this one saved it, with Ultra in it, keeps
  Ultra on that chip, and Settings says the same there.
- **The words in Settings** were read on the screen for Chrome on Windows, Chrome on Linux (the line for laptops) and a page that calls
  itself Firefox on Linux without a graphics card (no switch of Chrome's is named there), at 1280×720 and 1024×768.
- **The top bar** keeps its place with `F3` on, at 1280×720, 1920×1080, 1024×768 and 3440×1440, with this computer's name (55 letters) and
  with one of 94 letters, which is cut short and whole in the tooltip.
- **`npm install`**: on Linux it ends with "found 0 vulnerabilities" and says nothing about install scripts. Run as npm would on a Mac
  (`--os=darwin --cpu=arm64`, in a copy), it listed fsevents as a package whose script it had left out; with fsevents named in
  `allowScripts` it lists nothing. Not tried on a Mac.

Found on the way and fixed
- **`F3` could not show fewer than 10 frames a second.** It reckoned with the time the engine hands to the game, which is never more than a
  tenth of a second a frame. Without a graphics card it showed 16 while the browser drew one frame in five seconds. It now goes by the
  clock, with a decimal below ten: 2.3 where each frame was made to take 400 ms longer.

Found by the two who looked, and mended on 26 December
- **Intel's Arc cards under Linux were called built-in graphics.** Mesa calls many of them "Intel(R) Graphics", as it calls chips, and
  Firefox gives them the name it gives a chip. The game now goes by Mesa's code name, and takes Firefox's "Intel(R) HD Graphics" outside
  Windows for unknown.
- **The built-in graphics of Intel's processors of 2026 (Arc B390, B370) were called a card.** They are built-in now.
- **A display at 30 Hz, or a browser saving energy, made the game say that built-in graphics were slow.** "Slow" is now under 27 frames a
  second, and without a timer and with "Hold frame rate" off no setting is blamed at 30.
- **Built-in graphics that kept up got Low and not a word in the battle.** The notice now comes there too, and says that the game chose Low.
- **Two newer alerts pushed the notice off the screen** for a second or two. It now keeps one of the two places.
- **The notice came back at every page load** on a computer that has nothing but built-in graphics. It now stops once Settings has been seen.
- **The words**: "Frames are slow" became "The game is running slowly"; the notice says how to reach Settings from a battle; Settings
  says "In the Settings of Windows" and names the browser; off Windows there is a line for a laptop with Linux; the switch for graphics
  acceleration is named only in Chrome, Edge and their kin; where the Quality is above Low on such a device, Settings says so.
- **The report** said "(software)" twice. It now also tells the wave and the game speed, and whether the game chose the Quality.

Not tested
- A real computer with built-in graphics, Intel or AMD, and a real Windows computer. Edge, Firefox, Safari and macOS. The advice in Settings
  for Windows repeats the README; nobody has followed it from the game. That Windows names the graphics beside "High performance" is
  from Windows 10 and 11 as they are known, not from a look at one of them now.
- A laptop with Linux and two graphics chips. "Launch using Discrete Graphics Card" is what GNOME calls it; nobody has tried it with this game.
- A computer with an Intel Arc card, or with a processor of 2026 whose graphics are called Arc B390. The Windows name of that one is put
  together from Intel's product name.
- The notice about Quality on a card that is too slow for it and has no other work, which is the RTX 4000 Ada on Ultra at 35 to 60 frames
  a second. With a timer its rule (the card busy for half of each frame or more) is in `src/game/app/performance.test.ts`, and rests on
  how browsers hand out frames. The two sightings above were on a card that another program held, and at 42 to 48% the game was
  silent for 80 s although its own picture was the limit: whether a half is the right share is still open.
- A display that refreshes 30 times a second, and Chrome's Energy Saver: staged only.
- Built-in graphics that really give 30 to 50 frames a second on Low: how many computers that is, nobody here knows.
- What a browser extension that changes `WEBGL_debug_renderer_info` makes of the name.
- The newer HTML parser that `overrides` in `package.json` asks for was installed, built with and tested on Linux with Node 24 only. The
  check on GitHub runs Windows, macOS and Node 22.12 at the next push.

## The desktop app

`npm run app` makes the game as an app that needs no Node, Git or browser: Electron 45 around the built game (`desktop/`). The game
server runs inside the app on a free port of 127.0.0.1 (the port of the last start when it is free, so that what the page keeps in the
browser is found again), one window shows it, and closing the window stops the server. The player's files are in a folder
`EMBER VIGIL` in the application data of the user and never in the installed app (`desktop/folders.ts`). The window has no Node and
no bridge into the app, loads nothing but the game's own address, hands web links to the system's browser, and is given the
microphone, never the camera (`desktop/rules.ts`). It is also allowed to write text to the clipboard, which the two Copy buttons
of the game need; every other permission is refused. `desktop/folders.test.ts` and `desktop/rules.test.ts` run with `npm test`.

**Tried, on Ubuntu 24.04 on 2026-12-28.** `npm run app smoke` builds the game, makes the AppImage (158 MB, 40 seconds) and starts it
as a player would, but with Chromium's display in memory, so no window appears, and with a scratch folder for everything it keeps
(`desktop/smoke.mjs`). From outside, through Chromium's debugging port, it sees that the page is the game's own on 127.0.0.1, that
the click on the boot screen leads to the title screen, that the data folder is in the scratch folder, and that closing the window
ends the app with exit code 0 and leaves nothing answering on the port. That takes 50 seconds, most of it because the processor draws.
The same passed with the image unpacked and not mounted (`APPIMAGE_EXTRACT_AND_RUN=1`, as on GitHub), and the app reached the
title screen when started with `--no-sandbox`. The AppImage uses the newer runtime that electron-builder offers as a beta, which needs
no libfuse2: this computer has none.

**Built on GitHub, 2026-12-28.** `.github/workflows/packages.yml` was started by hand on `main` and made all three, each job in under
three minutes: the AppImage (158 MB), the Windows installer (150 MB) and the two DMGs (336 MB together). The start without a window
passed on GitHub's Linux computer as well, with the title screen after 90 seconds. A run without a tag keeps the packages with the
run for seven days and makes no release. The job that attaches them to a draft release runs for a version tag only: it ran for
`v1.1.0` the same day and made the draft with the four files, the note on the slow first start standing above GitHub's own notes.
In those runs the downloads kept with a run were one zip for each system, both DMGs in one. The workflow now uploads each
package as a file of its own that is not zipped (`archive: false`). A run started by hand on `main` kept the four that way: the
download of the installer begins with the two letters of a Windows program, not with those of a zip. The release job has not
run with files uploaded like this.

**Played by the owner, 2026-12-28**, with the packages of that run, which came to the Windows computer and the Mac over a shared
folder, not by a download in a browser there.

- Windows 11: the installer ran and the game started. With the language model and the voices (Chatterbox) set up, a game on High
  played well.
- A Mac with an M3 Ultra: installed from the DMG, without a warning from macOS. With the language model and the voices set up the
  same way, a game on Medium ran at 70 frames a second.
- Ubuntu 24.04, the computer the app was made on: the AppImage in a window played without a fault.
- On Windows and on the Mac the first start was slow: the window answered sluggishly until the title screen showed the map behind
  it. The likely cause, not measured: at a first start nothing is kept yet. The game builds its shader programs before the first
  frame (`src/game/app/warmup.ts`), and Chromium keeps built programs on disk only from then on. The app has a profile of its own,
  so what a browser on the same computer had kept does not count, and Windows and macOS also examine a new program when it first
  starts. Whether anything in the app makes it slower than a first visit in a browser has not been looked at.

**Downloaded in a browser by the owner, 2026-12-28**, from the page of a run. The files that came over the shared folder had
brought no warning on either system, because both ask only about a file that a browser marked as downloaded.

- The Mac: macOS stopped the first start with its security message, and the app ran after the owner allowed it.
- Windows 11: SmartScreen showed its warning, and the installer then ran as before. It put the app over the copy that was
  installed already, and the settings were kept.

**Not tried.**

- Whether the app gets the fast graphics card on a computer with two, how many frames it gives beside a browser on the same
  computer, the microphone, `F11`, and a link that opens in the system's browser: the owner's report names none of them.
- The DMG for Intel Macs was built and never started.
- The words of the two warnings and the steps past them stand in the README as Microsoft and Apple describe them for an unsigned
  app. The owner met both warnings and got past both, but did not compare them word for word; the message that the app "is
  damaged" was not met. The Mac app has a signature without an identity (`identity: "-"`), without which an Apple-silicon Mac
  starts nothing. On a Mac the first use of the microphone should bring the system's own question.
- On Ubuntu 24.04 and later a program started from the desktop may not make the user namespaces that Chromium's sandbox needs. The
  launcher that electron-builder puts into the AppImage tries `unshare -Ur true` and, where that fails, starts the app with
  `--no-sandbox`. The session of the test without a window was allowed to make them, so the launcher did not take that way there;
  the flag was given by hand instead. The owner's start on the desktop worked; which of the two ways the launcher took was not
  looked at.
- Other Linux distributions. Saves of a clone are not taken over by the app: its `data` folder is another one.
- There is no updater: a new version is a new download, and the saves stay where they are.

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
    Low, does the first battle say so and why, does the text under the name lead to the right place in Windows, and is the fast card named
    after the browser has been restarted? Is the notice gone at the next visit once Settings has been open?
12. The desktop app (`npm run app`, then the file in `desktop/out`): does it start by a double-click, with sound? Does **Graphics device**
    name the fast card? Does holding `V` open the microphone, `F11` fill the screen, and the link under an online service open in your
    browser? After closing the window, is nothing of it left running, and are the saves there at the next start?

## What the full run did not cover

`skirmish`, `expansions` and `vesta` used a local language model; no journey calls an online provider by itself. Speech and hearing, and all
of `services`, run against a stand-in on localhost with a made-up key, so no real voice or recogniser is tried. Sound is never listened to: journeys check that a voice was requested and that the voice chain
carries a signal.
