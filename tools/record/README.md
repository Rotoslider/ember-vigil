# Video recorder

Films the game from small scripts, headless, with sound, and cuts the clips into finished videos. Everything it writes goes under
`videos/` (ignored by git). Needs Google Chrome, a graphics card, and ffmpeg with `libx264`; intermediates use NVIDIA's encoder (`hevc_nvenc`).

```bash
npm run record -- tools/record/scenes/battle.mjs            # film a scene → videos/clips/battle.mkv, .wav, .json
node tools/record/narrate.mjs tools/record/scripts/reel.json  # speak a script → videos/narration/reel/
node tools/record/edit.mjs tools/record/edits/reel.mjs        # cut the video → .mp4, .srt, .json (add --draft to judge the cut quickly)
node tools/record/voicechain.mjs reel --url http://127.0.0.1:5173  # the same lines as they sound in the game (needs a dev server) → videos/narration/reel-comms/
node tools/record/thumbnail.mjs battle out.jpg --at 12 --title "Hold the *Hearth*"
node tools/record/measure.mjs pacing|sync|loudness <file>
python3 tools/record/flashes.py <file> --over                  # flashes that could harm people with photosensitive epilepsy (needs numpy; indicative)
```

Each program prints its options at the top of its file.

## Two ways to film

- **`exact`** (default). The clock of the page is turned by hand, 1/60 s per picture: the battle, the camera, particles, shaders, menus,
  CSS animation (from its first moment, however long something loads), timers *and the sound*. Every picture is waited for, so there are no dropped or repeated frames at any size, on a busy
  machine too; the price is time (6 to 22 pictures a second at 2560x1440, by the load of the machine, see [NOTES.md](NOTES.md)). Mouse and keyboard are real browser
  input. Works for the whole game: menus, interface, voices, up to 3840x2160 ultra.
- **`live`** (`--mode live`). The game runs in real time and is filmed as it goes. Only as smooth as the machine is free: every frame the
  game misses shows as a repeated one, and the `.json` counts them. **For drafts, at 1920x1080 at most.** It has not reached 60 pictures a second in
  a battle here (about 55 to 58 at 1920x1080, 25 to 44 at 2560x1440). Everything that is published should be filmed in `exact`.

In `exact` mode the replies of language model and voices are held back until as much *video* time has passed as they really took, so
nobody seems to think faster than they do. Loading (network, shaders) is not on the clock: it looks shorter than it is.

A clip is a video without sound (`.mkv`), the sound (`.wav`, 48 kHz float) and a `.json` with size, length, named moments and measurements.
`repeated` in it is counted, but means two things. In `live` it is the frames the game missed. In `exact` none can be missed: it is the pictures that are byte for byte
the one before, because nothing on the page moved (the black opening of the start-up, a still page). `measure.mjs pacing` counts again in the finished file.

`npm run record -- tools/record/scenes/clock.mjs` tests the hand-turned clock: it fails if any kind of animation moves by itself.

## Scene scripts

A module that exports `default async function (s)` and `options` (`name`, `size`, `mode`, `ai`, `seed`, `quality`, `maxMinutes`, `initScripts`).
Examples in `scenes/`. Everything takes time on the clock of the video; `--set name=value` arrives as `s.set.name`.

| | |
|---|---|
| Clips | `record(name, { grab, quality })`, `cut()`, `mark(label)`. A scene may make several clips. What happens between them is not filmed. `grab: 'canvas'` takes the 3D picture as RGB without loss, with no interface, pointer or captions |
| Game | `open(url)`, `ready()`, `screen('title')`, `eval(fn, arg)` in the game's page, `sim(fn)`, `settings({…})`, `speed(1…8)`, `pause(on)`, `bot('competent')`, `hud(on, fadeSeconds)`, `fast(fn)` (off camera: 8x and big steps), `slowCard({ full, helps })` (exact mode: the game believes in a slower graphics card, so that the frame-rate badge and "Hold frame rate" can be shown; label it as simulated) |
| Time | `wait(sec)`, `waitGame(sec)`, `until(fn, { arg, timeout })`, `over(sec, k => …)` |
| Side by side | `h = spawn(fn)` then `await join(h)`, or `await all(fn, fn)`. Do not `await` a spawned promise directly: the clock waits for every running part |
| Pointer | `move(at)`, `click(at, { button })`, `drag(from, to)`, `wheel(notches)`, `showPointer(on, scale)`, `placePointer(at)` |
| Keys | `key('u', { hold })`, `type('text')` |
| Places | `[x, y]` (pixels, or 0…1), `'css selector'`, `{ button: /Campaign/ }`, `{ text }`, `{ cell: [cx, cz] }`, `{ tower: 'last' }` or a kind, `{ enemy: 'any' }` or a kind, `{ world: [x, y, z] }`; `pads('sentry')` lists free pads the pointer can reach |
| Camera | `camera.to(key, sec)`, `camera.path([{ t, at, distance, yaw, pitch, fov }, …], { ease, lag })`, `camera.orbit({ at, distance, pitch, speed })`, `camera.follow(at, …)`, `camera.set(key)`, `camera.release()`. `at`: `'hearth'`, `'entrance'`, `'exit'`, `{ x, z }`, `{ cell }`, `{ tower }`, `{ enemy: 'any' \| 'carrier' \| kind }`, `{ core: 0 }`. Angles in degrees; `turn: 360` in a key goes round. `ease`: `crane`, `smooth`, `linear`, `in`, `out`; `lag`: seconds behind something that moves |
| Words | `title({ kicker, title, sub, logo, solid }, sec)`, `lower({ kicker, title, sub }, sec)`, `caption(text, sec, { who: 'vesta' })`, `punch('BIG *WORDS*', sec, { sub })`, `keyHint('U', 'Upgrade', sec)`. `chapter` (`title`, and `ask`: a second line that comes `askAt` seconds later) and `lines` (`text`: a list; `x`, `y`: its middle) are for the edit. Options for all: `tone`, `size`, `y`, `x` |

Words can be filmed with the scene or added in the edit; they are drawn by the same code (`page/overlay.js`). **Prefer the edit**: they can be
changed without filming again, and are sharp at the size of the finished video.

### AI services and privacy

The recorder builds the game and serves it on port 8811 (`--port`, `EV_PORT`) with its own empty saves in `videos/.work` (`EV_DATA_DIR`), never `data/`. Several productions at once: give each its own build (`EV_DIST` with `--no-build`), port and `EV_DATA_DIR`.
`ai: 'voices'` (default) uses the voice service of this computer, `'full'` the language model too, `'none'` behaves like a fresh copy.
**The AI services screen shows addresses: film it only with `ai: 'none'`**, and point services at a stand-in on 127.0.0.1 (`tools/e2e/providers.mjs`).

## Edit lists

A module with a `default` export, or JSON. Example: `edits/reel.mjs`.

```js
export default {
  name: 'my-video', size: '2560x1440',      // or 3840x2160, 1920x1080, 1080x1920
  clips: [
    { card: 'title', logo: 44, sub: 'A tower defense', sec: 4, into: { sec: 0.6 } },         // cross-fade into the next; without `into`: a cut
    { src: 'battle', in: 'fight-0.5', out: 'fight+8' },                                        // seconds, or a mark of the clip
    { src: 'battle', id: 'quick', speed: 4, gain: -6 },                                        // speed; whole numbers from 3 up blend the pictures
    { src: 'flight', crop: [{ t: 0, x: 0.3, y: 0.5, zoom: 1 }, { t: 4, x: 0.7, zoom: 1.5 }] }, // a moving window of the output's shape
    { src: 'vertical', fit: 'blur' },                                                          // or 'contain'; default: fill and cut off
    { src: 'low', split: { src: 'ultra', at: 0.5 } },                                          // comparison, left and right
    { src: 'battle', id: 'inset', layers: [{ src: 'battle', in: 'same', crop: { x: 0.1, y: 0.17, w: 0.2, h: 0.32 }, box: [0.05, 0.55, 0.9, 0.35], from: 1, to: 4 }] }, // the wave panel, enlarged
  ],
  captions: [{ kind: 'lower', at: 'battle+0.5', sec: 4, title: 'First Light' }],               // title, lower, caption, punch, key
  narration: { script: 'reel', lines: [{ id: 'vigil', at: 'flight+1' }, { id: 'next', gap: 0.5 }], burn: false },
  music: [{ src: 'music-combat', at: 0, until: 'end', gain: -9, fadeIn: 1, fadeOut: 3 }],
  duck: { music: 13, game: 10 },            // dB down under the narration
  loudness: -14, crf: 17, fadeIn: 0, fadeOut: 1,
  clipsIn: 'videos/test/raw', outIn: 'videos/finished',
};
```

`peak` (default -1.5) is the true peak of the mix before AAC, which can add more than 1 dB: a long, loud video needs `peak: -2.6` to stay below -1 dBTP. `mute: true` on a clip leaves its sound out. `fadeIn` and `fadeOut` of the list fade the picture and the whole mix; `fadeOutSound` gives the sound a longer end than the picture.

Times: seconds, `'clip+1.5'`, `'clip:mark-0.2'`, `'clip:end'`, `'line:vigil:end+0.3'`, `'end'`. `box` is left, top, width, height as shares of the picture.
`crop` is `{ x, y, zoom }` or `{ x, y, w, h }`: `x`, `y` the middle, `w`, `h` shares of the source. **Nothing is ever stretched**: an inset shows its whole `w` x `h` cut-out, as large as fits in the
middle of its `box` (the frame shrinks to it); with only `w`, or `zoom`, the cut-out takes the shape of the box. An inset fades in and out in 0.25 s; `fade: 0` for halves of a comparison. For a whole clip the cut-out grows to the shape of the video, or the edit stops with a message.
`y` (0…1 from the top) moves a caption: over the interface a `lower` or `caption` needs it, e.g. `y: 0.42`, or it covers the comms panel.
Transitions: any `type` of ffmpeg's `xfade` (`fade`, `fadeblack`, `wipeleft`, …). `turns: [3.57]` on a narration line says where its second (third…) subtitle is heard to begin. `burn: true` puts the narration on the picture as captions; the `.srt` comes anyway.
`scenes/music.mjs` records music beds from the game (`--set state=combat,sec=90`).

The finished file: H.264 High, yuv420p, BT.709, closed groups of half a second, CRF 17 slow, AAC 384 kbit/s 48 kHz, -14 LUFS, true peak below -1 dBTP, index in front.
`--draft` is half the size and quick. `--gpu` does the last encode on the graphics card, for long videos.

## Vertical videos

Film the game in a portrait window: `size: '1080x1920'`, `await s.hud(false, 0)`, and a camera that stays by the fight (`scenes/vertical.mjs`). It is sharper
and better framed than a strip out of a landscape clip. Filming at 2160x3840 and finishing at 1080x1920 is finer still, and slower. The interface is made for wide screens and its text is
too small on a phone in this shape: leave it off and say it with `punch` captions. To show a part of the interface, film landscape and enlarge that part with a `layers` inset.
In this shape words keep to the middle of the picture (about 82% of the width for `punch`), clear of the buttons a phone app lays along the edges.

## Files

`record.mjs`, `narrate.mjs`, `voicechain.mjs`, `edit.mjs`, `thumbnail.mjs`, `measure.mjs`: the programs. `lib/`: `stage` (server, browser, clock), `scene` (the verbs),
`receiver` (pictures and sound into files), `picture`, `sound`, `cards`, `srt`, `measure`. `page/`: what runs in the browser: `clock` (time by hand), `host`
(the page around the game), `overlay` (pointer and words), `camera`, `tap` (sound of live recordings).

`videos/.work` holds the build, the recorder's saves and drawn cards; it may be deleted at any time.
