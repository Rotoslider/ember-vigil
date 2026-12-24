# EMBER VIGIL

A 3D core-defense tower defense game for one player, in the browser, with AI in the loop if you want it: on your own computer, or from a provider
you choose.

You are the Warden of a Vigil station. The station's Ember cores sit in the Hearth; the Chorus comes
for them wave after wave. A carrier that is killed drops its core, and the core drifts back toward
the Hearth, where another enemy can pick it up on the way. A core is lost only when it is carried
off the map.

- **11 towers, three marks each**, 15 enemy kinds, three abilities, a tech tree, mutators.
- **Campaign** of 13 hand-built missions over five biomes (jungle, glacier, desert canyon, volcanic
  foundry, orbital station), **skirmish** on generated maps, four difficulties (Recruit to Nightmare).
- **Replay**: a new skirmish map every day ("Today's vigil"), challenge codes that give a friend the
  same map and rules, 14 mutators, endless runs, and expansions: whole new campaigns written on request.
- A colour-blind mode with second cues, subtitles for every spoken line, and a "Hold frame rate"
  setting that lowers the battlefield resolution when the graphics card falls behind.
- **AI characters that actually think** (optional; you choose where they run):
  - **VESTA**, your tactical advisor: ask her anything by typing or by voice, or give her build
    orders in plain language.
  - **ROOK**, engineering, with opinions.
  - **The Cantor**, the voice of the Chorus: an LLM-driven adversary that reads how you defend and
    writes the next wave against it, and remembers you between missions.
  - **ATLAS**, who writes whole new campaigns (maps, waves, story) on request.
- Everything is original and generated in this repository: the models are built by Blender Python
  scripts, materials, terrain, effects, sound and music are procedural. No downloaded assets.

Without any AI service the game is complete: scripted wave directors, written lines and text
comms take over.

## Run it

Requirements: [Node.js](https://nodejs.org) 22 or newer, and a browser with WebGL2 (Chrome or Edge recommended) on a
discrete GPU. Allow 1.5 GB of disk space: the game with its models is about 550 MB, its history about as much again, and
`npm install` adds 300 MB.

Get a copy and go into its folder. `<address>` is the address of this repository; `--depth 1` leaves the history out and halves the download.

```bash
git clone --depth 1 <address> ember-vigil
```

```bash
cd ember-vigil
```

Then, the first time:

```bash
npm install
```

```bash
npm run build
```

```bash
npm start
```

Then open http://127.0.0.1:8787 (`npm start` prints the address). Leave the window with `npm start` open while you play; `Ctrl-C` in it stops the game.
The next time, `npm start` is enough.

If it says that port 8787 is in use, the game may already be running in another window. Otherwise give it another port, on any system:

```bash
npm start -- --port 8900
```

and open http://127.0.0.1:8900. The environment variable `EV_PORT` does the same. `npm start -- --dev` runs with hot reload instead.

## AI services (optional)

Nothing is set up in a fresh copy, and nothing is contacted: the game plays fully with written lines, scripted waves and text. Three
services add to it, each on its own, chosen in the game under **Settings, Minds, AI services**:

| Service | Used for | Free, on your own computer | Online, with your own key |
|---|---|---|---|
| Language model | the Cantor's waves, VESTA's and ROOK's replies, ATLAS campaigns | LM Studio, Ollama, llama.cpp, vLLM | Anthropic, OpenAI, Google Gemini, OpenRouter, Groq, Mistral, xAI |
| Voices | the characters speak | your browser's voices, Kokoro, Speaches, Chatterbox, LocalAI | ElevenLabs, Google Gemini |
| Hearing | talking to VESTA (hold `V`) | your browser's recognition, Speaches, whisper.cpp, LocalAI | Groq, OpenAI |

Any other server with an OpenAI-style interface works through "Another server". Keys stay on the computer that runs the game and are sent
only to the provider they belong to. What is sent to whom, step-by-step setups and how much a mission uses:
[docs/AI_SERVICES.md](docs/AI_SERVICES.md). Configuration by file or environment variable: [server/README.md](server/README.md).

## Controls

| | |
|---|---|
| Camera | `W A S D` or arrows pan (`Shift` faster), `Q E` rotate, wheel zooms toward the cursor, middle-drag pans, right-drag orbits, screen-edge pan (optional) |
| Build | `1`–`9`, `0`, `-` pick a tower, click a pad to place, hold `Shift` to keep placing (drag for a row), `Esc` or right-click cancels |
| Tower | click to select, `U` upgrade, `X` or `Delete` sell, `T` targeting mode |
| Abilities | `Z` Orbital Lance (click to fire along the road, or press and drag to set the direction), `C` Overclock, `B` Recall Pulse |
| Time | `Space` pause, `]` faster, `[` slower, `N` call the next wave early, `R` rewind to checkpoint |
| Comms | `Enter` type to VESTA, hold `V` to talk, `H` jump to the Hearth |
| Other | `F3` frame rate, `Esc` pause menu |

## For developers

- [docs/DESIGN.md](docs/DESIGN.md): the game. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): the
  modules and how to verify work. [docs/ASSET_SPEC.md](docs/ASSET_SPEC.md): the model contract.
- `npm run typecheck`, `npm test`. `npm run e2e` plays the whole game in Chrome with a real mouse and keyboard
  ([docs/QA.md](docs/QA.md)); `npm run e2e -- --only by-hand` runs one journey.
- `npm run models` rebuilds every model from the scripts in `assets/blender` (needs Blender 4.5).
- `npx tsx tools/balance/run.ts` plays the game headless with bots and prints win rates.
- Dev pages (with `npm start -- --dev`): `/dev/mission.html` (battle sandbox), `/dev/world.html`
  (biomes), `/dev/zoo.html` (every model in motion), `/dev/viewer.html`, `/dev/ui.html`.

## Licence

MIT, see [LICENSE](LICENSE).
