# render — running log
- done: all brief must-haves; dev page; 6 look rounds; functional checks (rig input, transitions, tiers, postfx, resize); 4K bench; tests; README.
- in progress: nothing.
- optional next: TAA; retune presets against the real world/terrain art once it lands (`SKY_LOOKS` in atmosphere.ts).

## Look-dev pass (atmosphere, terrain palettes, platform, effects, framing)
- done: distance fog starts behind the focus distance (`FOG_CLEAR` in Engine.ts, `MISC.y` in globals.ts) and saturates (`FOG_SOFT` in
  atmosphere.ts); mission framing fits the real silhouette (src/game/mission/camera.ts); darker terrain palettes; muted structure blocks
  (`MUTED` in platform/materials.ts); lighter explosion smoke; enemy light pools (feedback/enemyGlow.ts); darker planet and nebula.
  Also: ring in the signature colour under every tower (feedback/enemyGlow.ts), softer beacon/stasis rings, the feedback ground sampler
  drops effects past the deck edge onto the terrain, less volumetric haze in storm/dusk/ashfall, planet lit and always on in orbit.
- checked: five biomes at gameplay and hero cameras; night, aurora, blizzard, dusk on glacier; storm, dusk, night, rain on verdant.
- next: enemy rim light in the chitin material; caldera maps with an explicit fogDensity (generated skirmishes) still look milky.

## Performance pass (tools/perf.mjs, lod/, warm.ts, world/staticMeshes.ts, terrain/scatter.ts, view/shared/rigTexture.ts)
- done: benchmark; LODs for towers, enemies, actors, props, kit; tiled terrain, liquid, fog; chunked cover; baked static shadows; adaptive
  cascade count and tight caster culling; packed point lights with a real loop; fixed light count per tier; off-stage shader compiling.
- open: verdant ultra is at the 6 M line and 50-100 calls over 700 since the prop GLBs landed (each has 4-8 materials: joining materials in
  the GLBs is the lever); high and medium sit above their triangle targets; JS is above 6 ms because of three's submission cost per draw.
- next: timings on an idle machine; far cascades every second frame; props of one variant could share draws across their three detail bands.

## Visual polish pass (materials/composite.ts, overlays.ts, enemyGlow.ts, vfx library, mission/camera.ts)
- done: overlapping shield domes merge into one shell (enemies/overlays.ts `mergeShells`); ripples run along the lattice; bubbles and
  ground pools of a packed group share their light; bursts on one spot dim each other (`VfxSystem.crowd`). The solid pink disc was
  the hexers' jam pulse plus oversized ground glows (`SHOCK_T`, `GROUND_GLOW_T`), not the enemy pools.
- done: explosions, flames, beams, rings and lightning retuned so that a blast clips for about two frames up close.
- done: `lamp_warm`, `moss`, `fungus`, bluer `solar_cell`; asteroids use the `rigid` projection (their pattern used to swim while they
  tumbled); object-space patterns on scaled scenery keep their size in metres.
- done: opening shot keeps gates and Hearth clear of the HUD (mission/camera.ts `PANELS`; framing.test.ts checks all 13 maps). When the
  HUD layout changes, `PANELS` has to follow.
- done: generator fans turn, the comms dish sways (both in the vertex shader, no extra shadow work). The dropship has no moving nodes.
- draw calls, `node tools/perf.mjs`, ultra 2560x1440, ~137 enemies, 31 towers (triangles in millions):

  | biome | calls before | calls after | triangles before | triangles after |
  |---|---|---|---|---|
  | verdant | 787 | 686 | 6.11 | 5.97 |
  | glacier | 738 | 674 | 4.13 | 3.99 |
  | dunes | 717 | 642 | 4.62 | 4.46 |
  | caldera | 715 | 657 | 4.55 | 4.41 |
  | orbital | 588 | 502 | 3.62 | 3.38 |

- GPU time before / after was within the noise of the shared machine; not measured on an idle one.
- next: towers are the largest block left (166 calls): the same composite with per-object FX would cut them to about 40; the Hearth and
  portals (41 calls) could join their materials too. Verdant is close to the 6 M triangle line (peak frames reach 6.07 M).

## Readability pass (platform/procLow.ts, centreline.ts, enemies/overlays.ts `declutter`, hud alerts, stakes.ts, towers/batch.ts)
- done: structure cells touching a walkable cell (edge or corner) carry low pieces only (`procLow.ts`, at most 1.2 m); blocks under 4 m in
  the second row, tanks, masts and stacks behind. No tall lamp post on the rim of a path: knee-high `path_light` there, with
  its real light placed 3.4 m up so the lane is lit as before. readability.test.ts checks all 13 maps.
- done: one chevron line per lane, on its centre line, one mark every 4 m; half brightness unless a tower is being placed
  (`showBuildGrid` drives `Guides.setFocus`). The way in wins where in and out share a lane. There is no route-preview key in the game.
- done: bars claim screen space by rank and the rest of a packed group fades out; small kinds get short thin bars; elites, bosses and the
  unit under the pointer (`EnemyViewQuery.setFocus`) always show.
- done: two alerts at most plus "+n", older ones leave sooner; the latest danger alert is never pushed out. The top bar kept its
  size, so `PANELS` in mission/camera.ts is unchanged.
- done: a lost core pulses the red vignette, the screen flash is gone; at defeat the camera goes to the exit the last core left by.
- done: lightning is key light with shadows, hardly any ambient, and the sky capture leaves the flash out (it used to stay in the
  ambient light until the next capture, which was the milky look).
- done: far away (from 38 m, full at 105 m) chitin gets a pale rim and ground pools keep a least size on the screen.
- done: towers draw through the FX version of the `hard` composite. `node tools/perf.mjs`, ultra 2560x1440, 31 towers:

  | biome | calls before | calls after | triangles before | triangles after (peak) |
  |---|---|---|---|---|
  | verdant | 686 | 539 | 5.97 | 5.91 (6.00) |
  | glacier | 674 | 529 | 4.00 | 4.11 (4.26) |
  | dunes | 642 | 495 | 4.46 | 4.44 (4.59) |
  | caldera | 659 | 514 | 4.41 | 4.42 (4.61) |
  | orbital | 503 | 358 | 3.39 | 3.54 (3.66) |

  Towers in the main view: 166 calls before, 23 after. The after runs held up to 13 more enemies (135-148 against 135). GPU time and fps
  were taken on a heavily loaded machine and say nothing either way.
- next: verdant still peaks at the 6 M line; its terrain (154 calls, 2.6 M triangles) is the place to look.

## 4K pass (24 Dec: globals.ts, drawOrder.ts, governor.ts, quality.ts `finePixels`, sky.glsl.ts, post.glsl.ts, materials/shader, composite.ts)
Ultra, 3840x2160, `node tools/perf.mjs --size 3840x2160 --passes`, before = 3f91cae, both trees in turns on the idle machine.
GPU ms (scene pass), runs with the card at 1.9-2.1 GHz; picture comparison in `docs/progress/perf4k.jpg`:

| biome | 134-144 enemies / 31 towers: before | after | 279 / 61: before | after |
|---|---|---|---|---|
| verdant | 18.0 (13.7) | 11.4 (7.9) | 22.8 (18.0) | 13.9 (9.9) |
| glacier | 15.7 (11.5) | 9.5 (6.2) | 19.9 (15.2) | 11.6 (8.0) |
| dunes | 16.9 (12.5) | 10.0 (6.3) | 21.9 (17.0) | 12.6 (8.2) |
| caldera | 17.7 (13.1) | 10.8 (7.4) | 22.8 (17.8) | 13.5 (9.8) |
| orbital | 14.8 (11.8) | 8.5 (5.6) | 18.7 (15.3) | 11.6 (7.9) |

2560x1440: verdant 9.6 -> 6.9 ms, caldera 8.9 -> 6.6 ms, 60 fps everywhere. JavaScript per frame at 4K: about 6 ms.

- **The clock of the card decides the rest.** The driver's PowerMizer mode here is adaptive (`nvidia-settings -q GPUPowerMizerMode` = 0).
  Once the load is not 100% it may drop from 2.0-2.1 GHz to 1.25 GHz (at 125 of 300 W, no throttle reason) and stay there while frames
  are being missed: the same frame then takes 13-16 ms (144 / 31) or 15-21 ms (300 / 60), and live play is 40-50 fps instead of 55-60. The old
  tree kept the card at 100% and so at 2 GHz. Nothing in the page can hold the clock; "Prefer maximum performance" for the browser should.
  Always read the MHz that perf.mjs prints, and compare trees A B B A.
- done, largest first (verdant, scene pass):
  - triplanar projections with next to no weight are not sampled (materials/shader): -3 ms. On a flat deck two of three went, and those were
    the ones seen edge-on, where anisotropic filtering takes 16 samples.
  - shadows: no filter where no search tap is blocked, half the taps where all are, no lookup on faces turned from the sun; point
    lights from screen tiles and a uniform buffer instead of an array of 40 per material: together -2 ms, and 0.3-0.5 ms less JS.
  - opaque draw order (what stands on top first, ground later): -1 ms. A full depth pre-pass could win about 3 ms and costs the 3-5 M
    triangles twice, so it was not built.
  - sky: nothing behind the planet is computed, night side and cloud shadow only where they show: orbital -1 ms.
  - shafts: cloud shadow every third step: -0.5 ms. Above 1800 lines 20 shadow filter taps instead of 28 (3x5 AO and 10 blocker taps were undone, see the independent check).
  - creatures use at most the detail of a 1440-line picture: -0.4 ms at 300 / 60. Half-float composite table: -0.1 ms. No clear-coat
    work where the coat is 0.
- tried and dropped: MSAA x2 at 4K (-1.4 ms, but dotted railings and grating slits that x4 does not have); coarser LOD for everything
  (`lodPixels` 1.25-1.5, -1 ms: grooves of deck plates and spokes of towers go missing); lights in a float texture (+0.5 ms against the
  uniform buffer).
- governor: new render targets take 300-400 ms, so the scene is drawn into a corner of the full-size target. On this machine a smaller
  picture often buys nothing, because the clock follows the load; the governor notices (four steps, less than 7%) and gives it back.
- the app turns the governor on (`holdFrameRate`, default on) and freezes it while paused; the F3 badge shows the scale.
- waiting for the terrain owner: `terrain/shared.ts` (`triSample`, `triNormal`) can skip weightless projections the same way: -0.2 to -0.4 ms.
- next: per-fragment cost is spread evenly now (`kit:pad_build` 0.6, `terrain_tile` 0.6, `cover_blade` 1.0 in verdant); the blades are
  1.35 M triangles, most of them smaller than a pixel.

## Independent check of the 4K pass (24 Dec)
Pictures: `docs/progress/perf4k_check.jpg` (before / as delivered / after this check, 300%). Method: seeded frames at 3840x2160 with particles
and creatures hidden and the environment capture forced. Two runs of the old tree are then the same to the last bit, so any difference is
real. Seven cameras and moods on five biomes, plus 16 frames of a moving camera with explosions and muzzle flashes at night.

Found and fixed:
- **Dots in shadows.** "All search taps blocked = dark" is wrong where a gap is narrower than the search disc (black dots in the light),
  and 10 blocker taps instead of 14 miss thin casters (white dots in the shadow). Hearth cage, orbital pipes, deck sides. All-blocked
  fragments are filtered again with half the taps; 14 taps are back. New speckles over 35 frames: 20600 -> 4800 (the rest is paint chips).
- **Occlusion 5-10% too light** in grass and at contacts with 3x5 samples; it was the whole +0.5 shift in brightness. 4x6 is back, and the
  mean signed difference to the old tree is 0.0 on all 35 frames.
- **The governor never gave the resolution back**: it waited for GPU time under 9.7 ms, and the driver lowers the clock until even an easy frame
  takes 13. 40 s at 60 fps and still 72%. Now `gpuRoom` asks whether the larger picture still fits (100% again after 18 s). Two tests.
- **"Hold frame rate" was not connected.** The app patch is in (types, persist, app, TopBar), and the badge follows each HUD update.

Same as before: lamp pools, light of explosions and flashes, tile edges, flicker in motion, thin geometry, sky, shafts, liquids, creatures.
The yellow stripe on the lamp posts lies half inside the post and resolves a little differently; it was broken before too.

GPU ms at 4K ultra, mean of two runs, three trees in turns (B E F F E B), 1.96-2.17 GHz. The desktop was busy (gnome-shell and a hologram app took
12% of the card and more), which made all trees about 20% slower than in the morning: compare columns, not with the table above.

| biome | 144/31 before | delivered | now | 300/60 before | delivered | now |
|---|---|---|---|---|---|---|
| verdant | 21.9 | 13.9 | 14.4 | 28.0 | 16.8 | 18.1 |
| glacier | 19.3 | 11.7 | 12.3 | 24.4 | 14.3 | 15.1 |
| dunes | 20.8 | 11.6 | 13.8 | 26.4 | 15.1 | 16.4 |
| caldera | 22.5 (one run) | 13.4 | 14.3 | 27.4 | 17.3 | 17.7 |
| orbital | 18.7 | 10.1 | 10.4 | 23.8 | 13.5 | 13.7 |

On the quiet card at about 2 GHz: before 18.2 / 15.5 / 17.0 / 17.8 / 15.0 in this order, now verdant 11.7-12.2 and caldera 11.6 (others not repeated).
300 / 60 was not measured on the quiet card after the repairs; by the ratios above verdant and caldera land near 14.5-15, at or just over the target.
2560x1440 ultra: 60 fps everywhere, 8.4 / 7.4 / 7.7 / 7.8 / 6.1 ms at 2.2 GHz (before: verdant 9.7, orbital 7.7 at 2.1 GHz).
High / medium / low at 4K (as delivered): 47-60 / 60 / 60 fps.

Live play at 4K ultra (about 10 enemies, 19 towers, busy desktop), fps before -> now: verdant 39 -> 49, glacier 43 -> 53, dunes 40 -> 50,
caldera 39 -> 50, orbital 43 -> 59. **Not a steady 60 yet.** First explosion on a fresh page: worst frame 33 ms before, 33-50 now; same programs.
