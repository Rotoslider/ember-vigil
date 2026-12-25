# Audio report

Written by `node tools/audio-report.mjs`; only the part between the `hand` markers is edited by hand. WAVs of everything are in `data/audio-report/`.

<!-- hand -->
## What to listen for first

The sound was tuned by measurement, not in a listening test. The numbers below meet their targets; these are the five places where numbers say least.

1. **Music in a long fight.** It is synthesized, dense and nearly constant in level (its loudness moves by about 1 LU inside a state). It now sits a few LU under the effects, but ten minutes of it may tire you. Try the Music slider first; `level` per state is in `src/audio/music/data.ts`.
2. **Creature voices** (`boss_roar`, `death_small`, `death_medium`, `spawn`). They are saws through formant filters. They may read as "synth" instead of "animal". Loudness cannot show that.
3. **The klaxon** (`alarm_core`) and **core lost**. The klaxon was buried before; it is now much louder. Both cut through everything. Check that the klaxon is not maddening when a carrier walks for 20 s.
4. **Mortar, quake and explosions on your speakers.** About half or more of their power is below 120 Hz. On a subwoofer they could boom, on a laptop they lean on the mid layer alone.
5. **Arc zaps and energy hits** (`arc_zap`, `hit_energy`). The most frequent sounds in a late battle after the sentry. They are noisy by nature; listen for hiss or fizz building up at 4x speed.

## What the measurements found and what changed

"First run" and "before" are the original sound code measured with the final version of this tool on the same battle logs (first three lines of the running-game checks: the first live run).

- The music was 4 LU louder than the effects in a heavy battle and hid them. Effects are up, music is down, and the music has less bass and more top.
- `alarm_core` was inaudible in a heavy battle, and `core_lost` and `wave_horn` stood out less than they should. They are louder and have more mid-range, and the music and the battlefield step back for a moment under core events, the horn, the lance strike and boss roars.
- Voices were 5 to 6 dB over the battle in the speech band, now 8 to 10 dB. The duck is deeper and also dips 0.7 to 4.5 kHz. The horn and the other big command sounds make room too.
- Rail, mortar, quake and lance strike were hardly louder than light weapons; build, upgrade and sell sounds were louder than most weapons. Both are fixed.
- `ui_hover` and `flux_tick` were almost pure tones at 2 to 3 kHz, `hit_kinetic` was a bare 4 kHz tick, `quake_slam` was three quarters sub-bass, `sentry_fire` had 40 % of its power in 2 to 8 kHz. All were re-synthesized or re-mixed.
- Sounds at the screen edge were panned almost fully to one ear. Panning now stops at 65 %.
- Two small steps in the music (side-chain, risers entered half way) were found by reading the code and smoothed. The measurements did not catch them under the drums.
- After a mission ended, creatures and towers of the frozen battle kept sounding behind the debrief. They now fade out with the victory or defeat music.
- Output has a ceiling and a fixed make-up gain (`LOUDNESS_DB` in `src/audio/mixer.ts`), so the whole game can be moved with one number.
- Game speed never changes the pitch of one-shots. Footsteps, wings, flames, drones and burrowing speed up by 12 % per doubling (24 % at 4x; it was 36 %). The music gains 5 % tempo per doubling.
<!-- /hand -->

## Targets

| Check | Target | First run | Now | Met |
| --- | ---: | ---: | ---: | ---: |
| Late battle, full mix | -16 to -14 LUFS | -17.5 LUFS | -15.4 LUFS | yes |
| Early battle, full mix | quieter than the late one, above -20 LUFS | -19.6 LUFS | -17.4 LUFS | yes |
| Late battle at 4x speed | within 2 LU of 1x | -16.7 LUFS | -13.6 LUFS | yes |
| True peak, worst of all renders | at most -1 dBTP | -4.5 dBTP | -2.7 dBTP | yes |
| Limiter in the late battle | under 3 dB for 95 % of the time | 0.0 dB | 0.6 dB | yes |
| Music under effects (late) | at least 3 LU below | 3.9 LU **above** | 3.3 LU below | yes |
| `ability_ready` over the same battle | at least 3 dB (heard, not pushy) | 3.0 dB | 9.2 dB | yes |
| `alarm_core` over the loudest 4 s of battle | at least 10 dB in its best band | -0.5 dB | 10.9 dB | yes |
| `core_lost` over the loudest 4 s of battle | at least 10 dB in its best band | 6.7 dB | 11.3 dB | yes |
| `wave_horn` over the loudest 4 s of battle | at least 10 dB in its best band | 8.1 dB | 13.3 dB | yes |
| Rail, mortar, quake, lance strike over light weapons | at least 2 LU | 0.9 LU | 2.8 LU | yes |
| Interface sounds under the average weapon | 6 to 10 dB for the loudest (hover, clicks and ticks lower) | 2.1 dB | 6.0 dB | yes |
| Build, upgrade and sell sounds under the average weapon | 3 dB or more | 2.0 dB **above** | 3.5 dB | yes |
| Silent, harsh, mostly above 8 kHz, DC, clicks | none | ui_hover: narrow peak 2245 Hz; flux_tick: narrow peak 3175 Hz | none | yes |
| Sentry at 20 shots a second | builds up less than 8 dB over one shot | 5.9 dB | 5.8 dB | yes |
| Identical copies less than 40 ms apart | under 2 % of hits | 0 of 723 | 0 of 723 | yes |
| Voice over the loudest battle, 0.5-4 kHz | at least 6 dB over the ducked mix | 4.7 dB for the worst speaker | 7.9 dB for the worst speaker | yes |
| Music transitions | no sharper edges than the drums on either side (+4 dB) | +2.3 dB | +1.4 dB | yes |
| Audio waits for the first click | suspended, then running | suspended, then running | suspended, then running | yes |
| Loops after the mission is torn down | 0 | 0 (was 18) | 0 (was 16) | yes |
| Loops sounding behind the debrief (lost mission) | ambience and Hearth only | all of them (9 loop handles, 7 of them footsteps) | 2 (up to 15 in the fight) | yes |
| Tower loops 4 s after selling every tower | 0 | - | 0 (10 loops of enemies, cores and ambience go on) | yes |
| Volume sliders | 0 silent, 0.5 about -12 dB | silent, -12.0 dB | silent, -12.0 dB | yes |

## Full mix in real battles
Real missions with the auto-builder, logged on a virtual 60 fps clock and replayed offline through the shipped mixer. Effects-only and music-only are separate renders of the same log.

| Battle | Waves | Towers | LUFS (before) | LUFS | Range LU | True peak dBTP | Effects only | Music only | Limiter median / p95 / max dB | Compressor p95 dB | Voices max | Loops max | Dropped / stolen / played |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Early wave (75 s) | 3-5 | 19 | -19.6 | -17.4 | 7.3 | -3.7 | -18.2 | -22.9 | 0.0 / 0.2 / 1.1 | 3.5 | 17 | 17 | 76 / 6 / 482 |
| Late heavy wave (80 s) | 16-17 | 26 | -17.5 | -15.4 | 3.2 | -3.4 | -16.5 | -19.8 | 0.0 / 0.6 / 3.1 | 4.2 | 34 | 24 | 421 / 52 / 1451 |
| Late wave at 4x speed (30 s) | 15-17 | 26 | -16.7 | -13.6 | 2.0 | -3.4 | -13.9 | -19.9 | 0.3 / 1.1 / 2.1 | 5.1 | 63 | 20 | 769 / 306 / 1527 |

Spectrum, dB relative to the total, by octave:

| Battle | 31 | 63 | 125 | 250 | 500 | 1k | 2k | 4k | 8k | 16k |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Early wave | -13.2 | -6.6 | -7.3 | -8.9 | -8.0 | -9.7 | -11.6 | -13.5 | -16.0 | -19.5 |
| Late heavy wave | -10.8 | -7.0 | -7.8 | -9.0 | -8.5 | -9.5 | -10.7 | -13.6 | -16.3 | -18.5 |
| Late wave at 4x speed | -11.5 | -7.0 | -7.6 | -9.2 | -8.3 | -9.8 | -11.2 | -13.2 | -15.0 | -17.3 |

Limiter gain reduction, largest per second (dB):

- Early wave: 0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 0 1 1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0
- Late heavy wave: 0 0 0 0 0 0 0 1 1 0 1 1 0 1 1 0 1 1 1 1 1 0 3 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 1 0 0 0 0 0 0 1 0 1 1 1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 1 0 1 1 0 1 1
- Late wave at 4x speed: 0 0 0 2 1 1 1 1 1 2 2 0 0 1 0 1 1 1 0 0 0 2 1 1 2 0 0 1 1 2

Sounds requested per second (average, busiest second):

| Sound | Early wave | Late heavy wave | Late wave at 4x speed |
| --- | ---: | ---: | ---: |
| `hit_energy` | 1.7, 13 | 5.4, 20 | 17.6, 47 |
| `sentry_fire` | 0.2, 3 | 4.5, 19 | 7.9, 27 |
| `heavy_step` | - | 1.7, 10 | 6.5, 20 |
| `explosion_medium` | 0.3, 2 | 1.3, 8 | 4.6, 13 |
| `javelin_launch` | 0.2, 4 | 1.3, 8 | 4.5, 12 |
| `hit_kinetic` | 0.3, 3 | 1.1, 7 | 2.1, 10 |
| `flux_tick` | 0.7, 3 | 0.9, 4 | 2.5, 8 |
| `death_small` | 0.7, 6 | 0.8, 5 | 5.1, 24 |
| `spawn` | 0.8, 6 | 0.6, 2 | 3.4, 22 |
| `beacon_ping` | 0.3, 1 | 0.6, 2 | 2.4, 4 |
| `drone_launch` | 0.3, 2 | 0.6, 5 | 2.3, 9 |
| `lance_start` | 0.1, 2 | 0.6, 3 | 1.9, 5 |
| `arc_zap` | 0.0, 1 | 0.6, 4 | 1.7, 6 |
| `quake_slam` | 0.0, 1 | 0.4, 2 | 1.3, 4 |
| `hit_shield` | - | 0.4, 7 | 0.7, 7 |
| `mortar_fire` | 0.4, 2 | 0.3, 2 | 1.4, 3 |
| `build_place` | 0.2, 1 | 0.3, 2 | 1.3, 4 |
| `rail_charge` | 0.3, 4 | 0.3, 4 | 1.7, 6 |

Key cues against the loudest 4 s of the late battle (from 74.7 s): level over the mix in the half-octave where each sticks out most.

| Cue | Before dB | Now dB | Band |
| --- | ---: | ---: | ---: |
| `alarm_core` | -0.5 | 10.9 | 1000 Hz |
| `core_grab` | 9.1 | 15.4 | 250 Hz |
| `core_lost` | 6.7 | 11.3 | 250 Hz |
| `wave_horn` | 8.1 | 13.3 | 250 Hz |
| `ability_ready` | 3.0 | 9.2 | 707 Hz |
| `ui_error` | -0.7 | 0.3 | 250 Hz |
| `ui_click` | -21.5 | -17.6 | 1414 Hz |
| `orbital_strike` | 18.0 | 17.2 | 16000 Hz |

## Voice over the loudest part of the late battle
Source: game server TTS. Margin is the voice level minus the rest of the mix between 500 Hz and 4 kHz while the voice is active.

| Speaker | Voice LUFS | Mix LUFS | Mix ducked | Duck dB | Margin before | Margin dB | Without duck | Duck in s | Duck out s | True peak |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| vesta | -14.6 | -14.1 | -19.1 | -5.0 | 6.0 | 9.7 | 2.5 | 0.15 | 0.45 | -3.8 |
| rook | -13.8 | -14.3 | -19.5 | -5.2 | 4.7 | 7.9 | 0.6 | 0.10 | 0.40 | -3.8 |
| atlas | -13.9 | -14.0 | -18.9 | -5.0 | 5.2 | 9.0 | 1.8 | 0.15 | 0.40 | -3.8 |
| cantor | -15.2 | -14.4 | -19.6 | -5.2 | 4.9 | 8.8 | 1.5 | 0.10 | 0.45 | -3.8 |
| system | -14.5 | -14.1 | -19.2 | -5.1 | 5.9 | 9.8 | 2.4 | 0.10 | 0.40 | -3.5 |

## Music alone
| Biome | State | Intensity | LUFS | Range | Loudest 400 ms | True peak | <120 Hz % | 120-2k % | 2-8k % | >8k % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| verdant | build | 0.3 | -24.1 | 1.0 | -22.2 | -11.6 | 39 | 58 | 3 | 0 |
| verdant | combat | 0.7 | -19.8 | 2.8 | -16.9 | -8.7 | 27 | 68 | 4 | 1 |
| verdant | boss | 0.9 | -18.9 | 1.9 | -16.5 | -8.0 | 18 | 78 | 4 | 0 |
| glacier | build | 0.3 | -22.6 | 1.3 | -20.9 | -11.4 | 26 | 72 | 2 | 0 |
| glacier | combat | 0.7 | -18.4 | 2.3 | -16.3 | -8.5 | 18 | 75 | 6 | 1 |
| glacier | boss | 0.9 | -17.4 | 2.3 | -14.8 | -7.6 | 11 | 83 | 6 | 0 |
| dunes | build | 0.3 | -22.2 | 0.7 | -20.7 | -10.1 | 27 | 69 | 4 | 0 |
| dunes | combat | 0.7 | -18.5 | 2.5 | -16.9 | -8.1 | 22 | 65 | 13 | 0 |
| dunes | boss | 0.9 | -18.1 | 1.2 | -16.9 | -7.8 | 18 | 68 | 15 | 0 |
| caldera | menu | 0.4 | -21.7 | 2.9 | -20.1 | -7.7 | 33 | 64 | 4 | 0 |
| caldera | briefing | 0.4 | -24.1 | 1.5 | -22.9 | -11.8 | 50 | 49 | 1 | 0 |
| caldera | build | 0.2 | -22.9 | 0.8 | -21.1 | -7.5 | 27 | 70 | 2 | 0 |
| caldera | build | 0.8 | -22.9 | 1.3 | -21.6 | -7.9 | 24 | 68 | 8 | 0 |
| caldera | combat | 0.2 | -24.3 | 0.7 | -22.0 | -9.4 | 51 | 42 | 5 | 1 |
| caldera | combat | 0.55 | -19.8 | 0.3 | -18.8 | -6.5 | 20 | 72 | 8 | 0 |
| caldera | combat | 1 | -18.7 | 1.4 | -17.7 | -6.7 | 23 | 64 | 13 | 1 |
| caldera | crisis | 0.9 | -18.6 | 1.3 | -17.6 | -6.5 | 20 | 68 | 12 | 1 |
| caldera | boss | 0.9 | -18.5 | 1.1 | -17.2 | -6.9 | 16 | 73 | 11 | 0 |
| caldera | victory | 0.3 | -21.6 | 4.8 | -15.6 | -8.5 | 29 | 63 | 8 | 0 |
| caldera | defeat | 0.3 | -21.5 | 5.6 | -16.2 | -8.5 | 26 | 68 | 6 | 0 |
| orbital | build | 0.3 | -24.5 | 0.8 | -22.4 | -9.4 | 44 | 52 | 4 | 0 |
| orbital | combat | 0.7 | -19.8 | 2.1 | -18.4 | -7.2 | 32 | 51 | 16 | 1 |
| orbital | boss | 0.9 | -19.1 | 2.0 | -18.0 | -7.1 | 23 | 63 | 14 | 0 |

Transitions (Caldera). "Largest rise" is the biggest jump of the 400 ms loudness within 0.4 s; "edge" compares the sharpest sample jump around the seam with the sharpest one in the steady music on either side (a click would stand out by several dB).

| From | To | Level before | Level after | Largest rise dB | Edge dB |
| --- | ---: | ---: | ---: | ---: | ---: |
| menu | briefing | -21.1 | -22.4 | 2.1 | 0.3 |
| briefing | build | -22.4 | -22.7 | 1.5 | -0.7 |
| build | combat | -22.7 | -20.4 | 1.4 | -2.0 |
| combat | combat | -20.5 | -18.6 | 2.0 | -4.0 |
| combat | crisis | -18.7 | -18.7 | 1.0 | -5.9 |
| crisis | boss | -18.9 | -18.8 | 1.0 | -5.4 |
| boss | combat | -19.0 | -21.2 | 1.3 | -2.4 |
| combat | build | -21.1 | -22.9 | 2.5 | -0.5 |
| build | victory | -22.8 | -22.2 | 2.3 | 1.4 |
| victory | defeat | -22.4 | -19.6 | 3.4 | -4.4 |
| defeat | menu | -22.5 | -21.0 | 1.9 | -0.2 |

## Repetition (10 s each)
"Build-up" is the loudest 400 ms of the run over one hit alone. "Twins" are copies of the same recording less than 40 ms apart, the cause of comb filtering; ripple is the unevenness of the spectrum against one hit.

| Sound | Source | Asked | Played | Dropped | Stolen | Twins | One hit LUFS | Run max LUFS | Build-up before | Build-up dB | Ripple dB | True peak | Limiter max dB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `sentry_fire` | late, 11.2/s | 111 | 92 | 18 | 0 | 0 | -23.0 | -19.0 | 4.3 | 4.0 | 2.8 | -8.6 | 0.0 |
| `hit_kinetic` | late, 3/s | 30 | 28 | 2 | 0 | 0 | -31.5 | -28.2 | 3.9 | 3.3 | 2.9 | -7.5 | 0.0 |
| `hit_energy` | late, 15.8/s | 157 | 116 | 41 | 0 | 0 | -30.4 | -31.2 | -1.0 | -0.9 | 1.2 | -16.7 | 0.0 |
| `heavy_step` | late, 6.8/s | 68 | 50 | 18 | 0 | 0 | -25.8 | -23.1 | 2.8 | 2.7 | 2.1 | -10.5 | 0.0 |
| `death_small` | late, 3.3/s | 33 | 27 | 6 | 0 | 0 | -28.3 | -26.9 | 1.4 | 1.4 | 3.3 | -12.9 | 0.0 |
| `death_medium` | late, 0.8/s | 8 | 8 | 0 | 0 | 0 | -24.8 | -24.7 | 0.3 | 0.2 | 2.9 | -8.7 | 0.0 |
| `explosion_medium` | late, 4.4/s | 44 | 20 | 24 | 10 | 0 | -17.6 | -19.7 | -2.2 | -2.1 | 1.4 | -8.7 | 0.0 |
| `arc_zap` | late, 1.7/s | 15 | 9 | 6 | 0 | 0 | -21.8 | -20.7 | 1.1 | 1.0 | 2.9 | -8.9 | 0.0 |
| `spawn` | late, 1.3/s | 13 | 13 | 0 | 0 | 0 | -26.4 | -27.6 | -1.1 | -1.2 | 9.4 | -14.1 | 0.0 |
| `sentry_fire` | 20/s, one tower group | 200 | 200 | 0 | 0 | 0 | -23.0 | -17.2 | 5.9 | 5.8 | 2.7 | -9.8 | 0.0 |
| `hit_kinetic` | 16/s, one tower group | 160 | 160 | 0 | 0 | 0 | -31.4 | -25.3 | 6.4 | 6.2 | 2.7 | -10.1 | 0.0 |

## Position and zoom
`mortar_fire` at spots of the visible field, camera distance across. Loudness in LUFS, and right minus left in dB.

| Spot | 15 m | 30 m | 60 m | 100 m | 160 m | 260 m |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| centre | -15.5 (0.0) | -15.6 (-0.1) | -16.1 (0.0) | -17.0 (-0.1) | -19.2 (0.0) | -21.0 (0.0) |
| left edge | -16.3 (-4.1) | -16.8 (-5.9) | -17.6 (-7.8) | -18.9 (-8.9) | -21.3 (-9.8) | -23.5 (-10.4) |
| right edge | -16.5 (+4.0) | -17.1 (+5.9) | -17.9 (+7.7) | -19.2 (+8.8) | -21.6 (+9.6) | -23.7 (+10.3) |
| near edge | -15.3 (-0.1) | -15.5 (0.0) | -16.2 (0.0) | -17.2 (0.0) | -19.7 (-0.1) | -21.8 (-0.1) |
| far edge | -15.5 (0.0) | -15.8 (0.0) | -16.7 (0.0) | -17.9 (0.0) | -20.8 (0.0) | -23.1 (-0.1) |
| 100 m off | -24.5 (+10.9) | -22.5 (+11.0) | -20.8 (+11.0) | -20.4 (+11.0) | -21.4 (+9.8) | -22.0 (+5.6) |

## In the running game
| Slider | Master dB | Effects dB | Music dB | Voice dB |
| --- | ---: | ---: | ---: | ---: |
| 0 | silent | silent | silent | silent |
| 0.05 | -52.0 | -52.0 | -52.0 | -52.0 |
| 0.1 | -40.0 | -40.0 | -40.0 | -40.0 |
| 0.25 | -24.1 | -24.1 | -24.1 | -24.1 |
| 0.5 | -12.0 | -12.0 | -12.0 | -12.0 |
| 0.75 | -5.0 | -5.0 | -5.0 | -5.0 |
| 1 | 0.0 | 0.0 | 0.0 | 0.0 |

- First gesture: context suspended with its clock at 0.00 s before a click, running after it.
- Selling 26 towers: 30 loops before, 10 after (0 towers left: lava_loop x1, wind_loop x1, core_hum x1, skitter_steps x7), 6 after the view is disposed.
- Paused: 3 loops keep sounding behind the low-pass (time-driven ones stop).
- Session: 16 looping sources in the fight, 18 after quitting, 0 after the session is disposed.
- Lost mission: up to 15 loops sounding in the fight, 2 behind the debrief 5 s later.

## Every sound alone
Through the default mix (camera 100 m away, sound in the centre). One-shots: loudest 400 ms in LUFS; loops: integrated. Attack is the time to the loudest 5 ms, tail the time from there to -40 dB. Shares are percent of the power.

| Sound | Kind | Before LUFS | LUFS | Spread | Peak dBFS | True peak | Length s | Attack s | Tail s | Centre Hz | <120 | 120-2k | 2-8k | >8k | DC | Flags |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `sentry_fire` | tower | -27.9 | -21.4 | 1.3 | -8.5 | -8.2 | 0.28 | 0.02 | 0.45 | 1528 | 20 | 50 | 29 | 1 | 0.0000 |  |
| `scorch_loop` | tower loop | -32.8 | -25.5 | 3.0 | -17.5 | -17.5 | 3.20 |  |  | 842 | 30 | 65 | 2 | 3 | 0.0009 |  |
| `lance_loop` | tower loop | -34.2 | -26.7 | 1.6 | -20.2 | -20.2 | 2.00 |  |  | 982 | 12 | 79 | 8 | 1 | 0.0000 |  |
| `lance_start` | tower | -28.3 | -21.8 | 0.7 | -13.5 | -12.6 | 0.70 | 0.04 | 0.81 | 2158 | 21 | 36 | 40 | 3 | 0.0000 |  |
| `stasis_loop` | tower loop | -40.3 | -33.1 | 7.5 | -24.0 | -24.0 | 4.00 |  |  | 732 | 37 | 45 | 19 | 0 | 0.0000 |  |
| `rail_charge` | tower | -31.1 | -23.4 | 0.1 | -20.5 | -20.3 | 1.25 | 1.18 | 0.71 | 1410 | 10 | 69 | 19 | 2 | 0.0000 |  |
| `rail_fire` | tower | -21.0 | -14.0 | 1.2 | -5.5 | -5.5 | 1.50 | 0.02 | 1.03 | 2564 | 35 | 26 | 32 | 8 | 0.0000 |  |
| `quake_slam` | tower | -21.4 | -15.0 | 1.2 | -6.2 | -6.2 | 1.60 | 0.01 | 1.68 | 839 | 39 | 53 | 6 | 2 | 0.0000 |  |
| `mortar_fire` | tower | -24.8 | -16.7 | 1.4 | -4.9 | -4.9 | 1.00 | 0.03 | 0.81 | 435 | 58 | 38 | 4 | 0 | 0.0000 |  |
| `mortar_whistle` | tower | -33.3 | -25.6 | 1.5 | -21.6 | -21.5 | 1.10 | 1.34 | 0.70 | 1415 | 0 | 95 | 5 | 0 | 0.0000 |  |
| `javelin_launch` | tower | -25.9 | -19.7 | 1.3 | -10.0 | -10.0 | 1.30 | 0.02 | 1.26 | 3616 | 31 | 36 | 13 | 20 | 0.0000 |  |
| `arc_charge_loop` | tower loop | -38.8 | -31.9 | 3.5 | -25.2 | -25.1 | 2.00 |  |  | 347 | 58 | 41 | 1 | 1 | 0.0000 |  |
| `arc_zap` | tower | -25.7 | -19.5 | 1.7 | -9.2 | -8.8 | 0.48 | 0.02 | 0.81 | 3013 | 37 | 30 | 18 | 15 | 0.0000 |  |
| `beacon_ping` | tower | -35.3 | -27.5 | 0.5 | -22.0 | -21.9 | 1.20 | 0.03 | 0.90 | 1527 | 0 | 95 | 5 | 0 | 0.0000 |  |
| `drone_launch` | tower | -29.1 | -21.5 | 1.7 | -11.4 | -11.4 | 1.00 | 0.47 | 0.83 | 389 | 7 | 92 | 2 | 0 | 0.0000 |  |
| `drone_loop` | tower loop | -39.4 | -31.8 | 8.0 | -21.4 | -21.4 | 2.00 |  |  | 515 | 0 | 98 | 2 | 1 | 0.0000 |  |
| `hit_kinetic` | impact | -36.1 | -29.1 | 2.3 | -10.5 | -10.5 | 0.20 | 0.02 | 0.29 | 1377 | 18 | 59 | 21 | 2 | 0.0000 |  |
| `hit_energy` | impact | -35.4 | -26.9 | 2.8 | -11.4 | -11.3 | 0.28 | 0.02 | 0.37 | 2401 | 0 | 51 | 47 | 2 | 0.0000 |  |
| `hit_shield` | impact | -32.7 | -25.0 | 1.8 | -12.2 | -12.2 | 0.45 | 0.03 | 0.70 | 1935 | 0 | 71 | 26 | 3 | 0.0000 |  |
| `shield_break` | impact | -26.1 | -18.9 | 1.7 | -8.8 | -8.3 | 1.10 | 0.01 | 0.85 | 3368 | 25 | 25 | 38 | 12 | 0.0000 |  |
| `explosion_small` | impact | -26.6 | -19.7 | 1.7 | -8.5 | -8.5 | 0.96 | 0.01 | 0.94 | 1964 | 47 | 34 | 10 | 10 | 0.0000 |  |
| `explosion_medium` | impact | -22.9 | -16.5 | 0.8 | -6.4 | -6.4 | 2.20 | 0.07 | 1.52 | 1989 | 46 | 35 | 11 | 9 | 0.0000 |  |
| `explosion_large` | impact | -20.6 | -14.7 | 0.6 | -6.3 | -6.2 | 3.38 | 0.19 | 3.09 | 1443 | 53 | 32 | 8 | 7 | 0.0000 |  |
| `spawn` | chorus | -31.6 | -24.2 | 1.5 | -13.3 | -13.2 | 0.95 | 0.59 | 0.68 | 1192 | 30 | 42 | 28 | 0 | 0.0000 |  |
| `death_small` | chorus | -33.7 | -26.0 | 2.6 | -11.2 | -11.2 | 0.36 | 0.05 | 0.64 | 2833 | 7 | 52 | 37 | 5 | 0.0000 |  |
| `death_medium` | chorus | -29.7 | -22.4 | 2.3 | -8.3 | -8.3 | 0.62 | 0.03 | 0.65 | 1765 | 20 | 50 | 27 | 3 | 0.0000 |  |
| `death_large` | chorus | -27.1 | -20.1 | 1.0 | -9.4 | -9.4 | 1.25 | 0.03 | 0.96 | 1514 | 39 | 41 | 18 | 3 | 0.0000 |  |
| `death_boss` | chorus | -20.4 | -15.9 | 0.3 | -5.6 | -5.6 | 5.00 | 1.03 | 4.24 | 721 | 41 | 55 | 3 | 2 | 0.0000 |  |
| `skitter_steps` | chorus loop | -40.7 | -33.0 | 29.4 | -15.4 | -15.3 | 1.20 |  |  | 629 | 1 | 91 | 8 | 0 | 0.0000 |  |
| `heavy_step` | chorus | -29.4 | -23.4 | 2.1 | -8.1 | -8.1 | 0.55 | 0.04 | 0.60 | 340 | 61 | 37 | 3 | 0 | 0.0000 |  |
| `wing_loop` | chorus loop | -38.3 | -31.0 | 1.4 | -20.5 | -20.5 | 1.00 |  |  | 2118 | 32 | 46 | 12 | 10 | 0.0000 |  |
| `heal_pulse` | chorus | -33.9 | -26.3 | 2.0 | -20.2 | -20.2 | 1.05 | 0.14 | 1.09 | 694 | 0 | 99 | 1 | 0 | 0.0000 |  |
| `jam_pulse` | chorus | -26.9 | -20.0 | 1.7 | -9.7 | -9.7 | 1.05 | 0.02 | 0.82 | 841 | 54 | 34 | 12 | 0 | 0.0000 |  |
| `cloak` | chorus | -35.7 | -28.0 | 1.2 | -22.0 | -22.0 | 0.75 | 0.51 | 0.72 | 2493 | 0 | 65 | 33 | 3 | 0.0000 |  |
| `burrow_loop` | chorus loop | -35.2 | -28.7 | 6.9 | -18.2 | -18.2 | 2.40 |  |  | 128 | 65 | 35 | 0 | 0 | 0.0001 |  |
| `burrow_emerge` | chorus | -24.0 | -18.0 | 1.0 | -6.9 | -6.8 | 1.50 | 0.34 | 1.09 | 518 | 64 | 30 | 6 | 0 | 0.0000 |  |
| `boss_roar` | chorus | -19.8 | -14.3 | 1.4 | -5.5 | -5.5 | 3.40 | 1.18 | 3.41 | 672 | 28 | 68 | 5 | 0 | 0.0000 |  |
| `chorus_chant` | chorus loop | -29.9 | -22.9 | 3.6 | -11.2 | -11.2 | 9.60 |  |  | 378 | 40 | 60 | 0 | 0 | 0.0000 |  |
| `core_hum` | core loop | -38.8 | -31.5 | 4.8 | -22.7 | -22.7 | 4.00 |  |  | 272 | 39 | 61 | 0 | 0 | 0.0000 |  |
| `core_grab` | core | -25.0 | -15.2 | 1.2 | -5.9 | -5.9 | 0.85 | 0.03 | 0.99 | 658 | 5 | 87 | 9 | 0 | 0.0000 |  |
| `core_drop` | core | -28.5 | -18.8 | 1.7 | -10.5 | -10.4 | 1.00 | 0.10 | 1.02 | 688 | 0 | 96 | 4 | 0 | 0.0000 |  |
| `core_return` | core | -24.4 | -16.2 | 0.1 | -8.0 | -8.0 | 1.90 | 0.28 | 1.61 | 568 | 1 | 97 | 1 | 0 | 0.0000 |  |
| `core_lost` | core | -18.0 | -11.6 | 0.1 | -4.4 | -4.4 | 3.20 | 0.88 | 3.48 | 264 | 39 | 61 | 1 | 0 | 0.0000 |  |
| `alarm_core` | core loop | -36.5 | -19.3 | 23.5 | -10.0 | -10.0 | 1.60 |  |  | 1114 | 0 | 91 | 9 | 0 | 0.0000 |  |
| `wind_loop` | world loop | -36.4 | -29.0 | 4.4 | -15.8 | -15.8 | 8.00 |  |  | 459 | 29 | 69 | 2 | 0 | 0.0001 |  |
| `rain_loop` | world loop | -33.9 | -26.2 | 1.3 | -18.2 | -18.1 | 6.00 |  |  | 3249 | 0 | 42 | 52 | 6 | 0.0000 |  |
| `storm_thunder` | world | -20.4 | -14.7 | 1.8 | -5.0 | -5.0 | 6.50 | 0.40 | 4.38 | 417 | 52 | 45 | 1 | 1 | 0.0000 |  |
| `lava_loop` | world loop | -34.9 | -27.8 | 12.8 | -12.9 | -12.9 | 6.00 |  |  | 296 | 38 | 61 | 0 | 1 | 0.0004 |  |
| `ice_creak` | world | -28.8 | -21.8 | 2.3 | -7.7 | -7.6 | 2.40 | 1.15 | 1.14 | 785 | 28 | 64 | 8 | 1 | 0.0000 |  |
| `jungle_ambience` | world loop | -39.9 | -32.1 | 11.5 | -19.2 | -19.1 | 12.00 |  |  | 2015 | 0 | 57 | 43 | 0 | 0.0000 |  |
| `space_drone` | world loop | -34.8 | -29.3 | 3.6 | -17.6 | -17.3 | 10.00 |  |  | 250 | 95 | 3 | 0 | 1 | 0.0001 |  |
| `ui_hover` | ui | -46.0 | -38.5 | 1.0 | -20.9 | -20.9 | 0.06 | 0.02 | 0.04 | 1236 | 0 | 98 | 2 | 0 | 0.0000 |  |
| `ui_click` | ui | -36.2 | -29.7 | 0.7 | -9.1 | -9.1 | 0.09 | 0.01 | 0.06 | 975 | 1 | 98 | 0 | 1 | 0.0000 |  |
| `ui_back` | ui | -34.6 | -27.9 | 0.4 | -16.7 | -16.7 | 0.18 | 0.09 | 0.10 | 737 | 0 | 99 | 1 | 0 | 0.0000 |  |
| `ui_error` | ui | -27.6 | -24.3 | 0.2 | -17.1 | -17.1 | 0.32 | 0.02 | 0.23 | 334 | 0 | 99 | 1 | 0 | 0.0000 |  |
| `ui_confirm` | ui | -27.1 | -24.4 | 0.2 | -17.1 | -17.1 | 0.60 | 0.10 | 0.49 | 1210 | 0 | 96 | 4 | 0 | 0.0000 |  |
| `build_place` | ui | -24.2 | -22.4 | 0.2 | -7.7 | -7.7 | 0.42 | 0.01 | 0.47 | 690 | 34 | 60 | 6 | 1 | 0.0000 |  |
| `build_done` | ui | -23.6 | -21.9 | 0.0 | -12.2 | -12.2 | 1.00 | 0.42 | 0.68 | 885 | 13 | 85 | 3 | 0 | 0.0000 |  |
| `upgrade_done` | ui | -23.0 | -22.3 | 0.1 | -14.3 | -14.3 | 1.40 | 0.52 | 0.97 | 1091 | 15 | 80 | 5 | 0 | 0.0000 |  |
| `sell` | ui | -24.5 | -21.8 | 0.1 | -11.2 | -11.2 | 0.65 | 0.04 | 0.69 | 1069 | 40 | 37 | 23 | 0 | 0.0000 |  |
| `wave_horn` | ui | -18.4 | -12.0 | 0.1 | -5.6 | -5.6 | 3.60 | 1.22 | 2.33 | 324 | 38 | 62 | 0 | 0 | 0.0000 |  |
| `wave_clear` | ui | -21.9 | -16.0 | 0.1 | -8.5 | -8.5 | 2.40 | 0.24 | 1.74 | 739 | 16 | 81 | 3 | 0 | 0.0000 |  |
| `flux_tick` | ui | -39.1 | -30.4 | 1.0 | -17.2 | -17.1 | 0.14 | 0.02 | 0.11 | 1759 | 0 | 80 | 20 | 0 | 0.0000 |  |
| `ability_ready` | ui | -26.2 | -18.0 | 0.2 | -9.2 | -9.2 | 0.80 | 0.12 | 0.49 | 1123 | 0 | 84 | 16 | 0 | 0.0000 |  |
| `orbital_charge` | ui | -22.0 | -14.5 | 0.0 | -9.5 | -9.3 | 2.20 | 1.75 | 0.99 | 2122 | 6 | 66 | 23 | 5 | 0.0000 |  |
| `orbital_strike` | ui | -14.6 | -10.4 | 0.0 | -4.6 | -2.7 | 4.60 | 0.27 | 3.40 | 2554 | 64 | 15 | 8 | 13 | 0.0000 |  |
| `overclock` | ui | -22.0 | -17.0 | 0.1 | -5.3 | -5.3 | 1.30 | 0.72 | 0.68 | 522 | 19 | 78 | 3 | 0 | 0.0000 |  |
| `recall` | ui | -22.1 | -16.8 | 0.0 | -6.5 | -6.5 | 1.90 | 1.04 | 0.73 | 776 | 14 | 82 | 3 | 0 | 0.0000 |  |
| `victory_sting` | ui | -17.9 | -13.1 | 0.0 | -6.6 | -6.6 | 4.20 | 0.70 | 3.10 | 481 | 14 | 84 | 1 | 0 | 0.0000 |  |
| `defeat_sting` | ui | -17.2 | -12.7 | 0.0 | -6.1 | -6.1 | 5.40 | 2.13 | 4.66 | 223 | 36 | 64 | 0 | 0 | 0.0001 |  |

<!-- baseline {"checks":{"Late battle, full mix":"-17.5 LUFS","Early battle, full mix":"-19.6 LUFS","Late battle at 4x speed":"-16.7 LUFS","True peak, worst of all renders":"-4.5 dBTP","Limiter in the late battle":"0.0 dB","Music under effects (late)":"3.9 LU **above**","`ability_ready` over the same battle":"3.0 dB","`alarm_core` over the loudest 4 s of battle":"-0.5 dB","`core_lost` over the loudest 4 s of battle":"6.7 dB","`wave_horn` over the loudest 4 s of battle":"8.1 dB","Rail, mortar, quake, lance strike over light weapons":"0.9 LU","Interface sounds under the average weapon":"2.1 dB","Build, upgrade and sell sounds under the average weapon":"2.0 dB **above**","Silent, harsh, mostly above 8 kHz, DC, clicks":"ui_hover: narrow peak 2245 Hz; flux_tick: narrow peak 3175 Hz","Sentry at 20 shots a second":"5.9 dB","Identical copies less than 40 ms apart":"0 of 723","Voice over the loudest battle, 0.5-4 kHz":"4.7 dB for the worst speaker","Music transitions":"+2.3 dB","Audio waits for the first click":"suspended, then running","Loops sounding behind the debrief (lost mission)":"all of them (9 loop handles, 7 of them footsteps)","Loops after the mission is torn down":"0 (was 18)","Volume sliders":"silent, -12.0 dB"},"sfx":{"sentry_fire":[-27.9,-15.2],"scorch_loop":[-32.8,-24.8],"lance_loop":[-34.2,-27.5],"lance_start":[-28.3,-18.7],"stasis_loop":[-40.3,-31.5],"rail_charge":[-31.1,-28.3],"rail_fire":[-21,-13.2],"quake_slam":[-21.4,-12.2],"mortar_fire":[-24.8,-12.4],"mortar_whistle":[-33.3,-29.3],"javelin_launch":[-25.9,-16.6],"arc_charge_loop":[-38.8,-32.9],"arc_zap":[-25.7,-15.7],"beacon_ping":[-35.3,-29.8],"drone_launch":[-29.1,-19.4],"drone_loop":[-39.4,-29.8],"hit_kinetic":[-36.1,-14.8],"hit_energy":[-35.4,-19.4],"hit_shield":[-32.7,-19.8],"shield_break":[-26.1,-15.2],"explosion_small":[-26.6,-15.7],"explosion_medium":[-22.9,-13.4],"explosion_large":[-20.6,-11.9],"spawn":[-31.6,-20.2],"death_small":[-33.7,-18.4],"death_medium":[-29.7,-15.8],"death_large":[-27.1,-17.1],"death_boss":[-20.4,-10.2],"skitter_steps":[-40.7,-22.9],"heavy_step":[-29.4,-14],"wing_loop":[-38.3,-27.7],"heal_pulse":[-33.9,-27.7],"jam_pulse":[-26.9,-16.7],"cloak":[-35.7,-29.8],"burrow_loop":[-35.2,-24.3],"burrow_emerge":[-24,-13.1],"boss_roar":[-19.8,-10.8],"chorus_chant":[-29.9,-18.2],"core_hum":[-38.8,-30.1],"core_grab":[-25,-15.1],"core_drop":[-28.5,-20.2],"core_return":[-24.4,-15.9],"core_lost":[-18,-10.6],"alarm_core":[-36.5,-26.9],"wind_loop":[-36.4,-23.1],"rain_loop":[-33.9,-25.7],"storm_thunder":[-20.4,-10.1],"lava_loop":[-34.9,-19.9],"ice_creak":[-28.8,-14.5],"jungle_ambience":[-39.9,-26.9],"space_drone":[-34.8,-23.2],"ui_hover":[-46,-30.7],"ui_click":[-36.2,-15.6],"ui_back":[-34.6,-23.4],"ui_error":[-27.6,-20.4],"ui_confirm":[-27.1,-19.8],"build_place":[-24.2,-9.5],"build_done":[-23.6,-14],"upgrade_done":[-23,-15],"sell":[-24.5,-13.8],"wave_horn":[-18.4,-11.6],"wave_clear":[-21.9,-14.1],"flux_tick":[-39.1,-25.8],"ability_ready":[-26.2,-18],"orbital_charge":[-22,-16.6],"orbital_strike":[-14.6,-7],"overclock":[-22,-9.6],"recall":[-22.1,-11.2],"victory_sting":[-17.9,-11.2],"defeat_sting":[-17.2,-10.5]},"battles":[["early",-19.6,2.3,-6.9,-24.4,-20.7,0,0,1.6],["late",-17.5,1.4,-4.9,-22.3,-18.4,0,0,2.6],["late4x",-16.7,1.3,-4.5,-19.2,-18.4,0,0,3.4]],"repeat":{"sentry_fire late, 11.2/s":[4.3,-25.7],"hit_kinetic late, 3/s":[3.9,-34.9],"hit_energy late, 15.8/s":[-1,-39.8],"heavy_step late, 6.8/s":[2.8,-29.6],"death_small late, 3.3/s":[1.4,-34.6],"death_medium late, 0.8/s":[0.3,-32],"explosion_medium late, 4.4/s":[-2.2,-26.9],"arc_zap late, 1.7/s":[1.1,-27.1],"spawn late, 1.3/s":[-1.1,-34.9],"sentry_fire 20/s, one tower group":[5.9,-24.2],"hit_kinetic 16/s, one tower group":[6.4,-32.5]},"voice":{"vesta":[6,-5],"rook":[4.7,-5.2],"atlas":[5.2,-5],"cantor":[4.9,-5.2],"system":[5.9,-5.1]},"cut":{"alarm_core":-0.5,"core_grab":9.1,"core_lost":6.7,"wave_horn":8.1,"ability_ready":3,"ui_error":-0.7,"ui_click":-21.5,"orbital_strike":18}} -->
