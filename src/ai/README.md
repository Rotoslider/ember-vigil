# src/ai: the characters

The Cantor plans waves, VESTA and ROOK talk and take orders, the Chorus remembers, ATLAS writes campaigns.
Everything goes through `AiClient` (`client.ts`, documented in `server/README.md`; which providers are behind it is the player's choice,
`ai.services` and `status().services`), has a deadline and has a
deterministic fallback: with the AI services off, every function here still returns something playable.
No DOM and no three.js. Tests: `npx vitest run src/ai`. Live check: `npx tsx tools/ai-probe.ts`.

## Wiring

```ts
const ai = createAiClient();
const nemesis = new NemesisMemory(ai, { useLlm: () => settings.aiDirector });
await nemesis.load();
const director = new LlmDirector(ai, { fallback: { id: 'baseline', plan: () => baselinePlan(simContext, mission) } });
const voice = new VoiceDirector({ client: ai, audio, onSubtitle, onSubtitleEnd, voices: settings.aiVoices });
const advisor = new Advisor(ai, {
  onLine: (line, { priority }) => void voice.speak(line, { priority: priority >= 3 ? VOICE_PRIORITY.critical : VOICE_PRIORITY.comms, interrupt: priority >= 3, maxWaitMs: 6000 }),
});

// one wave ahead; ctx.memory = nemesis.recall(5, { missionId, biome, towers })
const plan = await director.plan(ctx, signal);
const intel = await advisor.intel(ctx, plan, 0.8);
advisor.update(digest);                                 // 1-2 times per second
const reply = await advisor.ask(text, digest);          // speak reply, then run reply.commands in order
await nemesis.record(summary);                          // after the mission; entry.text = DebriefData.nemesisNote
const outline = await writeExpansion(ai, wish, { onLog });
```

## Modules

| File | Exports | Notes |
|---|---|---|
| `chorus.ts` | `LlmDirector`, `buildDirectorPrompt` | `lastTrace` says what happened on the last call. |
| `advisor.ts` | `Advisor` (`update`, `notify`, `intel`, `ask`, `noteSpeech`, `reset`, `setUseLlm`), `recommend`, `COUNTERS` | |
| `digest.ts` | `GameDigest`, `gateName`, `placeName`, `resolveNear`, `digestText` | The snapshot the game layer fills. |
| `orders.ts` | `checkCommands`, `parseOrder`, `quickOrder`, `describeCommand`, `isQuestion` | |
| `nemesis.ts` | `NemesisMemory` (`load`, `record`, `recall`, `all`, `clear`), `BattleSummary` | Store key `nemesis`, 30 entries. |
| `voice.ts` | `VoiceDirector` (`speak`, `speakAll`, `prewarm`, `skip`, `clear`, `setVoices`, `speaking`), `VOICE_PRIORITY`; `withBuiltinSpeech`, `builtinSpeech`, `builtinEar`, `voicesChanged` | The second half is the browser's own speech, see below. |
| `atlas.ts` | `writeExpansion`, `templateExpansion`, `ExpansionOutline` | |
| `personas.ts` | `PERSONAS`, `personaPrompt`, `CUE_GUIDE`, `SPEECH_RULES` | The only place where voices are defined. |

`text.ts` and `fixtures.ts` are internal.

## Rules that are easy to miss

**Director**
- Two jobs, chosen by the context. With an authored wave (`ctx.scripted` has more than bosses; use `missionContext(ctx, mission, 'llm')`
  of `src/director`) the model gets that wave, the threat it may re-spend, the kinds introduced so far and the stratagems left, and
  answers with counter-picks (`groups`), what should give way (`thin`) and extra stratagems; `validateAdaptation()` puts them
  into the wave. Without one it writes the whole wave (`validateWavePlan()`), around authored bosses.
- The model gives each group a *share* of the budget; counts are computed here, because it divides well and
  multiplies badly. Leftover budget is spent by growing the plan's own groups.
- Bosses in `ctx.scripted` are hidden from the model and added back, so an authored finale always happens.
- Offered kinds: `ctx.roster` when set (what the author has introduced), else this wave's tier plus whatever the authored wave uses.
- `plan()` can take the full `timeoutMs` (15 s) plus the status probe. Call it one wave ahead.
- Campaign missions before `CANTOR_SPEAKS_FROM_INDEX` should not play `plan.taunt`.

**Advisor**
- Pass `reset(knownKinds)` at mission start, or every enemy is "first seen" again.
- Core losses and bosses always use authored barks: a model would be a second late.
- Call `noteSpeech(text)` when scripted dialogue or a taunt plays, so the two keep quiet around it.
- `notify()` is for what a digest cannot show: `stratagem`, `placementRefused`, `towerJammed`, `bossPhase`...
- Questions never produce spending commands. `sell` needs the Warden's own words to ask for it: "take down that Husk" and
  "never sell the Lance" do not. A sale pays for what is built in the same order, and is withheld when that still cannot be paid. If every
  command is refused, the model's text is replaced: it was written before the check.
- Commands are legal when returned but the game should still check: flux can change before they run, and
  `upgrade` with `kind` or `all` only guarantees the cheapest one is affordable.
- A build command has at most one of `near` and `cell`. `resolveNear(near, digest)` gives a cell to search around;
  with neither, choose a spot yourself.

**Voice**
- Call `AudioApi.resume()` from a user gesture first. A line that never ends is dropped after its length plus 4 s.
- A line waits 5 s for its speech, then goes out as a subtitle. `prewarm()` scripted lines during loading (background requests, which the server
  serves after lines somebody waits for);
  barks used in emergencies are worth it too (`BARKS.coreLost`, `lastCore`, `firstCoreTaken`, and `enemySeen.<boss>`: a boss is announced
  with its own lines, `bossSpawn` is the fallback).
- `speak(line, { live: true })` for text a model has just written: it is fetched and played sentence by sentence, so the first is heard
  sooner. Never for scripted lines: those are baked whole (`npm run voices`, docs/VOICES.md) and would miss the cache.
- Speech for a line that was cut, dropped or shown in silence is cancelled. At most two requests for waiting lines and one warm-up are open at once.
- Only one owner: do not call `audio.voice.play` elsewhere, or lines will cut each other off.

**The browser's own speech** (the player chose `browser` for voices or hearing)
- Wrap the client once: `withBuiltinSpeech(createAiClient())`. Its `status()` says `tts` / `stt` true where this browser has them; nobody else has to know.
- The VoiceDirector then hands the text to `builtinSpeech` instead of fetching sound: same queue, priorities and subtitles. It speaks sentence by sentence
  (some Chrome voices stop after 15 s), and a line that does not start within 3 s goes out as a subtitle.
- That sound cannot be routed: no voice chain, no analyser. The app lowers music and effects itself on `builtinSpeech.onTalking` and mixes `builtinSpeech.level()`,
  which is made up, into `audio.voice.level()`.
- Recognition cannot be given a recording. The app calls `builtinEar.start()` / `release()` with the talk key; push-to-talk records beside it, and `client.stt()` answers
  with what the browser understood.
- `builtinSpeech.cast` holds the voices the player picked. Without them `castBuiltin()` chooses, and never an online voice while there is a local one.
- Call `voicesChanged()` after other voices were chosen, or lines in memory keep the old ones.

**Expansions**
- The model chooses from closed lists: `ground` (shape, gates, air lanes, floor, road, elevation, sky), `lead` (the attack), `rhythm`, one
  `mutators` entry (the twist), size, length, and towers to withhold. `src/game/app/expansions.ts` turns that into a map and waves with the
  ordinary generators. `ground.shape: 'own'` is the only case that asks the model for a road (`atlasGenerateMap`).
- `opts.realise(outline)` runs between the plan and the dialogue: make the maps and waves there and return `MissionFacts`, so that the dialogue
  talks about the gates, lanes and debuts that exist. Without it the dialogue only knows the plan.
- A reply cut off by the token limit is still read (`looseJson`); a useless one is asked for once more. `outline.repairs` counts both kinds of retry.
- Withheld towers take the enemies with them that nothing else answers (no Quake, no Burrowers). The Sentry cannot be withheld.
- Lines that name a tower or enemy the mission does not have are removed.
- The dialogue is written two missions at a time, so that a mission played meanwhile keeps connections to the game server.
- Store the outline yourself, for example under `expansion:<id>`.

## Measured

2026-12-23, a local language model with 35 billion parameters, thinking off, through the real server code (`tools/ai-probe.ts`).
The director's taunt wording and the expansion prompts were adjusted slightly after these runs and rechecked with 10 and 1 trials.
Fixtures are invented battlefields; nothing here was measured in a running mission.

| Call | Trials | Result | p50 | p90 | max |
|---|---|---|---|---|---|
| Director | 40 (5 battlefields) | 40 usable and in budget; 9 needed no repair | 7.1 s | 8.9 s | 10.7 s |
| Comms line | 32 | 32 written by the model | 0.9 s | 1.1 s | 1.4 s |
| Intel | 10 | | 0.8 s | 1.1 s | 1.2 s |
| `ask` | 68 (17 requests) | 65 gave the expected commands | 1.1 s | 1.9 s | 15 s (one timeout) |
| Nemesis memory | 4 | 4 written by the model | 1.3 s | 2.4 s | 2.4 s |
| Expansion | 3 | 3 arcs; 2 with all dialogue written, 1 partly from the template | 66 s | 83 s | 83 s |

- "Repair" is mostly a stratagem beyond the stratagem budget (dropped) or rounding (topped up).
- The three `ask` misses are all "build a rail and a lance" with flux for one: ROOK asked which.
- Speech took 1.5-2.5 s per uncached line. The whole voice path (server, TTS, FX chain, interrupt) was checked in Chrome.

Known weak spots of the model: it adds numbers wrongly (prompts forbid arithmetic, yet it still slips), and it
sometimes misstates what a unit can do in expansion dialogue. Wrong facts in free text are not detected, only unknown units.

