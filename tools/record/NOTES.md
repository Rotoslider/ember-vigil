# Notes on the recorder

What was tried, what was measured, and what the tools cannot do. All numbers are from 24 December 2026 on the owner's workstation (12 cores,
RTX PRO 6000), **while other people's browsers and tools were using the same computer** (load average 12 to 44, graphics card 25 to 85% busy with
other work). On an idle machine everything is faster; the results of the exact mode do not depend on it.

## How a picture gets out of the browser

| Tried | Result |
|---|---|
| `Page.captureScreenshot`, PNG | 734 ms a picture at 2560x1440, over 3 s at 3840x2160 |
| the same, `optimizeForSpeed` | about 205 ms; JPEG at quality 100: 110 ms, with JPEG losses |
| `VideoFrame` of the canvas, `copyTo` RGBA | 40 ms at 1440p, 3D picture only |
| `gl.readPixels` | 24 ms at 1440p, 3D picture only. Kept as `grab: 'canvas'` |
| Tab capture (`getDisplayMedia`) read with `MediaStreamTrackProcessor` | the whole page, uncompressed I420, BT.709, copied in 1 to 3 ms. **Chosen** |
| `MediaRecorder`, `VideoEncoder` | not built: Chrome on Linux offers no hardware encoder here (`isConfigSupported` says no for H.264, HEVC, AV1), and raw frames made it needless |

Traps on that road:

- **Which frame is this?** The stream says when a picture was taken, not what it shows. So the page is 16 pixels taller than the video and carries the
  number of the frame there as a bar code, in the same commit as the frame itself. The strip is cut off when the pixels are copied.
- **`--use-fake-ui-for-media-stream` hands out a fake screen** instead of the tab. `--auto-accept-this-tab-capture` is the right flag.
- **The capture shrinks the picture** when its buffers are not returned at once. A worker reads all the time, and pictures of a wrong size are refused and counted (`undersized`).
- **Getting the pixels to ffmpeg.** `fetch` with a body ran at about 10 MB/s, because the automation protocol copies every request; as a Blob about 100 MB/s; 1440p60 needs 330.
  The worker now writes into a ring of 12 slots in a file of the browser's private file system, with the profile in `/dev/shm`, and Node reads the same file: 2.1 ms for a 1440p frame, 4.5 ms for 4K.
- A change of the host's network aborts requests, even to this computer. Small requests are asked again.

## Time by hand (`page/clock.js`)

Timers, `requestAnimationFrame`, `performance.now`, `Date`: replaced. CSS animations and transitions: the browser's own clock for them is stopped
(`Animation.setPlaybackRate` 0 over the automation protocol, which also holds for every page opened later), they are found with `document.getAnimations()`, paused, and moved on
by 1/60 s each picture, finished when their time is up so that their events fire. **CSS and DOM can be stepped**, so exact recordings include menus and interface.
Sound: the page gets an `OfflineAudioContext` in place of its `AudioContext`; it renders up to the new time and is suspended there, so a sound starts in the very frame that causes it.
The game needed no change for any of this. The same seed gives nearly the same take, not exactly: what is loaded and decoded in real time arrives a frame sooner or later. A canvas take and a page take
of one scene had the same colours and the same enemies in the same places.

**Why the browser's animation clock has to stand still.** At first it ran, and animations were only taken over at the end of each picture. While the game loads, one picture can take seconds: the
strike-up of the logo ran in real time meanwhile, was put back to its start if it was still going, and was lost if it had ended. Measured in three start-up takes: 517 to 650 ms ran away. A letter ends
2.70 to 3.33 s after the screen comes, so a gap of 3.3 s gives a finished "EMBER VIGI" with only the L still to come, which is what one take showed. Now: 0 ms in five takes, two of them with 24 busy
processes beside them, with up to 1.7 s of real time passing before the takeover. The ignition looks the same in all of them and in the clip of the reel. What still differs from take to take is when the 3D world
appears behind the logo (it depends on loading), and so the length: 13.7 to 14.0 s. The recorder checks the browser's clock at every picture and stops the take if it has moved. `scenes/clock.mjs` tests
keyframes, delays, transitions, script animations, smooth scrolling and end events against page time (within 0.6 px of 1000) with a gap of 1.5 s of real time.
Smooth scrolling (`scrollIntoView`) is walked by hand too, in 300 ms; `scrollTo` and `scroll-behavior` in CSS are not (the game uses neither).

## Measurements

| | Exact | Live |
|---|---|---|
| Pictures, 1280x720 test card, 12 s | 720 of 720, 0 repeated; 32 a second | three takes: 145 of 700, 201 of 710 and 37 of 713 repeated |
| Speed at 2560x1440 with interface | 22 pictures a second at load 13, 14 at load 20, 6 at load 35 (real time is 60) | battle, two takes at load 30: about 8 new pictures a second, 1465 of 1676 and 1362 of 1584 repeated; unusable |
| Speed at 3840x2160 ultra | 5.6 pictures a second at load 30 | not tried |
| Speed at 1080x1920 | 10 pictures a second | |
| Sound to picture (flash and beep once a second, 12 of 12 found) | +0.02 ms, the same every time; the same in the finished file after the edit | median -4 ms, from -39 to +33 ms, on the test card. In the starved battle takes the sound drifted by 340 and 455 ms |

Pacing of the finished clips (`measure.mjs pacing`; the picture always moves): battle, flight and vertical 0 repeated, longest run 0, `mpdecimate` drops 0. In the start-up clip 2 or 3 repeated pictures,
within the first few, before the page has drawn anything (`repeatedAt` in the `.json`: pictures 1 and 2), and 4 that `mpdecimate` calls alike.

In live mode the recorder catches every frame the game paints (captured = painted in all takes); what is missing is what the machine did not paint. Frames are placed on the 60 Hz grid by
the browser's own frame time, and holes repeat the picture before. At 1920x1080 and load 33 the game painted 6.4 frames a second
without the recorder's capture and 7.4 with it, so the capture is not what slows it down. **No live take of a battle reached a clean 60.** Whether an idle one holds
1440p60 with the capture running is not known. The recorder says so itself when a live clip is not good enough.

Live battle takes at lower load (8 to 14), graphics card shared:

| Size | New pictures a second | Repeated | 99% of frame times under | Worst |
|---|---|---|---|---|
| 1920x1080, independent check | 57.9 | 43 of 1210 | 33 ms | 67 ms |
| 1920x1080, two takes (longer scene, camera moves) | 55.8 and 54.6 | 107 of 1534, 139 of 1537 | 33 ms | 117 and 100 ms |
| 2560x1440, independent check, three takes | 24.6, 32.8, 30.8 | 727 of 1233, 560 of 1235, 604 of 1241 | | |
| 2560x1440, one take | 44.4 | 399 of 1531 | 50 ms | 83 ms |

The sound drifted by 1 to 4 ms in the last three of ours. An idle machine has still not been tried.

## Known limits

- ffmpeg's AAC encoder replaces noise by made-up noise (`aac_pns`), which put a peak 2.6 dB over the mix in one film (short-cores: mix -3.1, file -0.5 dBTP). `edit.mjs` switches it off: the same mix then gave -2.7 dBTP.
- Fights flash. A unit under constant fire stays bleached by its hit flash, the bolts of a carrier light the deck pink twice a second, and the Orbital Lance is half a second of white. For a phone film: `calmLights`,
  `calmCores` and `bossAtTheCage` in `scenes/short-cores/staging.mjs` (they turn down lights and bloom of the take, not the effects), more distance, a cut over the white; then check with `flashes.py`.
- The cage from close by flickers too: the lamp in every Ember quivers, and there are more lamps than the card may light at once, so they take turns. `steady` in `scenes/the-vigil/common.mjs` holds them still
  (a close picture of one Ember: 50% of the picture flashing before, 2% after); `calm` there takes the flash of light out of the small bolts of a carrier.
  Every Ember also throws a star of rays twice a second, all of them in the same picture; `unbeat` leaves the star out and puts their other effects out of step
  (a close picture of one Ember: its brightness rose by about 15% twice a second before, by 2.4% at most after).
- The graphics card's decoder (`-hwaccel auto`) once gave green blocks from a jump into a clip to its next key picture (36 pictures, one half of a comparison in settings, on a busy card), and ffmpeg reported nothing. The raw clip was sound.
  The edit now decodes with the processor (`EV_HWACCEL=auto` brings the card back). Look through every finished film for it: `python3 tools/record/green.py <file>`.
- ffmpeg's `deflicker` gave black pictures here in the modes tried (`gm`, 20 and 40 pictures).
- Exact takes are slower than real time: at 1440p count on 3 to 10 minutes for each minute of video, by the load of the machine.
- Loading, shader compilation, workers and network are not on the clock; a loading screen is over sooner in the video than in life.
- The browser's own speech (a voice option of the game) cannot be recorded: it does not go through the page's sound. The microphone is not there either.
- Page captures are 4:2:0 before the first encode, as the finished video is. `grab: 'canvas'` keeps RGB, without interface, and needs the processor to encode.
- A sound context holds at most `maxMinutes` (30) from the start of the page. A longer film is several clips.
- `quality: 'high'` (default) is constant quality 6, not lossless: 1440p battle takes about 65 MB a second of video. `lossless` exists for short takes.
- An animation the page itself pauses in CSS (`animation-play-state`) would go on after it has been taken over. The game has none.
- `box`, `crop` and `split` do not move, except `crop` of the clip itself. No beat matching, no titles in 3D.
- The final encode (`libx264`, slow) is the longest step of an edit under load: 30 s at 1440p60 took 11 minutes at a load of 30 to 40. `--gpu` does it on the card.
- Below 60 pictures a second nothing is accepted as a source; slow motion below 1x repeats pictures. For real slow motion film with a lower game speed or step.
- The recorder needs Linux or something close to it for the fast path (`/dev/shm`); elsewhere the profile goes to the temporary folder. Only Linux was tried.
- Voices may belong to somebody (docs/VOICES.md): publishing a video publishes them.
