# Voices

Every scripted line is generated ahead of time ("baked") into the game server's cache, so the game plays it at once.
Lines a model writes during play are generated live.

## Baking

This is a tool for whoever runs a voice server; a player does not need it.

```bash
npm run dev:server                  # the tool talks to a running game server
npm run voices                      # bake what is missing; a finished script is all hits and takes seconds
npm run voices check                # also transcribe and measure every clip, and list the worst
npm run voices -- --retake 6        # also try up to 6 other readings of each imperfect line
npm run voices dry                  # list the script and what is missing, touch nothing
npm run voices rook                 # only a speaker, a mission (c2m1), or one of barks, taunts, advisor
npm run voices -- --audition --voices a,b   # let the voices a and b read the same lines, after the current voice
npm run voices vesta -- --audition --voices a,b   # the same for one character
```

In PowerShell type `npm.cmd` in place of `npm` for the lines with ` -- `. The name of a speaker and an option without a value
(`check`, `dry`, `audition`, `paid`, `recheck`) need nothing: they are plain words, which every shell and npm pass on, and with
dashes they are still read. In the Command Prompt type a line only up to its `#` (README, "For developers").

More options: `--server URL`, `--jobs N` (default 2; the server passes on one request at a time to a local voice server anyway), `--worst N`,
`--recheck`. Run it again after editing dialogue: only new or changed lines are generated. A full bake takes about 65 minutes.

The set is what the game asks for: briefings, debriefs and beats of all 13 missions, authored and stock Cantor taunts (sent
without a cue, as the game does), all barks, and the Advisor's fixed replies. Codex, tips and menu text are never spoken.
Not baked, because they hold names and numbers known only in play: intel read-outs, order confirmations, `weakLane` and
`towerIdle` remarks, ATLAS map narration, expansions.

**The clips are in `data/cache/tts` and stay there.** `data/` is git-ignored. A voice may belong to somebody:
do not commit or publish the audio unless you have the right to. The cache budget is 4 GB (`tts.maxCacheMb`); the baked script needs about 0.6 GB.

## Fixing a line

The expressive engine is deterministic: the same input always gives the same clip, so a bad line stays bad until its input
changes. `config/voice-takes.json` maps `speaker|cue|text` to the input that is sent instead. `--retake` fills it with near cues
(`quiet` → `soft`) and small changes of punctuation, and keeps one only if it scores better. You can edit it by hand, for example to
respell a word. The text on screen never changes. The server reads the file at startup, so restart it afterwards.

Editing a line in `src/content` orphans its entry there; the leftover is harmless.

## One full bake, measured (23 December 2026)

With a local voice server that takes delivery cues. The audio is not part of the repository; the numbers show what to expect.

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

What to look for when you choose voices on the AI services screen ([AI_SERVICES.md](AI_SERVICES.md)) or for a server of your own (`config/ai.local.json`,
which git ignores):

| Character | Role | Kind of voice | A line to try it with |
|---|---|---|---|
| **VESTA** | tactical advisor | A woman's voice, calm and warm, exact, never hurried. The player hears her most, so she must not tire the ear | "Good morning, Warden. The lights are on. That is what a VESTA says when a Hearth has someone in it again." |
| **ROOK** | engineer | Dry, tired, deadpan. The jokes work only if the voice does not know that they are jokes | "One road in, one road out. If that turns out to be complicated, I can paint arrows." |
| **ATLAS** | surveyor | Curious and light, a little quicker than the others, always slightly somewhere else | "The Skitters arrived at the third verse, exactly on the beat. I have been charting them for a year." |
| **The Cantor** | voice of the Chorus | Soft, patient and courteous, without menace. The game layers it into many voices, so the source should be clean and dry | "Good evening, Warden. We heard your fire from very far away. May we come in?" |
| system | announcements | Plain. It has no scripted lines. In a battle it says one thing: after an order that the Warden gave by voice, once the character has answered, that the order was carried out | "Order carried out: Sentry placed by the Hearth for 100 flux." |

British accents suit the writing. All four should be easy to tell apart with the eyes closed.

What the comparison of candidates for the baked script showed (eight lines each, checked by speech recognition): with delivery cues ("dry", "warm") nearly every voice
was understood without an error, and spoke 2.2 to 3.4 words a second. The same voices without cues hurried (3.4 to 4.1 words a second) and lost up to 4.5% of the words. Listen
for the ends of lines: some voices cut the last sound off.

## Lines that are not baked

- **Briefing and debrief.** The text is held for the voice under "Incoming transmission" for up to 8 s (3 s after a miss). Then the voice is
  called off *before* the text types, so it never joins half-way, and the next line is voiced again.
- **Warm-up.** Opening a briefing requests its lines and the first eight of the mission. Entering a mission requests the rest of the script,
  the emergency barks and both debriefs. These are background requests: the server puts lines somebody waits for in front.
- **Model-written replies** are fetched and played sentence by sentence. From text to first sound, measured in Chrome over four replies:
  2.5 s on average (1.8 to 3.2), against 4.9 s (4.2 to 6.2) for the whole line at once. If a sentence takes longer to make than the one
  before it takes to say, there is a pause; the longest was 1.5 s.
