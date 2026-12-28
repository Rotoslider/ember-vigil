# src/game/comms: the AI characters in a running mission

Two mission modules (contracts in `src/game/types.ts`). Pass both to the session, director first:

```ts
import { createCommsModule, createDirectorModule } from '../comms';
createMissionSession(services, launch, { modules: [createDirectorModule, createCommsModule] });
```

Either works alone. Everything works without the game server: plans, barks, orders and subtitles all have fallbacks.

| File | Role |
|---|---|
| `director.ts` | Director module: publishes intel, taunts, `rt.chorusLog`, nemesis memory (`rt.nemesisNote`) |
| `planner.ts` | `WavePlanner`: which director, when to ask, when to stop waiting |
| `comms.ts` | Comms module: dialogue beats, alerts, live commentary, questions and orders |
| `council.ts` | Council module: the crew plays and the Warden watches (`launch.crewPlays`, `?crew=play`): pause, decide, run |
| `beats.ts` | `BeatRunner`: `MissionDef.dialogue` against sim events (pure) |
| `orders.ts`, `sites.ts` | `executeCommands()`: advisor commands against the sim; `chooseSite()`: where a tower goes |
| `talk.ts` | `PushToTalk`: microphone, recorder, transcription |
| `notes.ts` | Notes module: what each member of a crew of the player's own is told of the battle afterwards |
| `lessons.ts` | Lessons module, the first of a battle: reads what the crew has written down (`crewLessons2`) and hands it to the seats (`setLearned`), counts in which wave Embers left and what sat in the bank, and after the battle has each member write a lesson or two (`src/ai/lessons.ts`); the debrief does not wait, and nothing is written without a model. It also asks for the members' own playbooks from home (`ai.playbooks()`, six seconds at most) and holds them for this battle only (`setPlaybooks`) |
| `digest.ts` | `GameDigest` from the sim: only what the player can see |
| `hub.ts` | Shared by both modules: the only `VoiceDirector` of the mission, the `Advisor`, the current intel |
| `dev/live.html` | The real session on the real services, with every AI call timed |

## Behaviour

**Planning.** At mission start and on every `waveStart` the next wave is planned. A deterministic plan goes into the sim at
once; the LLM's plan replaces it when it arrives. The wait ends after 16 s, or 1.5 real seconds before the wave, or when the
wave is called early. A plan for a wave that has started is discarded. After a rewind the same plan is used again.

| `directorMode` | With LLM (`settings.aiDirector`) | Without |
|---|---|---|
| `script` | as written | as written |
| `adaptive` | LLM re-spends a share of the authored wave | `AdaptiveDirector` does |
| `unbound` | LLM writes the wave, sees only authored bosses | as `adaptive` |

The rules are not here but in `src/director/contract.ts` (`missionContext`, `baselinePlan`, `validateAdaptation`). `tools/balance`
drives this same `WavePlanner`; `tools/balance/balance.test.ts` checks that both play the same waves. A late or useless LLM plan
means the baseline.

**Intel.** Accuracy is 1 / 0.85 / 0.7 / 0.55 by difficulty, plus 0.07 to 0.13 for each of up to three working Beacons, plus 0.05 for
Signal Discipline. While the Chorus is thinking, the HUD says so and shows no preview. Fog of War shows nothing. VESTA reads the
line out 7 s after a wave ends if nobody else is talking and there is time.

**The Cantor** is silent in `mode: 'campaign'` while `mission.index < CANTOR_SPEAKS_FROM_INDEX`: taunts are removed from the
plans, so no other system can show them either. A taunt is skipped when the script gives the Cantor a line for that wave.

**The announcer.** An order that the Warden gave by voice is confirmed by voice: after the character's reply the `system` speaker
("Announcements" on the cast list) says what the log says, "Order carried out: ...", or its count where that is longer than one short
line ("Three orders carried out. One not done.", `announcement()` in `orders.ts`). It stands in the queue behind the reply and above
chatter and taunts, below an alert, which cuts it (`ANNOUNCE_PRIORITY`). Not for a typed order, whose line the Warden is looking at,
and not for the council's orders. Without voices it is only read.

**Who talks first.** Answers to the Warden, story lines, alerts, the announcer, taunts, chatter, intel. Alerts cut chatter but never drop a story
line. An answer's text appears at once and its voice follows. After a scripted beat the Advisor does not comment on the same event for 15 s.

**Beats.** Each plays once per attempt, also across rewinds, unless `once: false`; without `once`, `coreLost`, `towerBuilt` and
`bossSpawn` repeat. `coreLost` with the exact `remaining` wins over the general one. `firstSeen` means visible to the player, so
cloaked and fogged units wait. A burrowed one counts from its dive: its furrow is on screen, and that is when the warning helps.

**Orders** are checked again against the live sim. The log says what really happened ("Order carried out: ..."); if nothing could be
done, the character's reply is replaced by the reason. If a part of it could not be done, the reply is replaced by the game's own
words for what was done and the reason for the rest ("Upgrading the Rail, Warden. The rest was not done: there is nothing in sight
to strike."). In both cases the Advisor is told what was said and done instead (`advisor.amend`), so that the model is never shown
its own words as if they had come true. A command of the kind
"sell the Sentry" sells the weakest one and "upgrade the Sentry" upgrades the best one we can pay for; "the Sentries" or "all" means
all, and so does "them" for an upgrade. "One of the Sentries" is one.
A tower that was ordered at a place is built on that ground or not at all: on a cell the report puts at that gate or at the Hearth
("by", "on the road from", "northeast of"), or within six cells of the tower that was named. That tower may be one that the same
order has just built ("a Quake by the gate and a Stasis next to it"); if it was not built, the second is not put somewhere else. The best covered cell elsewhere is not
taken in its place: "no Quake: there is no good ground for it by the northeast gate". With a language model the Advisor sends no such command where there are several and the Warden named one: it asks which, and
carries out the rest of the order.
"This one" is the tower selected when the Warden spoke, not when the answer arrives. Whatever was asked before a rewind is dropped,
and the Advisor forgets the exchanges of the timeline that was undone (`advisor.forget`).
A camera order names the gate as the Warden knows it ("Camera on the northwest gate").
Orbital Lance is not fired at an empty field.

**Ending.** `onEnd` waits up to 8.5 s for the last words and then stops the voice, so the debrief can use its own.
The nemesis entry is written to the store here; refresh `ui.nemesis` afterwards if a menu shows it.

**The crew plays.** With `launch.crewPlays` (never in the campaign) the council module decides before every wave and at an alarm
in one (the first core taken in it, a boss, the last core; 20 mission seconds apart at least). Between waves nothing is frozen: at
`waveClear` the countdown to the next wave is held (`sim.holdNextWave`: no countdown, no interest, the world runs on), the wave's end
is given `SETTLE_S` mission seconds to play out (the last beam, the death, the reward text at the Hearth), and only then is the
council asked; a `nextWave` among its orders is carried out when the lines have been spoken, and the hold ends with them. At an alarm
the battle itself stands still (`rt.hold`); the session tells the audio that this is a stand-still and not the player's pause
(`setGameSpeed(0, true)`), so the effects wind down and the music stays open instead of going under the pause filter. It asks `Council.decide()` (src/ai/council.ts: surveyor, engineer, lead; at an alarm the
lead alone) and carries out the orders with `executeCommands()`. Every line is heard, in turn: each goes into the log and the voice queue as soon as it is known, whole (one take),
with 30 s to wait for its speech when its turn comes and no time after which it is dropped, so the next one is fetched while this one is
spoken. The wave (or, at an alarm, the battle) goes on when the last has been spoken, or after 25 s a line (90 s at most) if the
voices hang. Above 2x only the lead is voiced, and it waits 8 s for her at most. No usable answer: `rt.autoplay('competent')` until the next decision, a line in
the log, and a count at the end (`CouncilTally`). A rewind drops what was being decided and decides again. The watcher's `selectBuild`,
`aimAbility`, `upgradeSelected`, `sellSelected` and `callNextWave` are replaced by a notice; the council keeps the original
`callNextWave`. The council may build, upgrade, fire abilities and call a wave, and between waves sell: two towers at most, by id, and only beside a
build or an upgrade of the same orders (`MAX_SALES`, src/ai/council.ts); never at an alarm. A tower that finds no ground where it
was ordered goes on the best ground there is (`carryOut`).

**Lines written a moment ago** (the model's comments, answers, council lines) have no speech yet. One of up to 170 letters is fetched
whole, as the Test button and the recorded lines are: sentence by sentence it is two or three takes with a seam, and twice the requests
at a voice server that makes one line at a time. A longer one is still cut up, so that its first sentence is heard sooner. How long a
line waits for its speech once it is its turn is its own (`SpeakOptions.ttsWaitMs`): 9 s for a comment, 16 s for an answer, 12 s for a
taunt, 30 s for the council; after that it goes out as text.

**Hearing.** The first word of an order is its verb, and a recording that starts late loses it ("place a Scorch" with 150 ms missing
is heard as "a scorch"). `PushToTalk` opens the microphone at the first press and keeps it open until the battle ends or five minutes
pass without a press, starts the recorder before the recogniser has said that it is there (once it has been there before), and stops
it a quarter of a second after the key comes up. A recogniser that was never told the game's words writes "Century" for a Sentry and
"Scotch" for a Scorch: what was heard is mended for those few sound-alikes before it is read (`mendHeard()` in `src/ai/heard.ts`);
what the Warden typed is not touched.

**Notes.** `notes.ts`: after a battle in which a crew of the player's own spoke or played, a note for each member (the seat she held, how
it went, what stood, what got away, three things she said) is added to the store under `crewNotes` (30 battles), and handed to the
game server, which passes it on only where the crew file says so. A battle that the Warden ends while it is fought leaves a note as
well, once its first wave is over (`MissionModule.onAbandon`, called by the session's `quit()`): it says so, and how far it had got.

## Tests

`npx vitest run src/game/comms` (real sim, fake AI, fake timers).

## Measured

2026-12-23, a local language model with 35 billion parameters, `dev/live.html` in Chrome, on a machine busy with other jobs.
Three runs (four waves and most of the fifth at 1x with the bot building, two waves at 4x, and a short question-and-order run).

| Call | Trials | Result |
|---|---|---|
| Wave plan | 8 | all by the LLM; 2.3 / 5.3 / 10.5 s (min / median / max), inside the 16 s limit |
| Advisor (comms, intel, answers) | 19 | median 1.5 s, max 3.6 s; 2 more returned nothing after 0.8 and 0.9 s (probably overtaken by something more urgent) |
| Typed message to answer on screen | 6 | 1.4 to 3.8 s; reflex orders ("send the next wave") 0.2 s |
| Spoken order, key released to tower placed | 1 | 2.4 s, of which speech recognition 0.8 s (synthetic voice through a real MediaRecorder) |
| Speech, not cached | 49 | 1.1 s at best, median 5.1 s, p90 15.4 s: calls queue on the single-stream TTS, and the test asked six questions in a row |
| Speech, cached by the server | about 30 | under 0.1 s |
| Nemesis memory | 1 | 1.4 s |

Known limits: a wave is planned when the previous one starts, so the Chorus does not see towers built after that. A taunt written
for an empty platform is replaced if there are towers by then; other taunts can still be slightly out of date. A real microphone was not tested.
