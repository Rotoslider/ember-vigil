# src/audio: synthesized audio engine

Everything is generated with code (no samples). `createAudio()` returns the `AudioApi` from `src/core/engine.ts`
plus a few extras (`AudioApiEx`).

```ts
const audio = createAudio();
button.onclick = () => audio.resume();            // user gesture (any click/key also unlocks it)
audio.setVolumes(settings.volumes);
audio.setListener(camPos, camForward, camUp);     // every frame is fine
audio.sfx('rail_fire', { pos });                  // one-shots; ids in SFX_IDS
const h = audio.loop('lance_loop', { pos });      // ids in SFX_LOOP_IDS; h.setPosition/setGain/setPitch/stop(fade)
audio.cue('rail_charge', { until: t.cooldown, pos }); // a one-shot that is over in `until` GAME seconds; .stop() if the shot is off
audio.music.setBiome('glacier'); audio.music.setState('combat'); audio.music.setIntensity(0.6);
audio.music.setThreat(0.5);                       // extra: Chorus motif creeps in as cores are threatened
audio.voice.play(wavBytes, 'cantor', { interrupt: true }).done.then(...); // plus joined / more for the pieces of one transmission (no radio blips between)
audio.setGameSpeed(0, true);                      // stood still by a module, not paused: effects wind down, the music stays open
audio.setGameSpeed(0);                            // 0 = pause (low-pass + duck), 1/2/4
```

Things to know:
- `sfx()` on a loop id, `loop()` on a one-shot id and unknown ids warn once and do nothing.
- `sfx()` is silently dropped until the context runs. Loops, music state and voice lines wait for `resume()`.
- Use `cue()` for whatever announces a moment (charge, whistle, lock-on). A sound longer than the wait joins part-way, and it follows
  pause and speed changes. `sfx()` with a fixed lead runs past the event at 2× and 4×.
- `stopAllSfx()` leaves interface clicks alone.
- UI-category ids (including `build_place`, `sell`, `orbital_strike`) are never panned, ducked or pause-filtered.
- `music.setState('victory' | 'defeat')` already plays a composed stinger. Use `victory_sting` / `defeat_sting` only when
  music is not driving that moment, or both will sound.
- `music.setState('victory' | 'defeat')` also fades out tower and creature loops (the sim is frozen behind the debrief). They may
  sound again when a battle state is set or after `stopAllSfx()`.
- One loop per enemy is fine: loops are virtualised (24 real voices, per-id caps, loudest and most important win).
- The listener is the point on the ground the camera looks at, not the camera itself; zooming out widens and lowers the field.
- `await audio.whenReady()` waits for the whole bank. It renders in a Worker, takes seconds, and UI sounds come first.
- The output buffer is asked for at about 43 ms (`OUTPUT_BUFFER_S`, output.ts), four times the browser's smallest: sound that is not
  mixed when the device wants it is silence for the whole output, and the audio thread of a Chromium browser on Linux often has no
  more priority than any other program. `audio.outputGaps()` gives the browser's own count of what was lost that way since the page
  was loaded (`AudioContext.playbackStats`; null where the browser has none), and `debug()` holds it with the buffer's size. The app
  tells the player once in a battle when a quarter of a second or more was lost in one stretch (`soundNotice`, app/performance.ts).

| File | Role |
| --- | --- |
| `dsp.ts` | `Synth`: oscillators, noise, envelopes, filters, FM, saturation, loop crossfades (pure JS) |
| `sfx/*.ts`, `sfx/ids.ts` | One `def(id, category, options, recipe)` per sound; music drum kit in `sfx/drums.ts` |
| `bank.ts`, `bank.worker.ts` | Renders all variations off-thread, loudness-normalised to each def's `level`; also prepares voice lines (`prepareVoice`) |
| `player.ts` | Positional model, 64-voice budget, priority stealing, repeat guards, loop virtualisation |
| `output.ts` | The size of the output buffer, and the browser's count of sound that was lost because the output was not fed in time |
| `mixer.ts`, `impulses.ts` | Buses, generated reverbs, voice ducking with a speech-band dip, cue dips, pause filter, compressor, limiter, soft clip, ceiling |
| `music/data.ts` | The score as data: progressions, themes, grooves, bass lines, arps, state arrangements, stingers |
| `music/engine.ts`, `music/band.ts` | 16th-note sequencer and the synth voices |
| `voicefx.ts`, `voicedsp.ts` | Voice queue, level analyser, per-speaker chains, Cantor layering |
| `analysis.ts`, `offline.ts` | Metrics (BS.1770 loudness, true peak, spectrum) and OfflineAudioContext harnesses for mixer, music, voice and a 300-enemy stress test |
| `report.ts` | Replays logged battles through the real graph and measures them (used by `tools/audio-report.mjs`) |

Balance: `node tools/audio-report.mjs` measures every sound, real battles, music, ducking and the running game, and writes
`docs/AUDIO_REPORT.md` with targets and before/after numbers. `--only sfx,battle` runs parts of it. Run it after changing levels.

Where to turn things: `level` in a sound's `def()` for one sound; the bus factors in `setVolumes()` (`mixer.ts`) for effects
against music against voice; `LOUDNESS_DB` for the whole game; `dip` in a def for how far everything else steps back under it.

Verify: `npx vitest run src/audio` measures every sound; `/dev/audio.html` auditions everything.
In that page's console, `__dev.audio` has `measureAll()`, `stressOffline()`, `renderMusicOffline({seconds, script})`,
`renderVoiceOffline(wav, speaker)` and `masterCalibration()`. The TTS bridge sends no CORS headers, so the page goes
through the game server (`/api/tts`) and falls back to a synthetic babble signal when that is not running.

Add a sound: add the id to `sfx/ids.ts` (and `SFX_LOOP_IDS` if it loops), then a `def()` in the matching recipe file.

Not stubbed: nothing. Not checked: how it sounds to a person; levels and tone are tuned from measurements only.
