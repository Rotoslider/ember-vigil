# Voices

Every scripted line is generated ahead of time ("baked") into the game server's cache, so the game plays it at once.
Lines a model writes during play are generated live.

## Baking

```bash
npm run dev:server                  # the tool talks to a running game server
npm run voices                      # bake what is missing; a finished script is all hits and takes seconds
npm run voices -- --check           # also transcribe and measure every clip, and list the worst
npm run voices -- --retake 6        # also try up to 6 other readings of each imperfect line
npm run voices -- --dry             # list the script and what is missing, touch nothing
npm run voices -- --only rook       # a speaker, a mission (c2m1), or barks | taunts | advisor
npm run voices -- --audition        # the casting comparison below
```

More options: `--server URL`, `--jobs N` (default 2; the server sends the bridge one request at a time anyway), `--worst N`,
`--recheck`. Run it again after editing dialogue: only new or changed lines are generated. A full bake takes about 65 minutes.

The set is what the game asks for: briefings, debriefs and beats of all 13 missions, authored and stock Cantor taunts (sent
without a cue, as the game does), all barks, and the Advisor's fixed replies. Codex, tips and menu text are never spoken.
Not baked, because they hold names and numbers known only in play: intel read-outs, order confirmations, `weakLane` and
`towerIdle` remarks, ATLAS map narration, expansions.

**The clips are in `data/cache/tts` and stay there.** `data/` is git-ignored, and some bridge voices are cloned from real people:
never commit or publish the audio. The cache budget is 4 GB (`tts.maxCacheMb`); the baked script needs about 0.6 GB.

## Fixing a line

The expressive engine is deterministic: the same input always gives the same clip, so a bad line stays bad until its input
changes. `config/voice-takes.json` maps `speaker|cue|text` to the input that is sent instead. `--retake` fills it with near cues
(`quiet` → `soft`) and small changes of punctuation, and keeps one only if it scores better. You can edit it by hand, for example to
respell a word. The text on screen never changes. The server reads the file at startup, so restart it afterwards.

Editing a line in `src/content` orphans its entry there; the leftover is harmless.

## State of the script (23 December 2026)

1229 lines, 98.9 minutes of audio, no failures, none in the fallback engine.

| Speaker | Lines | Word error rate, first bake | Flagged | Word error rate now | Flagged | Words/s |
|---|---|---|---|---|---|---|
| VESTA | 453 | 0.31% | 8 | 0.05% | 0 | 2.96 |
| ROOK | 367 | 0.05% | 3 | 0.00% | 0 | 2.67 |
| ATLAS | 127 | 0.58% | 6 | 0.00% | 0 | 3.33 |
| Cantor | 282 | 0.13% | 2 | 0.03% | 0 | 3.29 |

19 lines were flagged after the first bake: 4 ended in the middle of the last sound, 4 were very loud and 3 very quiet, and the rest
dropped or blurred a word, dragged or rushed. 35 lines have another input now.

**Read these numbers with care.** They come from speech recognition, not from ears:

- The transcriber turns some short lines into Welsh, drops a sentence of some long ones and hears "Hearth Nine" as "half nine". A line
  that does not match is therefore heard again after a known sentence, and the better result counts. Taken at face value, the first
  pass gave VESTA 2.1%, ATLAS 1.0%, ROOK 0.7% and the Cantor 0.2%.
- Words that sound alike in the cast's British accents count as equal (cores/cause, Cantor/canter, chord/cord, sentry/century).
- The new readings were chosen by the same judge that scores them, so "now" flatters them.
- Control test on 24 lines: no intact clip was flagged. All 24 clips cut at 75% and all 24 cut at 90% were caught, but only 14 of 24 with
  half a second blanked out and 11 of 24 played 1.6 times too fast. A small slur can get through. Tone was not judged at all.

"Hearth", "Chorus", "Cantor", "Vesta" and "Ember" need no respelling. Spellings such as "Harth" changed nothing for the better, and
"Hearrth" turned the vowel into "earth".

### Worst lines that remain

| Line | Heard | Why |
|---|---|---|
| VESTA, `notEnoughFlux`: "The bank says no. I asked nicely." | "I ask nicely" | The d is swallowed before the n in every reading, as in ordinary speech. |
| VESTA, `enemySeen.husk`: "A Husk is mostly wall." | "mostly wool" | Accent; no reading helped. Rewording would. |
| Cantor, `missionStart`: "Please carry on with what you were doing." | "you are doing" | "you were" runs together. |

## Loudness

Raw clips differ a lot (VESTA from -29 to -13 dBFS). The game already levels every line in `src/audio/voicedsp.ts`
(`trimAndNormalize`), which also trims silence. Run over the baked clips, it brings each speaker to -21 dBFS (the Cantor, who is layered
afterwards, to -23) with a standard deviation of 0.1 to 0.3 dB. So the cache keeps the raw clips and the server does not touch them.

## Casting

The cast for the owner's voice bridge is in his git-ignored `config/ai.local.json`; players choose their own on the AI services screen (`docs/AI_SERVICES.md`). Each candidate read the line below plus seven lines from that character's script. The clips are
`data/voices/audition/<character>-<voice>-<engine>-<1..8>.wav`; number 1 is the line shown.

| Character | Voice | Engine | Word errors | Words/s | Raw level | Notes |
|---|---|---|---|---|---|---|
| **VESTA** | **sophie** (cast) | expressive | 0.0% | 2.63 | -21.9 | clean |
| | summer | expressive | 0.0% | 2.54 | -31.0 | very quiet source |
| | Eve | expressive | 0.0% | 2.59 | -18.5 | clean, the strongest alternative |
| | sophie | plain | 4.5% | 3.73 | -25.7 | one line badly misheard, hurried |
| **ROOK** | **SarcasticAndNihilistic** (cast) | expressive | 0.0% | 2.75 | -21.5 | clean |
| | Useful | expressive | 0.0% | 3.23 | -23.0 | clean, but it is ATLAS's voice |
| | edyta | expressive | 0.0% | 2.67 | -25.2 | one clip cut off at the end |
| | SarcasticAndNihilistic | plain | 1.6% | 3.36 | -25.2 | |
| **ATLAS** | **Useful** (cast) | expressive | 0.0% | 3.28 | -23.3 | clean |
| | summer | expressive | 0.4% | 2.75 | -33.1 | very quiet source |
| | outdoor_sophie1 | expressive | 0.7% | 2.19 | -18.1 | slow, one clip cut off at the end |
| | Useful | plain | 4.1% | 4.13 | -25.4 | hurried |
| **Cantor** | **Romantic** (cast) | expressive | 0.0% | 3.35 | -25.0 | clean |
| | Eve | expressive | 0.0% | 3.21 | -18.5 | clean |
| | SarcasticAndNihilistic | expressive | 0.0% | 3.14 | -21.1 | clean, but it is ROOK's voice |
| | Romantic | plain | 2.3% | 4.05 | -25.9 |  |

No candidate is cleaner than the current voice, so the cast is unchanged. The lines: VESTA "Good morning, Warden. The lights are on. That is
what a VESTA says when a Hearth has someone in it again." ROOK "One road in, one road out. If that turns out to be complicated, I can
paint arrows." ATLAS "The Skitters arrived at the third verse, exactly on the beat. I have been charting them for a year." Cantor "Good
evening, Warden. We heard your fire from very far away. May we come in?"

`system` (summer, plain) has no scripted lines. Voices that carry a real person's full name were left out on purpose.

## Lines that are not baked

- **Briefing and debrief.** The text is held for the voice under "Incoming transmission" for up to 8 s (3 s after a miss). Then the voice is
  called off *before* the text types, so it never joins half-way, and the next line is voiced again.
- **Warm-up.** Opening a briefing requests its lines and the first eight of the mission. Entering a mission requests the rest of the script,
  the emergency barks and both debriefs. These are background requests: the server puts lines somebody waits for in front.
- **Model-written replies** are fetched and played sentence by sentence. From text to first sound, measured in Chrome over four replies:
  2.5 s on average (1.8 to 3.2), against 4.9 s (4.2 to 6.2) for the whole line at once. If a sentence takes longer to make than the one
  before it takes to say, there is a pause; the longest was 1.5 s.
