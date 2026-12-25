# EMBER VIGIL — Game Design

A single-player 3D tower defense game. Original IP. Inspired by the *genre mechanics* of
classic core-defense TD games (cores that are carried off and float home when the carrier
dies, mazing on open ground, three-tier towers) but with its own fiction, roster, maps, art
and one big new idea: **the enemy and your allies are real AIs** (a language model, voices and hearing that the player
chooses: on the player's own computer or from a provider).

Do NOT copy names, characters, levels, art or lines from any existing game.

---------------------------------------------------------------------------------------------

## 1. Fiction

- **The Vigil** — a chain of remote *Hearth stations* on hostile worlds. Each Hearth holds
  **Ember cores**: seeds of stellar plasma that power the colony shield lattice.
- **The player** is the **Warden** of a Hearth.
- **The Chorus** — a hive intelligence that "sings" across subspace. It harvests Embers to add
  voices to its song. It *listens and learns*: every battle it studies the Warden and adapts.
  Its mouthpiece is **the Cantor** (layered, many-voiced, patient, unnervingly polite).
- **VESTA** — the Hearth's tactical AI. Calm, warm, exact. Briefs, warns, answers questions,
  executes spoken/typed orders.
- **ROOK** — the engineering/logistics AI. Dry, sardonic, loves the hardware, hates waste.
- **ATLAS** — the survey AI. Charts new worlds (skirmish maps) and writes expansions.

Visual identity: player tech = dark gunmetal + warm white hull paint, **cyan** and **amber**
emissives. Chorus = iridescent black-violet chitin, bone-white ridges, **magenta/violet**
resonant crystal organs. Ember cores = small blazing **amber-gold suns** in a cage of rings.

## 2. Core loop (rules)

- The map is a grid of 4 m cells. Enemies spawn at **entrances**, walk to the **Hearth**
  (core housing), grab Ember cores and carry them to an **exit**.
- **Cores**: a carrier that dies drops its core(s). A dropped core hangs for ~1.5 s, then
  **floats slowly home along the path**. Any enemy with free carry capacity that comes within
  reach of a dropped/floating core grabs it and turns for the exit. A core that reaches an exit
  is **lost**. Lose all cores = defeat. Survive all waves with ≥1 core = victory; medal by cores kept.
- **Building**: towers go on build pads (`B`) or open floor (`o`). Towers on open floor block
  movement — the player can **maze**, but can never fully seal a route (placement is refused).
- **Towers** have 3 marks (Mk I → II → III); building/upgrading takes a few seconds; selling
  refunds 75%.
- **Flux** (resource): from kills, wave-clear bonuses, and **interest** on banked flux
  (rate scales with cores still safe at the Hearth).
- **Waves**: countdown between waves; the player may call the next wave early for bonus flux.
  Game speed: pause / 1x / 2x / 4x. **Checkpoints** at each wave start (rewind).
- **Warden abilities** (cooldowns): *Orbital Lance* (line strike), *Overclock* (area fire-rate
  boost), *Recall Pulse* (all loose cores rush home).
- Flying enemies ignore the maze and follow **air lanes**.

## 3. Towers (11)

All have a signature emissive color and a silhouette readable from the top-down camera.
Mk II/III must be visibly bigger/meaner (extra barrels, armor, coils, glow) — not recolors.

| id | Name | Role | Attack | Dmg type | Targets | Look |
|----|------|------|--------|----------|---------|--------------|
| `sentry` | Sentry | Cheap rapid-fire all-rounder | twin autocannon, tracers | kinetic | ground+air | Compact armored turret on a swivel ring; twin (Mk III: quad) barrels with recoil sleeves, ammo drum, shell-eject port. Cyan sight glow. |
| `scorch` | Scorch | Short-range crowd burner | plasma flame cone, burn DoT | thermal | ground | Squat tank-bodied thrower; twin fuel bottles, pilot-light nozzle with heat shroud and cooling fins. Orange glow. |
| `lance` | Lance | Sustained single-target beam, damage ramps on one target | continuous beam | energy | ground+air | Tall slender focusing spire: lens stack in a gimbal fork, capacitor rings. Red-magenta beam, white core. |
| `stasis` | Stasis | Slows everything in radius | aura | — | ground+air | Low wide emitter: three curved arms around a suspended slow-rotating ring/orb. Blue-violet glow. |
| `rail` | Rail | Long-range armor-piercing line shot | piercing hitscan slug | kinetic | ground+air | Long twin-rail barrel on a heavy counterweighted mount, capacitor banks, recoil spade. Electric-blue rail glow. |
| `quake` | Quake | Ground pulse hitting all ground units around it; hits burrowed | radial pulse, stagger | seismic | ground | Pile-driver: heavy piston hammer inside a tripod frame, ground plate; slams down. Amber warning lights. |
| `mortar` | Mortar | Very long range arcing splash, has min range | lobbed plasma shell | explosive | ground | Stubby wide-bore angled tube on a rotating armored carriage, shell hoist. Green-teal shell glow. |
| `javelin` | Javelin | Anti-air missile battery (air only; Mk III can also hit ground) | multi-lock homing missiles | explosive | air | Boxy 2×3 (Mk III 3×4) missile cell pod on an elevating arm, radar dish. Yellow glow. |
| `arc` | Arc | Stores charges while idle, releases chain lightning; shreds shields | chain lightning | electric | ground+air | Tesla coil: stacked toroids on a ceramic insulator column, orbiting capacitor spheres. White-cyan arcs. |
| `beacon` | Beacon | Support: reveals cloaked, marks enemies (+damage taken), +bounty for kills in range, small range buff to adjacent towers | aura | — | — | Comms mast: rotating dish/antenna array, holo-ring projector. Soft gold glow. |
| `dronebay` | Drone Bay | Launches autonomous Warden drones that hunt core carriers and **tow loose cores home faster** | drones | energy | ground+air | Hangar pad with iris hatch and 2–4 docked quad-fan drones, landing lights. Green glow. |

## 4. The Chorus (15 enemy types)

Bio-crystalline arthropods. Rigid exoskeleton segments (we animate them procedurally:
leg IK gaits, bobbing, tail/jaw secondary motion), glowing resonant crystals that pulse.

| id | Name | Size | Locomotion | Gimmick |
|----|------|------|-----------|---------|
| `skitter` | Skitter | small | 6 legs, fast | Basic swarm unit. |
| `thrall` | Thrall | medium | 4 legs | Standard line infantry. |
| `husk` | Husk | large | 6 legs, slow | Heavy armor plates; shrugs off kinetic. |
| `dart` | Dart | small | 2 legs (raptor), very fast | Core snatcher; first to reach loose cores. |
| `warder` | Warder | medium | 4 legs | Projects a shield dome over nearby allies. |
| `mender` | Mender | medium | hover (floating jelly-crystal) | Heals nearby allies. |
| `shade` | Shade | medium | 4 legs, low/sleek | Cloaked until revealed (Beacon) or very close to a tower. |
| `brood` | Brood | large | 6 legs, bloated egg-sac abdomen | Bursts into skitters on death. |
| `wisp` | Wisp | small | fly (4 crystal wings) | Fast light flyer. |
| `manta` | Manta | large | fly (ray-shaped glider) | Armored heavy flyer. |
| `crusher` | Crusher | huge | 4 massive legs | Enormous HP; carries 2 cores. |
| `hexer` | Hexer | medium | hover, tendrils | Periodic jamming pulse disables nearby towers briefly. |
| `burrower` | Burrower | large | burrow (worm/drill head) | Tunnels under the maze (untargetable except by Quake), surfaces near the Hearth. |
| `cantor` | Cantor | boss | 6 legs, cathedral-organ crystal back | Boss: shield phases, summons, carries 3 cores, *speaks*. |
| `seraph` | Seraph | boss | fly, 6 wings, halo crystal | Flying boss: bombards (jams) towers below. |

Defense model: `hp`, `armor` (flat reduction vs kinetic/explosive hits), `shield` (regenerating
absorb pool; electric ×2, energy ×0.5 against shields), per-type resist multipliers.
Statuses: slow, burn, shock (stun), marked (+dmg taken), jammed (towers).

## 5. The AI layer (the point of this game)

Three LLM-driven roles. **The game never blocks on AI**: every call is async with a timeout
and a deterministic fallback, and the whole game is fully playable with AI offline.

1. **The Chorus Director** — between waves it receives a battlefield report (your towers and
   where they are, what killed its units, which lane leaked, core status, its remaining
   budget, its memory of you) and composes the next wave: unit mix, entrances, timing, plus
   **stratagems** (shield escort, decoy feint, EMP storm, spore fog, burrow strike, air raid,
   blitz, relay runners, tower hex, enrage). It returns its *intent* and a spoken **taunt**.
   Budgets keep it fair; a validator repairs/rejects bad plans; a heuristic adaptive director
   is the fallback. After the battle you can read its reasoning in the debrief.
2. **Nemesis memory** — after each mission the Chorus writes a short memory about how you
   play. It persists on disk and is fed into future battles, so it counters your habits and
   brings up old fights.
3. **VESTA / ROOK** — context-aware comms from live game state (not canned barks), pre-wave
   intel on what the Chorus is likely sending, answers to typed or spoken questions
   (push-to-talk → STT), and **voice/typed orders** via tool calls ("upgrade the rail towers",
   "sell the scorch by the north gate", "what should I build?").
4. **ATLAS** — designs skirmish maps (LLM-authored layout + theme + name + lore, validated and
   repaired, procedural fallback) and writes **expansions**: multi-mission mini-campaigns saved
   to disk.

Voices come from the service the player chose (with delivery cues where it takes them, cached to disk),
with radio/alien processing in WebAudio. No voices → subtitles only (the browser's own voices can be chosen).

## 6. Modes & replayability

- **Campaign**: 13 missions, 5 chapters/biomes (Verdant Reach, Glacier Line, Dune Sea,
  Caldera Forge, Orbital Hearth). Towers/abilities unlock as you go. Medals + score per mission
  per difficulty.
- **Skirmish**: ATLAS-generated or procedural maps (seeded), any biome/size, wave count or
  endless, mutators, optional "Chorus Unbound" (director fully LLM-driven).
- **Expansions**: AI-written mini-campaigns.
- **Difficulty**: Recruit / Warden / Veteran / Nightmare (enemy hp/speed/count, flux, director
  budget and cunning, interest rate).
- **Mutators**: e.g. Fog of War, Iron Chorus (armor+), Glass Embers (1 core), Rich Veins,
  No Refunds, Swift Tide, Night Raid, Tower Tax…
- **Meta**: Insight points → tech tree (small permanent perks), codex, stats, nemesis memory,
  local leaderboards, daily seed.

## 7. Look & feel targets

- Free 3D camera (pan/rotate/zoom/tilt), cinematic post (HDR, bloom, AO, soft shadows,
  volumetric fog/light shafts, color grading, subtle tilt-shift DoF).
- Real particle VFX: layered muzzle flashes, tracers, lit smoke, sparks with trails, shockwaves
  with heat distortion, chain lightning, beams with glow cores, dissolving corpses, scorch decals.
- **Reactive world**: the Hearth and all base lighting dim as cores leave; alarms; scorch
  marks persist; trails in snow/sand; foliage and fog pushed by blasts; weather fronts roll in
  mid-mission (storms with lightning, dust, ashfall, aurora); day/night drift; Chorus "creep"
  spreads near entrances as waves progress; turbines/props respond to power level.
- Sound: procedurally synthesized SFX (no downloaded samples), adaptive generative score with
  intensity layers, excellent voice.
