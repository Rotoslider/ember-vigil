# src/ai: the characters

The Cantor plans waves, VESTA and ROOK talk and take orders, the Chorus remembers, ATLAS writes campaigns.
Everything goes through `AiClient` (`client.ts`, documented in `server/README.md`), has a deadline and has a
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
| `voice.ts` | `VoiceDirector` (`speak`, `speakAll`, `prewarm`, `skip`, `clear`, `setVoices`, `speaking`), `VOICE_PRIORITY` | |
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
- Questions never produce spending commands. `sell` needs the Warden's own words to ask for it. If every
  command is refused, the model's text is replaced: it was written before the check.
- Commands are legal when returned but the game should still check: flux can change before they run, and
  `upgrade` with `kind` or `all` only guarantees the cheapest one is affordable.
- A build command has at most one of `near` and `cell`. `resolveNear(near, digest)` gives a cell to search around;
  with neither, choose a spot yourself.

**Voice**
- Call `AudioApi.resume()` from a user gesture first. A line that never ends is dropped after its length plus 4 s.
- A line waits 5 s for its speech, then goes out as a subtitle. `prewarm()` scripted lines during loading (background requests, which the server
  serves after lines somebody waits for);
  barks used in emergencies are worth it too (`BARKS.coreLost`, `lastCore`, `firstCoreTaken`, `bossSpawn`).
- `speak(line, { live: true })` for text a model has just written: it is fetched and played sentence by sentence, so the first is heard
  sooner. Never for scripted lines: those are baked whole (`npm run voices`, docs/VOICES.md) and would miss the cache.
- Only one owner: do not call `audio.voice.play` elsewhere, or lines will cut each other off.

**Expansions**
- The outline has no map and no waves. Per mission: `atlasGenerateMap(ai, { prompt: m.mapWish, biome: m.biome,
  size: m.size, ... })`, then `generateScriptedWaves({ waveCount: m.waveCount, bossWaves: m.bossWaves, pace: m.pace,
  allowedEnemies: m.allowedEnemies, ... })`. The other fields go straight into `MissionDef`.
- Lines that name a tower or enemy the mission does not have are removed.
- Store the outline yourself, for example under `expansion:<id>`.

## Measured

2026-12-23, qwen/qwen4-35b-a3b on LM Studio, thinking off, through the real server code (`tools/ai-probe.ts`).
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

