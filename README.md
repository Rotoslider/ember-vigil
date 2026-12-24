# EMBER VIGIL

A 3D core-defense tower defense game for one player, in the browser, with local AI in the loop.

You are the Warden of a Vigil station. The station's Ember cores sit in the Hearth; the Chorus comes
for them wave after wave. A carrier that is killed drops its core, and the core drifts back toward
the Hearth, where another enemy can pick it up on the way. A core is lost only when it is carried
off the map.

- **11 towers, three marks each**, 15 enemy kinds, three abilities, a tech tree, mutators.
- **Campaign** of 13 hand-built missions over five biomes (jungle, glacier, desert canyon, volcanic
  foundry, orbital station), **skirmish** on generated maps, four difficulties (Recruit to Nightmare).
- **AI characters that actually think** (optional, runs on your own machines):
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

Requirements: Node 22 or newer, and a browser with WebGL2 (Chrome or Edge recommended) on a
discrete GPU.

```bash
npm install
```

```bash
npm run build
```

```bash
npm start
```

Then open http://127.0.0.1:8787. `npm start -- --dev` runs with hot reload instead.

## AI services (optional)

The game server proxies three services, all on your own network; nothing leaves it.

| Service | What it needs | Used for |
|---|---|---|
| LLM | any OpenAI-compatible chat endpoint (LM Studio, Ollama, llama.cpp, vLLM) | the Cantor's waves, VESTA and ROOK replies, ATLAS campaigns |
| TTS | an OpenAI-style `/v1/audio/speech` endpoint | character voices |
| STT | a transcription endpoint | talking to VESTA (hold `V`) |

The committed `config/ai.config.json` points at the author's LAN. Put your own addresses, model and
voice names in `config/ai.local.json` (same shape, only the keys you change), or switch services off:

```bash
EV_LLM_URL=off EV_TTS_URL=off EV_STT_URL=off npm start
```

Details: [server/README.md](server/README.md).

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
