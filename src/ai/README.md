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
const reply = await advisor.ask(text, digest);          // speak reply, then run reply.commands in order; advisor.amend() if not all could be done
await nemesis.record(summary);                          // after the mission; entry.text = DebriefData.nemesisNote
const outline = await writeExpansion(ai, wish, { onLog });
```

## Modules

| File | Exports | Notes |
|---|---|---|
| `chorus.ts` | `LlmDirector`, `buildDirectorPrompt` | `lastTrace` says what happened on the last call. |
| `advisor.ts` | `Advisor` (`update`, `notify`, `intel`, `ask`, `amend`, `forget`, `noteSpeech`, `reset`, `setUseLlm`), `recommend`, `COUNTERS` | |
| `digest.ts` | `GameDigest`, `gateName`, `placeName`, `resolveNear`, `locate`, `towersAt`, `digestText` | The snapshot the game layer fills. |
| `orders.ts` | `checkCommands`, `plainOrder`, `parseOrder`, `quickOrder`, `describeCommand`, `isQuestion`, `isOrder`, `isLook`, `fits`, `claimsDeed` | |
| `lessons.ts` | `writeLessons`, `askLessons`, `lessonsRequest`, `factsText`, `mergeLessons`, `readLessons`, `withLessons`, `lessonsOf`, `learnedView`, `LESSONS_KEY` | What a member of the player's own crew keeps from her battles: one request for each member on the model of her seat (`SEAT_MODEL`, tag `lessons`), one or two sentences cleaned of stage directions, a list of five for each side (Hearth, chair opposite) in which a lesson that says an older one again takes its place, and from which she may strike up to two that a battle with lost Embers spoke against (`struckFrom`). `personas.ts` gives the list back after her persona (`learnedBy`), as advice and no order. `cleanPlaybook`: what a member keeps at home for the game (read by the server where the crew file switches it on, `GameAiClient.playbooks()`), taken as plain text of at most 4,000 characters (`PLAYBOOK_MAX`, about a thousand tokens on every request of her seat) with no marks of a document and no sentence that speaks to a machine; it follows the lessons in her prompt (`playbookOf`) |
| `council.ts` | `Council` (`decide`), `CouncilTurn`, `CouncilMoment` | The crew plays: three calls in turn, the orders checked with `checkCommands`. Null when nobody who gives orders answered. |
| `heard.ts` | `mendHeard` | The game's own words as a recogniser mishears them ("Century", "Scotch", "the heart"), put right before a spoken order is read. |
| `nemesis.ts` | `NemesisMemory` (`load`, `record`, `recall`, `all`, `clear`), `BattleSummary` | Store key `nemesis`, 30 entries. |
| `voice.ts` | `VoiceDirector` (`speak`, `speakAll`, `prewarm`, `skip`, `clear`, `setVoices`, `speaking`), `VOICE_PRIORITY`; `withBuiltinSpeech`, `builtinSpeech`, `builtinEar`, `voicesChanged` | The second half is the browser's own speech, see below. |
| `atlas.ts` | `writeExpansion`, `templateExpansion`, `ExpansionOutline` | |
| `personas.ts` | `PERSONAS`, `persona`, `personaPrompt`, `speechRules`, `CUE_GUIDE`, `SPEECH_RULES` | The only place where voices are defined. `PERSONAS` is the cast; `persona()` is who holds the seat now: a member of the player's own crew while it plays (`src/core/crew.ts`, [docs/CREW.md](../../docs/CREW.md)). Prompts ask `persona()`. |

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
- Questions, thanks and remarks change nothing on the field (`isQuestion`, `isRemark`). `sell` needs the Warden's own words to
  order it: "take down that Husk", "drop the Sentry" and "never sell the Lance" do not, and neither does a sale that is only thought
  about ("I would sell the Scorch if I were you", "we may have to sell it", `hedgedSale`). The words of an order that was asked back
  about count with the answer ("Sell the Scorch", "Which one?", "The one by the Hearth"); a "no" is not an answer. A sale that was
  not asked for is dropped, and the Warden is told: "I sell nothing unless you say sell", also beside what else is carried out. With
  a new tower of the same kind it was a move, of which neither half is done ("a tower cannot be moved, only sold and built again").
  A sale pays for what is built in the same order, and is withheld when that still cannot be paid. If every command is refused, the
  model's text is replaced: it was written before the check.
- A polite request is an order, not a question: "Can I have another Sentry at the Hearth?", "Could we put a Scorch by the gate?",
  "Can we pause for a moment?", and so is an order with the condition that the game checks anyway ("If we have enough flux, build a
  Rail by the north gate"). "Can we upgrade the Sentry?", "How about a Mortar by the gate?" and "Shall we sell the Scorch?" are
  questions. A question that a model took for an order (it sent a command) is not carried out and not confirmed: its reply stands
  only if it is advice or a question ("A Sentry by the Hearth would help"); otherwise the game offers what the model would do ("Shall
  I build a Sentry near the Hearth, Warden?", for a sale "Shall I sell the Lance, Warden? Say it once more to confirm."), and the
  answer to that is an order. With no command, an answer about what was done before stands ("Already done, Warden. The Sentry is
  upgraded"), and one that says the thing is being done now does not (`claimsNow`: "Nothing new was done, Warden. Give it as an
  order and I will carry it out."). A reply to thanks that came with commands gets "Nothing new was done, Warden.".
- Two readers of the Warden's own words, both without a model. `plainOrder` takes a message only when every part of it is an order
  it knows, with nothing left over: "Build a Sentry by the Hearth", "Could you put two Sentries at the north gate, please?", "Upgrade
  the Scorch by the Hearth and the Sentry", "Sell the Lance, then build a Rail by the north gate", "Two Sentries by the Hearth",
  "Sentry by the Hearth" (a tower and its place), "Build a Sentry and a Scorch by the north gate" (both there), "Quake by the gate and
  a Stasis next to it" or "with a Stasis in front of it" (on the same ground; beside the Quake itself where no ground was named),
  "Upgrade both Sentries at the east gate", "Sell everything by the Hearth" (the towers that the report puts by it, each by its
  number; with a number, as far as the number says: one "by" the gate and one "on the road from" it are both), "Sell that one you
  just built" or "the last one" (the tower with the highest number), "Scrap the oldest one" (the one with the lowest).
  "Upgrade both", "upgrade them" and "upgrade those two" are read by the game straight after an order that built two or three
  towers of one kind and nothing else: they are those towers (`Advisor.justBuilt`). At any other time they are the model's to read,
  held to the number said.
  "Build", "construct" and "buy" always mean a new tower; "put", "place", "make", "add", "drop", "give me" do so only with "a",
  "another" or a number, so "Make the Lance shoot the boss first", "Put the Scorch closer to the gate", "Drop the Sentry" and "Build
  up the Sentry" are not orders to build. A wish ("I want", "we need", "I would like") or a polite request ("can I have") is one only
  with its place: "I want a Scorch at the Hearth" is, "We need another Lance" may be a remark. A place must be a gate, the Hearth or
  a tower. `parseOrder` is `plainOrder` first and then a reading by keywords ("The Scorch is useless, sell it", "Don't wait, build a
  Rail now!", "We need another Lance", "place sentry by the north gate"); it holds to the same rule about new towers, and the tower
  to build is the one after the verb ("Build a Scorch near the Sentry" is a Scorch).
- The keyword reader is obeyed only in a game without a model. Where a model was asked and did not answer (it timed out, wrote no
  JSON, or sent a command without a reply around it), an order that `plainOrder` reads is carried out, a question gets the prepared
  answer, and anything else gets "I did not catch that, Warden. Say it again?".
- The reply never confirms what will not happen, and nothing happens that the Warden did not order (`Advisor.settle`):
  - Where `plainOrder` reads the message, that is the order: it is carried out as it reads, or refused with the reason the check
    gives, whatever the model sent. The model only fills in what the words leave open (`refine`): the place of a tower that was
    ordered without one, which of two gates "the gate" is (if it names one gate and no other, for as many towers as were ordered),
    which of several towers of the kind named (if it names one by its number). It adds nothing: no second tower, no upgrade beside
    a build, no other tower or place than the one named. What it left out of the order is carried out all the same, so an untrue
    "we cannot afford it" does not stand. The reply is the model's where its commands came to the same thing and its words fit them,
    or where they began with a plain yes such as "Done."; otherwise the game says what it does ("Building a Sentry near the Hearth,
    Warden.").
  - A sale of one tower that `plainOrder` reads ("Sell the Lance", "sell this one" with a tower selected, "Sell the Scorch by the
    Hearth") is carried out on the Warden's words. The game asks first, by the tower's name, "Shall I sell the Sentry by the north
    gate, Warden? Say it once more to confirm.", where the model read the words otherwise (it sent a sale for another tower or spoke
    of another tower), where it put the sale to the Warden ("Are you certain?", "Your call"), and where a part of the order cannot
    be done ("We have no Stasis. Shall I sell the Quake, Warden? ..."). A model that asks which tower where the words say which is
    not asked about. Saying it again is enough, and the answer to the question sells that tower and no other. A sale in other words
    ("sell it then") that the reply puts on another tower or at another place than the command is held in the same way.
  - Any other message is left to the model, and its commands are held against the Warden's words (`checkCommands`):
    - Where the words plainly name a kind of order ("put a Sentry ...", "upgrade ...", "pause"), a command of another kind is not
      part of it: "Put a Sentry on the left" answered with an upgrade upgrades nothing. Words that name none ("yes", "go ahead", "the
      same for the others") lean on what was said before, and there the model's reading stands; as the first words of a battle, or
      the first after a rewind, they lean on nothing, and what a model makes of them is not carried out ("There is no order before
      this one to go by, Warden.").
    - Where the words name new towers ("a Scorch", "two Sentries", "... and one at the other gate"), a model builds those and as
      many of them: "ok, a Scorch then" answered with a Sentry, or with two Scorches, builds no Sentry and one Scorch. A tower named
      as standing ("next to the Sentry") is none, and where no new tower is named ("another one there") the kind is the model's to
      know.
    - A model that sends commands while its reply leaves the deed to the Warden ("A Sentry by the gate, one hundred flux. Your
      call.", "Shall I build it?") has nothing carried out: the reply stands as the question it is. A reply that says a thing is
      done and asks about another ("Sentry is up. Shall I upgrade the Lance as well?") is not such a question.
    - A `focus` is for words about looking (`isLook`: show, look, where, camera ...). No other message moves the view or changes
      which tower is selected, whatever it is: "Tell the Lance to go for the big ones" with a look at the Lance does neither.
    - A place the Warden names is where the tower goes: the model's other place gives way to it. A place that is not on the map
      ("on the left", "between the gates", "at the front", "the southern gate" where there is none) builds nothing: "I do not know
      that place", or "I need to know which gate" for "the gate" with two of them and for "the north gate" with one to the northwest
      and one to the northeast. Words after "on", "at" and "by" that are no place ("at once") are none, and a place from the talk
      before ("the other gate", "the same spot") is the model's to know. A tower that is said to stand somewhere ("that one there by
      the Hearth") stands there, or the model's choice is not taken.
    - "Swap", "replace" and "move" have no command, and a sale and a new tower in their place are not what was said: neither is
      done ("a tower cannot be swapped, only sold and built again"), unless the words also say sell.
    - "Both" and "the two" are two towers: a command that comes to another number is not carried out ("I need to know which two
      of the 4 Sentries"). `"which":"all"` with a kind is that kind, and without one it needs the word: "upgrade them" is not
      "upgrade everything" ("I need to know which towers").
    - An upgrade or a sale is for a tower of a kind the words name, if they name one, and not for one they rule out: "not this
      one, the Scorch" with the Sentry selected does not upgrade the Sentry ("I need to know which tower").
    - Where the words point ("Upgrade this one before the wave is here") and the model's upgrade is for another tower, the
      pointing decides; with nothing selected, no tower is taken ("no tower is selected"). "Not this one" does not point at the
      selected tower. "It" and "that one" may be the tower just spoken of, which only the model knows: they are never read as the
      selected tower while a model answers.
  - The model's words stand beside the commands only if they fit them (`fits`): they speak of no building, upgrade, sale, pause,
    wave or setting that is not among the commands, of nothing as cancelled or moved, of no other tower than the one built, upgraded
    or sold, of no other place than where that is done ("on the left" for a tower by the Hearth, "the Scorch by the Hearth" for the
    one by the gate; a tower ordered without a place has none that a reply could know), of no other number ("All six upgraded"
    beside four, "Sentries going up" beside one) and of no other speed ("set to triple" at four times), and they do not promise
    for later what is done at once ("I will call the next wave once this one is cleared"). Each command is held against the sentences that speak of it. Otherwise the game says what it does. A question the
    model asks beside a command stands ("Sentry is up. Which Scorch are we upgrading?").
  - With no command at all, a reply that says a thing is done (`claimsDeed`: built, upgraded, sold, set, paused, fired, shown) does
    not stand, whatever the message was: "Nothing was done, Warden. I can build, ...", or the reason the keyword reader knows ("no
    tower is selected"); that reader is not obeyed here. For a bare "yes" it is "Nothing new was done, Warden.", since what the
    reply speaks of may have been done before. A model that sent nothing but a look for words that are not about looking has taken
    them for an order it has no command for: there "I have it focused on the heaviest threat" does not stand either (`claimsAim`).
    What the model declined in its own words stands; a claim after a decline does not ("There is no Stasis to sell. Sentry is
    upgraded and ready"), though after a decline only what is said to be done to the field counts, not what is explained ("I can
    focus the view on it"). The reason that a tower is at its limit stands where the report says the same (`atLimit`: "Already
    done, Warden. The Lance is fully upgraded" with the Lance at Mk III). What a reply asks, advises or reports as going on anyway
    is not a claim ("Where do you want it placed, Warden?", "I recommend placing a Scorch", "It is still being built").
- An order that could mean two towers chooses none with a model: "Upgrade the Scorch" with two of them and no place named, also
  when the model sends a command for each, and "Put a Javelin beside the Scorch" with Scorches at two places. The model's question
  stands, or the game asks ("Which Scorch shall I upgrade, Warden? The one by the Hearth, or the one by the gate?"). The rest of the
  order is carried out. "Upgrade a Scorch" and "sell one of the Sentries" leave the choice to the game, and it is one tower: a part
  ("one of", "two of", "either of") is never read as all of them. "Upgrade them" says several: a command for the kind upgrades all
  of them (`namesSeveral`). A sale is not widened by "them". Without a model the weakest is sold and the best is
  upgraded. The model's question also stands where the check itself would have to ask ("no tower is selected", "I will not sell
  everything at once", "I do not know that place", "I need to know which gate").
- A command's tower is the one named: an `id` that belongs to no tower of the kind given in `tower` is ignored, and the kind decides
  (with several of the kind the reason names them: "I need to know which Scorch, the one by the Hearth or the one by the gate").
  An `id` that is no tower's, with no kind beside it, is refused with "I need to know which tower".
  `"which":"kind"` with the `id` of one tower of that kind is that tower, unless the Warden named several ("the Scorches").
  The game's own readers pass the place of a tower on as `at` ("the Scorch by the Hearth"): it is the one tower the report puts
  there (`towersAt`), or with `several` all of them, or the command is refused ("there is one Scorch by the north gate, not two").
- A build whose `near` is not on the map is refused when the Warden named a place ("I do not know that place"): nothing is built
  somewhere else. A place only the model thought of is dropped. A `near` that names the kind of a tower built earlier in the same
  order is that tower ("a Rail by the gate with a Stasis beside it"); the game layer places it beside the new one.
- A speed is 1, 2 or 4: any other is refused ("the game runs at normal, double or four times speed"), not rounded, and so is
  the nearest speed for "half speed" or "triple speed". The orbital lance is refused while no enemy is in sight, before the reply
  is written.
- "Show me the Hearth", "Show me the northwest gate", "Show me the Javelin", "Show me the biggest threat" never reach the model
  (`quickOrder`), like "pause" and "send the next wave". A gate the reflex cannot name on this map ("the other gate") goes to the
  model, which has the conversation. In a model's `focus` command `"what":"gate"` means `entrance`, and so does `"what":"threat"`
  with a gate for its `id` where the Warden spoke of a gate or no enemy is on the field ("show me the leak"), and `"what":"tower"`
  with a gate for its `id`. What cannot be shown
  is refused with the reason ("we have no Javelin").
- The last three exchanges go along with each message to the model as they were answered: who spoke, the words, and the commands
  that went to the game, also for orders that never reached the model and for prepared answers. Call `amend(reply, text, commands)`
  when the game could not carry out all of a reply, with what was said and done in its place, and `forget()` after a rewind.
  An answer that arrives after `reset()` or `forget()` is not remembered.
- At most four commands are carried out for one message. When a reply holds more ("Sell everything" as six sales), the first four are
  carried out and the reply is the game's own: what is done, and "The rest will have to wait: I can take 4 orders at a time."
  "Upgrade everything" sent once for each tower is one command.
- A tower that is being built or upgraded has `busy` in the digest. The report says so instead of a price or "fully upgraded", and an
  upgrade of it is refused. A reason about one tower names it: "the Sentry by the Hearth is still being upgraded".
- Commands are legal when returned but the game should still check: flux can change before they run, and
  `upgrade` with `kind` or `all` only guarantees the cheapest one is affordable.
- A build command has at most one of `near` and `cell`. `resolveNear(near, digest)` gives a cell to search around;
  with neither, choose a spot yourself. `describeCommand` names a place as `locate` knows it ("near the northwest gate", "near the
  Scorch"), or not at all.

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

